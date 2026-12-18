using System.Globalization;
using System.Text;

namespace SanayiOtoServis.Api.Features.DataImport;

public static class ImportKinds
{
    public const string Customers = "customers";
    public const string Vehicles = "vehicles";
    public const string Inventory = "inventory";

    public static bool IsValid(string? kind) => kind is Customers or Vehicles or Inventory;
}

public sealed record ImportFieldDefinition(string Key, string Label, bool Required, bool Template = true, string? Hint = null);
public sealed record ImportColumn(string Header, string? Field);
public sealed record ImportPreviewRow(
    int RowNumber,
    Dictionary<string, string?> Values,
    List<string> Errors,
    List<string> Warnings,
    string Status);
public sealed record ImportPreviewResponse(
    string Kind,
    string FileName,
    List<ImportColumn> Columns,
    Dictionary<string, string?> Mapping,
    List<ImportFieldDefinition> Fields,
    List<ImportPreviewRow> Rows,
    int TotalRows,
    int ReadyRows,
    int SkippedRows,
    int ErrorRows);
public sealed record ImportRowValidation(Dictionary<string, string?> Values, List<string> Errors, List<string> Warnings);

/// <summary>
/// Canonical import columns, Turkish/English header aliases and row validation.
/// The same validator runs for preview and commit so a client cannot bypass
/// validation by editing the JSON it submits.
/// </summary>
public static class ImportSchema
{
    private static readonly ImportFieldDefinition[] CustomerFields =
    [
        new("fullName", "Ad soyad", false, false, "Ad ve soyad tek sütundaysa kullanın."),
        new("firstName", "Ad", false),
        new("lastName", "Soyad", false),
        new("companyName", "Firma", false),
        new("phone", "Telefon", false),
        new("email", "E-posta", false),
        new("plate", "Plaka", false),
        new("vin", "Şasi / VIN", false),
        new("make", "Marka", false),
        new("model", "Model", false),
        new("modelYear", "Model yılı", false),
        new("notes", "Not", false)
    ];

    private static readonly ImportFieldDefinition[] VehicleFields =
    [
        new("plate", "Plaka", true),
        new("customerName", "Müşteri adı", false),
        new("customerPhone", "Müşteri telefonu", false),
        new("customerEmail", "Müşteri e-postası", false),
        new("vin", "Şasi / VIN", false),
        new("make", "Marka", false),
        new("model", "Model", false),
        new("modelYear", "Model yılı", false)
    ];

    private static readonly ImportFieldDefinition[] InventoryFields =
    [
        new("sku", "Stok kodu", true),
        new("name", "Parça adı", true),
        new("barcode", "Barkod", false),
        new("size", "Boyut / ölçü", false),
        new("unit", "Birim", false, true, "Adet, takım, litre…"),
        new("unitsPerPackage", "Ambalaj adedi", false),
        new("quantityOnHand", "Stok miktarı", false),
        new("reorderLevel", "Kritik stok", false),
        new("costPrice", "Alış fiyatı", false),
        new("salePrice", "Satış fiyatı", false)
    ];

