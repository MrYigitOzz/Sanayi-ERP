namespace SanayiOtoServis.Api.Features;

public interface IDocumentStorage
{
    string RootPath { get; }
    Task<(string Key, long Size)> SaveAsync(Stream source, string contentType, CancellationToken cancellationToken);
    string GetPath(string key);
    void Delete(string key);
}

public sealed class LocalPrivateDocumentStorage(IConfiguration configuration) : IDocumentStorage
{
    private const long MaxBytes = 10 * 1024 * 1024;
    private readonly string _root = Path.GetFullPath(configuration["DOCUMENT_STORAGE_PATH"] ?? Path.Combine(AppContext.BaseDirectory, "private-documents"));

    public string RootPath => _root;

    public async Task<(string Key, long Size)> SaveAsync(Stream source, string contentType, CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(_root);
        var key = Guid.NewGuid().ToString("N");
        var path = GetPath(key);
        long size = 0;
        var buffer = new byte[81920];
        try
        {
            // The writer must be closed before the signature check re-opens the file.
            // Keeping FileShare.None open while reading the same path causes a file-lock error on Windows.
            await using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, buffer.Length, FileOptions.Asynchronous | FileOptions.SequentialScan))
            {
                while (true)
                {
                    var read = await source.ReadAsync(buffer, cancellationToken);
                    if (read == 0) break;
                    size += read;
                    if (size > MaxBytes) throw new InvalidDataException("Dosya boyutu 10 MB sınırını aşıyor.");
                    await output.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
                }
                if (size == 0) throw new InvalidDataException("Boş dosya yüklenemez.");
                await output.FlushAsync(cancellationToken);
            }
            if (!await HasExpectedSignature(path, contentType, cancellationToken)) throw new InvalidDataException("Dosya içeriği belirtilen PDF/görsel biçimiyle eşleşmiyor.");
            return (key, size);
        }
        catch
        {
            if (File.Exists(path)) File.Delete(path);
            throw;
        }
    }

    public string GetPath(string key)
    {
        if (key.Length != 32 || !key.All(Uri.IsHexDigit)) throw new InvalidOperationException("Invalid private document key.");
        var path = Path.GetFullPath(Path.Combine(_root, key));
        if (!path.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Invalid private document path.");
        return path;
    }

    public void Delete(string key)
    {
        var path = GetPath(key);
        if (File.Exists(path)) File.Delete(path);
    }

    private static async Task<bool> HasExpectedSignature(string path, string contentType, CancellationToken ct)
    {
        await using var stream = File.OpenRead(path);
        var header = new byte[Math.Min(12, (int)stream.Length)];
        var read = await stream.ReadAsync(header, ct);
        return contentType switch
        {
            "application/pdf" => read >= 5 && System.Text.Encoding.ASCII.GetString(header, 0, 5) == "%PDF-",
            "image/jpeg" => read >= 3 && header[0] == 0xff && header[1] == 0xd8 && header[2] == 0xff,
            "image/png" => read >= 8 && header.Take(8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }),
            "image/webp" => read >= 12 && System.Text.Encoding.ASCII.GetString(header, 0, 4) == "RIFF" && System.Text.Encoding.ASCII.GetString(header, 8, 4) == "WEBP",
            _ => false
        };
    }
}
