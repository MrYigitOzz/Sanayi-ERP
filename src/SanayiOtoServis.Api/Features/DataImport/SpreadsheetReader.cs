using System.IO.Compression;
using System.Text;
using System.Xml.Linq;

namespace SanayiOtoServis.Api.Features.DataImport;

/// <summary>
/// User-facing import failure. Messages are returned to the admin UI as-is, so they
/// must stay in Turkish and must never include internal stack traces.
/// </summary>
public class ImportException(string message) : Exception(message);

public sealed record SpreadsheetData(
    IReadOnlyList<string> Headers,
    IReadOnlyList<IReadOnlyList<string>> Rows);

/// <summary>
/// Minimal, dependency-free reader for the formats a workshop actually keeps its
/// customer and stock lists in: CSV/TSV files and modern Excel workbooks (.xlsx).
/// The old binary .xls format is intentionally rejected with a clear message.
///
/// Security notes:
/// - the uploaded file is read into a size-limited buffer by the caller;
/// - zip entries and XML documents have hard size limits (zip bomb guard);
/// - XML DTDs are prohibited;
/// - row/column/cell counts are capped before values reach the database.
/// </summary>
public static class SpreadsheetReader
{
    public const int MaxRows = 2_000;
    public const int MaxColumns = 60;
    private const int MaxCells = 200_000;
    private const int MaxSharedStrings = 100_000;
    private const long MaxXmlBytes = 20 * 1024 * 1024;
    private const int MaxCellLength = 4_000;

    public static async Task<SpreadsheetData> ReadAsync(Stream stream, string fileName, CancellationToken cancellationToken)
    {
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer, cancellationToken);
        if (buffer.Length == 0) throw new ImportException("Dosya boş. Lütfen başlık satırı ve veri satırlarını içeren bir dosya seçin.");
        buffer.Position = 0;

        var extension = Path.GetExtension(fileName).ToLowerInvariant();
        var raw = extension switch
        {
            ".xlsx" or ".xlsm" => ReadXlsx(buffer),
            ".csv" or ".tsv" or ".txt" => ParseDelimited(DecodeText(buffer.ToArray())),
            ".xls" => throw new ImportException("Eski Excel (.xls) biçimi desteklenmiyor. Dosyayı Excel'de açıp .xlsx veya CSV olarak kaydedin."),
            _ => throw new ImportException("Desteklenmeyen dosya türü. .xlsx, .csv, .tsv veya .txt dosyası yükleyin.")
        };

