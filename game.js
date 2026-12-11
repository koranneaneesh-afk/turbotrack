(() => {
  'use strict';

  // ------------------------------------------------------------
  // TURBOTRACK - lightweight top-down GT/F1 racer
  // Optimized for low-end devices: Canvas 2D, no deps, no GC in loop
  // ------------------------------------------------------------

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  const W = 1280;
  const H = 720;
  canvas.width = W;
  canvas.height = H;

  // UI
  const hudPos = document.getElementById('hud-pos');
  const hudLap = document.getElementById('hud-lap');
  const hudTime = document.getElementById('hud-time');
  const hudSpeed = document.getElementById('hud-speed');
  const hudBest = document.getElementById('hud-best');
  const hudRoom = document.getElementById('hud-room');
  const roomPill = document.getElementById('room-pill');
  const menu = document.getElementById('menu');
  const resultsEl = document.getElementById('results');
  const resultsTitle = document.getElementById('results-title');
  const resultsList = document.getElementById('results-list');
  const menuNote = document.getElementById('menu-note');
  const netStatus = document.getElementById('net-status');
  const joinRow = document.getElementById('join-row');
  const roomCodeInput = document.getElementById('room-code-input');
  const playerNameInput = document.getElementById('player-name');

  // Track definition (world coordinates, centered around 0,0)
  // Simple stadium/rounded-rectangle track.
  const TRACK = {
    cx: 0, cy: 0,
    outerW: 1500, outerH: 900, outerR: 320,
    innerW: 860, innerH: 360, innerR: 140,
    startX: 0, startY: 280, // start/finish line (bottom straight, center)
    startAngle: 0,          // facing right
    laps: 3
  };

  // Car specs
  const SPECS = {
    gt: { name: 'GT', maxSpeed: 7.2, accel: 0.115, brake: 0.18, friction: 0.985, turn: 0.032, grip: 0.92, color: '#2f9a73', body: '#3dbb8d' },
    f1: { name: 'F1', maxSpeed: 9.2, accel: 0.155, brake: 0.22, friction: 0.988, turn: 0.026, grip: 0.88, color: '#e05a3a', body: '#ff6d4a' }
  };

  // State
  let state = {
    mode: 'solo', // solo | host | join
    carType: 'gt',
    name: 'Racer',
    running: false,
    finished: false,
    raceStartMs: 0,
    lastFrameMs: 0,
    acc: 0,
    cameraX: 0,
    cameraY: 0,
    player: null,
    cars: [],
    roomCode: '',
    ws: null,
    netId: null,
    remotePlayers: {}, // id -> {name,carType,x,y,angle,lap,progress,finished,finishTime,color}
    connected: false,
    host: false
  };

  const keys = Object.create(null);
  const touch = { left: false, right: false, gas: false, brake: false };

  // Pre-rendered track layer
  let trackLayer = null;
  let trackLayerW = 0;
  let trackLayerH = 0;
  let trackOffsetX = 0;
  let trackOffsetY = 0;

  // Utility
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function makeId() { return Math.random().toString(36).slice(2, 10); }
  function makeRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 5; i++) s += chars[(Math.random() * chars.length) | 0];
    return s;
  }
  function fmtTime(ms) {
    if (ms == null || ms < 0) return '--:--.---';
    const total = Math.floor(ms);
    const m = Math.floor(total / 60000);
    const s = Math.floor((total % 60000) / 1000);
    const mil = total % 1000;
    return m + ':' + String(s).padStart(2, '0') + '.' + String(mil).padStart(3, '0');
  }
  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  // Rounded-rect SDF-ish check (inside rounded rectangle)
  function insideRoundRect(px, py, cx, cy, w, h, r) {
    const hx = w / 2 - r;
    const hy = h / 2 - r;
    const dx = Math.abs(px - cx);
    const dy = Math.abs(py - cy);
    if (dx > w / 2 || dy > h / 2) return false;
    if (dx <= hx || dy <= hy) return true;
    const ex = dx - hx;
    const ey = dy - hy;
    return (ex * ex + ey * ey) <= r * r;
  }

  function onTrack(x, y) {
    const insideOuter = insideRoundRect(x, y, TRACK.cx, TRACK.cy, TRACK.outerW, TRACK.outerH, TRACK.outerR);
    const insideInner = insideRoundRect(x, y, TRACK.cx, TRACK.cy, TRACK.innerW, TRACK.innerH, TRACK.innerR);
    return insideOuter && !insideInner;
  }

  // Closest progress around track (0..1) based on angle around center + lane offset heuristic
  function trackProgress(x, y) {
    // Use angle around center mapped to 0..1; start/finish is at bottom middle facing right.
    // Start line is at (0, 280). Angle of that point is atan2(280,0)=PI/2 (pointing down).
    const a = Math.atan2(y - TRACK.cy, x - TRACK.cx); // -PI..PI
    const startA = Math.atan2(TRACK.startY - TRACK.cy, TRACK.startX - TRACK.cx); // PI/2
    let delta = a - startA;
    if (delta < 0) delta += Math.PI * 2;
    return delta / (Math.PI * 2); // 0..1 clockwise-ish
  }

  // Build static track layer once
  function buildTrackLayer() {
    const margin = 120;
    trackLayerW = TRACK.outerW + margin * 2;
    trackLayerH = TRACK.outerH + margin * 2;
    trackOffsetX = -TRACK.outerW / 2 - margin;
    trackOffsetY = -TRACK.outerH / 2 - margin;
    const c = document.createElement('canvas');
    c.width = trackLayerW;
    c.height = trackLayerH;
    const g = c.getContext('2d');

    function rr(x, y, w, h, r) {
      const x0 = x - w / 2, y0 = y - h / 2;
      g.beginPath();
      g.moveTo(x0 + r, y0);
      g.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
      g.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
      g.arcTo(x0, y0 + h, x0, y0, r);
      g.arcTo(x0, y0, x0 + w, y0, r);
      g.closePath();
    }

    const ox = -trackOffsetX;
    const oy = -trackOffsetY;

    // Grass background
    g.fillStyle = '#6ea36a';
    g.fillRect(0, 0, trackLayerW, trackLayerH);

    // Subtle grass patches (cheap)
    g.fillStyle = '#679a63';
    for (let i = 0; i < 18; i++) {
      const px = (i * 137) % trackLayerW;
      const py = (i * 89) % trackLayerH;
      g.fillRect(px, py, 120, 70);
    }

    // Outer barrier
    rr(ox, oy, TRACK.outerW + 40, TRACK.outerH + 40, TRACK.outerR + 20);
    g.fillStyle = '#d8d2c8';
    g.fill();

    // Asphalt
    rr(ox, oy, TRACK.outerW, TRACK.outerH, TRACK.outerR);
    g.fillStyle = '#5e6765';
    g.fill();

    // Inner grass/infield
    rr(ox, oy, TRACK.innerW, TRACK.innerH, TRACK.innerR);
    g.fillStyle = '#78ad72';
    g.fill();

    // Inner barrier
    rr(ox, oy, TRACK.innerW - 24, TRACK.innerH - 24, Math.max(20, TRACK.innerR - 12));
    g.strokeStyle = '#e6dfd4';
    g.lineWidth = 10;
    g.stroke();

    // Track edge lines
    rr(ox, oy, TRACK.outerW - 18, TRACK.outerH - 18, Math.max(20, TRACK.outerR - 9));
    g.strokeStyle = '#d7ddd9';
    g.lineWidth = 4;
    g.stroke();
    rr(ox, oy, TRACK.innerW + 18, TRACK.innerH + 18, TRACK.innerR + 9);
    g.strokeStyle = '#d7ddd9';
    g.lineWidth = 4;
    g.stroke();

    // Dashed center line (approximate by drawing along four sides + arcs is complex; use simple markers)
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 2;
    g.setLineDash([14, 14]);
    rr(ox, oy, (TRACK.outerW + TRACK.innerW) / 2, (TRACK.outerH + TRACK.innerH) / 2, (TRACK.outerR + TRACK.innerR) / 2);
    g.stroke();
    g.setLineDash([]);

    // Start/finish line (bottom straight)
    const startY = oy + TRACK.startY;
    const startX = ox + TRACK.startX;
    g.save();
    g.translate(startX, startY);
    // checker
    const bw = 12, bh = 12;
    const cols = 2, rows = 8;
    const totalW = cols * bw;
    const totalH = rows * bh;
    for (let r = 0; r < rows; r++) {
      for (let c2 = 0; c2 < cols; c2++) {
        g.fillStyle = ((r + c2) % 2 === 0) ? '#f5f5f5' : '#1e1e1e';
        g.fillRect(-totalW / 2 + c2 * bw, -totalH / 2 + r * bh, bw, bh);
      }
    }
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.strokeRect(-totalW / 2 - 2, -totalH / 2 - 2, totalW + 4, totalH + 4);
    g.restore();

    // Grandstand decoration (low poly)
    g.fillStyle = '#8a8f95';
    g.fillRect(ox - 170, oy + TRACK.outerH / 2 + 28, 340, 50);
    g.fillStyle = '#6f767d';
    g.fillRect(ox - 170, oy + TRACK.outerH / 2 + 18, 340, 12);
    g.fillStyle = '#b24a42';
    for (let i = 0; i < 10; i++) g.fillRect(ox - 155 + i * 32, oy + TRACK.outerH / 2 + 34, 18, 10);

    // Trees (simple circles) for vibe
    const treeSpots = [
      [-900,-560],[-700,-560],[-500,-560],[500,-560],[700,-560],[900,-560],
      [-900,560],[-700,560],[500,560],[700,560],[900,560],
      [-860,-200],[-860,0],[-860,200],[860,-200],[860,0],[860,200]
    ];
    for (let i = 0; i < treeSpots.length; i++) {
      const tx = ox + treeSpots[i][0];
      const ty = oy + treeSpots[i][1];
      g.fillStyle = '#4f8e56';
      g.beginPath(); g.arc(tx, ty, 26, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6ab06b';
      g.beginPath(); g.arc(tx - 6, ty - 5, 16, 0, Math.PI * 2); g.fill();
    }

    trackLayer = c;
  }
  // ------------------------------------------------------------
  // Car
  // ------------------------------------------------------------
  function createCar(opts) {
    const spec = SPECS[opts.carType] || SPECS.gt;
    return {
      id: opts.id || makeId(),
      name: opts.name || 'Racer',
      carType: opts.carType || 'gt',
      spec: spec,
      x: opts.x || TRACK.startX,
      y: opts.y || TRACK.startY,
      angle: opts.angle != null ? opts.angle : TRACK.startAngle,
      vx: 0,
      vy: 0,
      speed: 0,
      steer: 0,
      throttle: 0,
      brake: 0,
      lap: 1,
      progress: 0,
      lastProgress: 0,
      crossedHalf: false,
      finished: false,
      finishTime: null,
      bestLap: null,
      lapStartMs: 0,
      totalTime: 0,
      isPlayer: !!opts.isPlayer,
      isBot: !!opts.isBot,
      aiTarget: 0,
      aiSkill: opts.aiSkill || 0.85,
      color: opts.color || spec.color,
      body: opts.body || spec.body,
      offtrack: false
    };
  }

  function resetCar(car, index) {
    // Grid positions around start line
    const row = Math.floor(index / 2);
    const col = index % 2;
    const offsetBack = row * 70;
    const offsetSide = (col === 0 ? -26 : 26);
    // Start facing right on bottom straight
    car.x = TRACK.startX - offsetBack;
    car.y = TRACK.startY + offsetSide;
    car.angle = 0;
    car.vx = 0; car.vy = 0; car.speed = 0;
    car.lap = 1;
    car.progress = trackProgress(car.x, car.y);
    car.lastProgress = car.progress;
    car.crossedHalf = false;
    car.finished = false;
    car.finishTime = null;
    car.bestLap = null;
    car.lapStartMs = 0;
    car.throttle = 0; car.brake = 0; car.steer = 0;
  }

  function updateCar(car, dt, input) {
    if (car.finished) {
      // slow to stop after finish
      car.speed *= 0.96;
      car.x += Math.cos(car.angle) * car.speed;
      car.y += Math.sin(car.angle) * car.speed;
      return;
    }

    const spec = car.spec;
    let throttle = input.throttle ? 1 : 0;
    let brake = input.brake ? 1 : 0;
    let steerInput = 0;
    if (input.left) steerInput -= 1;
    if (input.right) steerInput += 1;

    const on = onTrack(car.x, car.y);
    car.offtrack = !on;
    const surfaceMax = on ? spec.maxSpeed : spec.maxSpeed * 0.45;
    const surfaceGrip = on ? spec.grip : 0.75;
    const surfaceAccel = on ? spec.accel : spec.accel * 0.45;

    if (throttle) car.speed += surfaceAccel;
    if (brake) car.speed -= spec.brake;
    // natural friction
    car.speed *= spec.friction;
    if (!throttle && !brake) car.speed *= 0.992;
    if (car.speed > surfaceMax) car.speed = lerp(car.speed, surfaceMax, 0.08);
    if (car.speed < -2.2) car.speed = -2.2;

    // Steering: stronger at low speed, reduced at very high speed
    const speedFactor = clamp(Math.abs(car.speed) / spec.maxSpeed, 0, 1);
    const turnScale = (0.55 + 0.75 * speedFactor) * (0.75 + (1 - speedFactor) * 0.25);
    const turn = steerInput * spec.turn * turnScale * (car.speed >= 0 ? 1 : -1);
    // Only turn when moving
    if (Math.abs(car.speed) > 0.05) car.angle += turn;

    // Drift / grip feel (simple): nudge velocity toward facing direction
    const fx = Math.cos(car.angle) * car.speed;
    const fy = Math.sin(car.angle) * car.speed;
    car.vx = lerp(car.vx, fx, 1 - surfaceGrip);
    car.vy = lerp(car.vy, fy, 1 - surfaceGrip);
    // But for stability keep mostly direct
    car.vx = lerp(car.vx, fx, 0.35);
    car.vy = lerp(car.vy, fy, 0.35);

    car.x += car.vx;
    car.y += car.vy;

    // Soft wall collision: push out of inner/outer barriers
    resolveWalls(car);

    // Progress / lap tracking
    const prev = car.lastProgress;
    const now = trackProgress(car.x, car.y);
    car.progress = now;

    // Crossed half-way marker (around progress 0.45-0.6)
    if (!car.crossedHalf && prev < 0.5 && now >= 0.5) {
      car.crossedHalf = true;
    }
    // Lap completion when crossing start line going forward (wrap from high to low)
    if (car.crossedHalf && prev > 0.85 && now < 0.15) {
      car.lap += 1;
      car.crossedHalf = false;
      const nowMs = performance.now();
      if (car.lapStartMs > 0) {
        const lapTime = nowMs - car.lapStartMs;
        if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
      }
      car.lapStartMs = nowMs;
      if (car.lap > TRACK.laps) {
        car.finished = true;
        car.finishTime = performance.now() - state.raceStartMs;
        car.lap = TRACK.laps;
      }
    }
    car.lastProgress = now;
  }

  function resolveWalls(car) {
    // Keep car between outer and inner rounded rects.
    // Simple approach: if outside outer, push toward center; if inside inner, push away.
    const x = car.x, y = car.y;
    const cx = TRACK.cx, cy = TRACK.cy;
    if (!insideRoundRect(x, y, cx, cy, TRACK.outerW - 20, TRACK.outerH - 20, TRACK.outerR - 10)) {
      // push inward
      const dx = x - cx, dy = y - cy;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      car.x -= (dx / len) * 2.5;
      car.y -= (dy / len) * 2.5;
      car.speed *= 0.96;
      car.vx *= 0.8; car.vy *= 0.8;
    }
    if (insideRoundRect(x, y, cx, cy, TRACK.innerW + 20, TRACK.innerH + 20, TRACK.innerR + 10)) {
      // push outward
      const dx = x - cx, dy = y - cy;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      car.x += (dx / len) * 2.5;
      car.y += (dy / len) * 2.5;
      car.speed *= 0.96;
      car.vx *= 0.8; car.vy *= 0.8;
    }
  }
  // ------------------------------------------------------------
  // AI waypoints (middle line around track)
  // ------------------------------------------------------------
  const WAYPOINTS = [];
  function buildWaypoints() {
    WAYPOINTS.length = 0;
    // Build a rounded-rectangle path in the middle of track
    const midW = (TRACK.outerW + TRACK.innerW) / 2;
    const midH = (TRACK.outerH + TRACK.innerH) / 2;
    const midR = (TRACK.outerR + TRACK.innerR) / 2;
    const pts = [];
    const hw = midW / 2, hh = midH / 2, r = midR;
    // Top edge left->right
    for (let i = 0; i <= 20; i++) pts.push([-hw + r + (hw - r) * 2 * (i / 20), -hh]);
    // Top-right corner
    for (let i = 1; i <= 10; i++) { const a = -Math.PI/2 + (Math.PI/2) * (i/10); pts.push([hw - r + Math.cos(a)*r, -hh + r + Math.sin(a)*r]); }
    // Right edge top->bottom
    for (let i = 1; i <= 16; i++) pts.push([hw, -hh + r + (hh - r) * 2 * (i / 16)]);
    // Bottom-right corner
    for (let i = 1; i <= 10; i++) { const a = 0 + (Math.PI/2) * (i/10); pts.push([hw - r + Math.cos(a)*r, hh - r + Math.sin(a)*r]); }
    // Bottom edge right->left
    for (let i = 1; i <= 20; i++) pts.push([hw - r - (hw - r) * 2 * (i / 20), hh]);
    // Bottom-left corner
    for (let i = 1; i <= 10; i++) { const a = Math.PI/2 + (Math.PI/2) * (i/10); pts.push([-hw + r + Math.cos(a)*r, hh - r + Math.sin(a)*r]); }
    // Left edge bottom->top
    for (let i = 1; i <= 16; i++) pts.push([-hw, hh - r - (hh - r) * 2 * (i / 16)]);
    // Top-left corner
    for (let i = 1; i <= 10; i++) { const a = Math.PI + (Math.PI/2) * (i/10); pts.push([-hw + r + Math.cos(a)*r, -hh + r + Math.sin(a)*r]); }

    // Rotate/shift points so that start is near bottom middle facing right (index 0 near start line)
    // Our start is at (0, TRACK.startY) facing right. Find closest point.
    let bestI = 0, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i][0] - TRACK.startX;
      const dy = pts[i][1] - TRACK.startY;
      const d = dx*dx + dy*dy;
      if (d < bestD) { bestD = d; bestI = i; }
    }
    for (let i = 0; i < pts.length; i++) {
      const p = pts[(bestI + i) % pts.length];
      WAYPOINTS.push({ x: p[0], y: p[1] });
    }
  }

  function updateBot(car) {
    if (car.finished) { updateCar(car, 1/60, { throttle: false, brake: false, left: false, right: false }); return; }
    // pick target waypoint ahead
    let target = WAYPOINTS[car.aiTarget];
    if (!target) { car.aiTarget = 0; target = WAYPOINTS[0]; }
    const dx = target.x - car.x;
    const dy = target.y - car.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 90) {
      car.aiTarget = (car.aiTarget + 1) % WAYPOINTS.length;
      target = WAYPOINTS[car.aiTarget];
    }
    const desired = Math.atan2(target.y - car.y, target.x - car.x);
    let diff = normalizeAngle(desired - car.angle);
    // small randomness/skill
    const skill = car.aiSkill;
    const steerLeft = diff < -0.04;
    const steerRight = diff > 0.04;
    // slow down for sharp turns
    const sharp = Math.abs(diff);
    const wantSpeed = car.spec.maxSpeed * (sharp > 0.6 ? 0.55 : sharp > 0.35 ? 0.72 : 0.92) * skill;
    const throttle = car.speed < wantSpeed;
    const brake = car.speed > wantSpeed + 0.8;
    updateCar(car, 1/60, { throttle, brake, left: steerLeft, right: steerRight });
  }

  // ------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------
  function draw() {
    const player = state.player;
    // Camera follows player
    if (player) {
      state.cameraX = lerp(state.cameraX, player.x, 0.12);
      state.cameraY = lerp(state.cameraY, player.y, 0.12);
    }

    ctx.fillStyle = '#6ea36a';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2 - state.cameraX, H / 2 - state.cameraY);

    // Draw track layer
    if (trackLayer) {
      ctx.drawImage(trackLayer, trackOffsetX, trackOffsetY);
    }

    // Draw remote players (multiplayer)
    const remotes = state.remotePlayers;
    for (const id in remotes) {
      const rp = remotes[id];
      if (id === state.netId) continue;
      drawCarSprite(rp.x, rp.y, rp.angle, rp.carType || 'gt', rp.name || 'Friend', false);
    }

    // Draw bots and player
    for (let i = 0; i < state.cars.length; i++) {
      const c = state.cars[i];
      drawCarSprite(c.x, c.y, c.angle, c.carType, c.name, c.isPlayer);
    }

    ctx.restore();

    // Minimap
    drawMinimap();

    // Finish overlay hint
    if (state.player && state.player.finished && !state._resultsShown) {
      // handled by showResults
    }
  }

  function drawCarSprite(x, y, angle, carType, name, isPlayer) {
    const spec = SPECS[carType] || SPECS.gt;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(-18, -8, 38, 20);

    if (carType === 'f1') {
      // F1: long and narrow
      // rear wing
      ctx.fillStyle = '#1f1f1f';
      ctx.fillRect(-22, -11, 5, 22);
      // body
      ctx.fillStyle = spec.body;
      ctx.fillRect(-16, -6, 34, 12);
      // nose
      ctx.fillStyle = spec.color;
      ctx.fillRect(12, -3, 12, 6);
      // front wing
      ctx.fillStyle = '#1f1f1f';
      ctx.fillRect(22, -13, 4, 26);
      // cockpit
      ctx.fillStyle = '#1a1f24';
      ctx.fillRect(-2, -4, 10, 8);
      // wheels
      ctx.fillStyle = '#111';
      ctx.fillRect(-12, -13, 10, 5);
      ctx.fillRect(-12, 8, 10, 5);
      ctx.fillRect(8, -13, 8, 5);
      ctx.fillRect(8, 8, 8, 5);
    } else {
      // GT: wider
      // body
      ctx.fillStyle = spec.body;
      roundRect(ctx, -18, -11, 38, 22, 5);
      ctx.fill();
      // roof
      ctx.fillStyle = spec.color;
      roundRect(ctx, -8, -8, 16, 16, 4);
      ctx.fill();
      // windshield
      ctx.fillStyle = '#cfe7f2';
      ctx.fillRect(4, -6, 5, 12);
      // lights
      ctx.fillStyle = '#ffe88a';
      ctx.fillRect(16, -8, 3, 4);
      ctx.fillRect(16, 4, 3, 4);
      ctx.fillStyle = '#e05a4a';
      ctx.fillRect(-18, -8, 2, 4);
      ctx.fillRect(-18, 4, 2, 4);
      // wheels
      ctx.fillStyle = '#111';
      ctx.fillRect(-14, -14, 10, 4);
      ctx.fillRect(-14, 10, 10, 4);
      ctx.fillRect(6, -14, 10, 4);
      ctx.fillRect(6, 10, 10, 4);
    }

    ctx.restore();

    // Name tag
    ctx.save();
    ctx.translate(x, y);
    ctx.font = 'bold 11px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isPlayer ? '#ffffff' : '#e8f2ee';
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 3;
    ctx.strokeText(name, 0, -24);
    ctx.fillText(name, 0, -24);
    ctx.restore();
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  function drawMinimap() {
    const mw = 180, mh = 110;
    const mx = W - mw - 18;
    const my = H - mh - 18;
    const scale = Math.min((mw - 16) / TRACK.outerW, (mh - 16) / TRACK.outerH);
    const ox = mx + mw / 2;
    const oy = my + mh / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(16,22,20,0.6)';
    roundRect(ctx, mx, my, mw, mh, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.stroke();

    // track outline
    ctx.strokeStyle = '#aeb8b4';
    ctx.lineWidth = 4;
    roundedRectStroke(ctx, ox, oy, TRACK.outerW * scale, TRACK.outerH * scale, TRACK.outerR * scale);
    ctx.strokeStyle = '#7a8a84';
    roundedRectStroke(ctx, ox, oy, TRACK.innerW * scale, TRACK.innerH * scale, TRACK.innerR * scale);

    function dot(car, color, r) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(ox + car.x * scale, oy + car.y * scale, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < state.cars.length; i++) {
      const c = state.cars[i];
      if (c.isPlayer) continue;
      dot(c, '#f2c66d', 2.5);
    }
    // remotes
    for (const id in state.remotePlayers) {
      const rp = state.remotePlayers[id];
      if (id === state.netId) continue;
      dot(rp, '#9ad0ff', 2.5);
    }
    if (state.player) dot(state.player, '#7dffbf', 3.5);

    ctx.restore();
  }

  function roundedRectStroke(g, cx, cy, w, h, r) {
    const x0 = cx - w/2, y0 = cy - h/2;
    g.beginPath();
    g.moveTo(x0 + r, y0);
    g.arcTo(x0 + w, y0, x0 + w, y0 + h, r);
    g.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
    g.arcTo(x0, y0 + h, x0, y0, r);
    g.arcTo(x0, y0, x0 + w, y0, r);
    g.closePath();
    g.stroke();
  }
  // ------------------------------------------------------------
  // HUD / race state
  // ------------------------------------------------------------
  function updateHud() {
    const p = state.player;
    if (!p) return;
    const carsSorted = getStandings();
    const pos = carsSorted.findIndex(c => c.id === p.id) + 1;
    hudPos.textContent = pos + '/' + carsSorted.length;
    hudLap.textContent = Math.min(p.lap, TRACK.laps) + '/' + TRACK.laps;
    const elapsed = p.finished ? p.finishTime : (performance.now() - state.raceStartMs);
    hudTime.textContent = fmtTime(elapsed);
    hudSpeed.textContent = String(Math.round(Math.abs(p.speed) * 28));
    hudBest.textContent = p.bestLap == null ? '--:--.---' : fmtTime(p.bestLap);
    if (state.roomCode) {
      roomPill.style.display = '';
      hudRoom.textContent = state.roomCode;
    } else {
      roomPill.style.display = 'none';
    }
  }

  function getStandings() {
    const all = [];
    for (let i = 0; i < state.cars.length; i++) all.push(state.cars[i]);
    // include remote players as pseudo cars for standings
    for (const id in state.remotePlayers) {
      const rp = state.remotePlayers[id];
      if (id === state.netId) continue;
      all.push({
        id: id,
        name: rp.name || 'Friend',
        carType: rp.carType || 'gt',
        lap: rp.lap || 1,
        progress: rp.progress || 0,
        finished: !!rp.finished,
        finishTime: rp.finishTime != null ? rp.finishTime : null,
        isPlayer: false
      });
    }
    all.sort((a, b) => {
      if (a.finished && b.finished) return (a.finishTime || 99999999) - (b.finishTime || 99999999);
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (a.lap !== b.lap) return b.lap - a.lap;
      return b.progress - a.progress;
    });
    return all;
  }

  function showResults() {
    if (state._resultsShown) return;
    state._resultsShown = true;
    const standings = getStandings();
    const playerPos = standings.findIndex(c => c.id === (state.player && state.player.id)) + 1;
    resultsTitle.textContent = playerPos === 1 ? 'You win!' : (playerPos > 0 ? 'You finished P' + playerPos : 'Race complete');
    resultsList.innerHTML = '';
    for (let i = 0; i < standings.length; i++) {
      const c = standings[i];
      const row = document.createElement('div');
      row.className = 'result-row' + (c.id === (state.player && state.player.id) ? ' me' : '');
      const left = document.createElement('div');
      left.className = 'result-left';
      const pos = document.createElement('div');
      pos.className = 'result-pos';
      pos.textContent = String(i + 1);
      const nameWrap = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'result-name';
      name.textContent = c.name || 'Racer';
      const car = document.createElement('div');
      car.className = 'result-car';
      car.textContent = (SPECS[c.carType] ? SPECS[c.carType].name : 'GT') + ' car';
      nameWrap.appendChild(name); nameWrap.appendChild(car);
      left.appendChild(pos); left.appendChild(nameWrap);
      const time = document.createElement('div');
      time.className = 'result-time';
      time.textContent = c.finished ? fmtTime(c.finishTime) : ('Lap ' + Math.min(c.lap, TRACK.laps) + '/' + TRACK.laps);
      row.appendChild(left); row.appendChild(time);
      resultsList.appendChild(row);
    }
    resultsEl.classList.remove('hidden');
  }

  function hideResults() {
    resultsEl.classList.add('hidden');
  }

  // ------------------------------------------------------------
  // Multiplayer (simple WebSocket)
  // ------------------------------------------------------------
  function wsUrl() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    if (location.hostname && location.hostname !== '') {
      return proto + '//' + location.host;
    }
    return 'ws://localhost:8787';
  }

  function connectNet(roomCode, isHost) {
    closeNet();
    state.roomCode = roomCode;
    state.host = isHost;
    state.remotePlayers = {};
    try {
      const ws = new WebSocket(wsUrl());
      state.ws = ws;
      ws.onopen = () => {
        state.connected = true;
        netStatus.textContent = 'Multiplayer: connected';
        sendNet({ type: 'join', room: roomCode, name: state.name, carType: state.carType, host: isHost });
      };
      ws.onmessage = (ev) => {
        let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
        handleNet(msg);
      };
      ws.onclose = () => {
        state.connected = false;
        netStatus.textContent = 'Multiplayer: disconnected (solo still works)';
      };
      ws.onerror = () => {
        state.connected = false;
        netStatus.textContent = 'Multiplayer: unavailable (solo still works)';
      };
    } catch (e) {
      state.connected = false;
      netStatus.textContent = 'Multiplayer: unavailable (solo still works)';
    }
  }

  function closeNet() {
    if (state.ws) {
      try { state.ws.close(); } catch (e) {}
      state.ws = null;
    }
    state.connected = false;
  }

  function sendNet(obj) {
    const ws = state.ws;
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }

  function handleNet(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'joined') {
      state.netId = msg.id;
      if (msg.room) state.roomCode = msg.room;
      menuNote.textContent = 'Connected! Room code: ' + state.roomCode + ' (share it with friends).';
      // if host, start race broadcast
      if (state.host) {
        sendNet({ type: 'start', room: state.roomCode });
      }
      // Start local race immediately too
      beginRace();
    } else if (msg.type === 'state') {
      // full/partial player state
      if (msg.id && msg.id !== state.netId) {
        state.remotePlayers[msg.id] = Object.assign(state.remotePlayers[msg.id] || {}, msg);
      }
    } else if (msg.type === 'players') {
      // snapshot
      const list = msg.players || [];
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p.id || p.id === state.netId) continue;
        state.remotePlayers[p.id] = Object.assign(state.remotePlayers[p.id] || {}, p);
      }
    } else if (msg.type === 'left') {
      if (msg.id) delete state.remotePlayers[msg.id];
    } else if (msg.type === 'start') {
      if (!state.running) beginRace();
    } else if (msg.type === 'error') {
      menuNote.textContent = msg.message || 'Multiplayer error.';
    }
  }

  let netSendAcc = 0;
  function netUpdate(dt) {
    if (!state.connected || !state.player) return;
    netSendAcc += dt;
    if (netSendAcc < 0.08) return; // 12.5 updates/sec
    netSendAcc = 0;
    const p = state.player;
    sendNet({
      type: 'state',
      room: state.roomCode,
      id: state.netId,
      name: state.name,
      carType: p.carType,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      angle: Math.round(p.angle * 1000) / 1000,
      lap: p.lap,
      progress: Math.round(p.progress * 1000) / 1000,
      finished: p.finished,
      finishTime: p.finishTime
    });
  }
  // ------------------------------------------------------------
  // Setup / Loop
  // ------------------------------------------------------------
  function setupRace() {
    state.cars = [];
    state.remotePlayers = {};
    state._resultsShown = false;
    hideResults();

    const player = createCar({
      id: state.netId || 'player',
      name: state.name || 'You',
      carType: state.carType,
      isPlayer: true
    });
    state.player = player;
    state.cars.push(player);

    // Bots (only in solo, or always add a couple for fun; in multiplayer keep fewer)
    const botCount = (state.mode === 'solo') ? 5 : 2;
    const botNames = ['Apex', 'Viper', 'Nova', 'Blaze', 'Rally'];
    const botTypes = ['gt', 'f1', 'gt', 'f1', 'gt'];
    for (let i = 0; i < botCount; i++) {
      const t = botTypes[i % botTypes.length];
      const bot = createCar({
        id: 'bot' + i,
        name: botNames[i % botNames.length],
        carType: t,
        isBot: true,
        aiSkill: 0.78 + i * 0.035 + (t === 'f1' ? 0.02 : 0),
        color: SPECS[t].color,
        body: SPECS[t].body
      });
      bot.aiTarget = 2; // start a bit ahead in waypoint list
      state.cars.push(bot);
    }

    // Place on grid
    for (let i = 0; i < state.cars.length; i++) resetCar(state.cars[i], i);

    // Camera
    state.cameraX = player.x;
    state.cameraY = player.y;
  }

  function beginRace() {
    setupRace();
    state.raceStartMs = performance.now();
    for (let i = 0; i < state.cars.length; i++) state.cars[i].lapStartMs = state.raceStartMs;
    state.running = true;
    state.finished = false;
    menu.classList.add('hidden');
    hideResults();
  }

  function endToMenu() {
    state.running = false;
    closeNet();
    menu.classList.remove('hidden');
    hideResults();
    netStatus.textContent = 'Multiplayer: needs server';
    menuNote.textContent = 'Tip: Use Arrow keys / WASD to drive. On mobile, use the on-screen controls.';
  }

  function restartRace() {
    if (state.mode === 'solo' || !state.connected) {
      beginRace();
    } else {
      // In multiplayer, just restart locally
      beginRace();
      sendNet({ type: 'start', room: state.roomCode });
    }
  }

  function update(dt) {
    if (!state.running) return;
    const p = state.player;
    if (!p) return;

    // Player input
    const input = {
      left: !!(keys['ArrowLeft'] || keys['KeyA'] || touch.left),
      right: !!(keys['ArrowRight'] || keys['KeyD'] || touch.right),
      throttle: !!(keys['ArrowUp'] || keys['KeyW'] || touch.gas),
      brake: !!(keys['ArrowDown'] || keys['KeyS'] || touch.brake)
    };
    updateCar(p, dt, input);

    // Bots
    for (let i = 0; i < state.cars.length; i++) {
      const c = state.cars[i];
      if (c.isBot) updateBot(c);
    }

    // Multiplayer sync
    netUpdate(dt);

    // HUD
    updateHud();

    // Finish check
    if (p.finished && !state._resultsShown) {
      // give a short moment then show results
      if (!state._finishTimer) state._finishTimer = performance.now();
      if (performance.now() - state._finishTimer > 1200) {
        showResults();
      }
    } else if (!p.finished) {
      state._finishTimer = 0;
    }
  }

  function frame(ms) {
    requestAnimationFrame(frame);
    if (!state.lastFrameMs) state.lastFrameMs = ms;
    const delta = Math.min(0.05, (ms - state.lastFrameMs) / 1000);
    state.lastFrameMs = ms;

    // Fixed-ish update for consistency on low-end
    state.acc += delta;
    const step = 1 / 60;
    let loops = 0;
    while (state.acc >= step && loops < 5) {
      update(step);
      state.acc -= step;
      loops++;
    }
    // If we fell behind badly, just consume
    if (loops === 5) state.acc = 0;

    draw();
  }

  // ------------------------------------------------------------
  // Input
  // ------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    // prevent page scroll with arrows/space
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  function bindTouchBtn(id, prop) {
    const el = document.getElementById(id);
    if (!el) return;
    const on = (e) => { e.preventDefault(); touch[prop] = true; el.classList.add('pressed'); };
    const off = (e) => { e.preventDefault(); touch[prop] = false; el.classList.remove('pressed'); };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  bindTouchBtn('btn-left', 'left');
  bindTouchBtn('btn-right', 'right');
  bindTouchBtn('btn-gas', 'gas');
  bindTouchBtn('btn-brake', 'brake');

  // Menu wiring
  function selectCar(type) {
    state.carType = type;
    document.getElementById('pick-gt').classList.toggle('selected', type === 'gt');
    document.getElementById('pick-f1').classList.toggle('selected', type === 'f1');
  }
  function selectMode(mode) {
    state.mode = mode;
    document.getElementById('mode-solo').classList.toggle('selected', mode === 'solo');
    document.getElementById('mode-host').classList.toggle('selected', mode === 'host');
    document.getElementById('mode-join').classList.toggle('selected', mode === 'join');
    joinRow.style.display = mode === 'join' ? '' : 'none';
    if (mode === 'solo') menuNote.textContent = 'Tip: Use Arrow keys / WASD to drive. On mobile, use the on-screen controls.';
    if (mode === 'host') menuNote.textContent = 'Host creates a room code. Friends open the same site and join with that code.';
    if (mode === 'join') menuNote.textContent = 'Enter the room code from your friend and press Start Race.';
  }

  document.getElementById('pick-gt').addEventListener('click', () => selectCar('gt'));
  document.getElementById('pick-f1').addEventListener('click', () => selectCar('f1'));
  document.getElementById('mode-solo').addEventListener('click', () => selectMode('solo'));
  document.getElementById('mode-host').addEventListener('click', () => selectMode('host'));
  document.getElementById('mode-join').addEventListener('click', () => selectMode('join'));

  document.getElementById('start-btn').addEventListener('click', () => {
    state.name = (playerNameInput.value || '').trim().slice(0, 12) || 'Racer';
    state.netId = state.netId || makeId();
    if (state.mode === 'solo') {
      closeNet();
      state.roomCode = '';
      beginRace();
      return;
    }
    if (state.mode === 'host') {
      const code = makeRoomCode();
      menuNote.textContent = 'Connecting... room code: ' + code;
      connectNet(code, true);
      // Fallback: if no server after 2s, start solo
      setTimeout(() => {
        if (!state.connected && !state.running) {
          menuNote.textContent = 'No multiplayer server found. Starting solo race (multiplayer needs server.js running).';
          state.roomCode = '';
          beginRace();
        }
      }, 2000);
      return;
    }
    if (state.mode === 'join') {
      const code = (roomCodeInput.value || '').trim().toUpperCase();
      if (!code) { menuNote.textContent = 'Enter a room code first.'; return; }
      menuNote.textContent = 'Connecting to room ' + code + '...';
      connectNet(code, false);
      setTimeout(() => {
        if (!state.connected && !state.running) {
          menuNote.textContent = 'Could not connect to multiplayer server. Make sure the game server is running.';
        }
      }, 2500);
      return;
    }
  });

  document.getElementById('race-again-btn').addEventListener('click', restartRace);
  document.getElementById('back-menu-btn').addEventListener('click', endToMenu);

  // ------------------------------------------------------------
  // Init
  // ------------------------------------------------------------
  function init() {
    buildTrackLayer();
    buildWaypoints();
    selectCar('gt');
    selectMode('solo');
    // Place a preview car
    state.player = createCar({ name: 'You', carType: 'gt', isPlayer: true });
    state.cars = [state.player];
    resetCar(state.player, 0);
    state.cameraX = state.player.x;
    state.cameraY = state.player.y;
    // detect multiplayer availability hint
    if (location.protocol === 'file:') {
      netStatus.textContent = 'Multiplayer: run server.js for party mode';
    } else {
      netStatus.textContent = 'Multiplayer: ready (if server is running)';
    }
    requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
