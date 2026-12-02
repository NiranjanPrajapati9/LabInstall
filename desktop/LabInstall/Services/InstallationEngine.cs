using LabInstall.Models;

namespace LabInstall.Services;

public sealed class InstallationEngine
{
    private readonly IWinGetRunner _winGet;
    private readonly IEnvironmentChecker _env;
    private readonly LogService _log;

    public InstallationEngine(IWinGetRunner winGet, IEnvironmentChecker env, LogService log)
    {
        _winGet = winGet;
        _env = env;
        _log = log;
    }

    public static string DescribeWinGetExitCode(int exitCode)
    {
        var hex = $"0x{unchecked((uint)exitCode):X8}";
        return exitCode switch
        {
            0 => $"Success ({hex})",
            3010 => $"Installation succeeded; system restart required ({hex})",
            1602 => $"Installation cancelled by user ({hex})",
            1603 => $"Fatal error during Windows Installer setup ({hex})",
            1618 => $"Another installation is already in progress ({hex})",
            5 or -2147024891 => $"Insufficient permissions / access denied ({hex})",
            -1978335212 => $"Package or installed entry not found ({hex})",
            -1978335191 or -2147012889 => $"Internet connection or source download failure ({hex})",
            -1978335189 => $"Package is already installed with no applicable update ({hex})",
            -1978335174 => $"Installer SHA-256 hash verification failed ({hex})",
            -1978334974 => $"Target application is currently running / files in use ({hex})",
            -1978334971 or -1978334967 or -1978334963 => $"System restart required to complete installation ({hex})",
            -1978334966 => $"Installer cancelled by user ({hex})",
            -1978334965 => $"No applicable installer found for this Windows architecture ({hex})",
            _ => $"WinGet exited with code {exitCode} ({hex})"
        };
    }

