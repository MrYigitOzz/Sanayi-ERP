using System.IO.Compression;
using System.Text;
using Microsoft.EntityFrameworkCore;
using SanayiOtoServis.Api.Data;
using SanayiOtoServis.Api.Domain;
using SanayiOtoServis.Api.Features.DataImport;

namespace SanayiOtoServis.Tests;

public sealed class SpreadsheetReaderTests
{
    [Fact]
    public async Task Csv_HandlesSemicolonQuotesAndTurkishCharacters()
    {
        var csv = "Ad;Soyad;Telefon;Not\r\nAyşe;Yılmaz;0532 000 00 00;\"Ön cam, silecek\"\r\n";
        await using var stream = new MemoryStream(Encoding.UTF8.GetBytes(csv));
        var sheet = await SpreadsheetReader.ReadAsync(stream, "musteriler.csv", CancellationToken.None);

        Assert.Equal(["Ad", "Soyad", "Telefon", "Not"], sheet.Headers);
        Assert.Equal("Ayşe", sheet.Rows[0][0]);
        Assert.Equal("Ön cam, silecek", sheet.Rows[0][3]);
    }

    [Fact]
    public async Task Tsv_IsDetected()
    {
        var text = "Plaka\tMarka\n34 ABC 123\tVolkswagen\n";
        await using var stream = new MemoryStream(Encoding.UTF8.GetBytes(text));
        var sheet = await SpreadsheetReader.ReadAsync(stream, "araclar.tsv", CancellationToken.None);

        Assert.Equal(["Plaka", "Marka"], sheet.Headers);
        Assert.Equal("34 ABC 123", sheet.Rows[0][0]);
    }

    [Fact]
    public async Task Xlsx_ReadsSharedStringsAndNumbers()
    {
        await using var stream = BuildWorkbook();
        var sheet = await SpreadsheetReader.ReadAsync(stream, "musteriler.xlsx", CancellationToken.None);

        Assert.Equal(["Ad", "Soyad", "Model yılı"], sheet.Headers);
        Assert.Equal("Ayşe", sheet.Rows[0][0]);
        Assert.Equal("Yılmaz", sheet.Rows[0][1]);
        Assert.Equal("2020", sheet.Rows[0][2]);
    }

    [Fact]
    public async Task OldExcelFormat_IsRejectedWithClearMessage()
    {
        await using var stream = new MemoryStream([0xD0, 0xCF, 0x11, 0xE0]);
        var error = await Assert.ThrowsAsync<ImportException>(() =>
            SpreadsheetReader.ReadAsync(stream, "eski.xls", CancellationToken.None));
        Assert.Contains(".xlsx", error.Message);
    }

    [Fact]
    public async Task TooManyRows_IsRejected()
    {
        var builder = new StringBuilder("Ad;Soyad\n");
        for (var index = 0; index <= SpreadsheetReader.MaxRows; index++) builder.AppendLine($"Ad{index};Soyad{index}");
        await using var stream = new MemoryStream(Encoding.UTF8.GetBytes(builder.ToString()));
        var error = await Assert.ThrowsAsync<ImportException>(() =>
            SpreadsheetReader.ReadAsync(stream, "buyuk.csv", CancellationToken.None));
        Assert.Contains(SpreadsheetReader.MaxRows.ToString(), error.Message);
    }

    private static MemoryStream BuildWorkbook()
    {
        var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            Write(archive, "xl/workbook.xml",
                """<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Müşteriler" sheetId="1" r:id="rId1"/></sheets></workbook>""");
            Write(archive, "xl/_rels/workbook.xml.rels",
                """<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>""");
            Write(archive, "xl/sharedStrings.xml",
                """<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Ad</t></si><si><t>Soyad</t></si><si><t>Model yılı</t></si><si><t>Ayşe</t></si><si><t>Yılmaz</t></si></sst>""");
            Write(archive, "xl/worksheets/sheet1.xml",
                """<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2"><v>2020</v></c></row></sheetData></worksheet>""");
        }
        stream.Position = 0;
        return stream;
    }

    private static void Write(ZipArchive archive, string path, string content)
    {
        var entry = archive.CreateEntry(path);
        using var writer = new StreamWriter(entry.Open(), new UTF8Encoding(false));
        writer.Write(content);
    }
}

