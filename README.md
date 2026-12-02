# LabInstall — Everything You Need. One Installer.

LabInstall is a smart software installation platform that simplifies downloading and installing multiple Windows applications through a single generated PowerShell script backed by Microsoft WinGet.

**Current Milestone:** Phase 3 — Batch Installer Generation & Windows Installation Engine  
**Target Operating Systems:** Windows 10 and Windows 11  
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

## Installation Architecture

1. **Browser Selection**: Users select applications or predefined bundles in the web UI (saved locally in `localStorage`).
2. **Server Validation & Script Generation (`POST /api/installer/generate`)**: The Express backend validates submitted internal IDs against `data/software.json`, maps them to verified WinGet identifiers, rejects duplicates/invalid/manual-only entries, and embeds the validated JSON payload into `installer/template.ps1`.
3. **Download (`LabInstall.ps1`)**: The browser downloads a readable PowerShell script (not a compiled `.exe`). The web server never installs software on itself.
4. **Local Windows Execution**: When the user runs `.\LabInstall.ps1` on Windows 10 or Windows 11, the script verifies OS compatibility and `winget`, requests explicit confirmation, skips already-installed software, installs missing packages sequentially from the `winget` source, checks real exit codes, displays a summary, and writes a timestamped log to `%LOCALAPPDATA%\LabInstall\Logs\`.

---

## Verified Software Catalog

All WinGet package identifiers were verified against the official `winget` source (`winget show --source winget`).

### Verified WinGet Packages (25 Applications)

| Application | Catalog ID | WinGet Identifier | Publisher | Mode |
| --- | --- | --- | --- | --- |
| Python | `python` | `Python.Python.3.13` | Python Software Foundation | Silent |
| Java OpenJDK | `java-openjdk` | `EclipseAdoptium.Temurin.21.JDK` | Eclipse Adoptium | Silent |
| Node.js LTS | `nodejs-lts` | `OpenJS.NodeJS.LTS` | Node.js Foundation | Silent |
| Visual Studio Code | `vscode` | `Microsoft.VisualStudioCode` | Microsoft Corporation | Silent |
| Notepad++ | `notepad-plus-plus` | `Notepad++.Notepad++` | Notepad++ Team | Silent |
| Eclipse | `eclipse` | `EclipseFoundation.Eclipse.Java` | Eclipse.org Foundation, Inc. | Guided / Config |
| IntelliJ IDEA | `intellij-idea` | `JetBrains.IntelliJIDEA.Community` | JetBrains s.r.o. | Silent (Community) |
| PyCharm | `pycharm` | `JetBrains.PyCharm.Community` | JetBrains s.r.o. | Silent (Community) |
| MySQL | `mysql` | `Oracle.MySQL` | Oracle Corporation | Silent (Config) |
| MySQL Workbench | `mysql-workbench` | `Oracle.MySQLWorkbench` | Oracle Corporation | Silent |
| PostgreSQL | `postgresql` | `PostgreSQL.PostgreSQL.17` | PostgreSQL Global Development Group | Guided / Config |
| DB Browser for SQLite | `db-browser-sqlite` | `DBBrowserForSQLite.DBBrowserForSQLite` | DB Browser for SQLite Team | Silent |
| DBeaver | `dbeaver` | `DBeaver.DBeaver.Community` | DBeaver Corp | Silent |
| XAMPP | `xampp` | `ApacheFriends.Xampp.8.2` | Apache Friends | Guided / Config |
| Postman | `postman` | `Postman.Postman` | Postman | Guided |
| Git | `git` | `Git.Git` | The Git Development Community | Silent |
| GitHub Desktop | `github-desktop` | `GitHub.GitHubDesktop` | GitHub, Inc. | Guided |
| Docker Desktop | `docker-desktop` | `Docker.DockerDesktop` | Docker Inc. | Guided / Config |
| FreeCAD | `freecad` | `FreeCAD.FreeCAD` | FreeCAD Team | Silent |
| LibreCAD | `librecad` | `LibreCAD.LibreCAD` | LibreCAD Team | Silent |
| Google Chrome | `google-chrome` | `Google.Chrome` | Google LLC | Silent |
| Mozilla Firefox | `mozilla-firefox` | `Mozilla.Firefox` | Mozilla | Silent |
| VLC Media Player | `vlc-media-player` | `VideoLAN.VLC` | VideoLAN | Silent |
| 7-Zip | `7-zip` | `7zip.7zip` | Igor Pavlov | Silent |
| LibreOffice | `libreoffice` | `TheDocumentFoundation.LibreOffice` | The Document Foundation | Silent |

### Manual / Disabled from Automatic Selection (3 Applications)

- **Apache Server (`apache-server`)**: No verified official WinGet package; requires manual archive extraction and `httpd.conf` setup.
- **FileZilla (`filezilla`)**: No verified package found in the official `winget` source; download directly from the official site.
- **AutoCAD (`autocad`)**: Commercial software requiring an Autodesk license and manual installation.

---

## REST API Reference

- `GET /api/health` — Service health check.
- `GET /api/categories` — List software categories and counts.
- `GET /api/software` — List catalog entries (`search`, `category`, `availability`, `selectable` query filters).
- `GET /api/software/:id` — Retrieve a single software entry.
- `GET /api/bundles` — List predefined bundles resolved against the catalog.
- `POST /api/installer/generate` — Validate `{ "softwareIds": [...] }` and download `LabInstall.ps1`.

Example request:
```json
{
  "softwareIds": ["7-zip", "notepad-plus-plus", "git"]
}
```

---

## Windows Requirements & Execution Instructions

### Requirements

- **OS**: Windows 10 or Windows 11
- **Package Manager**: Microsoft WinGet (`winget.exe`, included via App Installer)
- **Connectivity**: Active internet connection (online-only mode)

### Running `LabInstall.ps1`

1. Download `LabInstall.ps1` from the LabInstall web interface.
2. Open `LabInstall.ps1` in a text editor (e.g., Notepad) to inspect the embedded WinGet package IDs.
3. Open **Windows PowerShell** in your Downloads folder and run:
   ```powershell
   .\LabInstall.ps1
   ```
4. Review the listed applications and type `Y` to accept applicable publisher licenses and begin installation.
5. For a safe simulated preview without installing anything, run:
   ```powershell
   .\LabInstall.ps1 -DryRun
   ```

### Execution Policy & Common Errors

- **Script execution blocked (`PSSecurityException`)**: Windows or organizational policy may restrict unsigned scripts. Inspect active scopes with `Get-ExecutionPolicy -List`. On personal systems where permitted, you can set `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`, or request approval from your system administrator on managed machines. Do not disable Windows security protections.
- **WinGet not found**: Install or update **App Installer** from the Microsoft Store.
- **Insufficient permissions / UAC**: Standard user prompts may trigger Windows UAC when installing per-machine packages; run in an elevated PowerShell prompt if needed.
- **Restart required**: Exit codes such as `3010` indicate a manual system reboot is needed; LabInstall never restarts automatically.
- **Network or hash errors**: WinGet hash verification remains enabled; verify internet connectivity and retry if a download fails.

---

## Security Considerations

- Strictly allowlisted WinGet package IDs resolved only from server-controlled `data/software.json`.
- Rejects empty requests, extra body keys, injection payloads, unknown IDs, and unsupported applications.
- Parameterized splatting (`& winget @args`) inside PowerShell prevents command injection.
- HTTP security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`) and blocked access (`403`) to `/server`, `/data`, `/installer`, `/tests`, and dotfiles.
- Local logs (`%LOCALAPPDATA%\LabInstall\Logs\`) remain strictly on the user's machine and are never transmitted to the server.

---

## Setup & Test Commands

```bash
npm install      # Install Express & Vite dependencies
npm run dev      # Start Express API (port 3000) + Vite dev proxy (port 5173)
npm start        # Start integrated Express server (http://127.0.0.1:3000)
npm test         # Run automated API, security, and PowerShell -DryRun tests
```

---

## Test Results & Remaining Limitations

- **Automated Tests (`npm test`)**: Covered API endpoints, validation, injection rejection, private-path blocking, `LabInstall.ps1` generation headers/content, and PowerShell `-DryRun` execution with local log creation.
- **Remaining Limitations**:
  - Real unattended package installation (`winget install`) was not executed automatically during development to avoid modifying the host system; real installation behavior should be verified by the user on a Windows test machine or disposable VM.
  - Some interactive/guided applications (e.g., PostgreSQL, XAMPP, Docker Desktop, Eclipse) prompt for configuration or prerequisites such as WSL 2.
  - Package availability depends on Microsoft's `winget` community repository and active internet access.
