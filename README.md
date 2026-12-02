# LabInstall — Everything You Need. One Installer.

LabInstall is a Windows software installation platform that lets users select multiple applications or predefined bundles and download a single customized graphical installer (`LabInstall.exe`) or an optional PowerShell fallback script (`LabInstall.ps1`), powered by Microsoft WinGet.

**Current Milestone:** Phase 4 — Graphical Windows EXE Installer Development and Website Integration  
**Target Operating Systems:** Windows 10 and Windows 11 (x64)  
**Installation Mode:** Online only

---

## Development Team

Developed with equal credit by Team LabInstall:

1. **NIRANJAN PRAJAPATI** — Developer
2. **VINIT KUMAR** — Developer
3. **PRIYANSHU KUMAR RAWANI** — Developer
4. **DIWAKAR KUMAR** — Developer
5. **PRIYANSHU KUMAR** — Developer

---

## Prerequisites

- **Node.js**: v18+ (tested on `v24.18.0`) and `npm`
- **.NET SDK**: **.NET 10.0 LTS SDK** (`10.0.404` or newer) with Windows Desktop workload (`Microsoft.WindowsDesktop.App` for `net10.0-windows`) to compile `LabInstall.exe` on the server
- **Client Machine (for running generated installers)**: Windows 10 or Windows 11 x64 with Microsoft WinGet (`winget.exe` via App Installer) and active internet connectivity. End users do **not** need the .NET SDK or runtime installed separately.

---

## Project & Desktop Application Structure

```text
LabInstall/
├── index.html, software.html, bundles.html, installer.html, about.html
├── css/                       # Light (#FFFFFF) & Dark (#121212) utility styles
├── js/                        # ES modules connected to /api/* & localStorage
├── data/                      # Server-controlled catalog (software.json, bundles.json)
├── assets/icons/              # Local SVG application icons
├── server/                    # Express.js backend, security middleware & EXE builder
│   ├── services/
│   │   ├── catalogService.js
│   │   ├── installerService.js
│   │   └── exeBuilderService.js
│   └── middleware/
│       ├── security.js
│       ├── rateLimit.js
│       └── errorHandler.js
├── installer/
│   └── template.ps1           # PowerShell fallback template
├── desktop/
│   ├── LabInstall.sln
│   ├── LabInstall/            # C# Windows Forms (.NET 10 self-contained win-x64)
│   │   ├── LabInstall.csproj
│   │   ├── app.manifest
│   │   ├── Program.cs
│   │   ├── MainForm.cs
│   │   ├── Models/
│   │   ├── Services/
│   │   └── Assets/EmbeddedPackages.json
│   └── LabInstall.Tests/      # Mock WinGet installation engine unit tests
└── tests/
    └── api.test.js            # Automated backend, security, PS1 & EXE build tests
```

---

## Build, Publish & Run Commands

```bash
# Install Node.js dependencies (Express & Vite)
npm install

# Start development server (Express API on :3000 + Vite proxy on :5173)
npm run dev

# Start integrated production server (http://127.0.0.1:3000)
npm start

# Run all automated Node.js API/EXE tests + C# mock installation tests
npm test

# Manually run C# mock installation tests
dotnet run --project desktop/LabInstall.Tests/LabInstall.Tests.csproj

# Manually publish standalone self-contained single-file win-x64 executable
dotnet publish desktop/LabInstall/LabInstall.csproj -c Release -r win-x64 --self-contained true -o dist-exe
```

> **Note on Executable Size:** Because `LabInstall.exe` is published as a self-contained single-file `.NET 10` Windows Forms application (`win-x64` without trimming), it bundles the native .NET Desktop runtime (~49 MB) so end users do not need `.NET` installed—making it substantially larger than the lightweight `LabInstall.ps1` fallback script (~15 KB).

---

## REST API & EXE Generation Endpoint

