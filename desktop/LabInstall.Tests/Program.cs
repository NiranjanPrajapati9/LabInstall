using LabInstall.Models;
using LabInstall.Services;

namespace LabInstall.Tests;

internal sealed class MockEnvironmentChecker : IEnvironmentChecker
{
    public bool SupportedWindows { get; set; } = true;
    public bool Admin { get; set; } = false;
    public bool NetworkAvailable { get; set; } = true;

    public bool IsSupportedWindowsVersion() => SupportedWindows;
    public string GetOsDescription() => "Microsoft Windows NT 10.0.22631.0 (x64)";
    public bool IsAdministrator() => Admin;
    public bool IsNetworkAvailable() => NetworkAvailable;
}

internal sealed class MockWinGetRunner : IWinGetRunner
{
    public bool Available { get; set; } = true;
    public Func<IReadOnlyList<string>, Action<string>?, CancellationToken, Task<WinGetCommandResult>>? Handler { get; set; }
    public List<string[]> Invocations { get; } = new();

    public Task<bool> IsWinGetAvailableAsync() => Task.FromResult(Available);

    public async Task<WinGetCommandResult> RunAsync(
        IReadOnlyList<string> arguments,
        Action<string>? onOutputLine,
        bool allowProcessCancellation,
        CancellationToken cancellationToken)
    {
        Invocations.Add(arguments.ToArray());
        if (Handler is not null)
        {
            return await Handler(arguments, onOutputLine, cancellationToken);
        }
        return new WinGetCommandResult { ExitCode = 0 };
    }
}

