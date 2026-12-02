namespace LabInstall.Models;

public enum InstallationStatus
{
    Waiting,
    Checking,
    Downloading,
    Installing,
    InstalledSuccessfully,
    AlreadyInstalledSkipped,
    Failed,
    RestartRequired,
    UnableToVerify,
    Cancelled
}

public static class InstallationStatusExtensions
{
    public static string ToDisplayText(this InstallationStatus status) => status switch
    {
        InstallationStatus.Waiting => "Waiting",
        InstallationStatus.Checking => "Checking",
        InstallationStatus.Downloading => "Downloading",
        InstallationStatus.Installing => "Installing",
        InstallationStatus.InstalledSuccessfully => "Installed successfully",
        InstallationStatus.AlreadyInstalledSkipped => "Already installed — skipped",
        InstallationStatus.Failed => "Failed",
        InstallationStatus.RestartRequired => "Restart required",
        InstallationStatus.UnableToVerify => "Unable to verify",
        InstallationStatus.Cancelled => "Cancelled",
        _ => "Unknown"
    };
}
