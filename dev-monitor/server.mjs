// Dev monitor: starts backend + frontend `npm run dev` and serves a dashboard
// with live logs, status and start/stop/restart controls.
// Usage: node dev-monitor/server.mjs   (or double-click dev.cmd in the repo root)
// No dependencies — Node built-ins only.

import { spawn, exec } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.DEV_MONITOR_PORT) || 4000;
const MAX_LINES = 3000;
const isWin = process.platform === 'win32';

const services = {
  backend: { name: 'Backend', cwd: path.join(ROOT, 'backend'), port: 3000, url: 'http://localhost:3000' },
  frontend: { name: 'Frontend', cwd: path.join(ROOT, 'frontend'), port: 5173, url: 'http://localhost:5173' },
};
// Extra things worth watching that this tool does not start itself.
const probes = { db: { name: 'Local DB (Supabase/Docker)', port: 54322 } };

for (const [id, s] of Object.entries(services)) {
  Object.assign(s, { id, proc: null, status: 'stopped', pid: null, startedAt: null, exitCode: null, logs: [], seq: 0, portOpen: false, stopping: false, blocker: null, livePort: null });
}
const probeState = Object.fromEntries(Object.keys(probes).map((k) => [k, false]));

// ---------- SSE ----------
const clients = new Set();
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;
function pushLog(s, text, stream) {
  const lines = text.replace(ANSI, '').split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) continue;
    const entry = { seq: ++s.seq, t: Date.now(), stream, line };
    s.logs.push(entry);
    if (s.logs.length > MAX_LINES) s.logs.shift();
    broadcast('log', { id: s.id, ...entry });
    // "Local: http://localhost:3000" from Next/Vite = the server is up (and on which port).
    const m = stream !== 'system' && line.match(/Local:\s+(http:\/\/localhost:(\d+))/);
    if (m && s.proc) {
      s.url = m[1];
      s.livePort = Number(m[2]);
      if (s.status === 'starting') s.status = 'running';
      pushState();
    }
  }
}

function publicState() {
  const out = { services: {}, probes: {} };
  for (const s of Object.values(services)) {
    out.services[s.id] = { id: s.id, name: s.name, url: s.url, port: s.port, status: s.status, pid: s.pid, startedAt: s.startedAt, exitCode: s.exitCode, portOpen: s.portOpen, blocker: s.blocker };
  }
  for (const [k, p] of Object.entries(probes)) out.probes[k] = { name: p.name, port: p.port, up: probeState[k] };
  return out;
}
const pushState = () => broadcast('state', publicState());

// ---------- port ownership ----------
// Returns { pid, name } of the process listening on `port`, or null.
function portOwner(port) {
  return new Promise((resolve) => {
    if (!isWin) {
      return exec(`lsof -nP -iTCP:${port} -sTCP:LISTEN -t`, (err, out) => {
        const pid = Number(out?.trim().split('\n')[0]);
        resolve(pid ? { pid, name: '' } : null);
      });
    }
    exec('netstat -ano', (err, out) => {
      const line = (out || '').split(/\r?\n/).find((l) => /^\s*TCP.*LISTENING/.test(l) && new RegExp(`:${port}\\s`).test(l));
      const pid = line ? Number(line.trim().split(/\s+/).pop()) : 0;
      if (!pid) return resolve(null);
      exec(`tasklist /FI "PID eq ${pid}" /FO CSV /NH`, (e2, o2) => {
        const name = (o2 || '').split(',')[0]?.replace(/"/g, '').trim();
        resolve({ pid, name: name && !name.startsWith('INFO') ? name : '' });
      });
    });
  });
}

// ---------- process control ----------
async function start(s, { force = false } = {}) {
  if (s.proc || s.status === 'starting') return;
  s.status = 'starting';
  pushState();
  if (await checkPort(s.port)) {
    const owner = await portOwner(s.port);
    const who = owner ? `PID ${owner.pid}${owner.name ? ` (${owner.name})` : ''}` : 'an unknown process';
    if (!force || !owner) {
      s.status = 'port-busy';
      s.blocker = owner;
      pushLog(s, `✖ Port ${s.port} is already used by ${who} — probably a dev server left open in a terminal. Not starting. Use "Free port & start" to kill it.`, 'err');
      return pushState();
    }
    pushLog(s, `Killing ${who} that holds port ${s.port}…`, 'system');
    await killTree(owner.pid);
    for (let i = 0; i < 20 && (await checkPort(s.port)); i++) await new Promise((r) => setTimeout(r, 250));
  }
  s.blocker = null;
  s.url = `http://localhost:${s.port}`;
  s.exitCode = null;
  s.stopping = false;
  pushLog(s, `▶ npm run dev  (in ${path.relative(ROOT, s.cwd)})`, 'system');
  const proc = spawn('npm', ['run', 'dev'], {
    cwd: s.cwd,
    shell: true,
    env: { ...process.env, FORCE_COLOR: '0', BROWSER: 'none' },
    windowsHide: true,
  });
  s.proc = proc;
  s.pid = proc.pid;
  s.startedAt = Date.now();
  proc.stdout.on('data', (d) => pushLog(s, d.toString(), 'out'));
  proc.stderr.on('data', (d) => pushLog(s, d.toString(), 'err'));
  proc.on('error', (e) => pushLog(s, `spawn error: ${e.message}`, 'err'));
  proc.on('exit', (code) => {
    s.proc = null;
    s.pid = null;
    s.livePort = null;
    s.exitCode = code;
    s.status = s.stopping ? 'stopped' : code === 0 ? 'stopped' : 'crashed';
    pushLog(s, `■ process exited (code ${code ?? 'n/a'})`, s.status === 'crashed' ? 'err' : 'system');
    pushState();
  });
  pushState();
}

function killTree(pid) {
  return new Promise((resolve) => {
    if (isWin) exec(`taskkill /pid ${pid} /T /F`, () => resolve());
    else {
      try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch {} }
      resolve();
    }
  });
}