    private static readonly Dictionary<string, (string Field, string[] Aliases)[]> Aliases = new()
    {
        [ImportKinds.Customers] =
        [
            ("fullName", ["ad soyad", "adsoyad", "ad ve soyad", "isim soyisim", "musteri adi soyadi", "full name", "fullname", "name"]),
            ("firstName", ["ad", "adi", "isim", "musteri adi", "first name", "firstname", "given name"]),
            ("lastName", ["soyad", "soyadi", "soyisim", "musteri soyadi", "last name", "lastname", "surname"]),
            ("companyName", ["firma", "firma adi", "sirket", "sirket adi", "unvan", "company", "company name"]),
            ("phone", ["telefon", "tel", "telefon no", "telefon numarasi", "gsm", "cep", "cep telefonu", "phone", "mobile", "phone number"]),
            ("email", ["e posta", "eposta", "email", "mail", "e mail"]),
            ("notes", ["not", "notlar", "aciklama", "notes", "note"]),
            ("plate", ["plaka", "arac plakasi", "plate", "license plate"]),
            ("vin", ["sasi", "sasi no", "sase", "vin", "vin no", "chassis"]),
            ("make", ["marka", "arac markasi", "make", "brand"]),
            ("model", ["model", "arac modeli"]),
            ("modelYear", ["model yili", "yil", "model year", "year"])
        ],
        [ImportKinds.Vehicles] =
        [
            ("plate", ["plaka", "arac plakasi", "plate", "license plate"]),
            ("customerName", ["musteri", "musteri adi", "musteri adi soyadi", "ad soyad", "customer", "customer name"]),
            ("customerPhone", ["musteri telefonu", "musteri tel", "musteri gsm", "customer phone"]),
            ("customerEmail", ["musteri e posta", "musteri eposta", "musteri email", "customer email"]),
            ("vin", ["sasi", "sasi no", "sase", "vin", "vin no", "chassis"]),
            ("make", ["marka", "arac markasi", "make", "brand"]),
            ("model", ["model", "arac modeli"]),
            ("modelYear", ["model yili", "yil", "model year", "year"])
        ],
        [ImportKinds.Inventory] =
        [
            ("sku", ["stok kodu", "stokkodu", "sku", "parca kodu", "urun kodu", "kod", "stock code"]),
            ("barcode", ["barkod", "barcode", "ean"]),
            ("name", ["parca adi", "urun adi", "stok adi", "parca", "urun", "name", "product name"]),
            ("size", ["boyut", "olcu", "ebat", "size"]),
            ("unit", ["birim", "olcu birimi", "unit"]),
            ("unitsPerPackage", ["ambalaj", "ambalaj adedi", "koli adedi", "paket adedi", "units per package", "package quantity"]),
            ("quantityOnHand", ["stok", "stok miktari", "miktar", "adet", "quantity", "stock", "qty"]),
            ("reorderLevel", ["kritik stok", "min stok", "minimum stok", "reorder level", "min quantity"]),
            ("costPrice", ["alis fiyati", "alis", "maliyet", "cost", "cost price", "purchase price"]),
            ("salePrice", ["satis fiyati", "satis", "fiyat", "sale price", "price"])
        ]
    };

    public static IReadOnlyList<ImportFieldDefinition> Fields(string kind) => kind switch
    {
        ImportKinds.Customers => CustomerFields,
        ImportKinds.Vehicles => VehicleFields,
        ImportKinds.Inventory => InventoryFields,
        _ => throw new ImportException("Geçersiz içe aktarma türü.")
    };

    public static Dictionary<string, string?> AutoMap(string kind, IReadOnlyList<string> headers)
    {
        var lookup = Aliases[kind]
            .SelectMany(entry => entry.Aliases.Select(alias => (Alias: NormalizeHeader(alias), entry.Field)))
            .GroupBy(x => x.Alias)
            .ToDictionary(group => group.Key, group => group.First().Field);
        var mapping = new Dictionary<string, string?>();
        var used = new HashSet<string>();
        foreach (var header in headers)
        {
            var normalized = NormalizeHeader(header);
            if (lookup.TryGetValue(normalized, out var field) && used.Add(field)) mapping[header] = field;
            else mapping[header] = null;
        }
        return mapping;
    }

    public static Dictionary<string, string?> NormalizeMapping(string kind, IReadOnlyList<string> headers, Dictionary<string, string?>? requested)
    {
        var fields = Fields(kind).Select(x => x.Key).ToHashSet(StringComparer.Ordinal);
        if (requested is null || requested.Count == 0) return AutoMap(kind, headers);

        var mapping = new Dictionary<string, string?>();
        var used = new HashSet<string>();
        foreach (var header in headers)
        {
            mapping[header] = null;
            if (!requested.TryGetValue(header, out var field) || string.IsNullOrWhiteSpace(field)) continue;
            if (!fields.Contains(field))
                throw new ImportException($"“{header}” sütunu için geçersiz alan seçildi.");
            if (!used.Add(field))
                throw new ImportException($"“{Fields(kind).First(x => x.Key == field).Label}” alanı birden fazla sütuna eşlendi.");
            mapping[header] = field;
        }
        return mapping;
    }

    public static string NormalizeHeader(string value)
    {
        var builder = new StringBuilder(value.Length);
        foreach (var raw in value.Trim().ToLowerInvariant())
        {
            var current = raw switch
            {
                'ı' => 'i', 'ş' => 's', 'ğ' => 'g', 'ü' => 'u', 'ö' => 'o', 'ç' => 'c', 'â' => 'a', 'î' => 'i', 'û' => 'u',
                _ => raw
            };
            if (char.IsLetterOrDigit(current)) builder.Append(current);
        }
        return builder.ToString();
    }