        return BuildSheet(raw);
    }

    private static SpreadsheetData BuildSheet(List<List<string>> rawRows)
    {
        var rows = rawRows
            .Select(row => row.Select(value => value.Trim()).ToList())
            .Where(row => row.Any(value => !string.IsNullOrWhiteSpace(value)))
            .ToList();
        if (rows.Count == 0) throw new ImportException("Dosyada okunacak satır bulunamadı.");
        if (rows[0].Count > MaxColumns) throw new ImportException($"Dosyada en fazla {MaxColumns} sütun kullanılabilir.");

        var headers = new List<string>();
        var seen = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var original in rows[0])
        {
            var header = CleanCell(original);
            if (string.IsNullOrWhiteSpace(header)) header = $"Kolon {headers.Count + 1}";
            if (seen.TryGetValue(header, out var count))
            {
                seen[header] = count + 1;
                header = $"{header} ({count + 1})";
            }
            else
            {
                seen[header] = 1;
            }
            headers.Add(header);
        }

        var dataRows = rows.Skip(1).ToList();
        if (dataRows.Count > MaxRows) throw new ImportException($"Tek seferde en fazla {MaxRows} veri satırı içe aktarılabilir. Dosyayı bölerek yükleyin.");
        if (dataRows.Count == 0) throw new ImportException("Dosyada yalnızca başlık satırı var. En az bir veri satırı ekleyin.");

        var normalizedRows = new List<IReadOnlyList<string>>(dataRows.Count);
        foreach (var row in dataRows)
        {
            if (row.Count > MaxColumns) throw new ImportException($"Dosyada en fazla {MaxColumns} sütun kullanılabilir.");
            var values = new string[headers.Count];
            for (var index = 0; index < headers.Count; index++)
                values[index] = index < row.Count ? CleanCell(row[index]) : "";
            normalizedRows.Add(values);
        }

        return new SpreadsheetData(headers, normalizedRows);
    }

    private static string CleanCell(string value)
    {
        if (value.Length > MaxCellLength) throw new ImportException($"Bir hücre {MaxCellLength} karakterden uzun. Lütfen kısaltıp tekrar deneyin.");
        var trimmed = value.Trim();
        return trimmed.Length > 0 && trimmed[0] == '\uFEFF' ? trimmed[1..].Trim() : trimmed;
    }

    private static string DecodeText(byte[] bytes)
    {
        if (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF)
            return Encoding.UTF8.GetString(bytes, 3, bytes.Length - 3);
        try
        {
            return new UTF8Encoding(false, true).GetString(bytes);
        }
        catch (DecoderFallbackException)
        {
            // Excel's Turkish "CSV (noktalı virgülle ayrılmış)" export often uses the
            // Windows-1254 code page. Keep the fallback best-effort: if the code page
            // provider is unavailable, Latin-1 still preserves the file structure.
            try
            {
                Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
                return Encoding.GetEncoding(1254).GetString(bytes);
            }
            catch (Exception)
            {
                return Encoding.Latin1.GetString(bytes);
            }
        }
    }

    private static List<List<string>> ParseDelimited(string text)
    {
        text = text.Replace("\r\n", "\n").Replace('\r', '\n');
        var delimiter = DetectDelimiter(text);
        var rows = new List<List<string>>();
        var row = new List<string>();
        var cell = new StringBuilder();
        var quoted = false;

        for (var index = 0; index < text.Length; index++)
        {
            var current = text[index];
            if (quoted)
            {
                if (current == '"')
                {
                    if (index + 1 < text.Length && text[index + 1] == '"')
                    {
                        cell.Append('"');
                        index++;
                    }
                    else
                    {
                        quoted = false;
                    }
                }
                else
                {
                    cell.Append(current);
                }
                continue;
            }

            if (current == '"')
            {
                quoted = true;
            }
            else if (current == delimiter)
            {
                row.Add(cell.ToString());
                cell.Clear();
            }
            else if (current == '\n')
            {
                row.Add(cell.ToString());
                cell.Clear();
                rows.Add(row);
                row = [];
                if (rows.Count > MaxRows + 2)
                    throw new ImportException($"Tek seferde en fazla {MaxRows} veri satırı içe aktarılabilir. Dosyayı bölerek yükleyin.");
            }
            else
            {
                cell.Append(current);
            }
        }

        if (quoted) throw new ImportException("CSV dosyasında kapanmamış bir tırnak var. Dosyayı kontrol edip tekrar yükleyin.");
        if (cell.Length > 0 || row.Count > 0)
        {
            row.Add(cell.ToString());
            rows.Add(row);
        }
        return rows;
    }

    private static char DetectDelimiter(string text)
    {
        var firstLine = text.Split('\n').FirstOrDefault(line => !string.IsNullOrWhiteSpace(line)) ?? "";
        var candidates = new[] { ';', '\t', ',', '|' };
        var best = ',';
        var bestCount = 0;
        foreach (var candidate in candidates)
        {
            var count = 0;
            var quoted = false;
            foreach (var current in firstLine)
            {
                if (current == '"') quoted = !quoted;
                else if (!quoted && current == candidate) count++;
            }
            if (count > bestCount)
            {
                best = candidate;
                bestCount = count;
            }
        }
        return best;
    }

    private static List<List<string>> ReadXlsx(Stream stream)
    {
        using var archive = new ZipArchive(stream, ZipArchiveMode.Read, leaveOpen: true);
        if (archive.Entries.Count > 1_000) throw new ImportException("Excel dosyasında beklenmeyen sayıda bileşen var.");

        var sharedStrings = ReadSharedStrings(archive);
        var sheetPath = ResolveFirstSheetPath(archive);
        var sheetEntry = archive.GetEntry(sheetPath)
            ?? throw new ImportException("Excel dosyasında okunabilir bir çalışma sayfası bulunamadı.");

        using var sheetStream = OpenEntry(sheetEntry);
        var document = LoadXml(sheetStream);
        XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        var rowElements = document.Descendants(ns + "row").ToList();
        if (rowElements.Count > MaxRows + 1)
            throw new ImportException($"Tek seferde en fazla {MaxRows} veri satırı içe aktarılabilir. Dosyayı bölerek yükleyin.");

        var rows = new List<List<string>>();
        var cellCount = 0;
        foreach (var rowElement in rowElements)
        {
            var values = new List<string>();
            var nextColumn = 0;
            foreach (var cellElement in rowElement.Elements(ns + "c"))
            {
                cellCount++;
                if (cellCount > MaxCells) throw new ImportException("Excel dosyasındaki hücre sayısı içe aktarma sınırını aşıyor.");

                var reference = (string?)cellElement.Attribute("r");
                var column = ReferenceToColumn(reference) ?? nextColumn;
                if (column > MaxColumns) throw new ImportException($"Dosyada en fazla {MaxColumns} sütun kullanılabilir.");
                while (values.Count < column) values.Add("");
                values.Add(ReadCellValue(cellElement, ns, sharedStrings));
                nextColumn = column + 1;
            }
            rows.Add(values);
        }
        return rows;
    }

    private static string ResolveFirstSheetPath(ZipArchive archive)
    {
        var workbookEntry = archive.GetEntry("xl/workbook.xml");
        var relationsEntry = archive.GetEntry("xl/_rels/workbook.xml.rels");
        if (workbookEntry is not null && relationsEntry is not null)
        {
            XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
            XNamespace relNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
            using var workbookStream = OpenEntry(workbookEntry);
            using var relationsStream = OpenEntry(relationsEntry);
            var workbook = LoadXml(workbookStream);
            var relations = LoadXml(relationsStream);
            var sheet = workbook.Descendants(ns + "sheet").FirstOrDefault();
            var relationId = (string?)sheet?.Attribute(relNs + "id");
            if (relationId is not null)
            {
                var target = relations.Descendants()
                    .FirstOrDefault(x => (string?)x.Attribute("Id") == relationId)?
                    .Attribute("Target")?.Value;
                if (!string.IsNullOrWhiteSpace(target))
                {
                    target = target.Replace('\\', '/');
                    if (target.StartsWith('/')) return target.TrimStart('/');
                    return target.StartsWith("xl/", StringComparison.OrdinalIgnoreCase) ? target : $"xl/{target}";
                }
            }
        }
        return "xl/worksheets/sheet1.xml";
    }

    private static List<string> ReadSharedStrings(ZipArchive archive)
    {
        var entry = archive.GetEntry("xl/sharedStrings.xml");
        if (entry is null) return [];
        using var stream = OpenEntry(entry);
        var document = LoadXml(stream);
        XNamespace ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        var strings = new List<string>();
        foreach (var item in document.Descendants(ns + "si"))
        {
            if (strings.Count >= MaxSharedStrings) throw new ImportException("Excel dosyasındaki metin sayısı içe aktarma sınırını aşıyor.");
            var value = string.Concat(item.Descendants(ns + "t").Select(x => x.Value));
            strings.Add(CleanCell(value));
        }
        return strings;
    }

    private static string ReadCellValue(XElement cell, XNamespace ns, List<string> sharedStrings)
    {
        var type = (string?)cell.Attribute("t");
        if (type == "inlineStr")
            return CleanCell(string.Concat(cell.Descendants(ns + "t").Select(x => x.Value)));
        var raw = cell.Element(ns + "v")?.Value ?? "";
        if (type == "s")
        {
            if (!int.TryParse(raw, out var index) || index < 0 || index >= sharedStrings.Count)
                throw new ImportException("Excel dosyasındaki metin başvurusu okunamadı. Dosyayı yeniden kaydedip tekrar deneyin.");
            return sharedStrings[index];
        }
        if (type == "b") return raw == "1" ? "TRUE" : "FALSE";
        return CleanCell(raw);
    }

    private static int? ReferenceToColumn(string? reference)
    {
        if (string.IsNullOrWhiteSpace(reference)) return null;
        var column = 0;
        foreach (var current in reference)
        {
            if (!char.IsLetter(current)) break;
            column = column * 26 + (char.ToUpperInvariant(current) - 'A' + 1);
        }
        return column > 0 ? column - 1 : null;
    }

    private static Stream OpenEntry(ZipArchiveEntry entry)
    {
        if (entry.Length > MaxXmlBytes)
            throw new ImportException("Excel dosyasının bir bileşeni güvenli okuma sınırını aşıyor.");
        return entry.Open();
    }

    private static XDocument LoadXml(Stream stream)
    {
        using var reader = System.Xml.XmlReader.Create(stream, new System.Xml.XmlReaderSettings
        {
            DtdProcessing = System.Xml.DtdProcessing.Prohibit,
            XmlResolver = null,
            IgnoreComments = true,
            CloseInput = false
        });
        return XDocument.Load(reader, LoadOptions.None);
    }

    public static string CsvTemplate(string kind)
    {
        var headers = ImportSchema.Fields(kind).Where(field => field.Template).Select(field => field.Label);
        var sample = kind switch
        {
            ImportKinds.Customers => new[] { "Ayşe", "Yılmaz", "Yılmaz Oto", "0532 000 00 00", "ayse@example.com", "34 ABC 123", "WVWZZZ1JZXW000001", "Volkswagen", "Golf", "2020", "Servis danışmanı notu" },
            ImportKinds.Vehicles => new[] { "34 ABC 123", "Ayşe Yılmaz", "0532 000 00 00", "ayse@example.com", "WVWZZZ1JZXW000001", "Volkswagen", "Golf", "2020" },
            _ => new[] { "FRN-1001", "Fren balatası ön takım", "8690000000011", "Ön", "Takım", "4", "10", "5", "850,00", "1.250,00" }
        };
        var builder = new StringBuilder();
        builder.AppendLine(string.Join(';', headers.Select(EscapeCsv)));
        builder.AppendLine(string.Join(';', sample.Select(EscapeCsv)));
        return builder.ToString();
    }

    private static string EscapeCsv(string value) =>
        value.Contains(';') || value.Contains('"') || value.Contains('\n')
            ? $"\"{value.Replace("\"", "\"\"")}\""
            : value;
}
