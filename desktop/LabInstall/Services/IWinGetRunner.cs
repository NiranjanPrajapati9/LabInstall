namespace LabInstall.Services;

public sealed class WinGetCommandResult
{
    public int ExitCode { get; init; }
    public string StandardOutput { get; init; } = string.Empty;
    public string StandardError { get; init; } = string.Empty;
    public bool ProcessStartFailed { get; init; }
    public string? StartErrorMessage { get; init; }
}

public interface IWinGetRunner
{
    Task<bool> IsWinGetAvailableAsync();
    Task<WinGetCommandResult> RunAsync(
        IReadOnlyList<string> arguments,
        Action<string>? onOutputLine,
        bool allowProcessCancellation,
        CancellationToken cancellationToken);
}

public interface IEnvironmentChecker
{
    bool IsSupportedWindowsVersion();
    string GetOsDescription();
    bool IsAdministrator();
    bool IsNetworkAvailable();
}
