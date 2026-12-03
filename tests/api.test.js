import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server/app.js';
import { createExeBuilderService } from '../server/services/exeBuilderService.js';
import { createRateLimiter } from '../server/middleware/rateLimit.js';
import { ApiError } from '../server/middleware/errorHandler.js';

process.env.NODE_ENV = 'test';

let server;
let baseUrl;

before(async () => {
  const app = createApp({
    exeRateLimiter: createRateLimiter({ windowMs: 60_000, maxRequests: 100 })
  });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('LabInstall Full-Stack REST API, PowerShell & EXE Builder Tests', () => {
  it('GET /api/health returns service status and security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('content-security-policy')?.includes("script-src 'self'"));

    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.phase, 5);
  });

  it('GET /api/categories and /api/software return verified WinGet metadata', async () => {
    const catRes = await fetch(`${baseUrl}/api/categories`);
    assert.equal(catRes.status, 200);
    const catBody = await catRes.json();
    assert.equal(catBody.total, 7);

    const swRes = await fetch(`${baseUrl}/api/software`);
    assert.equal(swRes.status, 200);
    const swBody = await swRes.json();
    assert.equal(swBody.total, 28);

    const eligible = swBody.software.filter((s) => s.selectable);
    assert.equal(eligible.length, 25);

    const manual = swBody.software.filter((s) => !s.selectable);
    assert.deepEqual(
      manual.map((s) => s.id),
      ['apache-server', 'filezilla', 'autocad']
    );
  });

  it('GET /api/software supports search, category, and selectable filters and validates params', async () => {
    const searchRes = await fetch(`${baseUrl}/api/software?search=python`);
    assert.equal(searchRes.status, 200);
    const searchBody = await searchRes.json();
    assert.deepEqual(
      searchBody.software.map((s) => s.id),
      ['python', 'pycharm']
    );

    assert.equal((await fetch(`${baseUrl}/api/software?search=${'a'.repeat(101)}`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/software?category=bad$cat`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/software?selectable=maybe`)).status, 400);
  });

  it('GET /api/software/:id handles valid, missing, and invalid IDs', async () => {
    const okRes = await fetch(`${baseUrl}/api/software/git`);
    assert.equal(okRes.status, 200);
    assert.equal((await okRes.json()).software.wingetId, 'Git.Git');

    assert.equal((await fetch(`${baseUrl}/api/software/does-not-exist`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/software/bad!id`)).status, 400);
  });

  it('GET /api/bundles returns 6 bundles and excludes manual-only apps', async () => {
    const res = await fetch(`${baseUrl}/api/bundles`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 6);

    const web = body.bundles.find((b) => b.id === 'web-development');
    assert.ok(web);
    assert.ok(!web.selectableSoftwareIds.includes('apache-server'));
    assert.ok(!web.selectableSoftwareIds.includes('filezilla'));
  });

  it('POST /api/installer/generate preserves PowerShell fallback and dry-run log output', async () => {
    const res = await fetch(`${baseUrl}/api/installer/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareIds: ['7-zip', 'notepad-plus-plus', 'git', '7-zip']
      })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="LabInstall.ps1"');
    assert.equal(res.headers.get('x-labinstall-package-count'), '3');

    const scriptText = await res.text();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'labinstall-dryrun-'));
    const scriptPath = path.join(tempDir, 'LabInstall.ps1');
    fs.writeFileSync(scriptPath, scriptText, 'utf8');

    try {
      const output = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, '-DryRun', '-SkipConfirmation'],
        {
          encoding: 'utf8',
          env: { ...process.env, LOCALAPPDATA: tempDir, TEMP: tempDir },
          timeout: 20000
        }
      );
      assert.ok(output.includes('7-Zip [7zip.7zip]'));
      assert.ok(output.includes('Processed: 3 | Installed: 3'));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('POST /api/installer/exe rejects empty, invalid, unknown, unsupported, malformed, and injection payloads', async () => {
    const invalidPayloads = [
      { softwareIds: [] },
      { softwareIds: ['unknown-app'] },
      { softwareIds: ['apache-server'] },
      { softwareIds: ['filezilla'] },
      { softwareIds: ['autocad'] },
      { softwareIds: ['git; Remove-Item -Recurse C:\\'] },
      { softwareIds: ["7-zip'@; Write-Host 'pwned'"] },
      { softwareIds: ['../desktop/LabInstall/Program.cs'] },
      { softwareIds: [123] },
      { softwareIds: 'git' },
      { softwareIds: ['git'], command: 'whoami' },
      { softwareIds: ['git'], url: 'https://evil.example/payload.exe' },
      'not-an-object'
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}`);
    }

    const badJsonRes = await fetch(`${baseUrl}/api/installer/exe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid'
    });
    assert.equal(badJsonRes.status, 400);
  });

  it('POST /api/installer/exe handles concurrency limits, build timeouts, and rate limits safely', async () => {
    const tempCache = fs.mkdtempSync(path.join(os.tmpdir(), 'labinstall-mock-exe-'));
    let releaseFirstBuild;
    const firstBuildGate = new Promise((resolve) => {
      releaseFirstBuild = resolve;
    });

    const slowBuilder = createExeBuilderService({
      cacheDir: tempCache,
      maxConcurrentBuilds: 1,
      compileExe: async ({ outputExePath }) => {
        await firstBuildGate;
        fs.mkdirSync(path.dirname(outputExePath), { recursive: true });
        fs.writeFileSync(outputExePath, Buffer.from('MZ-MOCK-EXE'));
      }
    });

    const testApp = createApp({
      exeBuilder: slowBuilder,
      exeRateLimiter: createRateLimiter({ windowMs: 60_000, maxRequests: 3 })
    });

    const testServer = await new Promise((resolve) => {
      const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const testUrl = `http://127.0.0.1:${testServer.address().port}`;

    try {
      // Request 1 starts building ["git"]
      const req1Promise = fetch(`${testUrl}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareIds: ['git'] })
      });

      await new Promise((r) => setTimeout(r, 40));

      // Request 2 for different selection while maxConcurrentBuilds=1 -> 503 busy
      const req2 = await fetch(`${testUrl}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareIds: ['7-zip'] })
      });
      assert.equal(req2.status, 503);

      releaseFirstBuild();
      const req1 = await req1Promise;
      assert.equal(req1.status, 200);

      // Request 3 hits cached ["git"] -> 200 HIT
      const req3 = await fetch(`${testUrl}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareIds: ['git'] })
      });
      assert.equal(req3.status, 200);
      assert.equal(req3.headers.get('x-labinstall-cache'), 'HIT');

      // Request 4 exceeds maxRequests=3 -> 429 rate limited
      const req4 = await fetch(`${testUrl}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareIds: ['git'] })
      });
      assert.equal(req4.status, 429);

      // Timeout handling test
      const timeoutBuilder = createExeBuilderService({
        cacheDir: tempCache,
        compileExe: async () => {
          throw new ApiError(504, 'Executable compilation timed out.');
        }
      });
      const timeoutApp = createApp({ exeBuilder: timeoutBuilder });
      const timeoutServer = await new Promise((resolve) => {
        const s = timeoutApp.listen(0, '127.0.0.1', () => resolve(s));
      });
      const timeoutRes = await fetch(`http://127.0.0.1:${timeoutServer.address().port}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareIds: ['notepad-plus-plus'] })
      });
      assert.equal(timeoutRes.status, 504);
      timeoutServer.closeAllConnections?.();
      await new Promise((resolve) => timeoutServer.close(resolve));
    } finally {
      testServer.closeAllConnections?.();
      await new Promise((resolve) => testServer.close(resolve));
      fs.rmSync(tempCache, { recursive: true, force: true });
    }
  });

  it('POST /api/installer/exe compiles a real self-contained win-x64 LabInstall.exe and caches identical requests', async () => {
    const res = await fetch(`${baseUrl}/api/installer/exe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareIds: ['7-zip', 'notepad-plus-plus', 'git', '7-zip']
      })
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/octet-stream');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="LabInstall.exe"');
    assert.equal(res.headers.get('x-labinstall-package-count'), '3');

    const buffer = Buffer.from(await res.arrayBuffer());
    // Windows PE executable header magic ("MZ")
    assert.equal(buffer[0], 0x4d);
    assert.equal(buffer[1], 0x5a);
    // Self-contained .NET 10 WinForms single-file executable size (> 10 MB)
    assert.ok(buffer.length > 10_000_000, `Unexpected small EXE size: ${buffer.length}`);

    // Execute the downloaded single-file LabInstall.exe with --verify-manifest to verify startup & embedded packages
    const tempExeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'labinstall-exe-verify-'));
    const tempExePath = path.join(tempExeDir, 'LabInstall.exe');
    fs.writeFileSync(tempExePath, buffer);
    try {
      const verifyOut = execFileSync(tempExePath, ['--verify-manifest'], {
        encoding: 'utf8',
        timeout: 20000
      });
      const verifiedManifest = JSON.parse(verifyOut);
      assert.equal(verifiedManifest.verified, true);
      assert.equal(verifiedManifest.isSignedBuild, false);
      assert.deepEqual(
        verifiedManifest.packages.map((p) => p.WinGetId),
        ['7zip.7zip', 'Notepad++.Notepad++', 'Git.Git']
      );
    } finally {
      fs.rmSync(tempExeDir, { recursive: true, force: true });
    }

    // Second identical request should hit cache immediately
    const cachedRes = await fetch(`${baseUrl}/api/installer/exe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareIds: ['7-zip', 'notepad-plus-plus', 'git']
      })
    });
    assert.equal(cachedRes.status, 200);
    assert.equal(cachedRes.headers.get('x-labinstall-cache'), 'HIT');
  });

  it('Blocks access to private files, desktop C# sources, exe cache, installer template, and path traversal', async () => {
    const blockedPaths = [
      '/server/app.js',
      '/data/software.json',
      '/installer/template.ps1',
      '/desktop/LabInstall/Program.cs',
      '/.exe-cache/sample.exe',
      '/package.json',
      '/.gitignore',
      '/.git/config',
      '/README.md',
      '/admin/login.html',
      '/history.html'
    ];

    for (const p of blockedPaths) {
      const res = await fetch(`${baseUrl}${p}`);
      assert.equal(res.status, 403, `Expected 403 for ${p}, got ${res.status}`);
    }

    const traversalStatus = await new Promise((resolve, reject) => {
      const parsed = new URL(baseUrl);
      const req = http.request(
        {
          hostname: parsed.hostname,
          port: parsed.port,
          path: '/css/../../package.json',
          method: 'GET'
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        }
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(traversalStatus, 403);
  });

  it('Serves all allowlisted HTML pages cleanly without removed academic or admin content', async () => {
    const pages = ['/', '/index.html', '/software.html', '/bundles.html', '/installer.html', '/about.html'];
    for (const page of pages) {
      const res = await fetch(`${baseUrl}${page}`);
      assert.equal(res.status, 200, `Expected 200 for ${page}`);
      const html = await res.text();
      assert.ok(!/Khutri|Bokaro|Polytechnic|admin\/login|history\.html/i.test(html), `Unexpected removed reference on ${page}`);
    }
  });
});