    public static ImportRowValidation Validate(string kind, IReadOnlyDictionary<string, string?> input)
    {
        var values = new Dictionary<string, string?>(StringComparer.Ordinal);
        foreach (var field in Fields(kind)) values[field.Key] = Clean(input, field.Key);
        var errors = new List<string>();
        var warnings = new List<string>();

        if (kind == ImportKinds.Customers) ValidateCustomer(values, errors);
        else if (kind == ImportKinds.Vehicles) ValidateVehicle(values, errors);
        else if (kind == ImportKinds.Inventory) ValidateInventory(values, errors);
        else throw new ImportException("Geçersiz içe aktarma türü.");

        return new ImportRowValidation(values, errors, warnings);
    }

    private static void ValidateCustomer(Dictionary<string, string?> values, List<string> errors)
    {
        SplitFullName(values);
        Limit(values, "firstName", 80, errors, "Ad");
        Limit(values, "lastName", 80, errors, "Soyad");
        Limit(values, "companyName", 160, errors, "Firma adı");
        Limit(values, "phone", 32, errors, "Telefon");
        Limit(values, "email", 254, errors, "E-posta");
        Limit(values, "notes", 1000, errors, "Not");
        Limit(values, "vin", 32, errors, "Şasi / VIN");
        Limit(values, "make", 80, errors, "Marka");
        Limit(values, "model", 80, errors, "Model");

        if (string.IsNullOrWhiteSpace(values["firstName"]) && string.IsNullOrWhiteSpace(values["companyName"]))
            errors.Add("Ad veya firma adı gerekli.");
        ValidateEmail(values, errors);
        ValidatePlate(values, errors);
        ValidateModelYear(values, errors);
        values.Remove("fullName");
    }

    private static void ValidateVehicle(Dictionary<string, string?> values, List<string> errors)
    {
        Limit(values, "customerName", 160, errors, "Müşteri adı");
        Limit(values, "customerPhone", 32, errors, "Müşteri telefonu");
        Limit(values, "customerEmail", 254, errors, "Müşteri e-postası");
        Limit(values, "vin", 32, errors, "Şasi / VIN");
        Limit(values, "make", 80, errors, "Marka");
        Limit(values, "model", 80, errors, "Model");
        NormalizeEmail(values, "customerEmail");
        ValidateEmail(values, errors, "customerEmail", "Müşteri e-postası");
        ValidatePlate(values, errors, required: true);
        ValidateModelYear(values, errors);
        if (values["customerPhone"] is null && values["customerEmail"] is null && values["customerName"] is null)
            errors.Add("Aracı bağlamak için müşteri adı, telefonu veya e-postası gerekli.");
    }

    private static void ValidateInventory(Dictionary<string, string?> values, List<string> errors)
    {
        Limit(values, "sku", 64, errors, "Stok kodu");
        Limit(values, "barcode", 64, errors, "Barkod");
        Limit(values, "name", 160, errors, "Parça adı");
        Limit(values, "size", 80, errors, "Boyut");
        Limit(values, "unit", 24, errors, "Birim");
        if (string.IsNullOrWhiteSpace(values["sku"])) errors.Add("Stok kodu gerekli.");
        if (string.IsNullOrWhiteSpace(values["name"])) errors.Add("Parça adı gerekli.");
        ValidateDecimal(values, "unitsPerPackage", errors, "Ambalaj adedi", 1, 100_000, integer: true);
        ValidateDecimal(values, "quantityOnHand", errors, "Stok miktarı", 0, 1_000_000);
        ValidateDecimal(values, "reorderLevel", errors, "Kritik stok", 0, 1_000_000);
        ValidateDecimal(values, "costPrice", errors, "Alış fiyatı", 0, 100_000_000);
        ValidateDecimal(values, "salePrice", errors, "Satış fiyatı", 0, 100_000_000);
    }

    private static void SplitFullName(Dictionary<string, string?> values)
    {
        if (!string.IsNullOrWhiteSpace(values["firstName"]) || !string.IsNullOrWhiteSpace(values["lastName"])) return;
        var fullName = values["fullName"];
        if (string.IsNullOrWhiteSpace(fullName)) return;
        var parts = fullName.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (parts.Length == 1)
        {
            values["firstName"] = parts[0];
            return;
        }
        values["firstName"] = string.Join(' ', parts[..^1]);
        values["lastName"] = parts[^1];
    }

    private static void Limit(Dictionary<string, string?> values, string key, int max, List<string> errors, string label)
    {
        if (values[key] is { Length: > 0 } value && value.Length > max) errors.Add($"{label} en fazla {max} karakter olabilir.");
    }