    public async Task<InstallationSummary> RunAsync(
        IReadOnlyList<PackageDefinition> packages,
        IProgress<EngineProgressUpdate>? progress,
        CancellationToken cancellationToken)
    {
        var startTime = DateTime.Now;
        var results = new List<PackageInstallResult>();
        var total = packages.Count;

        _log.WriteLine("LabInstall Desktop Installation Session Started");
        _log.WriteLine($"OS: {_env.GetOsDescription()} | Elevated: {_env.IsAdministrator()} | Packages: {total}");

        if (total == 0)
        {
            const string emptyError = "No software packages were selected.";
            _log.WriteLine($"ERROR: {emptyError}");
            return BuildFatalSummary(startTime, emptyError, results);
        }

        if (!_env.IsSupportedWindowsVersion())
        {
            const string osError = "Unsupported Windows version. LabInstall requires Windows 10 or Windows 11.";
            _log.WriteLine($"ERROR: {osError}");
            return BuildFatalSummary(startTime, osError, results);
        }

        if (!_env.IsNetworkAvailable())
        {
            const string netError = "No active internet connection detected. Online access is required to download packages via WinGet.";
            _log.WriteLine($"ERROR: {netError}");
            return BuildFatalSummary(startTime, netError, results);
        }

        if (!await _winGet.IsWinGetAvailableAsync().ConfigureAwait(false))
        {
            const string wingetError = "Microsoft WinGet (winget.exe) was not found. Install or update 'App Installer' from Microsoft Store.";
            _log.WriteLine($"ERROR: {wingetError}");
            return BuildFatalSummary(startTime, wingetError, results);
        }

        var processed = 0;

        foreach (var pkg in packages)
        {
            if (cancellationToken.IsCancellationRequested)
            {
                var cancelledResult = new PackageInstallResult
                {
                    Package = pkg,
                    Status = InstallationStatus.Cancelled,
                    Details = "Cancelled before starting installation."
                };
                results.Add(cancelledResult);
                processed++;
                Report(progress, pkg, InstallationStatus.Cancelled, cancelledResult.Details, processed, total, "Cancelled by user.");
                _log.WriteLine($"App: {pkg.Name} | WinGetId: {pkg.WinGetId} | Status: Cancelled");
                continue;
            }

            if (!pkg.IsValid())
            {
                var invalidResult = new PackageInstallResult
                {
                    Package = pkg,
                    Status = InstallationStatus.Failed,
                    Details = "Unknown or invalid software package metadata."
                };
                results.Add(invalidResult);
                processed++;
                Report(progress, pkg, InstallationStatus.Failed, invalidResult.Details, processed, total);
                _log.WriteLine($"App: {pkg.Name} | Status: Failed | Details: {invalidResult.Details}");
                continue;
            }

            // Step 1: Check whether already installed (safe to cancel during read-only check)
            Report(progress, pkg, InstallationStatus.Checking, "Checking existing installation...", processed, total, $"Checking {pkg.Name}...");
            var checkArgs = new[] { "list", "--id", pkg.WinGetId, "--exact", "--accept-source-agreements" };
            var checkResult = await _winGet.RunAsync(checkArgs, null, allowProcessCancellation: true, cancellationToken).ConfigureAwait(false);

            if (cancellationToken.IsCancellationRequested)
            {
                var cancelledResult = new PackageInstallResult
                {
                    Package = pkg,
                    Status = InstallationStatus.Cancelled,
                    Details = "Cancelled by user during check."
                };
                results.Add(cancelledResult);
                processed++;
                Report(progress, pkg, InstallationStatus.Cancelled, cancelledResult.Details, processed, total);
                _log.WriteLine($"App: {pkg.Name} | WinGetId: {pkg.WinGetId} | Status: Cancelled");
                continue;
            }

            PackageInstallResult outcome;

            if (!checkResult.ProcessStartFailed
                && checkResult.ExitCode == 0
                && !checkResult.StandardOutput.Contains("No installed package found", StringComparison.OrdinalIgnoreCase))
            {
                outcome = new PackageInstallResult
                {
                    Package = pkg,
                    Status = InstallationStatus.AlreadyInstalledSkipped,
                    ExitCode = 0,
                    Details = "Already installed on this computer."
                };
            }
            else if (checkResult.ProcessStartFailed || checkResult.ExitCode != -1978335212)
            {
                var detail = checkResult.ProcessStartFailed
                    ? (checkResult.StartErrorMessage ?? "Failed to execute winget list.")
                    : DescribeWinGetExitCode(checkResult.ExitCode);
                outcome = new PackageInstallResult
                {
                    Package = pkg,
                    Status = InstallationStatus.UnableToVerify,
                    ExitCode = checkResult.ExitCode,
                    Details = detail
                };
            }
            else
            {
                // Step 2: Install missing package sequentially without forcibly killing mid-install
                Report(progress, pkg, InstallationStatus.Installing, "Starting installation...", processed, total, $"Installing {pkg.Name}...");

                var installArgs = new List<string>
                {
                    "install",
                    "--id", pkg.WinGetId,
                    "--exact",
                    "--source", "winget",
                    "--accept-source-agreements",
                    "--accept-package-agreements"
                };
                if (pkg.Silent)
                {
                    installArgs.Add("--silent");
                }

                var sawDownload = false;
                var installResult = await _winGet.RunAsync(
                    installArgs,
                    line =>
                    {
                        if (!sawDownload && line.Contains("Downloading", StringComparison.OrdinalIgnoreCase))
                        {
                            sawDownload = true;
                            Report(progress, pkg, InstallationStatus.Downloading, "Downloading package...", processed, total, $"Downloading {pkg.Name}...");
                        }
                        else if (sawDownload && line.Contains("Starting package install", StringComparison.OrdinalIgnoreCase))
                        {
                            Report(progress, pkg, InstallationStatus.Installing, "Installing package...", processed, total, $"Installing {pkg.Name}...");
                        }
                    },
                    allowProcessCancellation: false,
                    CancellationToken.None).ConfigureAwait(false);

                if (installResult.ProcessStartFailed)
                {
                    outcome = new PackageInstallResult
                    {
                        Package = pkg,
                        Status = InstallationStatus.Failed,
                        ExitCode = installResult.ExitCode,
                        Details = installResult.StartErrorMessage ?? "Unable to launch WinGet."
                    };
                }
                else if (installResult.ExitCode == 0)
                {
                    // Post-installation verification
                    var verifyResult = await _winGet.RunAsync(checkArgs, null, allowProcessCancellation: false, CancellationToken.None).ConfigureAwait(false);
                    if (!verifyResult.ProcessStartFailed
                        && verifyResult.ExitCode == 0
                        && !verifyResult.StandardOutput.Contains("No installed package found", StringComparison.OrdinalIgnoreCase))
                    {
                        outcome = new PackageInstallResult
                        {
                            Package = pkg,
                            Status = InstallationStatus.InstalledSuccessfully,
                            ExitCode = 0,
                            Details = string.IsNullOrWhiteSpace(pkg.ConfigNote)
                                ? "Verified installed via WinGet."
                                : $"Installed. Note: {pkg.ConfigNote}"
                        };
                    }
                    else
                    {
                        outcome = new PackageInstallResult
                        {
                            Package = pkg,
                            Status = InstallationStatus.UnableToVerify,
                            ExitCode = 0,
                            Details = "WinGet exited with 0, but post-install check could not confirm the package."
                        };
                    }
                }
                else if (installResult.ExitCode is 3010 or -1978334971 or -1978334967 or -1978334963)
                {
                    outcome = new PackageInstallResult
                    {
                        Package = pkg,
                        Status = InstallationStatus.RestartRequired,
                        ExitCode = installResult.ExitCode,
                        Details = DescribeWinGetExitCode(installResult.ExitCode)
                    };
                }
                else if (installResult.ExitCode == -1978335189)
                {
                    outcome = new PackageInstallResult
                    {
                        Package = pkg,
                        Status = InstallationStatus.AlreadyInstalledSkipped,
                        ExitCode = installResult.ExitCode,
                        Details = "Already installed with no applicable update."
                    };
                }
                else if (installResult.ExitCode is 1602 or -1978334966)
                {
                    outcome = new PackageInstallResult
                    {
                        Package = pkg,
                        Status = InstallationStatus.Cancelled,
                        ExitCode = installResult.ExitCode,
                        Details = DescribeWinGetExitCode(installResult.ExitCode)
                    };
                }
                else
                {
                    outcome = new PackageInstallResult
                    {
                        Package = pkg,
                        Status = InstallationStatus.Failed,
                        ExitCode = installResult.ExitCode,
                        Details = DescribeWinGetExitCode(installResult.ExitCode)
                    };
                }
            }

            results.Add(outcome);
            processed++;
            Report(progress, pkg, outcome.Status, outcome.Details, processed, total);
            _log.WriteLine($"App: {pkg.Name} | WinGetId: {pkg.WinGetId} | Status: {outcome.Status.ToDisplayText()} | ExitCode: {outcome.ExitCode?.ToString() ?? "N/A"} | Details: {outcome.Details}");
        }

        var endTime = DateTime.Now;
        var summary = new InstallationSummary
        {
            StartTime = startTime,
            EndTime = endTime,
            LogFilePath = _log.LogFilePath,
            Cancelled = cancellationToken.IsCancellationRequested,
            Results = results
        };

        _log.WriteLine(
            $"Summary -> Installed: {summary.InstalledCount} | Skipped: {summary.SkippedCount} | RestartRequired: {summary.RestartRequiredCount} | UnableToVerify: {summary.UnableToVerifyCount} | Failed: {summary.FailedCount} | Cancelled: {summary.CancelledCount}");
        _log.WriteLine("LabInstall Session Finished");

        return summary;
    }

    private InstallationSummary BuildFatalSummary(DateTime startTime, string error, List<PackageInstallResult> results)
    {
        return new InstallationSummary
        {
            StartTime = startTime,
            EndTime = DateTime.Now,
            LogFilePath = _log.LogFilePath,
            FatalError = error,
            Results = results
        };
    }

    private static void Report(
        IProgress<EngineProgressUpdate>? progress,
        PackageDefinition pkg,
        InstallationStatus status,
        string details,
        int processed,
        int total,
        string? statusMessage = null)
    {
        progress?.Report(new EngineProgressUpdate
        {
            PackageId = pkg.Id,
            Status = status,
            Details = details,
            ProcessedCount = processed,
            TotalCount = total,
            StatusMessage = statusMessage
        });
    }
}