public sealed class ImportSchemaTests
{
    [Fact]
    public void AutoMap_UnderstandsTurkishHeaders()
    {
        var mapping = ImportSchema.AutoMap(ImportKinds.Customers, ["Müşteri Adı", "Soyadı", "Cep Telefonu", "E-Posta", "Araç Plakası"]);

        Assert.Equal("firstName", mapping["Müşteri Adı"]);
        Assert.Equal("lastName", mapping["Soyadı"]);
        Assert.Equal("phone", mapping["Cep Telefonu"]);
        Assert.Equal("email", mapping["E-Posta"]);
        Assert.Equal("plate", mapping["Araç Plakası"]);
    }

    [Fact]
    public void FullName_IsSplitWhenSeparateColumnsAreEmpty()
    {
        var result = ImportSchema.Validate(ImportKinds.Customers, new Dictionary<string, string?>
        {
            ["fullName"] = "Ayşe Nur Yılmaz"
        });

        Assert.Empty(result.Errors);
        Assert.Equal("Ayşe Nur", result.Values["firstName"]);
        Assert.Equal("Yılmaz", result.Values["lastName"]);
        Assert.False(result.Values.ContainsKey("fullName"));
    }

    [Theory]
    [InlineData("1.250", 1250)]
    [InlineData("1.250,50", 1250.50)]
    [InlineData("1,250.50", 1250.50)]
    [InlineData("12,5", 12.5)]
    [InlineData("1250.5", 1250.5)]
    public void DecimalParser_HandlesTurkishAndInvariantFormats(string raw, decimal expected)
    {
        Assert.True(ImportSchema.TryParseDecimal(raw, out var value));
        Assert.Equal(expected, value);
    }

    [Fact]
    public void Customer_WithoutNameOrCompany_IsRejected()
    {
        var result = ImportSchema.Validate(ImportKinds.Customers, new Dictionary<string, string?> { ["phone"] = "05320000000" });
        Assert.Contains("Ad veya firma adı gerekli.", result.Errors);
    }

    [Fact]
    public void Inventory_RequiresSkuAndName()
    {
        var result = ImportSchema.Validate(ImportKinds.Inventory, new Dictionary<string, string?> { ["quantityOnHand"] = "4" });
        Assert.Contains("Stok kodu gerekli.", result.Errors);
        Assert.Contains("Parça adı gerekli.", result.Errors);
    }
}

