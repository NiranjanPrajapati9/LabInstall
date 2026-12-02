using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Security.Principal;
using System.Text;

namespace LabInstall.Services;

public sealed class SystemEnvironmentChecker : IEnvironmentChecker
{
    public bool IsSupportedWindowsVersion()
    {
        return Environment.OSVersion.Platform == PlatformID.Win32NT
            && Environment.OSVersion.Version.Major >= 10;
    }

    public string GetOsDescription()
    {
        return $"{Environment.OSVersion.VersionString} ({(Environment.Is64BitOperatingSystem ? "x64" : "x86")})";
    }

    public bool IsAdministrator()
    {
        try
        {
            using var identity = WindowsIdentity.GetCurrent();
            var principal = new WindowsPrincipal(identity);
            return principal.IsInRole(WindowsBuiltInRole.Administrator);
        }
        catch
        {
            return false;
        }
    }

    public bool IsNetworkAvailable()
    {
        try
        {
            return NetworkInterface.GetIsNetworkAvailable();
        }
        catch
        {
            return true;
        }
    }
}

public sealed class WinGetProcessRunner : IWinGetRunner
{
    public async Task<bool> IsWinGetAvailableAsync()
    {
        var result = await RunAsync(["--version"], null, allowProcessCancellation: true, CancellationToken.None);
        return !result.ProcessStartFailed && result.ExitCode == 0;
    }

    public async Task<WinGetCommandResult> RunAsync(
        IReadOnlyList<string> arguments,
        Action<string>? onOutputLine,
        bool allowProcessCancellation,
        CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "winget.exe",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        foreach (var arg in arguments)
        {
            startInfo.ArgumentList.Add(arg);
        }

        using var process = new Process { StartInfo = startInfo, EnableRaisingEvents = true };
        var stdout = new StringBuilder();
        var stderr = new StringBuilder();
        var tcs = new TaskCompletionSource<int>(TaskCreationOptions.RunContinuationsAsynchronously);

        process.OutputDataReceived += (_, e) =>
        {
            if (e.Data is null) return;
            stdout.AppendLine(e.Data);
            onOutputLine?.Invoke(e.Data);
        };

        process.ErrorDataReceived += (_, e) =>
        {
            if (e.Data is null) return;
            stderr.AppendLine(e.Data);
            onOutputLine?.Invoke(e.Data);
        };

        process.Exited += (_, _) =>
        {
            tcs.TrySetResult(process.ExitCode);
        };

        try
        {
            if (!process.Start())
            {
                return new WinGetCommandResult
                {
                    ExitCode = -1,
                    ProcessStartFailed = true,
                    StartErrorMessage = "Failed to start winget.exe process."
                };
            }
        }
        catch (Exception ex)
        {
            return new WinGetCommandResult
            {
                ExitCode = -1,
                ProcessStartFailed = true,
                StartErrorMessage = ex.Message
            };
        }

        process.BeginOutputReadLine();
        process.BeginErrorReadLine();

        CancellationTokenRegistration? registration = null;
        if (allowProcessCancellation && cancellationToken.CanBeCanceled)
        {
            registration = cancellationToken.Register(() =>
            {
                try
                {
                    if (!process.HasExited)
                    {
                        process.Kill(entireProcessTree: true);
                    }
                }
                catch
                {
                    // Ignore race if process already exited
                }
            });
        }

        try
        {
            var exitCode = await tcs.Task.ConfigureAwait(false);
            // Ensure async stream readers flush remaining buffered lines
            process.WaitForExit();
            return new WinGetCommandResult
            {
                ExitCode = exitCode,
                StandardOutput = stdout.ToString(),
                StandardError = stderr.ToString()
            };
        }
        finally
        {
            registration?.Dispose();
        }
    }
}
