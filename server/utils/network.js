import os from 'node:os';

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function parseIpv4Octets(address) {
  if (typeof address !== 'string') return null;
  const match = IPV4_REGEX.exec(address.trim());
  if (!match) return null;
  const octets = match.slice(1).map(Number);
  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return octets;
}

export function isLoopbackIpv4(address) {
  const octets = parseIpv4Octets(address);
  return octets ? octets[0] === 127 : false;
}

export function isLinkLocalIpv4(address) {
  const octets = parseIpv4Octets(address);
  return octets ? octets[0] === 169 && octets[1] === 254 : false;
}

export function isPrivateIpv4(address) {
  const octets = parseIpv4Octets(address);
  if (!octets) return false;
  const [a, b] = octets;

  // 10.0.0.0/8
  if (a === 10) return true;
  // 172.16.0.0/12
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16
  if (a === 192 && b === 168) return true;

  return false;
}

export function getPrivateLanAddresses(networkInterfaces = os.networkInterfaces()) {
  const results = [];
  const seen = new Set();

  for (const [interfaceName, addresses] of Object.entries(networkInterfaces || {})) {
    if (!Array.isArray(addresses)) continue;

    for (const info of addresses) {
      if (!info) continue;
      const isIpv4 = info.family === 'IPv4' || info.family === 4;
      if (!isIpv4 || info.internal) continue;
      if (isLoopbackIpv4(info.address) || isLinkLocalIpv4(info.address)) continue;
      if (!isPrivateIpv4(info.address)) continue;

      if (!seen.has(info.address)) {
        seen.add(info.address);
        results.push({
          interfaceName,
          address: info.address
        });
      }
    }
  }

  return results;
}

export function getLanUrls({ port, networkInterfaces = os.networkInterfaces() }) {
  return getPrivateLanAddresses(networkInterfaces).map((item) => ({
    interfaceName: item.interfaceName,
    address: item.address,
    url: `http://${item.address}:${port}`
  }));
}

export function parseServerConfig({ env = process.env, argv = process.argv } = {}) {
  const lanFlag = Array.isArray(argv) && argv.includes('--lan');
  const rawHost = typeof env.HOST === 'string' && env.HOST.trim() ? env.HOST.trim() : null;
  const host = rawHost || (lanFlag ? '0.0.0.0' : '127.0.0.1');

  let port = 3000;
  if (env.PORT !== undefined && String(env.PORT).trim() !== '') {
    const parsedPort = Number(env.PORT);
    if (!Number.isInteger(parsedPort) || parsedPort < 0 || parsedPort > 65535) {
      throw new Error(`Invalid PORT value "${env.PORT}". Port must be an integer between 1 and 65535.`);
    }
    port = parsedPort;
  }

  const isLanMode = host === '0.0.0.0' || host === '::' || isPrivateIpv4(host);

  return {
    host,
    port,
    isLanMode
  };
}

export function formatListenError(err, { host, port }) {
  if (!err || typeof err !== 'object') {
    return 'Failed to start LabInstall server due to an unknown error.';
  }
  switch (err.code) {
    case 'EADDRINUSE':
      return `Port ${port} is already in use on ${host}. Stop the conflicting application or choose another port (e.g., PORT=3001).`;
    case 'EACCES':
      return `Permission denied while binding to ${host}:${port}. Use a port above 1024 or check system privileges.`;
    case 'EADDRNOTAVAIL':
      return `The configured HOST address (${host}) is not available on this computer.`;
    default:
      return `Unable to start LabInstall server on ${host}:${port}: ${err.message}`;
  }
}
