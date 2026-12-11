/**
 * TurboTrack server
 * - Serves static game files
 * - Minimal WebSocket multiplayer rooms (no external dependencies)
 *
 * Run: node server.js
 * Then open: http://localhost:8787
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8787;
const ROOT = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// rooms: code -> { clients: Map<id, {ws,name,carType,x,y,angle,lap,progress,finished,finishTime}> }
const rooms = new Map();

function send(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  const data = Buffer.from(JSON.stringify(obj));
  const frame = encodeFrame(data);
  try { ws.socket.write(frame); } catch (e) {}
}

function broadcast(roomCode, obj, exceptId) {
  const room = rooms.get(roomCode);
  if (!room) return;
  for (const [id, client] of room.clients) {
    if (exceptId && id === exceptId) continue;
    send(client.ws, obj);
  }
}

function getRoom(code) {
  if (!rooms.has(code)) rooms.set(code, { clients: new Map() });
  return rooms.get(code);
}

function cleanupRoom(code) {
  const room = rooms.get(code);
  if (room && room.clients.size === 0) rooms.delete(code);
}

// --- Minimal WebSocket implementation ---
function encodeFrame(buf) {
  const len = buf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x81; // FIN + text
  return Buffer.concat([header, buf]);
}

function parseFrames(buffer, onMessage) {
  // Returns remaining buffer
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (buffer.length < pos + 2) break;
      len = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (buffer.length < pos + 8) break;
      const big = buffer.readBigUInt64BE(pos);
      len = Number(big);
      pos += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (buffer.length < pos + maskLen + len) break;
    let mask;
    if (masked) {
      mask = buffer.slice(pos, pos + 4);
      pos += 4;
    }
    let payload = buffer.slice(pos, pos + len);
    if (masked) {
      const unmasked = Buffer.alloc(len);
      for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
      payload = unmasked;
    }
    offset = pos + len;

    if (opcode === 0x8) {
      onMessage({ type: 'close' });
      return Buffer.alloc(0);
    } else if (opcode === 0x9) {
      onMessage({ type: 'ping', payload });
    } else if (opcode === 0x1) {
      onMessage({ type: 'text', data: payload.toString('utf8') });
    }
    // ignore others
  }
  return buffer.slice(offset);
}

function acceptWebSocket(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n' +
    '\r\n'
  );

  const ws = { socket, readyState: 1, id: crypto.randomBytes(4).toString('hex'), room: null };
  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    buffer = parseFrames(buffer, (evt) => {
      if (evt.type === 'close') {
        try { socket.end(); } catch (e) {}
      } else if (evt.type === 'ping') {
        // pong
        const payload = evt.payload || Buffer.alloc(0);
        const header = Buffer.alloc(2);
        header[0] = 0x8a; header[1] = payload.length;
        try { socket.write(Buffer.concat([header, payload])); } catch (e) {}
      } else if (evt.type === 'text') {
        handleMessage(ws, evt.data);
      }
    });
  });

  socket.on('close', () => { handleDisconnect(ws); });
  socket.on('end', () => { handleDisconnect(ws); });
  socket.on('error', () => { handleDisconnect(ws); });
}

function handleDisconnect(ws) {
  if (ws.readyState === 3) return;
  ws.readyState = 3;
  const roomCode = ws.room;
  if (roomCode && rooms.has(roomCode)) {
    const room = rooms.get(roomCode);
    room.clients.delete(ws.id);
    broadcast(roomCode, { type: 'left', id: ws.id }, ws.id);
    cleanupRoom(roomCode);
  }
}

function handleMessage(ws, text) {
  let msg;
  try { msg = JSON.parse(text); } catch (e) { return; }
  if (!msg || !msg.type) return;

  if (msg.type === 'join') {
    const roomCode = String(msg.room || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (!roomCode) {
      send(ws, { type: 'error', message: 'Invalid room code.' });
      return;
    }
    // leave old room
    if (ws.room && rooms.has(ws.room)) {
      const old = rooms.get(ws.room);
      old.clients.delete(ws.id);
      broadcast(ws.room, { type: 'left', id: ws.id }, ws.id);
      cleanupRoom(ws.room);
    }
    ws.room = roomCode;
    const room = getRoom(roomCode);
    const player = {
      ws,
      id: ws.id,
      name: String(msg.name || 'Racer').slice(0, 12),
      carType: (msg.carType === 'f1' ? 'f1' : 'gt'),
      x: 0, y: 0, angle: 0, lap: 1, progress: 0, finished: false, finishTime: null
    };
    room.clients.set(ws.id, player);

    // send joined
    send(ws, { type: 'joined', id: ws.id, room: roomCode });

    // send existing players to newcomer
    const others = [];
    for (const [id, c] of room.clients) {
      if (id === ws.id) continue;
      others.push({ id: c.id, name: c.name, carType: c.carType, x: c.x, y: c.y, angle: c.angle, lap: c.lap, progress: c.progress, finished: c.finished, finishTime: c.finishTime });
    }
    if (others.length) send(ws, { type: 'players', players: others });

    // notify others
    broadcast(roomCode, { type: 'state', id: ws.id, name: player.name, carType: player.carType, x: 0, y: 0, angle: 0, lap: 1, progress: 0, finished: false, finishTime: null }, ws.id);
    return;
  }

  if (msg.type === 'state') {
    const roomCode = ws.room;
    if (!roomCode || !rooms.has(roomCode)) return;
    const room = rooms.get(roomCode);
    const p = room.clients.get(ws.id);
    if (!p) return;
    p.name = String(msg.name || p.name).slice(0, 12);
    p.carType = (msg.carType === 'f1' ? 'f1' : 'gt');
    p.x = Number(msg.x) || 0;
    p.y = Number(msg.y) || 0;
    p.angle = Number(msg.angle) || 0;
    p.lap = Number(msg.lap) || 1;
    p.progress = Number(msg.progress) || 0;
    p.finished = !!msg.finished;
    p.finishTime = msg.finishTime != null ? Number(msg.finishTime) : null;
    // broadcast to others
    broadcast(roomCode, {
      type: 'state',
      id: ws.id,
      name: p.name,
      carType: p.carType,
      x: p.x,
      y: p.y,
      angle: p.angle,
      lap: p.lap,
      progress: p.progress,
      finished: p.finished,
      finishTime: p.finishTime
    }, ws.id);
    return;
  }

  if (msg.type === 'start') {
    const roomCode = ws.room;
    if (!roomCode) return;
    broadcast(roomCode, { type: 'start' }, ws.id);
    return;
  }
}

// --- HTTP static server ---
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let reqPath = decodeURIComponent(url.pathname);
  if (reqPath === '/') reqPath = '/index.html';
  const safe = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
  const filePath = path.join(ROOT, safe);

  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  if (req.headers['upgrade'] && req.headers['upgrade'].toLowerCase() === 'websocket') {
    acceptWebSocket(req, socket);
  } else {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  console.log('TurboTrack running at http://localhost:' + PORT);
  console.log('Open this URL on your computer. Friends on the same network can use your LAN IP.');
});
