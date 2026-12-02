import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createApp } from '../server/app.js';

process.env.NODE_ENV = 'test';

let server;
let baseUrl;

before(async () => {
  const app = createApp();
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
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('LabInstall Phase 2 & Phase 3 REST API, Installer Generation & Security Tests', () => {
  it('GET /api/health returns service status and security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('content-security-policy')?.includes("script-src 'self'"));

    const body = await res.json();
    assert.equal(body.status, 'ok');
  });

  it('GET /api/categories returns all 7 categories with software counts', async () => {
    const res = await fetch(`${baseUrl}/api/categories`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 7);
    assert.equal(body.categories.length, 7);
    const totalCount = body.categories.reduce((sum, cat) => sum + cat.softwareCount, 0);
    assert.equal(totalCount, 28);
  });

  it('GET /api/software returns verified WinGet metadata for eligible apps and disables unverified/manual ones', async () => {
    const res = await fetch(`${baseUrl}/api/software`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 28);

    const eligible = body.software.filter((s) => s.selectable);
    assert.equal(eligible.length, 25);
    for (const app of eligible) {
      assert.ok(app.wingetId, `Missing wingetId on selectable app ${app.id}`);
      assert.equal(app.wingetSource, 'winget');
    }

    const manual = body.software.filter((s) => !s.selectable);
    assert.deepEqual(
      manual.map((s) => s.id),
      ['apache-server', 'filezilla', 'autocad']
    );
  });

  it('GET /api/software supports search, category, and selectable filters and validates query params', async () => {
    const searchRes = await fetch(`${baseUrl}/api/software?search=python`);
    assert.equal(searchRes.status, 200);
    const searchBody = await searchRes.json();
    assert.deepEqual(
      searchBody.software.map((s) => s.id),
      ['python', 'pycharm']
    );

    const catRes = await fetch(`${baseUrl}/api/software?category=programming`);
    assert.equal(catRes.status, 200);
    const catBody = await catRes.json();
    assert.equal(catBody.total, 3);

    const longSearch = 'a'.repeat(101);
    assert.equal((await fetch(`${baseUrl}/api/software?search=${longSearch}`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/software?category=bad$cat`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/software?selectable=maybe`)).status, 400);
  });

  it('GET /api/software/:id handles valid, missing, and invalid IDs', async () => {
    const okRes = await fetch(`${baseUrl}/api/software/git`);
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.software.wingetId, 'Git.Git');

    assert.equal((await fetch(`${baseUrl}/api/software/does-not-exist`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/software/bad!id`)).status, 400);
  });

  it('GET /api/bundles returns 6 bundles and excludes manual-only apps from selectableSoftwareIds', async () => {
    const res = await fetch(`${baseUrl}/api/bundles`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.total, 6);

    const web = body.bundles.find((b) => b.id === 'web-development');
    assert.ok(web);
    assert.ok(!web.selectableSoftwareIds.includes('apache-server'));
    assert.ok(!web.selectableSoftwareIds.includes('filezilla'));

    const cad = body.bundles.find((b) => b.id === 'engineering-and-cad');
    assert.ok(cad);
    assert.ok(!cad.selectableSoftwareIds.includes('autocad'));
  });

  it('POST /api/installer/generate generates LabInstall.ps1 for valid selections and deduplicates IDs', async () => {
    const res = await fetch(`${baseUrl}/api/installer/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareIds: ['7-zip', 'notepad-plus-plus', 'git', '7-zip']
      })
    });

    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get('content-disposition'),
      'attachment; filename="LabInstall.ps1"'
    );
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-labinstall-package-count'), '3');
    assert.ok(res.headers.get('content-type')?.includes('text/plain'));

    const script = await res.text();
    assert.ok(script.includes('7zip.7zip'));
    assert.ok(script.includes('Notepad++.Notepad++'));
    assert.ok(script.includes('Git.Git'));
    assert.ok(!script.includes('{{LABINSTALL_PACKAGES_JSON}}'));
    assert.ok(!script.includes('Google.Chrome'));
  });

  it('POST /api/installer/generate rejects empty, invalid, unknown, unsupported, malformed, and injection payloads', async () => {
    const invalidPayloads = [
      { softwareIds: [] },
      { softwareIds: ['unknown-app'] },
      { softwareIds: ['apache-server'] },
      { softwareIds: ['filezilla'] },
      { softwareIds: ['autocad'] },
      { softwareIds: ['git; Remove-Item -Recurse C:\\'] },
      { softwareIds: ["7-zip'@; Write-Host 'pwned'"] },
      { softwareIds: ['../data/software.json'] },
      { softwareIds: [123] },
      { softwareIds: 'git' },
      { softwareIds: ['git'], command: 'whoami' },
      { softwareIds: ['git'], url: 'https://evil.example/payload.exe' },
      'not-an-object'
    ];

    for (const payload of invalidPayloads) {
      const res = await fetch(`${baseUrl}/api/installer/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}, got ${res.status}`);
    }

    const malformedJsonRes = await fetch(`${baseUrl}/api/installer/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json'
    });
    assert.equal(malformedJsonRes.status, 400);
  });

  it('Generated LabInstall.ps1 passes PowerShell syntax & simulated -DryRun execution with local log output', async () => {
    const res = await fetch(`${baseUrl}/api/installer/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareIds: ['7-zip', 'notepad-plus-plus', 'git']
      })
    });
    assert.equal(res.status, 200);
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
          env: {
            ...process.env,
            LOCALAPPDATA: tempDir,
            TEMP: tempDir
          },
          timeout: 20000
        }
      );

      assert.ok(output.includes('[SIMULATED DRY-RUN MODE]'));
      assert.ok(output.includes('7-Zip [7zip.7zip]'));
      assert.ok(output.includes('Notepad++ [Notepad++.Notepad++]'));
      assert.ok(output.includes('Git [Git.Git]'));
      assert.ok(output.includes('Processed: 3 | Installed: 3'));

      const logDir = path.join(tempDir, 'LabInstall', 'Logs');
      const logFiles = fs.readdirSync(logDir);
      assert.equal(logFiles.length, 1);
      const logContent = fs.readFileSync(path.join(logDir, logFiles[0]), 'utf8');
      assert.ok(logContent.includes('Mode: SIMULATED DRY-RUN'));
      assert.ok(logContent.includes('WinGetId: 7zip.7zip'));
      assert.ok(logContent.includes('WinGetId: Notepad++.Notepad++'));
      assert.ok(logContent.includes('WinGetId: Git.Git'));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('Blocks access to private files, installer template, backend sources, removed admin/history pages, and path traversal', async () => {
    const blockedPaths = [
      '/server/app.js',
      '/data/software.json',
      '/installer/template.ps1',
      '/package.json',
      '/.gitignore',
      '/.git/config',
      '/README.md',
      '/admin/login.html',
      '/admin/dashboard.html',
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
