import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isPrivateIpv4,
  isLinkLocalIpv4,
  isLoopbackIpv4,
  getLanUrls,
  parseServerConfig
} from '../server/utils/network.js';
import { startServer } from '../server/server.js';
import { createApp } from '../server/app.js';
import { createExeBuilderService } from '../server/services/exeBuilderService.js';
import { createRateLimiter } from '../server/middleware/rateLimit.js';

process.env.NODE_ENV = 'test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

describe('LabInstall Phase 5 LAN Deployment, Isolation & Network Security Tests', () => {
  it('parseServerConfig defaults to local mode (127.0.0.1:3000) and supports --lan and HOST/PORT overrides', () => {
    const localCfg = parseServerConfig({ env: {}, argv: ['node', 'server.js'] });
    assert.deepEqual(localCfg, { host: '127.0.0.1', port: 3000, isLanMode: false });

    const lanFlagCfg = parseServerConfig({ env: {}, argv: ['node', 'server.js', '--lan'] });
    assert.deepEqual(lanFlagCfg, { host: '0.0.0.0', port: 3000, isLanMode: true });

    const envOverrideCfg = parseServerConfig({
      env: { HOST: '0.0.0.0', PORT: '4050' },
      argv: ['node', 'server.js']
    });
    assert.deepEqual(envOverrideCfg, { host: '0.0.0.0', port: 4050, isLanMode: true });

    assert.throws(
      () => parseServerConfig({ env: { PORT: '99999' }, argv: [] }),
      /Invalid PORT value/
    );
  });

  it('getLanUrls returns only active private IPv4 URLs and excludes loopback, link-local, public, and IPv6', () => {
    assert.equal(isPrivateIpv4('192.168.1.25'), true);
    assert.equal(isPrivateIpv4('10.0.0.5'), true);
    assert.equal(isPrivateIpv4('172.16.4.12'), true);
    assert.equal(isPrivateIpv4('172.31.255.1'), true);
    assert.equal(isPrivateIpv4('172.32.0.1'), false);
    assert.equal(isPrivateIpv4('8.8.8.8'), false);
    assert.equal(isLoopbackIpv4('127.0.0.1'), true);
    assert.equal(isLinkLocalIpv4('169.254.10.20'), true);

    const fakeInterfaces = {
      'Loopback Pseudo-Interface 1': [
        { address: '127.0.0.1', family: 'IPv4', internal: true },
        { address: '::1', family: 'IPv6', internal: true }
      ],
      'Wi-Fi': [
        { address: '192.168.1.42', family: 'IPv4', internal: false },
        { address: 'fe80::1234', family: 'IPv6', internal: false }
      ],
      'Ethernet': [
        { address: '10.10.2.15', family: 'IPv4', internal: false }
      ],
      'Unconfigured Adapter': [
        { address: '169.254.44.55', family: 'IPv4', internal: false }
      ],
      'Public WAN': [
        { address: '203.0.113.9', family: 'IPv4', internal: false }
      ]
    };

    const urls = getLanUrls({ port: 3000, networkInterfaces: fakeInterfaces });
    assert.deepEqual(urls, [
      { interfaceName: 'Wi-Fi', address: '192.168.1.42', url: 'http://192.168.1.42:3000' },
      { interfaceName: 'Ethernet', address: '10.10.2.15', url: 'http://10.10.2.15:3000' }
    ]);
  });

  it('Starts cleanly in local and LAN modes and reports port conflict errors (EADDRINUSE)', async () => {
    const localStarted = await startServer({
      env: { HOST: '127.0.0.1', PORT: '0' },
      argv: [],
      quiet: true
    });
    assert.equal(localStarted.host, '127.0.0.1');
    assert.equal(localStarted.isLanMode, false);
    assert.ok(localStarted.port > 0);

    try {
      const healthRes = await fetch(`http://127.0.0.1:${localStarted.port}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('access-control-allow-origin'), null);

      // Port conflict check on the occupied port
      await assert.rejects(
        () =>
          startServer({
            env: { HOST: '127.0.0.1', PORT: String(localStarted.port) },
            argv: [],
            quiet: true
          }),
        (err) => {
          assert.equal(err.code, 'EADDRINUSE');
          assert.ok(err.message.includes(`Port ${localStarted.port} is already in use`));
          return true;
        }
      );
    } finally {
      localStarted.server.closeAllConnections?.();
      await new Promise((resolve) => localStarted.server.close(resolve));
    }

    const lanStarted = await startServer({
      env: { PORT: '0' },
      argv: ['node', 'server.js', '--lan'],
      quiet: true
    });
    assert.equal(lanStarted.host, '0.0.0.0');
    assert.equal(lanStarted.isLanMode, true);
    try {
      const res = await fetch(`http://127.0.0.1:${lanStarted.port}/api/software`);
      assert.equal(res.status, 200);
    } finally {
      lanStarted.server.closeAllConnections?.();
      await new Promise((resolve) => lanStarted.server.close(resolve));
    }
  });

  it('Isolates concurrent multi-client EXE selections and enforces cache entry limits', async () => {
    const tempCache = fs.mkdtempSync(path.join(os.tmpdir(), 'labinstall-lan-cache-'));

    const exeBuilder = createExeBuilderService({
      cacheDir: tempCache,
      maxConcurrentBuilds: 4,
      maxCachedEntries: 2,
      compileExe: async ({ manifestJson, outputExePath }) => {
        // Stagger async compilation slightly to simulate overlapping LAN client requests
        await new Promise((r) => setTimeout(r, 25));
        fs.mkdirSync(path.dirname(outputExePath), { recursive: true });
        const payload = Buffer.from(`MZ-MOCK:${manifestJson}`);
        const tmp = `${outputExePath}.${Math.random()}.tmp`;
        fs.writeFileSync(tmp, payload);
        fs.renameSync(tmp, outputExePath);
      }
    });

    const app = createApp({
      exeBuilder,
      exeRateLimiter: createRateLimiter({ windowMs: 60_000, maxRequests: 20 })
    });

    const srv = await new Promise((resolve) => {
      const s = app.listen(0, '0.0.0.0', () => resolve(s));
    });
    const base = `http://127.0.0.1:${srv.address().port}`;

    try {
      const [resA, resB] = await Promise.all([
        fetch(`${base}/api/installer/exe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ softwareIds: ['git'] })
        }),
        fetch(`${base}/api/installer/exe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ softwareIds: ['7-zip', 'notepad-plus-plus'] })
        })
      ]);

      assert.equal(resA.status, 200);
      assert.equal(resB.status, 200);

      const textA = await resA.text();
      const textB = await resB.text();

      assert.ok(textA.includes('Git.Git'));
      assert.ok(!textA.includes('7zip.7zip'));
      assert.ok(textB.includes('7zip.7zip'));
      assert.ok(textB.includes('Notepad++.Notepad++'));
      assert.ok(!textB.includes('Git.Git'));

      // Third distinct selection triggers cache pruning (maxCachedEntries: 2)
      const resC = await fetch(`${base}/api/installer/exe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareIds: ['python'] })
      });
      assert.equal(resC.status, 200);

      const cachedFiles = fs.readdirSync(tempCache).filter((f) => f.endsWith('.exe'));
      assert.ok(cachedFiles.length <= 2, `Expected <= 2 cached EXE files, found ${cachedFiles.length}`);
    } finally {
      srv.closeAllConnections?.();
      await new Promise((resolve) => srv.close(resolve));
      fs.rmSync(tempCache, { recursive: true, force: true });
    }
  });

  it('Uses relative URLs in all frontend JS and HTML files without hardcoded localhost or 127.0.0.1', () => {
    const jsDir = path.join(PROJECT_ROOT, 'js');
    const jsFiles = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js'));
    for (const file of jsFiles) {
      const content = fs.readFileSync(path.join(jsDir, file), 'utf8');
      assert.ok(!/localhost|127\.0\.0\.1/i.test(content), `Found hardcoded host in js/${file}`);
    }

    const htmlFiles = fs.readdirSync(PROJECT_ROOT).filter((f) => f.endsWith('.html'));
    for (const file of htmlFiles) {
      const content = fs.readFileSync(path.join(PROJECT_ROOT, file), 'utf8');
      assert.ok(!/localhost|127\.0\.0\.1/i.test(content), `Found hardcoded host in ${file}`);
    }
  });
});