internal static class TestRunner
{
    private static void AssertTrue(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidOperationException($"Assertion failed: {message}");
        }
    }

    private static async Task RunAllAsync()
    {
        var tempRoot = Directory.CreateTempSubdirectory("labinstall-cs-tests-").FullName;
        try
        {
            // 1. Embedded manifest & package validation
            var manifest = ManifestService.LoadEmbeddedManifest();
            AssertTrue(manifest.Packages.Count == 1 && manifest.Packages[0].IsValid(), "Embedded manifest should load valid package.");
            var badPkg = new PackageDefinition { Id = "bad;id", Name = "Bad", WinGetId = "Evil.Pkg;whoami" };
            AssertTrue(!badPkg.IsValid(), "Tampered package IDs must be rejected.");

            // 2. Missing WinGet detection
            {
                var runner = new MockWinGetRunner { Available = false };
                var env = new MockEnvironmentChecker();
                var log = new LogService(Path.Combine(tempRoot, "log1"));
                var engine = new InstallationEngine(runner, env, log);
                var summary = await engine.RunAsync([manifest.Packages[0]], null, CancellationToken.None);
                AssertTrue(summary.FatalError is not null && summary.FatalError.Contains("WinGet"), "Should report missing WinGet.");
            }

            // 3. Unsupported Windows & Offline detection
            {
                var runner = new MockWinGetRunner();
                var env = new MockEnvironmentChecker { SupportedWindows = false };
                var log = new LogService(Path.Combine(tempRoot, "log2"));
                var summaryOs = await new InstallationEngine(runner, env, log).RunAsync([manifest.Packages[0]], null, CancellationToken.None);
                AssertTrue(summaryOs.FatalError is not null && summaryOs.FatalError.Contains("Windows 10"), "Should reject unsupported Windows.");

                env.SupportedWindows = true;
                env.NetworkAvailable = false;
                var summaryNet = await new InstallationEngine(runner, env, log).RunAsync([manifest.Packages[0]], null, CancellationToken.None);
                AssertTrue(summaryNet.FatalError is not null && summaryNet.FatalError.Contains("internet"), "Should report offline network.");
            }

            // 4. Multi-app: Already installed + Installing/Downloading + RestartRequired + Failure continuation + Log
            {
                var packages = new List<PackageDefinition>
                {
                    new() { Id = "git", Name = "Git", WinGetId = "Git.Git", Silent = true },
                    new() { Id = "7-zip", Name = "7-Zip", WinGetId = "7zip.7zip", Silent = true },
                    new() { Id = "docker-desktop", Name = "Docker Desktop", WinGetId = "Docker.DockerDesktop", Silent = false },
                    new() { Id = "python", Name = "Python", WinGetId = "Python.Python.3.13", Silent = true }
                };

                var installedState = new HashSet<string> { "Git.Git" };
                var observedStatuses = new List<InstallationStatus>();
                var progress = new SyncProgress(u => observedStatuses.Add(u.Status));

                var runner = new MockWinGetRunner
                {
                    Handler = (args, onLine, _ct) =>
                    {
                        var cmd = args[0];
                        var id = args[2];
                        if (cmd == "list")
                        {
                            return Task.FromResult(installedState.Contains(id)
                                ? new WinGetCommandResult { ExitCode = 0, StandardOutput = id }
                                : new WinGetCommandResult { ExitCode = -1978335212, StandardOutput = "No installed package found matching input criteria." });
                        }

                        if (cmd == "install")
                        {
                            if (id == "7zip.7zip")
                            {
                                onLine?.Invoke("Downloading https://example.invalid/7z.msi");
                                onLine?.Invoke("Starting package install...");
                                installedState.Add(id);
                                return Task.FromResult(new WinGetCommandResult { ExitCode = 0 });
                            }
                            if (id == "Docker.DockerDesktop")
                            {
                                return Task.FromResult(new WinGetCommandResult { ExitCode = 3010 });
                            }
                            if (id == "Python.Python.3.13")
                            {
                                return Task.FromResult(new WinGetCommandResult { ExitCode = 1603 });
                            }
                        }

                        return Task.FromResult(new WinGetCommandResult { ExitCode = -1 });
                    }
                };

                var log = new LogService(Path.Combine(tempRoot, "log3"));
                var engine = new InstallationEngine(runner, new MockEnvironmentChecker(), log);
                var summary = await engine.RunAsync(packages, progress, CancellationToken.None);

                AssertTrue(summary.SkippedCount == 1, "Git should be skipped.");
                AssertTrue(summary.InstalledCount == 1, "7-Zip should install successfully.");
                AssertTrue(summary.RestartRequiredCount == 1, "Docker should report RestartRequired.");
                AssertTrue(summary.FailedCount == 1, "Python should report Failed and not stop remaining apps.");
                AssertTrue(observedStatuses.Contains(InstallationStatus.Downloading), "Should report Downloading when WinGet prints Downloading.");
                AssertTrue(log.LogFilePath is not null && File.Exists(log.LogFilePath), "Log file should exist.");
                var logText = File.ReadAllText(log.LogFilePath!);
                AssertTrue(logText.Contains("7zip.7zip") && logText.Contains("3010") && logText.Contains("1603"), "Log should include package IDs and exit codes.");
            }

            // 5. Safe cancellation & UnableToVerify
            {
                var packages = new List<PackageDefinition>
                {
                    new() { Id = "7-zip", Name = "7-Zip", WinGetId = "7zip.7zip", Silent = true },
                    new() { Id = "git", Name = "Git", WinGetId = "Git.Git", Silent = true }
                };

                using var cts = new CancellationTokenSource();
                var progress = new SyncProgress(u =>
                {
                    if (u.PackageId == "7-zip" && u.Status == InstallationStatus.UnableToVerify)
                    {
                        cts.Cancel();
                    }
                });
                var runner = new MockWinGetRunner
                {
                    Handler = (args, _onLine, _ct) =>
                    {
                        if (args[0] == "list" && args[2] == "7zip.7zip")
                        {
                            // Simulate winget error during check -> UnableToVerify
                            return Task.FromResult(new WinGetCommandResult { ExitCode = -1978335191 });
                        }
                        return Task.FromResult(new WinGetCommandResult { ExitCode = 0 });
                    }
                };

                var log = new LogService(Path.Combine(tempRoot, "log4"));
                var summary = await new InstallationEngine(runner, new MockEnvironmentChecker(), log).RunAsync(packages, progress, cts.Token);
                AssertTrue(summary.UnableToVerifyCount == 1, "Check failure other than not-found should be UnableToVerify.");
                AssertTrue(summary.CancelledCount == 1, "Pending package after cancel should be Cancelled.");
                AssertTrue(runner.Invocations.Count == 1, "Cancelled package should not invoke WinGet.");
            }

            Console.WriteLine("All 5 C# InstallationEngine mock test suites passed.");
        }
        finally
        {
            Directory.Delete(tempRoot, recursive: true);
        }
    }

    private sealed class SyncProgress(Action<EngineProgressUpdate> callback) : IProgress<EngineProgressUpdate>
    {
        public void Report(EngineProgressUpdate value) => callback(value);
    }

    private static int Main()
    {
        RunAllAsync().GetAwaiter().GetResult();
        return 0;
    }
}