public sealed class ImportServiceTests
{
    private static AppDbContext CreateContext(string databaseName, Guid? tenantId, Guid? userId = null)
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(databaseName)
            .Options;
        return new AppDbContext(options, new TenantScope { TenantId = tenantId, UserId = userId, BranchId = tenantId });
    }

    [Fact]
    public async Task CustomerImport_CreatesCustomerVehicleAndIsIdempotent()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenant = Guid.NewGuid();
        var userId = Guid.NewGuid();
        await using var db = CreateContext(databaseName, tenant, userId);

        var stream = new MemoryStream(Encoding.UTF8.GetBytes("Ad;Soyad;Telefon;Plaka;Marka;Model;Model yılı\nAyşe;Yılmaz;0532 000 00 00;34 ABC 123;Volkswagen;Golf;2020\n"));
        var preview = await ImportService.PreviewAsync(db, ImportKinds.Customers, "musteriler.csv", stream, null, CancellationToken.None);
        Assert.Equal(1, preview.ReadyRows);

        var commit = await ImportService.CommitAsync(db, ImportKinds.Customers, "musteriler.csv", "batch-1",
            [new ImportCommitRow(2, preview.Rows[0].Values)], tenant, userId, CancellationToken.None);
        Assert.Equal(2, commit.CreatedCount);
        Assert.Equal(1, commit.LinkedCount);
        Assert.Single(db.Customers);
        Assert.Single(db.CustomerVehicles);
        Assert.Single(db.Vehicles);
        Assert.Single(db.DataImportBatches);

        var retry = await ImportService.CommitAsync(db, ImportKinds.Customers, "musteriler.csv", "batch-1",
            [new ImportCommitRow(2, preview.Rows[0].Values)], tenant, userId, CancellationToken.None);
        Assert.True(retry.Duplicate);
        Assert.Single(db.Customers);
    }

    [Fact]
    public async Task CustomerImport_ReusesExistingCustomerAndLinksAnotherVehicle()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenant = Guid.NewGuid();
        await using (var seed = CreateContext(databaseName, tenant))
        {
            seed.Customers.Add(new Customer { FirstName = "Ayşe", LastName = "Yılmaz", Phone = "0532 000 00 00" });
            await seed.SaveChangesAsync();
        }

        await using var db = CreateContext(databaseName, tenant);
        var preview = await ImportService.PreviewAsync(db, ImportKinds.Customers, "musteriler.csv",
            new MemoryStream(Encoding.UTF8.GetBytes("Ad;Soyad;Telefon;Plaka\nAyşe;Yılmaz;0532 000 00 00;34 ABC 123\n")), null, CancellationToken.None);
        Assert.Contains(preview.Rows[0].Warnings, x => x.Contains("kayıtlı müşteri"));

        var commit = await ImportService.CommitAsync(db, ImportKinds.Customers, "musteriler.csv", "batch-2",
            [new ImportCommitRow(2, preview.Rows[0].Values)], tenant, null, CancellationToken.None);
        Assert.Equal(1, commit.CreatedCount);
        Assert.Equal(1, commit.LinkedCount);
        Assert.Single(db.Customers);
    }

    [Fact]
    public async Task InventoryImport_CreatesStockAndSkipsDuplicateSku()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenant = Guid.NewGuid();
        await using var db = CreateContext(databaseName, tenant);

        var csv = "Stok kodu;Parça adı;Stok;Alış fiyatı;Satış fiyatı\nFRN-1;Fren balatası;5;850,00;1.250,00\nFRN-1;Tekrar;1;1;2\n";
        var preview = await ImportService.PreviewAsync(db, ImportKinds.Inventory, "stok.csv",
            new MemoryStream(Encoding.UTF8.GetBytes(csv)), null, CancellationToken.None);
        Assert.Equal(1, preview.ReadyRows);
        Assert.Equal(1, preview.SkippedRows);

        var commit = await ImportService.CommitAsync(db, ImportKinds.Inventory, "stok.csv", "batch-3",
            [new ImportCommitRow(2, preview.Rows[0].Values)], tenant, null, CancellationToken.None);
        Assert.Equal(1, commit.CreatedCount);
        var part = Assert.Single(db.InventoryParts);
        Assert.Equal(5, part.QuantityOnHand);
        Assert.Equal(850, part.CostPrice);
        Assert.Equal(1250, part.SalePrice);
        Assert.Single(db.StockMovements);
    }

    [Fact]
    public async Task VehicleImport_RequiresExistingCustomer()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenant = Guid.NewGuid();
        await using var db = CreateContext(databaseName, tenant);

        var preview = await ImportService.PreviewAsync(db, ImportKinds.Vehicles, "araclar.csv",
            new MemoryStream(Encoding.UTF8.GetBytes("Plaka;Müşteri adı;Marka;Model\n34 ABC 123;Olmayan Müşteri;Fiat;Egea\n")), null, CancellationToken.None);
        Assert.Equal(1, preview.ErrorRows);
        Assert.Contains(preview.Rows[0].Errors, x => x.Contains("Müşteri bulunamadı"));
    }

    [Fact]
    public async Task Imports_AreIsolatedBetweenTenants()
    {
        var databaseName = Guid.NewGuid().ToString("N");
        var tenantA = Guid.NewGuid();
        var tenantB = Guid.NewGuid();

        await using (var dbA = CreateContext(databaseName, tenantA))
        {
            var preview = await ImportService.PreviewAsync(dbA, ImportKinds.Customers, "a.csv",
                new MemoryStream(Encoding.UTF8.GetBytes("Ad;Soyad\nAli;A\n")), null, CancellationToken.None);
            await ImportService.CommitAsync(dbA, ImportKinds.Customers, "a.csv", "a-1",
                [new ImportCommitRow(2, preview.Rows[0].Values)], tenantA, null, CancellationToken.None);
        }

        await using var dbB = CreateContext(databaseName, tenantB);
        Assert.Empty(await dbB.Customers.ToListAsync());
        var previewB = await ImportService.PreviewAsync(dbB, ImportKinds.Customers, "b.csv",
            new MemoryStream(Encoding.UTF8.GetBytes("Ad;Soyad\nBora;B\n")), null, CancellationToken.None);
        await ImportService.CommitAsync(dbB, ImportKinds.Customers, "b.csv", "b-1",
            [new ImportCommitRow(2, previewB.Rows[0].Values)], tenantB, null, CancellationToken.None);

        Assert.Single(await dbB.Customers.ToListAsync());
        Assert.Equal("Bora", (await dbB.Customers.SingleAsync()).FirstName);
        Assert.Single(await dbB.DataImportBatches.ToListAsync());
    }
}