- `GET /api/health` — Backend health check.
- `GET /api/categories` — List all 7 software categories with counts.
- `GET /api/software` — Query catalog entries (`search`, `category`, `availability`, `selectable`).
- `GET /api/software/:id` — Fetch a single catalog entry.
- `GET /api/bundles` — List all 6 predefined bundles.
- `POST /api/installer/exe` — Validate `{ "softwareIds": [...] }`, embed the validated selection as `EmbeddedPackages.json` inside an isolated temporary `.NET 10` build directory, compile/cache `LabInstall.exe` (`application/octet-stream`, `Content-Disposition: attachment; filename="LabInstall.exe"`), and clean up temporary build files.
- `POST /api/installer/generate` — Optional fallback generating `LabInstall.ps1`.

---

## Using the Graphical Installer (`LabInstall.exe`)

1. Select applications on the website and click **Download Installer**.
2. Wait briefly while the server prepares `LabInstall.exe` (identical selections are cached deterministically by app/template/catalog version).
3. Double-click `LabInstall.exe` on a Windows 10 or Windows 11 x64 computer.
4. Click **Install** and confirm to accept applicable software licenses.
5. LabInstall checks Windows compatibility, internet availability, and WinGet, skips already-installed applications, installs missing packages sequentially, displays live per-app status and overall processed progress, and saves logs to `%LOCALAPPDATA%\LabInstall\Logs\LabInstall_<timestamp>.log` (openable via **View Log**).
6. Use **Cancel** anytime to stop pending installations safely without killing an active installer mid-write.

---

## Security Considerations & Code Signing

- **Allowlisted Selections Only**: Users submit only internal catalog IDs; WinGet IDs are resolved exclusively on the server from `data/software.json`. Arbitrary code, URLs, commands, or extra JSON fields are rejected.
- **Process & Build Isolation**: `dotnet publish` runs asynchronously off the Express event loop via `spawn` with `shell: false`, isolated temp folders, bounded build timeouts, max concurrent build limits (`503`), and per-IP rate limiting (`429`).
- **Desktop Execution Safety**: WinGet arguments are passed safely via `ProcessStartInfo.ArgumentList` with hash verification intact, `asInvoker` UAC manifest (`app.manifest`), no automatic upgrades, and no automatic system restarts.
- **Digital Signatures & SmartScreen**: Local development builds are **unsigned test builds** (`Unsigned Test Build` badge in UI) and are **not certified by Microsoft**; Windows SmartScreen may warn before launching unsigned executables. Optional `signtool.exe` signing can be enabled via external environment variables (`LABINSTALL_SIGN_PFX`, `LABINSTALL_SIGN_PASSWORD`, `LABINSTALL_SIGN_TIMESTAMP_URL`) kept strictly outside the repository.
- **Privacy**: Local logs in `%LOCALAPPDATA%\LabInstall\Logs` are never transmitted back to the server.

---

## Test Results & Remaining Limitations

- **Automated Tests (`npm test`)**: Verified REST APIs, input/injection validation, rate limiting (`429`), concurrency cap (`503`), build timeout (`504`), real `.NET 10` single-file `LabInstall.exe` compilation (`MZ` PE header, >10 MB, exact embedded WinGet IDs), deterministic cache hits, PowerShell `-DryRun` fallback, blocked private routes (`403`), and all 5 C# `InstallationEngine` mock test suites (missing WinGet, unsupported OS, offline network, skip/install/restart/failure continuation, and safe cancellation).
- **Remaining Limitations**:
  - Real `LabInstall.exe` GUI installation on a live desktop session was not executed automatically during Phase 4 automated checks and should be tested by double-clicking `LabInstall.exe` on an authorized Windows 10/11 test computer or VM.
  - Unsigned local builds trigger Windows SmartScreen unless signed with an organizationally trusted code-signing certificate.
  - `Apache Server`, `FileZilla`, and `AutoCAD` remain disabled from automated selection due to missing WinGet manifests or commercial licensing requirements.
