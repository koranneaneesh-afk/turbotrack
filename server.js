/**
 * TurboTrack server
 * - Serves static game files
 * - Simple login + public leaderboard API (JSON file storage)
 *
 * Run: node server.js
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'data.json');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
};

function loadData() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!data.users) data.users = {};
    if (!data.sessions) data.sessions = {};
    if (!data.times) data.times = [];
    return data;
  } catch (e) {
    return { users: {}, sessions: {}, times: [] };
  }
}
function saveData(data) {
  try { fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2)); } catch (e) { console.error('save error', e.message); }
}
function hashPw(pw) {
  return crypto.createHash('sha256').update(String(pw)).digest('hex');
}
function makeToken() { return crypto.randomBytes(16).toString('hex'); }
function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 50000) req.destroy(); });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}
function cleanName(name) {
  return String(name || '').trim().slice(0, 16).replace(/[^\w\- ]/g, '');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  // API
  if (req.method === 'POST' && pathname === '/api/register') {
    const body = await readBody(req);
    const name = cleanName(body.name);
    const password = String(body.password || '');
    if (name.length < 2) return json(res, 400, { error: 'Name must be at least 2 characters.' });
    if (password.length < 3) return json(res, 400, { error: 'Password must be at least 3 characters.' });
    const data = loadData();
    const key = name.toLowerCase();
    if (data.users[key]) return json(res, 400, { error: 'Name already taken.' });
    data.users[key] = { name, pw: hashPw(password), createdAt: Date.now() };
    const token = makeToken();
    data.sessions[token] = { name, key, at: Date.now() };
    saveData(data);
    return json(res, 200, { ok: true, name, token });
  }

  if (req.method === 'POST' && pathname === '/api/login') {
    const body = await readBody(req);
    const name = cleanName(body.name);
    const password = String(body.password || '');
    const data = loadData();
    const key = name.toLowerCase();
    const user = data.users[key];
    if (!user || user.pw !== hashPw(password)) return json(res, 400, { error: 'Invalid name or password.' });
    const token = makeToken();
    data.sessions[token] = { name: user.name, key, at: Date.now() };
    saveData(data);
    return json(res, 200, { ok: true, name: user.name, token });
  }

  if (req.method === 'POST' && pathname === '/api/time') {
    const body = await readBody(req);
    const token = String(body.token || '');
    const track = String(body.track || '').slice(0, 40);
    const car = String(body.car || '').slice(0, 20);
    const timeMs = Math.round(Number(body.timeMs));
    const data = loadData();
    const session = data.sessions[token];
    if (!session) return json(res, 401, { error: 'Not logged in.' });
    if (!track || !isFinite(timeMs) || timeMs < 10000 || timeMs > 600000) return json(res, 400, { error: 'Invalid time.' });
    // keep best time per user per track
    const key = session.key;
    const existing = data.times.find(t => t.key === key && t.track === track);
    if (!existing) {
      data.times.push({ key, name: session.name, track, car, timeMs, at: Date.now() });
    } else if (timeMs < existing.timeMs) {
      existing.timeMs = timeMs;
      existing.car = car;
      existing.name = session.name;
      existing.at = Date.now();
    }
    // trim
    if (data.times.length > 2000) data.times = data.times.slice(-2000);
    saveData(data);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/leaderboard') {
    const track = String(url.searchParams.get('track') || '');
    const data = loadData();
    let rows = data.times.slice();
    if (track) rows = rows.filter(t => t.track === track);
    rows.sort((a,b) => a.timeMs - b.timeMs);
    rows = rows.slice(0, 20).map((t, i) => ({ rank: i+1, name: t.name, car: t.car, timeMs: t.timeMs, track: t.track }));
    return json(res, 200, { ok: true, rows });
  }

  if (req.method === 'GET' && pathname === '/api/me') {
    const token = String(url.searchParams.get('token') || '');
    const data = loadData();
    const session = data.sessions[token];
    if (!session) return json(res, 200, { ok: true, user: null });
    return json(res, 200, { ok: true, user: { name: session.name } });
  }

  // Static files
  let reqPath = decodeURIComponent(url.pathname);
  if (reqPath === '/') reqPath = '/index.html';
  const safe = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(ROOT, safe);
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log('TurboTrack running at http://localhost:' + PORT);
});

