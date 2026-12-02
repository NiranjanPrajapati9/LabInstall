using System.Text.RegularExpressions;

namespace LabInstall.Models;

public sealed partial class PackageDefinition
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string WinGetId { get; set; } = string.Empty;
    public string Publisher { get; set; } = string.Empty;
    public bool Silent { get; set; }
    public string ConfigNote { get; set; } = string.Empty;

    [GeneratedRegex("^[a-z0-9-]+$")]
    private static partial Regex InternalIdRegex();

    [GeneratedRegex("^[A-Za-z0-9._+-]+$")]
    private static partial Regex WinGetIdRegex();

    public bool IsValid()
    {
        return !string.IsNullOrWhiteSpace(Id)
            && !string.IsNullOrWhiteSpace(Name)
            && !string.IsNullOrWhiteSpace(WinGetId)
            && InternalIdRegex().IsMatch(Id)
            && WinGetIdRegex().IsMatch(WinGetId);
    }
}

public sealed class EmbeddedManifest
{
    public string SchemaVersion { get; set; } = string.Empty;
    public string GeneratedAtUtc { get; set; } = string.Empty;
    public bool IsSignedBuild { get; set; }
    public List<PackageDefinition> Packages { get; set; } = new();
}
