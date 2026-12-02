namespace LabInstall.Models;

public sealed class PackageInstallResult
{
    public required PackageDefinition Package { get; init; }
    public required InstallationStatus Status { get; init; }
    public int? ExitCode { get; init; }
    public string Details { get; init; } = string.Empty;
    public bool RestartRequired => Status == InstallationStatus.RestartRequired;
}

public sealed class EngineProgressUpdate
{
    public required string PackageId { get; init; }
    public required InstallationStatus Status { get; init; }
    public string Details { get; init; } = string.Empty;
    public int ProcessedCount { get; init; }
    public int TotalCount { get; init; }
    public string? StatusMessage { get; init; }
}

public sealed class InstallationSummary
{
    public DateTime StartTime { get; init; }
    public DateTime EndTime { get; init; }
    public string? LogFilePath { get; init; }
    public bool Cancelled { get; init; }
    public string? FatalError { get; init; }
    public List<PackageInstallResult> Results { get; init; } = new();

    public int InstalledCount => Results.Count(r => r.Status == InstallationStatus.InstalledSuccessfully);
    public int SkippedCount => Results.Count(r => r.Status == InstallationStatus.AlreadyInstalledSkipped);
    public int RestartRequiredCount => Results.Count(r => r.Status == InstallationStatus.RestartRequired);
    public int UnableToVerifyCount => Results.Count(r => r.Status == InstallationStatus.UnableToVerify);
    public int FailedCount => Results.Count(r => r.Status == InstallationStatus.Failed);
    public int CancelledCount => Results.Count(r => r.Status == InstallationStatus.Cancelled);
}