    private static void ValidateEmail(Dictionary<string, string?> values, List<string> errors, string key = "email", string label = "E-posta")
    {
        NormalizeEmail(values, key);
        if (values[key] is { } email && !AuthEndpoints.IsValidEmail(email)) errors.Add($"{label} adresi geçersiz.");
    }

    private static void NormalizeEmail(Dictionary<string, string?> values, string key)
    {
        if (values[key] is { } email) values[key] = AuthEndpoints.NormalizeEmail(email);
    }

    private static void ValidatePlate(Dictionary<string, string?> values, List<string> errors, bool required = false)
    {
        if (values["plate"] is not { } plate)
        {
            if (required) errors.Add("Plaka gerekli.");
            return;
        }
        var normalized = WorkshopEndpoints.NormalizePlate(plate);
        if (normalized.Length is < 4 or > 20)
        {
            errors.Add("Plaka geçersiz.");
            return;
        }
        values["plate"] = normalized;
    }

    private static void ValidateModelYear(Dictionary<string, string?> values, List<string> errors)
    {
        if (values["modelYear"] is not { } raw) return;
        if (!TryParseInteger(raw, out var year) || year < 1950 || year > DateTime.UtcNow.Year + 1)
        {
            errors.Add("Model yılı geçersiz.");
            return;
        }
        values["modelYear"] = year.ToString(CultureInfo.InvariantCulture);
    }

    private static void ValidateDecimal(Dictionary<string, string?> values, string key, List<string> errors, string label, decimal min, decimal max, bool integer = false)
    {
        if (values[key] is not { } raw) return;
        if (!TryParseDecimal(raw, out var value) || (integer && decimal.Truncate(value) != value) || value < min || value > max)
        {
            errors.Add($"{label} geçersiz.");
            return;
        }
        values[key] = value.ToString(integer ? "0" : "0.###", CultureInfo.InvariantCulture);
    }

    public static bool TryParseDecimal(string raw, out decimal value)
    {
        value = 0;
        var text = new string(raw.Trim().Where(c => char.IsDigit(c) || c is '.' or ',' or '-' or '+').ToArray());
        if (text.Length == 0) return false;
        var sign = text.StartsWith('-') ? -1m : 1m;
        text = text.TrimStart('+', '-');
        if (text.Length == 0) return false;

        var lastDot = text.LastIndexOf('.');
        var lastComma = text.LastIndexOf(',');
        var dots = text.Count(c => c == '.');
        var commas = text.Count(c => c == ',');

        if (lastDot >= 0 && lastComma >= 0)
        {
            var decimalSeparator = lastDot > lastComma ? '.' : ',';
            var integerPart = new string(text[..text.LastIndexOf(decimalSeparator)].Where(char.IsDigit).ToArray());
            var fractionPart = new string(text[(text.LastIndexOf(decimalSeparator) + 1)..].Where(char.IsDigit).ToArray());
            text = integerPart + "." + fractionPart;
        }
        else if (lastComma >= 0)
        {
            text = commas > 1
                ? new string(text.Where(char.IsDigit).ToArray())
                : text.Replace(',', '.');
        }
        else if (lastDot >= 0)
        {
            var fractionLength = text.Length - lastDot - 1;
            text = dots == 1 && fractionLength == 3
                ? text.Replace(".", "")
                : dots > 1
                    ? new string(text.Where(char.IsDigit).ToArray())
                    : text;
        }

        if (!decimal.TryParse(text, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var parsed)) return false;
        value = sign * parsed;
        return true;
    }

    public static bool TryParseInteger(string raw, out int value)
    {
        value = 0;
        if (!TryParseDecimal(raw, out var parsed) || decimal.Truncate(parsed) != parsed) return false;
        if (parsed < int.MinValue || parsed > int.MaxValue) return false;
        value = (int)parsed;
        return true;
    }

    public static string? Clean(IReadOnlyDictionary<string, string?> input, string key)
    {
        string? value = null;
        if (input.TryGetValue(key, out var direct)) value = direct;
        else
        {
            foreach (var pair in input)
            {
                if (!string.Equals(pair.Key, key, StringComparison.OrdinalIgnoreCase)) continue;
                value = pair.Value;
                break;
            }
        }
        if (string.IsNullOrWhiteSpace(value)) return null;
        return value.Trim();
    }

    public static string PhoneKey(string? phone) =>
        phone is null ? "" : new string(phone.Where(char.IsDigit).ToArray());

    public static string NameKey(string? name) => NormalizeHeader(name ?? "");
}
