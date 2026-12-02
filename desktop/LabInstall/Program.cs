using System.Text.Json;
using LabInstall.Services;

namespace LabInstall;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Any(a => string.Equals(a, "--verify-manifest", StringComparison.OrdinalIgnoreCase)))
        {
            try
            {
                var manifest = ManifestService.LoadEmbeddedManifest();
                var valid = manifest.Packages.Count > 0 && manifest.Packages.All(p => p.IsValid());
                var payload = JsonSerializer.Serialize(new
                {
                    verified = valid,
                    isSignedBuild = manifest.IsSignedBuild,
                    packages = manifest.Packages.Select(p => new { p.Id, p.Name, p.WinGetId, p.Silent })
                });
                Console.WriteLine(payload);
                return valid ? 0 : 1;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }

        ApplicationConfiguration.Initialize();

        try
        {
            var manifest = ManifestService.LoadEmbeddedManifest();
            Application.Run(new MainForm(manifest));
            return 0;
        }
        catch (Exception ex)
        {
            MessageBox.Show(
                $"LabInstall failed to initialize embedded software metadata:\n\n{ex.Message}",
                "LabInstall Startup Error",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
            return 1;
        }
    }
}
