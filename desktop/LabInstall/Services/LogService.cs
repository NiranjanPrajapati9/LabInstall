using System.Reflection;
using System.Text;
using System.Text.Json;
using LabInstall.Models;

namespace LabInstall.Services;

public static class ManifestService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    public static EmbeddedManifest LoadEmbeddedManifest()
    {
        var assembly = Assembly.GetExecutingAssembly();
        var resourceName = assembly
            .GetManifestResourceNames()
            .FirstOrDefault(n => n.EndsWith("EmbeddedPackages.json", StringComparison.OrdinalIgnoreCase));

        if (resourceName is null)
        {
            throw new InvalidOperationException("Embedded package manifest resource was not found.");
        }

        using var stream = assembly.GetManifestResourceStream(resourceName)
            ?? throw new InvalidOperationException("Unable to open embedded package manifest stream.");

        var manifest = JsonSerializer.Deserialize<EmbeddedManifest>(stream, JsonOptions)
            ?? throw new InvalidOperationException("Embedded package manifest is invalid.");

        return manifest;
    }
}

public sealed class LogService
{
    private readonly object _sync = new();
    public string? LogFilePath { get; }

    public LogService(string? customDirectory = null)
    {
        try
        {
            var baseDir = customDirectory
                ?? Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "LabInstall",
                    "Logs");

            Directory.CreateDirectory(baseDir);
            var slug = DateTime.Now.ToString("yyyyMMdd_HHmmss");
            LogFilePath = Path.Combine(baseDir, $"LabInstall_{slug}.log");
            File.WriteAllText(LogFilePath, string.Empty, Encoding.UTF8);
        }
        catch
        {
            LogFilePath = null;
        }
    }

    public void WriteLine(string message)
    {
        if (LogFilePath is null) return;
        lock (_sync)
        {
            File.AppendAllText(
                LogFilePath,
                $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}{Environment.NewLine}",
                Encoding.UTF8);
        }
    }
}
