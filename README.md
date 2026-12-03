## Download LabInstall

[![Download LabInstall](https://img.shields.io/badge/Download-LabInstall_v1.0.0-blue?style=for-the-badge&logo=windows)](https://github.com/NiranjanPrajapati9/LabInstall/releases/latest)
# LabInstall — Everything You Need. One Installer.

LabInstall is a Windows software installation platform that lets users select multiple applications or predefined bundles and download a single customized graphical installer (`LabInstall.exe`) or an optional PowerShell fallback script (`LabInstall.ps1`), powered by Microsoft WinGet.

**Current Milestone:** Phase 5 — Local Area Network (LAN) Deployment  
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

- **Host Server**: Node.js v18+ (tested on `v24.18.0`), `npm`, and **.NET 10.0 LTS SDK** (`10.0.404` or newer with Windows Desktop workload) to compile `LabInstall.exe`.
- **Client Computers**: Windows 10 or Windows 11 (x64) with Microsoft WinGet (`winget.exe` via App Installer) and active internet access. End users do **not** need Node.js or the .NET SDK/runtime installed.

---

## Startup Instructions (Local Mode & LAN Mode)

### 1. Local Mode (Default)

Binds strictly to loopback (`HOST=127.0.0.1`, `PORT=3000`):

```bash
npm install
npm start
```

Open `http://127.0.0.1:3000/` on the host machine. For Vite hot-reload during frontend development:

```bash
npm run dev
```

### 2. Local Area Network (LAN) Mode (Opt-In)

Binds to all network interfaces (`HOST=0.0.0.0`, `PORT=3000`) so other computers on the same authorized Wi-Fi or wired LAN can access LabInstall:

```bash
npm run lan
```

Or specify custom `HOST` / `PORT` environment variables (PowerShell example):

```powershell
$env:HOST="0.0.0.0"; $env:PORT="3000"; npm start
```

On startup, LabInstall prints both the local URL (`http://127.0.0.1:3000`) and all detected active private IPv4 LAN URLs (for example `http://192.168.1.25:3000`). Loopback (`127.x.x.x`) and link-local (`169.254.x.x`) addresses are automatically excluded.

---

## Identifying the Host IPv4 Address & Accessing from Another Computer

1. On the Windows host machine, check the LAN URL printed by `npm run lan`, or run `ipconfig` in Command Prompt / PowerShell and locate the **IPv4 Address** under your active Wi-Fi or Ethernet adapter (e.g., `192.168.1.25`, `10.x.x.x`, or `172.16–31.x.x`).
2. Ensure the client computer is connected to the **same authorized Wi-Fi or local network** (avoid guest networks with AP/client isolation enabled).
3. On the client computer, open a browser and navigate to `http://<HOST_IPV4>:3000` (for example `http://192.168.1.25:3000`).
4. Select software, click **Download Installer** to download `LabInstall.exe`, and double-click `LabInstall.exe` to install selected packages locally via WinGet.

---

## Windows Firewall Configuration (Restricted Local Network Rule)

LabInstall never modifies Windows Firewall or router settings automatically. If remote LAN devices cannot connect to `http://<HOST_IPV4>:3000`, add a **restricted** inbound rule for TCP port `3000` scoped to your Private network profile and local subnet:

1. Open **Windows Defender Firewall with Advanced Security** (`wf.msc`).
2. Select **Inbound Rules** -> **New Rule...** -> **Port** -> **TCP**, Specific local ports: `3000`.
3. Choose **Allow the connection**.
4. Under **Profile**, check **Private** only (leave **Public** unchecked).
5. Name the rule `LabInstall LAN (TCP 3000)`, then open the rule's **Properties** -> **Scope** tab -> **Remote IP address** -> **These IP addresses** and restrict it to your local subnet (for example `192.168.1.0/24` or `Local subnet`).

---

## Network Troubleshooting

- **Port already in use (`EADDRINUSE`)**: LabInstall reports when port `3000` is occupied. Stop the conflicting process or start on another port (PowerShell: `$env:PORT="3001"; npm run lan`).
- **Connection timed out from another PC**: Confirm both PCs are on the same Private LAN (not Public Wi-Fi with client isolation), check the Private-scoped Windows Firewall rule for port `3000`, and verify you are using the active IPv4 address shown at startup.
- **WinGet / Download failures on client PC**: LabInstall runs in **online-only** mode; the client PC executing `LabInstall.exe` (or `LabInstall.ps1`) requires an active internet connection and Microsoft WinGet (`winget.exe`).

---

## Security, HTTPS & Code-Signing Requirements

- **Controlled LAN Use Only**: Plain HTTP (`http://<LAN-IP>:3000`) installer downloads are suitable **only for controlled development testing on trusted local networks**. Do not expose this server to the public internet or forward router ports to it.
- **Production / Beyond Trusted Test Machines**: Deploy behind an **HTTPS reverse proxy** (TLS certificate trusted on your network) and sign generated executables with an **authorized code-signing certificate** (via `LABINSTALL_SIGN_PFX` / `signtool.exe` configured outside the repository).
- **Unsigned Test Builds**: Local development executables are clearly labeled `Unsigned Test Build` in the desktop UI and are not certified by Microsoft; Windows SmartScreen may prompt before running unsigned executables.
- **Backend Hardening**: Same-origin default (no unrestricted CORS), strict CSP, private path blocking (`403` for `/server`, `/data`, `/desktop`, `/installer`, `/.exe-cache`, `/tests`), per-IP rate limiting (`429`), bounded concurrency (`503`), build timeout (`504`), bounded `.exe-cache` eviction, and isolated per-request build directories so concurrent clients never receive another user's selection.

---

## Project & Desktop Structure

```text
LabInstall/
├── index.html, software.html, bundles.html, installer.html, about.html
├── css/, js/, data/, assets/icons/
├── server/
│   ├── server.js              # Local / LAN server entry point (HOST/PORT/--lan)
│   ├── dev.js                 # Vite + Express dev launcher
│   ├── app.js                 # Express app & allowlisted static routes
│   ├── utils/network.js       # Private IPv4 detection & listen error handling
│   ├── routes/api.js          # REST APIs + /api/installer/exe + /api/installer/generate
│   ├── services/              # catalogService, installerService, exeBuilderService
│   └── middleware/            # security, rateLimit, errorHandler
├── installer/template.ps1     # PowerShell fallback template
├── desktop/LabInstall/        # C# WinForms (.NET 10 self-contained win-x64)
├── desktop/LabInstall.Tests/  # Mock WinGet installation engine tests
└── tests/                     # api.test.js & network.test.js
```

---

## Test Commands & Current Limitations

```bash
npm test         # Run Node.js API/EXE/LAN tests + C# mock installation tests
```

- **Automated Tests Verified**: REST APIs, input/injection validation, rate limit (`429`), concurrency limit (`503`), timeout (`504`), real `.NET 10` `LabInstall.exe` compilation & `--verify-manifest`, cache eviction, PowerShell `-DryRun`, local & LAN startup, private IPv4 filtering, port conflict (`EADDRINUSE`), concurrent multi-client isolation, relative client URLs, and C# mock `InstallationEngine` tests.
- **Current Limitations**:
  - Live browser download and installation from a separate physical LAN computer has not been executed automatically during development and should be verified manually on your local Wi-Fi/LAN test machines.
  - Plain HTTP LAN delivery and unsigned test executables are intended for controlled local testing only; production deployments require HTTPS and trusted code signing.
  - `Apache Server`, `FileZilla`, and `AutoCAD` remain disabled from automated selection due to missing WinGet manifests or commercial licensing requirements.
