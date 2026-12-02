using System.Diagnostics;
using System.Drawing.Drawing2D;
using LabInstall.Models;
using LabInstall.Services;

namespace LabInstall;

public sealed class MainForm : Form
{
    private readonly EmbeddedManifest _manifest;
    private readonly ListView _packageListView;
    private readonly ProgressBar _progressBar;
    private readonly Label _progressLabel;
    private readonly Label _summaryLabel;
    private readonly Label _buildNoticeLabel;
    private readonly Button _installButton;
    private readonly Button _cancelButton;
    private readonly Button _viewLogButton;
    private readonly Button _closeButton;
    private readonly Dictionary<string, ListViewItem> _rowMap = new();

    private readonly Label _infoLabel;
    private CancellationTokenSource? _cts;
    private string? _lastLogFilePath;
    private bool _isRunning;
    private bool _hasCompleted;

    public MainForm(EmbeddedManifest manifest)
    {
        _manifest = manifest;

        Text = "LabInstall — Windows Software Installer";
        Size = new Size(960, 580);
        MinimumSize = new Size(760, 480);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.White;
        ForeColor = Color.FromArgb(34, 34, 34);
        Font = SystemFonts.MessageBoxFont;
        Icon = CreateAppIcon();

        var rootLayout = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 1,
            RowCount = 5,
            Padding = new Padding(16)
        };
        rootLayout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        rootLayout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        rootLayout.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));
        rootLayout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        rootLayout.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        // Header panel
        var headerPanel = new Panel
        {
            Dock = DockStyle.Top,
            Height = 56,
            BackColor = Color.FromArgb(245, 245, 245),
            Padding = new Padding(12, 8, 12, 8)
        };
        headerPanel.Paint += (_, e) =>
        {
            using var pen = new Pen(Color.FromArgb(221, 221, 221));
            e.Graphics.DrawRectangle(pen, 0, 0, headerPanel.Width - 1, headerPanel.Height - 1);
        };

        var logoBox = new PictureBox
        {
            Size = new Size(36, 36),
            Location = new Point(12, 10),
            Image = CreateLogoBitmap(36),
            SizeMode = PictureBoxSizeMode.Zoom
        };

        var titleLabel = new Label
        {
            Text = "LabInstall",
            Font = new Font(Font.FontFamily, 13F, FontStyle.Bold),
            ForeColor = Color.FromArgb(34, 34, 34),
            Location = new Point(56, 7),
            AutoSize = true
        };

        var subtitleLabel = new Label
        {
            Text = "Online Windows Software Batch Installer (Microsoft WinGet)",
            Font = new Font(Font.FontFamily, 8.75F, FontStyle.Regular),
            ForeColor = Color.FromArgb(85, 85, 85),
            Location = new Point(56, 30),
            AutoSize = true
        };

        _buildNoticeLabel = new Label
        {
            Text = _manifest.IsSignedBuild ? "Digitally Signed Build" : "Unsigned Test Build",
            Font = new Font(Font.FontFamily, 8.5F, FontStyle.Bold),
            ForeColor = _manifest.IsSignedBuild ? Color.FromArgb(22, 101, 52) : Color.FromArgb(113, 63, 18),
            BackColor = _manifest.IsSignedBuild ? Color.FromArgb(240, 253, 244) : Color.FromArgb(254, 249, 195),
            Padding = new Padding(8, 4, 8, 4),
            AutoSize = true,
            Anchor = AnchorStyles.Top | AnchorStyles.Right
        };
        _buildNoticeLabel.Location = new Point(headerPanel.Width - _buildNoticeLabel.Width - 14, 15);
        headerPanel.Resize += (_, _) =>
        {
            _buildNoticeLabel.Location = new Point(headerPanel.Width - _buildNoticeLabel.Width - 14, 15);
        };

        headerPanel.Controls.AddRange([logoBox, titleLabel, subtitleLabel, _buildNoticeLabel]);

        // Info notice
        _infoLabel = new Label
        {
            Text = $"Selected applications ({_manifest.Packages.Count}) require Windows 10/11 and an active internet connection. Existing software will not be upgraded. Clicking Install accepts applicable software licenses.",
            AutoSize = true,
            MaximumSize = new Size(900, 0),
            ForeColor = Color.FromArgb(85, 85, 85),
            Margin = new Padding(0, 10, 0, 10)
        };

        // Package list
        _packageListView = new ListView
        {
            Dock = DockStyle.Fill,
            View = View.Details,
            FullRowSelect = true,
            GridLines = true,
            ShowItemToolTips = true,
            HeaderStyle = ColumnHeaderStyle.Nonclickable
        };
        _packageListView.Columns.Add("Application", 150);
        _packageListView.Columns.Add("WinGet ID", 210);
        _packageListView.Columns.Add("Mode", 75);
        _packageListView.Columns.Add("Status", 185);
        _packageListView.Columns.Add("Details", 270);

        foreach (var pkg in _manifest.Packages)
        {
            var item = new ListViewItem(pkg.Name);
            item.SubItems.Add(pkg.WinGetId);
            item.SubItems.Add(pkg.Silent ? "Silent" : "Guided");
            item.SubItems.Add(InstallationStatus.Waiting.ToDisplayText());
            item.SubItems.Add(pkg.ConfigNote);
            item.ToolTipText = BuildRowTooltip(pkg.Name, pkg.WinGetId, InstallationStatus.Waiting.ToDisplayText(), pkg.ConfigNote);
            _packageListView.Items.Add(item);
            _rowMap[pkg.Id] = item;
        }

        _packageListView.ClientSizeChanged += (_, _) => AdjustListViewColumns();

        // Progress section
        var progressPanel = new TableLayoutPanel
        {
            Dock = DockStyle.Top,
            ColumnCount = 1,
            RowCount = 3,
            AutoSize = true,
            Margin = new Padding(0, 10, 0, 8)
        };

        _progressLabel = new Label
        {
            Text = $"Ready. Processed 0 of {_manifest.Packages.Count} applications.",
            AutoSize = true,
            Margin = new Padding(0, 0, 0, 6)
        };

        _progressBar = new ProgressBar
        {
            Dock = DockStyle.Top,
            Height = 20,
            Minimum = 0,
            Maximum = Math.Max(1, _manifest.Packages.Count),
            Value = 0,
            Style = ProgressBarStyle.Continuous
        };

        _summaryLabel = new Label
        {
            Text = string.Empty,
            AutoSize = true,
            MaximumSize = new Size(790, 0),
            Font = new Font(Font.FontFamily, 9F, FontStyle.Bold),
            Margin = new Padding(0, 8, 0, 0)
        };

        progressPanel.Controls.Add(_progressLabel, 0, 0);
        progressPanel.Controls.Add(_progressBar, 0, 1);
        progressPanel.Controls.Add(_summaryLabel, 0, 2);

        // Action buttons
        var buttonBar = new FlowLayoutPanel
        {
            Dock = DockStyle.Bottom,
            FlowDirection = FlowDirection.RightToLeft,
            AutoSize = true,
            Margin = new Padding(0, 6, 0, 0)
        };

        _closeButton = CreateButton("Close", isPrimary: false);
        _closeButton.Click += (_, _) => Close();

        _viewLogButton = CreateButton("View Log", isPrimary: false);
        _viewLogButton.Enabled = false;
        _viewLogButton.Click += OnViewLogClick;

        _cancelButton = CreateButton("Cancel", isPrimary: false);
        _cancelButton.Enabled = false;
        _cancelButton.Click += OnCancelClick;

        _installButton = CreateButton("Install", isPrimary: true);
        _installButton.Enabled = _manifest.Packages.Count > 0;
        _installButton.Click += OnInstallClick;

        buttonBar.Controls.AddRange([_closeButton, _viewLogButton, _cancelButton, _installButton]);

        rootLayout.Controls.Add(headerPanel, 0, 0);
        rootLayout.Controls.Add(_infoLabel, 0, 1);
        rootLayout.Controls.Add(_packageListView, 0, 2);
        rootLayout.Controls.Add(progressPanel, 0, 3);
        rootLayout.Controls.Add(buttonBar, 0, 4);

        Controls.Add(rootLayout);
        Shown += (_, _) => AdjustListViewColumns();
        Resize += (_, _) =>
        {
            var wrapWidth = Math.Max(420, ClientSize.Width - 40);
            _infoLabel.MaximumSize = new Size(wrapWidth, 0);
            _summaryLabel.MaximumSize = new Size(wrapWidth, 0);
            AdjustListViewColumns();
        };
        FormClosing += OnFormClosing;
    }

    private static Button CreateButton(string text, bool isPrimary)
    {
        var btn = new Button
        {
            Text = text,
            Width = 110,
            Height = 32,
            FlatStyle = FlatStyle.Flat,
            Margin = new Padding(8, 0, 0, 0),
            Cursor = Cursors.Hand
        };

        if (isPrimary)
        {
            btn.BackColor = Color.FromArgb(37, 99, 235);
            btn.ForeColor = Color.White;
            btn.FlatAppearance.BorderColor = Color.FromArgb(29, 78, 216);
        }
        else
        {
            btn.BackColor = Color.FromArgb(245, 245, 245);
            btn.ForeColor = Color.FromArgb(34, 34, 34);
            btn.FlatAppearance.BorderColor = Color.FromArgb(204, 204, 204);
        }

        return btn;
    }

    private async void OnInstallClick(object? sender, EventArgs e)
    {
        if (_isRunning || _hasCompleted) return;

        var confirm = MessageBox.Show(
            this,
            $"LabInstall will verify and install {_manifest.Packages.Count} selected application(s) using Microsoft WinGet.\n\nBy continuing, you confirm that you have an active internet connection and accept applicable software license agreements.",
            "Confirm Installation",
            MessageBoxButtons.YesNo,
            MessageBoxIcon.Information);

        if (confirm != DialogResult.Yes) return;

        _isRunning = true;
        _installButton.Enabled = false;
        _cancelButton.Enabled = true;
        _closeButton.Enabled = false;
        _summaryLabel.Text = string.Empty;
        _progressBar.Value = 0;

        foreach (ListViewItem row in _packageListView.Items)
        {
            row.SubItems[3].Text = InstallationStatus.Waiting.ToDisplayText();
        }

        _cts = new CancellationTokenSource();
        var logService = new LogService();
        _lastLogFilePath = logService.LogFilePath;
        _viewLogButton.Enabled = _lastLogFilePath is not null;

        var engine = new InstallationEngine(new WinGetProcessRunner(), new SystemEnvironmentChecker(), logService);

        var progress = new Progress<EngineProgressUpdate>(update =>
        {
            if (_rowMap.TryGetValue(update.PackageId, out var row))
            {
                var statusText = update.Status.ToDisplayText();
                row.SubItems[3].Text = statusText;
                row.SubItems[4].Text = update.Details;
                row.ToolTipText = BuildRowTooltip(row.Text, row.SubItems[1].Text, statusText, update.Details);
                row.EnsureVisible();
                AdjustListViewColumns();
            }

            _progressBar.Value = Math.Min(_progressBar.Maximum, update.ProcessedCount);
            _progressLabel.Text = update.StatusMessage
                ?? $"Processed {update.ProcessedCount} of {update.TotalCount} applications.";
        });

        try
        {
            var summary = await engine.RunAsync(_manifest.Packages, progress, _cts.Token);

            if (!string.IsNullOrEmpty(summary.FatalError))
            {
                _summaryLabel.ForeColor = Color.FromArgb(153, 27, 27);
                _summaryLabel.Text = $"Stopped: {summary.FatalError}";
                MessageBox.Show(this, summary.FatalError, "LabInstall Error", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            else
            {
                _hasCompleted = true;
                var summaryParts = new List<string>
                {
                    $"Installed: {summary.InstalledCount}",
                    $"Skipped: {summary.SkippedCount}",
                    $"Restart Required: {summary.RestartRequiredCount}",
                    $"Unable to Verify: {summary.UnableToVerifyCount}",
                    $"Failed: {summary.FailedCount}",
                    $"Cancelled: {summary.CancelledCount}"
                };

                _summaryLabel.ForeColor = summary.FailedCount > 0
                    ? Color.FromArgb(153, 27, 27)
                    : Color.FromArgb(22, 101, 52);

                _summaryLabel.Text = string.Join(" | ", summaryParts);
                if (summary.RestartRequiredCount > 0)
                {
                    _summaryLabel.Text += " — Manual computer restart required.";
                }

                _progressLabel.Text = $"Completed. Processed {summary.Results.Count} of {_manifest.Packages.Count} applications.";
            }
        }
        finally
        {
            _isRunning = false;
            _cts.Dispose();
            _cts = null;
            _cancelButton.Enabled = false;
            _closeButton.Enabled = true;
            _installButton.Enabled = !_hasCompleted && _manifest.Packages.Count > 0;
            _viewLogButton.Enabled = _lastLogFilePath is not null && File.Exists(_lastLogFilePath);
            AdjustListViewColumns();
        }
    }

    private void AdjustListViewColumns()
    {
        if (_packageListView.Columns.Count < 5 || _packageListView.ClientSize.Width <= 0)
        {
            return;
        }

        const int cellPadding = 22;
        var availableWidth = _packageListView.ClientSize.Width;

        int MeasureColumn(int colIndex, int minWidth, params string[] extraSamples)
        {
            var max = TextRenderer.MeasureText(_packageListView.Columns[colIndex].Text, _packageListView.Font).Width + cellPadding;
            foreach (ListViewItem item in _packageListView.Items)
            {
                var text = item.SubItems[colIndex].Text;
                var w = TextRenderer.MeasureText(text, _packageListView.Font).Width + cellPadding;
                if (w > max) max = w;
            }
            foreach (var sample in extraSamples)
            {
                var w = TextRenderer.MeasureText(sample, _packageListView.Font).Width + cellPadding;
                if (w > max) max = w;
            }
            return Math.Max(minWidth, max);
        }

        var appWidth = Math.Min(210, MeasureColumn(0, 125));
        var wingetWidth = Math.Min(260, MeasureColumn(1, 165));
        var modeWidth = MeasureColumn(2, 72, "Guided");
        var statusWidth = MeasureColumn(
            3,
            175,
            InstallationStatus.AlreadyInstalledSkipped.ToDisplayText(),
            InstallationStatus.InstalledSuccessfully.ToDisplayText(),
            InstallationStatus.RestartRequired.ToDisplayText(),
            InstallationStatus.UnableToVerify.ToDisplayText());

        var fixedTotal = appWidth + wingetWidth + modeWidth + statusWidth;
        var detailsContentWidth = MeasureColumn(4, 210);
        var remainingWidth = availableWidth - fixedTotal;
        var detailsWidth = Math.Max(remainingWidth, detailsContentWidth);

        _packageListView.BeginUpdate();
        try
        {
            _packageListView.Columns[0].Width = appWidth;
            _packageListView.Columns[1].Width = wingetWidth;
            _packageListView.Columns[2].Width = modeWidth;
            _packageListView.Columns[3].Width = statusWidth;
            _packageListView.Columns[4].Width = detailsWidth;
        }
        finally
        {
            _packageListView.EndUpdate();
        }
    }

    private static string BuildRowTooltip(string appName, string winGetId, string status, string details)
    {
        return string.IsNullOrWhiteSpace(details)
            ? $"{appName} ({winGetId}): {status}"
            : $"{appName} ({winGetId}): {status} — {details}";
    }

    private void OnCancelClick(object? sender, EventArgs e)
    {
        if (!_isRunning || _cts is null || _cts.IsCancellationRequested) return;

        _cts.Cancel();
        _cancelButton.Enabled = false;
        _progressLabel.Text = "Cancellation requested — waiting for active installer step to finish safely...";
    }

    private void OnViewLogClick(object? sender, EventArgs e)
    {
        if (string.IsNullOrWhiteSpace(_lastLogFilePath) || !File.Exists(_lastLogFilePath))
        {
            MessageBox.Show(this, "No installation log file has been created yet.", "LabInstall Log", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }

        try
        {
            Process.Start(new ProcessStartInfo(_lastLogFilePath) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, $"Unable to open log file: {ex.Message}", "LabInstall Log", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }

    private void OnFormClosing(object? sender, FormClosingEventArgs e)
    {
        if (_isRunning)
        {
            e.Cancel = true;
            MessageBox.Show(
                this,
                "An installation is currently in progress. Please use Cancel and wait for the active step to finish safely.",
                "Installation Running",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
        }
    }

    private static Bitmap CreateLogoBitmap(int size)
    {
        var bmp = new Bitmap(size, size);
        using var g = Graphics.FromImage(bmp);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using var bgBrush = new SolidBrush(Color.FromArgb(37, 99, 235));
        g.FillRectangle(bgBrush, 0, 0, size, size);

        using var pen = new Pen(Color.White, Math.Max(2F, size / 14F));
        var midX = size / 2;
        g.DrawLine(pen, midX, size * 0.24F, midX, size * 0.64F);
        g.DrawLine(pen, midX - size * 0.16F, size * 0.48F, midX, size * 0.64F);
        g.DrawLine(pen, midX + size * 0.16F, size * 0.48F, midX, size * 0.64F);
        g.DrawLine(pen, size * 0.28F, size * 0.78F, size * 0.72F, size * 0.78F);
        return bmp;
    }

    private static Icon CreateAppIcon()
    {
        using var bmp = CreateLogoBitmap(32);
        return Icon.FromHandle(bmp.GetHicon());
    }
}