async function stop(s) {
  if (!s.proc) return;
  s.stopping = true;
  s.status = 'stopping';
  pushState();
  const proc = s.proc;
  const exited = new Promise((r) => proc.once('exit', r));
  await killTree(proc.pid);
  await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]);
}

async function restart(s) {
  await stop(s);
  await start(s);
}

// ---------- health probes ----------
// Vite binds to ::1 only, Next to 0.0.0.0 — so try both loopbacks.
async function checkPort(port) {
  return (await checkPortOn(port, '127.0.0.1')) || (await checkPortOn(port, '::1'));
}
function checkPortOn(port, host) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host });
    const done = (ok) => { sock.destroy(); resolve(ok); };
    sock.setTimeout(800, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}
async function probeAll() {
  let changed = false;
  for (const s of Object.values(services)) {
    const open = await checkPort(s.livePort || s.port);
    if (open !== s.portOpen) { s.portOpen = open; changed = true; }
  }
  for (const [k, p] of Object.entries(probes)) {
    const up = await checkPort(p.port);
    if (up !== probeState[k]) { probeState[k] = up; changed = true; }
  }
  if (changed) pushState();
}

// ---------- HTTP ----------
const html = () => fs.readFileSync(path.join(__dirname, 'index.html'));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (url.pathname === '/' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html());
  }

  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: state\ndata: ${JSON.stringify(publicState())}\n\n`);
    for (const s of Object.values(services)) {
      res.write(`event: history\ndata: ${JSON.stringify({ id: s.id, logs: s.logs })}\n\n`);
    }
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  // POST /api/:service/:action   (service = backend|frontend|all)
  const m = url.pathname.match(/^\/api\/(\w+)\/(start|stop|restart|clear|freeport)$/);
  if (m && req.method === 'POST') {
    const [, id, action] = m;
    const targets = id === 'all' ? Object.values(services) : services[id] ? [services[id]] : null;
    if (!targets) { res.writeHead(404); return res.end('unknown service'); }
    await Promise.all(targets.map(async (s) => {
      if (action === 'start') start(s);
      else if (action === 'stop') await stop(s);
      else if (action === 'restart') await restart(s);
      else if (action === 'freeport') { await stop(s); await start(s, { force: true }); }
      else if (action === 'clear') { s.logs = []; broadcast('cleared', { id: s.id }); }
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(publicState()));
  }

  res.writeHead(404);
  res.end('not found');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is busy — the monitor is probably already running. Open http://localhost:${PORT}`);
    process.exit(1);
  }
  throw e;
});

// Only listen on localhost: this page can start/stop processes.
server.listen(PORT, '127.0.0.1', () => {
  const link = `http://localhost:${PORT}`;
  console.log(`Dev monitor: ${link}  (Ctrl+C stops everything)`);
  for (const s of Object.values(services)) start(s);
  setInterval(probeAll, 2000);
  probeAll();
  if (!process.argv.includes('--no-open')) {
    const cmd = isWin ? `start "" "${link}"` : process.platform === 'darwin' ? `open ${link}` : `xdg-open ${link}`;
    exec(cmd);
  }
});

// ---------- shutdown ----------
let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\nStopping services…');
  await Promise.all(Object.values(services).map(stop));
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown); // closing the console window on Windows
