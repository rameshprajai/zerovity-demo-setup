#!/usr/bin/env node
'use strict';

/**
 * zerovity-console - run a shared Zerovity Agent Console (hub).
 *
 * Every machine / project / agent session that is configured with this hub's address sends its events
 * here; each session appears as its own tab on the dashboard.
 *
 *   npx zerovity-console                       listen on all interfaces, generate an access token
 *   npx zerovity-console --port 9000 --token s3cret --data /var/lib/zerovity-console
 *   npx zerovity-console --local               loopback only (no token needed), for trying it out
 *
 * Flags: --port <n> (8787)  --host <addr> (0.0.0.0)  --token <secret>  --data <dir> (~/.zerovity-console)  --open  --local
 */

const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const argv = process.argv.slice(2);
const flag = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const has = n => argv.includes(n);

if (has('--help') || has('-h')) {
  process.stdout.write(`zerovity-console - shared Agent Console (hub)

  --port <n>      port (default 8787)
  --host <addr>   bind address (default 0.0.0.0; use --local for loopback only)
  --token <s>     access token (default: generated and printed; env ZEROVITY_CONSOLE_TOKEN)
  --data <dir>    where history is kept (default ~/.zerovity-console)
  --open          open the dashboard in a browser
  --local         bind 127.0.0.1, no token
`);
  process.exit(0);
}

const port = parseInt(flag('--port') || process.env.ZEROVITY_CONSOLE_PORT || '8787', 10);
const local = has('--local');
const host = local ? '127.0.0.1' : (flag('--host') || '0.0.0.0');
const loopback = /^(127\.|localhost$|::1$)/.test(host);
let token = (flag('--token') || process.env.ZEROVITY_CONSOLE_TOKEN || '').trim();
let generated = false;
if (!loopback && !token) { token = crypto.randomBytes(18).toString('base64url'); generated = true; }

// Addresses people can actually use to reach this machine.
const addrs = [];
if (!loopback) {
  if (host !== '0.0.0.0' && host !== '::') addrs.push(host);
  else for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
}
const primary = addrs[0] || 'localhost';

const line = '-'.repeat(64);
process.stdout.write(`\n${line}\n  Zerovity Agent Console (hub)\n${line}\n`);
process.stdout.write(`  Dashboard : http://${primary}:${port}/${token ? '#token=' + token : ''}\n`);
if (addrs.length > 1) process.stdout.write(`  Also on   : ${addrs.slice(1).map(a => `http://${a}:${port}/`).join(', ')}\n`);
if (token) {
  process.stdout.write(`  Token     : ${token}${generated ? '   (generated - keep it; it is not stored)' : ''}\n`);
  process.stdout.write('\n  Connect a project (answer "Remote" when the installer asks where the dashboard runs):\n');
  process.stdout.write(`      address ${primary}:${port}\n      token   ${token}\n`);
  process.stdout.write('  or without reinstalling:\n');
  process.stdout.write(`      ZEROVITY_CONSOLE_URL=http://${primary}:${port} ZEROVITY_CONSOLE_TOKEN=${token}\n`);
  process.stdout.write('  Traffic is plain HTTP: keep the hub on a trusted network or put it behind a TLS proxy.\n');
}
process.stdout.write(`${line}\n\n`);

const server = path.join(__dirname, '..', 'templates', 'console', 'server.js');
const child = spawn(process.execPath, [
  server, '--hub', '--host', host, '--port', String(port),
  ...(token ? ['--token', token] : []),
  ...(flag('--data') ? ['--data', flag('--data')] : []),
  ...(has('--open') ? ['--open'] : []),
], { stdio: 'inherit' });
child.on('exit', code => process.exit(code === null ? 1 : code));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
