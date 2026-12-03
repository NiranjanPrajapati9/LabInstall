import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getCatalogMeta } from './catalogService.js';
import { validateAndResolveSelections } from './installerService.js';
import { ApiError } from '../middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const DESKTOP_TEMPLATE_DIR = path.resolve(PROJECT_ROOT, 'desktop/LabInstall');
const DEFAULT_CACHE_DIR = path.resolve(PROJECT_ROOT, '.exe-cache');
const PACKAGE_JSON_PATH = path.resolve(PROJECT_ROOT, 'package.json');

const APP_VERSION = (() => {
  try {
    return JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8')).version || '1.0.0';
  } catch {
    return '1.0.0';
  }
})();

function computeTemplateFingerprint() {
  const hash = crypto.createHash('sha256');
  const filesToHash = [
    'LabInstall.csproj',
    'app.manifest',
    'Program.cs',
    'MainForm.cs',
    path.join('Models', 'PackageDefinition.cs'),
    path.join('Models', 'InstallationStatus.cs'),
    path.join('Models', 'PackageInstallResult.cs'),
    path.join('Services', 'IWinGetRunner.cs'),
    path.join('Services', 'WinGetProcessRunner.cs'),
    path.join('Services', 'LogService.cs'),
    path.join('Services', 'InstallationEngine.cs')
  ];

  for (const rel of filesToHash) {
    const full = path.join(DESKTOP_TEMPLATE_DIR, rel);
    if (fs.existsSync(full)) {
      hash.update(rel);
      hash.update(fs.readFileSync(full));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

const TEMPLATE_FINGERPRINT = computeTemplateFingerprint();

function spawnAsync(command, args, { timeoutMs, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      shell: false,
      windowsHide: true,
      env
    });

    let stderr = '';
    let stdout = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore
      }
    }, timeoutMs);

    child.stdout?.on('data', (chunk) => {
      if (stdout.length < 16384) stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < 16384) stderr += chunk.toString();
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

async function copyTemplateFiles(destDir) {
  const entries = [
    'LabInstall.csproj',
    'app.manifest',
    'Program.cs',
    'MainForm.cs'
  ];

  for (const file of entries) {
    await fs.promises.copyFile(
      path.join(DESKTOP_TEMPLATE_DIR, file),
      path.join(destDir, file)
    );
  }

  for (const subDir of ['Models', 'Services', 'Assets']) {
    await fs.promises.cp(
      path.join(DESKTOP_TEMPLATE_DIR, subDir),
      path.join(destDir, subDir),
      { recursive: true }
    );
  }
}

async function defaultCompileExe({ manifestJson, outputExePath, timeoutMs }) {
  const tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'labinstall-exe-'));
  const buildDir = path.join(tempRoot, 'src');
  const publishDir = path.join(tempRoot, 'publish');

  try {
    await fs.promises.mkdir(buildDir, { recursive: true });
    await copyTemplateFiles(buildDir);
    await fs.promises.writeFile(
      path.join(buildDir, 'Assets', 'EmbeddedPackages.json'),
      manifestJson,
      'utf8'
    );

    const publishArgs = [
      'publish',
      path.join(buildDir, 'LabInstall.csproj'),
      '-c',
      'Release',
      '-r',
      'win-x64',
      '--self-contained',
      'true',
      '-o',
      publishDir,
      '--nologo'
    ];

    const env = {
      ...process.env,
      DOTNET_CLI_TELEMETRY_OPTOUT: '1',
      DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1',
      DOTNET_NOLOGO: '1'
    };

    let result;
    try {
      result = await spawnAsync('dotnet', publishArgs, { timeoutMs, env });
    } catch (err) {
      if (err?.code === 'ENOENT') {
        throw new ApiError(
          503,
          '.NET 10 SDK (dotnet) is not available on this server. Please use the PowerShell (.ps1) installer option.'
        );
      }
      throw new ApiError(500, 'Failed to launch the .NET executable builder.');
    }

    if (result.timedOut) {
      throw new ApiError(
        504,
        'Executable compilation timed out. Please retry or use the PowerShell (.ps1) installer option.'
      );
    }

    if (result.code !== 0) {
      throw new ApiError(
        500,
        'Executable compilation failed on the server. Please retry or use the PowerShell (.ps1) installer option.'
      );
    }

    const builtExePath = path.join(publishDir, 'LabInstall.exe');
    if (!fs.existsSync(builtExePath)) {
      throw new ApiError(500, 'Compiled executable artifact was not produced.');
    }

    // Optional code-signing hook when an authorized certificate is configured externally
    const signPfxPath = process.env.LABINSTALL_SIGN_PFX;
    const signToolPath = process.env.LABINSTALL_SIGNTOOL_PATH || 'signtool.exe';
    if (signPfxPath && fs.existsSync(signPfxPath)) {
      const signArgs = ['sign', '/fd', 'SHA256', '/f', signPfxPath];
      if (process.env.LABINSTALL_SIGN_PASSWORD) {
        signArgs.push('/p', process.env.LABINSTALL_SIGN_PASSWORD);
      }
      if (process.env.LABINSTALL_SIGN_TIMESTAMP_URL) {
        signArgs.push('/tr', process.env.LABINSTALL_SIGN_TIMESTAMP_URL, '/td', 'SHA256');
      }
      signArgs.push(builtExePath);

      const signResult = await spawnAsync(signToolPath, signArgs, { timeoutMs: 30_000, env });
      if (signResult.timedOut || signResult.code !== 0) {
        throw new ApiError(500, 'Code signing of the generated executable failed.');
      }
    }

    await fs.promises.mkdir(path.dirname(outputExePath), { recursive: true });
    const tempDest = `${outputExePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.copyFile(builtExePath, tempDest);
    await fs.promises.rename(tempDest, outputExePath);
  } finally {
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
  }
}

export function createExeBuilderService({
  cacheDir = DEFAULT_CACHE_DIR,
  maxConcurrentBuilds = 2,
  buildTimeoutMs = 120_000,
  maxCachedEntries = 10,
  maxCacheBytes = 600 * 1024 * 1024,
  compileExe = defaultCompileExe
} = {}) {
  let activeBuilds = 0;
  const inFlightBuilds = new Map();

  async function pruneCacheIfNeeded(protectedPath) {
    try {
      if (!fs.existsSync(cacheDir)) return;
      const entries = await fs.promises.readdir(cacheDir, { withFileTypes: true });
      const files = [];

      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.exe')) continue;
        const fullPath = path.join(cacheDir, entry.name);
        try {
          const stat = await fs.promises.stat(fullPath);
          files.push({
            fullPath,
            size: stat.size,
            mtimeMs: stat.mtimeMs
          });
        } catch {
          // Ignore file race
        }
      }

      files.sort((a, b) => a.mtimeMs - b.mtimeMs);

      let totalSize = files.reduce((sum, f) => sum + f.size, 0);
      let remainingCount = files.length;

      for (const file of files) {
        const overCount = remainingCount > maxCachedEntries;
        const overSize = totalSize > maxCacheBytes;
        if (!overCount && !overSize) break;
        if (protectedPath && path.resolve(file.fullPath) === path.resolve(protectedPath)) continue;

        try {
          await fs.promises.unlink(file.fullPath);
          totalSize -= file.size;
          remainingCount -= 1;
        } catch {
          // Ignore unlink race
        }
      }
    } catch {
      // Cache pruning errors must never break valid downloads
    }
  }

  function computeCacheKey(packages) {
    const meta = getCatalogMeta();
    const isSignedBuild = Boolean(
      process.env.LABINSTALL_SIGN_PFX && fs.existsSync(process.env.LABINSTALL_SIGN_PFX)
    );
    const canonicalPackages = packages
      .map((p) => ({
        id: p.Id,
        winGetId: p.WinGetId,
        silent: p.Silent
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    const keyPayload = JSON.stringify({
      appVersion: APP_VERSION,
      templateFingerprint: TEMPLATE_FINGERPRINT,
      catalogSchemaVersion: meta.schemaVersion,
      isSignedBuild,
      packages: canonicalPackages
    });
    return crypto.createHash('sha256').update(keyPayload).digest('hex');
  }

  async function buildOrGetCachedExe(rawBody) {
    const packages = validateAndResolveSelections(rawBody);
    const meta = getCatalogMeta();
    const isSignedBuild = Boolean(
      process.env.LABINSTALL_SIGN_PFX && fs.existsSync(process.env.LABINSTALL_SIGN_PFX)
    );
    const cacheKey = computeCacheKey(packages);
    const cachedExePath = path.join(cacheDir, `${cacheKey}.exe`);

    if (fs.existsSync(cachedExePath)) {
      const now = new Date();
      fs.promises.utimes(cachedExePath, now, now).catch(() => {});
      return {
        filename: 'LabInstall.exe',
        exePath: cachedExePath,
        packageCount: packages.length,
        cacheKey,
        cacheStatus: 'HIT'
      };
    }

    if (inFlightBuilds.has(cacheKey)) {
      const exePath = await inFlightBuilds.get(cacheKey);
      return {
        filename: 'LabInstall.exe',
        exePath,
        packageCount: packages.length,
        cacheKey,
        cacheStatus: 'HIT'
      };
    }

    if (activeBuilds >= maxConcurrentBuilds) {
      throw new ApiError(
        503,
        'Executable builder is currently busy with other builds. Please wait a few seconds and retry.'
      );
    }

    const manifestJson = JSON.stringify(
      {
        schemaVersion: meta.schemaVersion,
        generatedAtUtc: new Date().toISOString(),
        isSignedBuild,
        packages
      },
      null,
      2
    );

    activeBuilds++;
    const buildPromise = (async () => {
      try {
        await compileExe({
          manifestJson,
          outputExePath: cachedExePath,
          timeoutMs: buildTimeoutMs,
          packages
        });
        await pruneCacheIfNeeded(cachedExePath);
        return cachedExePath;
      } finally {
        activeBuilds--;
        inFlightBuilds.delete(cacheKey);
      }
    })();

    inFlightBuilds.set(cacheKey, buildPromise);
    const exePath = await buildPromise;

    return {
      filename: 'LabInstall.exe',
      exePath,
      packageCount: packages.length,
      cacheKey,
      cacheStatus: 'MISS'
    };
  }

  return {
    buildOrGetCachedExe,
    getStats: () => ({ activeBuilds, inFlightCount: inFlightBuilds.size })
  };
}
