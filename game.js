(() => {
  'use strict';

  // ------------------------------------------------------------
  // TurboTrack 3D - lightweight low-poly time trial
  // Arrow keys only. GT + F1. Public leaderboard.
  // ------------------------------------------------------------

  const wrap = document.getElementById('scene-wrap');
  const hudLap = document.getElementById('hud-lap');
  const hudTime = document.getElementById('hud-time');
  const hudBest = document.getElementById('hud-best');
  const hudSpeed = document.getElementById('hud-speed');
  const menu = document.getElementById('menu');
  const results = document.getElementById('results');
  const resultsTitle = document.getElementById('results-title');
  const resultsTime = document.getElementById('results-time');
  const resultsSub = document.getElementById('results-sub');
  const trackListEl = document.getElementById('track-list');
  const leaderboardEl = document.getElementById('leaderboard');
  const leaderboardTrackLabel = document.getElementById('leaderboard-track-label');
  const authMsg = document.getElementById('auth-msg');

  // ---------- Tracks ----------
  // Points are [x, z] in world units. Low-poly ribbon is generated from them.
  // Red Bull Ring inspired (Spielberg) - simplified but recognizable: long uphill to T1,
  // tight right, uphill right, long run, hairpin-ish, fast right sweepers.
  const TRACKS = [
    {
      id: 'spielberg',
      name: 'Spielberg Ring',
      badge: 'RB Ring inspired',
      laps: 3,
      width: 18,
      points: [
        [0, 120], [0, 60], [0, -10], [0, -80], [0, -140],
        [20, -190], [70, -210], [130, -200], [170, -160],
        [180, -110], [170, -70], [140, -40], [120, 0],
        [120, 50], [140, 90], [180, 120], [240, 130],
        [300, 120], [340, 90], [350, 40], [340, -10],
        [300, -40], [250, -40], [210, -20], [200, 30],
        [220, 80], [260, 120], [320, 170], [340, 230],
        [320, 280], [260, 300], [190, 290], [130, 250],
        [90, 210], [50, 170], [20, 140]
      ]
    },
    {
      id: 'harbor',
      name: 'Harbor Sprint',
      badge: 'Basic',
      laps: 3,
      width: 18,
      points: [
        [-200, 200], [-100, 200], [0, 200], [100, 200], [180, 170],
        [220, 120], [220, 50], [200, -10], [140, -40], [80, -60],
        [80, -120], [120, -170], [180, -200], [240, -180], [260, -120],
        [240, -60], [180, -20], [120, 20], [60, 60], [-20, 80],
        [-100, 80], [-180, 60], [-240, 20], [-260, -50], [-240, -120],
        [-180, -170], [-100, -200], [0, -200], [-100, -220], [-200, -200],
        [-260, -150], [-280, -80], [-280, 0], [-260, 80], [-240, 150]
      ]
    },
    {
      id: 'sunset',
      name: 'Sunset Loop',
      badge: 'Basic',
      laps: 3,
      width: 19,
      points: [
        [0, 260], [120, 250], [220, 200], [280, 120], [300, 20],
        [280, -80], [220, -150], [140, -180], [60, -170], [20, -120],
        [-20, -70], [-80, -40], [-160, -50], [-230, -100], [-280, -170],
        [-320, -120], [-320, -20], [-280, 60], [-220, 120], [-160, 150],
        [-120, 200], [-100, 260], [-60, 300]
      ]
    }
  ];

  const CARS = {
    gt: { name: 'GT', maxSpeed: 62, accel: 24, brake: 38, friction: 8, turnRate: 1.9, grip: 0.985, color: 0x49b68a },
    f1: { name: 'F1', maxSpeed: 82, accel: 34, brake: 46, friction: 6, turnRate: 1.55, grip: 0.975, color: 0xe06a52 }
  };

  // ---------- State ----------
  const state = {
    trackIndex: 0,
    carType: 'gt',
    mode: 'menu', // menu | racing | finished
    user: null,
    token: localStorage.getItem('tt_token') || '',
    name: localStorage.getItem('tt_name') || '',
    bests: JSON.parse(localStorage.getItem('tt_bests') || '{}')
  };

  // ---------- Three.js ----------
  let renderer, scene, camera;
  let carMesh, trackGroup;
  let trackCurve = null;
  let trackSamples = []; // {x,z,tx,tz,nx,nz,len}
  let totalTrackLen = 0;
  let startPos = { x: 0, z: 0, angle: 0 };

  // car physics
  let carX = 0, carZ = 0, carAngle = 0, carSpeed = 0;
  let lap = 1, lapStart = 0, raceStart = 0, bestLap = null, finished = false;
  let lastT = 0;
  let progress = 0, lastProgress = 0, crossedHalf = false;
  let lastHudUpdate = 0;

  const keys = { ArrowUp: false, ArrowDown: false, ArrowLeft: false, ArrowRight: false };

  function initThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0xc9d8df, 1);
    wrap.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xc9d8df, 120, 900);

    camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 1400);
    camera.position.set(0, 40, 60);

    const hemi = new THREE.HemisphereLight(0xf4fbff, 0x8a9a86, 1.1);
    scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 0.7);
    dir.position.set(120, 180, 80);
    scene.add(dir);

    // ground
    const groundGeo = new THREE.PlaneGeometry(4000, 4000);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x9db28f });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    scene.add(ground);

    // subtle distant hills (low poly)
    const hillMat = new THREE.MeshLambertMaterial({ color: 0xb7c6b1 });
    for (let i = 0; i < 18; i++) {
      const r = 60 + (i % 5) * 25;
      const geo = new THREE.ConeGeometry(r, 40 + (i % 4) * 20, 5);
      const m = new THREE.Mesh(geo, hillMat);
      const a = (i / 18) * Math.PI * 2;
      const d = 700 + (i % 3) * 120;
      m.position.set(Math.cos(a) * d, m.geometry.parameters.height / 2 - 5, Math.sin(a) * d);
      scene.add(m);
    }

    trackGroup = new THREE.Group();
    scene.add(trackGroup);

    window.addEventListener('resize', onResize);
  }

  function onResize() {
    if (!renderer || !camera) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  // ---------- Track building ----------
  function clearTrack() {
    while (trackGroup.children.length) {
      const obj = trackGroup.children[0];
      trackGroup.remove(obj);
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    }
  }

  function buildTrack(track) {
    clearTrack();
    trackSamples = [];
    totalTrackLen = 0;

    const pts = track.points.map(p => new THREE.Vector3(p[0], 0, p[1]));
    // close loop
    const closed = pts.slice();
    closed.push(pts[0].clone());
    trackCurve = new THREE.CatmullRomCurve3(closed, true, 'catmullrom', 0.15);

    const segments = 900;
    const width = track.width;
    const positions = [];
    const colors = [];
    const leftEdge = [];
    const rightEdge = [];

    const roadColor = new THREE.Color(0x5f6768);
    const edgeColor = new THREE.Color(0xd9e2df);
    const red = new THREE.Color(0xd45a52);
    const white = new THREE.Color(0xf2f2f2);

    let prev = null;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = trackCurve.getPointAt(t);
      const tNext = (i + 1) / segments;
      const p2 = trackCurve.getPointAt(tNext % 1);
      const tan = new THREE.Vector3().subVectors(p2, p).normalize();
      const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize(); // right

      const left = p.clone().addScaledVector(n, -width / 2);
      const right = p.clone().addScaledVector(n, width / 2);
      leftEdge.push(left);
      rightEdge.push(right);

      if (prev) {
        totalTrackLen += p.distanceTo(prev.p);
      }
      trackSamples.push({ x: p.x, z: p.z, tx: tan.x, tz: tan.z, nx: n.x, nz: n.z, len: totalTrackLen, p });
      prev = { p };
    }

    // Road ribbon (triangles)
    for (let i = 0; i < segments; i++) {
      const l1 = leftEdge[i], r1 = rightEdge[i], l2 = leftEdge[i+1], r2 = rightEdge[i+1];
      // two triangles
      positions.push(l1.x,0.01,l1.z, r1.x,0.01,r1.z, r2.x,0.01,r2.z);
      positions.push(l1.x,0.01,l1.z, r2.x,0.01,r2.z, l2.x,0.01,l2.z);
      // curb coloring near start/finish and edges
      for (let k = 0; k < 6; k++) { colors.push(roadColor.r, roadColor.g, roadColor.b); }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    roadGeo.computeVertexNormals();
    const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const road = new THREE.Mesh(roadGeo, roadMat);
    trackGroup.add(road);

    // Edge lines / curbs (simple thin boxes placed around)
    const curbMatRed = new THREE.MeshLambertMaterial({ color: 0xd45a52 });
    const curbMatWhite = new THREE.MeshLambertMaterial({ color: 0xf0f0f0 });
    for (let i = 0; i < segments; i += 6) {
      const s = trackSamples[i];
      const s2 = trackSamples[(i+3) % segments];
      const midX = (s.x + s2.x)/2;
      const midZ = (s.z + s2.z)/2;
      const ang = Math.atan2(s2.z - s.z, s2.x - s.x);
      const mat = ((i/6) % 2 === 0) ? curbMatRed : curbMatWhite;
      // left curb
      const cl = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, 1.2), mat);
      cl.position.set(midX - s.nx * (width/2 + 0.6), 0.06, midZ - s.nz * (width/2 + 0.6));
      cl.rotation.y = -ang;
      trackGroup.add(cl);
      // right curb
      const cr = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.12, 1.2), mat);
      cr.position.set(midX + s.nx * (width/2 + 0.6), 0.06, midZ + s.nz * (width/2 + 0.6));
      cr.rotation.y = -ang;
      trackGroup.add(cr);
    }

    // Start/finish line
    const s0 = trackSamples[0];
    const s1 = trackSamples[5];
    const ang0 = Math.atan2(s1.z - s0.z, s1.x - s0.x);
    const sfGeo = new THREE.PlaneGeometry(width - 1, 3);
    const sfMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sf = new THREE.Mesh(sfGeo, sfMat);
    sf.rotation.x = -Math.PI/2;
    sf.rotation.z = -ang0;
    sf.position.set(s0.x, 0.03, s0.z);
    trackGroup.add(sf);
    // checker squares
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 8; c++) {
        if ((r+c)%2===0) continue;
        const sq = new THREE.Mesh(new THREE.PlaneGeometry((width-1)/8, 0.75), new THREE.MeshBasicMaterial({color:0x1f1f1f}));
        sq.rotation.x = -Math.PI/2;
        sq.rotation.z = -ang0;
        const across = (c - 3.5) * ((width-1)/8);
        const along = (r - 1.5) * 0.75;
        sq.position.set(s0.x + Math.cos(ang0)*along - Math.sin(ang0)*across, 0.04, s0.z + Math.sin(ang0)*along + Math.cos(ang0)*across);
        trackGroup.add(sq);
      }
    }

    // Simple scenery: trees / cones
    const treeTrunkMat = new THREE.MeshLambertMaterial({ color: 0x7a5a42 });
    const treeLeafMat = new THREE.MeshLambertMaterial({ color: 0x6ea06a });
    const coneMat = new THREE.MeshLambertMaterial({ color: 0xf28c52 });
    for (let i = 0; i < segments; i += 18) {
      const s = trackSamples[i];
      const side = (i % 36 === 0) ? 1 : -1;
      const dist = width/2 + 8 + (i % 54 === 0 ? 12 : 0);
      const tx = s.x + s.nx * side * dist;
      const tz = s.z + s.nz * side * dist;
      if (i % 54 === 0) {
        // tree
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 3, 5), treeTrunkMat);
        trunk.position.set(tx, 1.5, tz);
        trackGroup.add(trunk);
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(2.6, 6, 6), treeLeafMat);
        leaf.position.set(tx, 5.2, tz);
        trackGroup.add(leaf);
      } else {
        // cone
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.4, 6), coneMat);
        cone.position.set(tx, 0.7, tz);
        trackGroup.add(cone);
      }
    }

    // Start position / angle
    const sp = trackSamples[0];
    const sp2 = trackSamples[8];
    startPos = { x: sp.x, z: sp.z, angle: Math.atan2(sp2.x - sp.x, sp2.z - sp.z) };
  }
  // ---------- Car ----------
  function buildCarMesh(type) {
    if (carMesh) {
      scene.remove(carMesh);
      carMesh.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    }
    const spec = CARS[type];
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshLambertMaterial({ color: spec.color });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x22272a });
    const glassMat = new THREE.MeshLambertMaterial({ color: 0xb9d9e8 });

    if (type === 'f1') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 4.8), bodyMat);
      body.position.y = 0.55; group.add(body);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.25, 1.8), bodyMat);
      nose.position.set(0, 0.42, 2.8); group.add(nose);
      const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 1.1), darkMat);
      cockpit.position.set(0, 0.9, -0.2); group.add(cockpit);
      const wingF = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 0.7), darkMat);
      wingF.position.set(0, 0.35, 3.5); group.add(wingF);
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 0.15), darkMat);
      wingR.position.set(0, 1.0, -2.2); group.add(wingR);
      const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.35, 10);
      const w1 = new THREE.Mesh(wheelGeo, darkMat); w1.rotation.z = Math.PI/2; w1.position.set(-0.95,0.42,1.8); group.add(w1);
      const w2 = w1.clone(); w2.position.set(0.95,0.42,1.8); group.add(w2);
      const w3 = w1.clone(); w3.position.set(-0.95,0.42,-1.5); group.add(w3);
      const w4 = w1.clone(); w4.position.set(0.95,0.42,-1.5); group.add(w4);
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.65, 4.4), bodyMat);
      body.position.y = 0.7; group.add(body);
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 1.8), bodyMat);
      top.position.set(0, 1.25, -0.2); group.add(top);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 0.9), glassMat);
      glass.position.set(0, 1.25, 0.55); group.add(glass);
      const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.4, 10);
      const w1 = new THREE.Mesh(wheelGeo, darkMat); w1.rotation.z = Math.PI/2; w1.position.set(-1.1,0.45,1.5); group.add(w1);
      const w2 = w1.clone(); w2.position.set(1.1,0.45,1.5); group.add(w2);
      const w3 = w1.clone(); w3.position.set(-1.1,0.45,-1.5); group.add(w3);
      const w4 = w1.clone(); w4.position.set(1.1,0.45,-1.5); group.add(w4);
      const light = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.15,0.1), new THREE.MeshBasicMaterial({color:0xfff2a8}));
      light.position.set(-0.6,0.7,2.21); group.add(light);
      const light2 = light.clone(); light2.position.set(0.6,0.7,2.21); group.add(light2);
    }

    carMesh = group;
    scene.add(carMesh);
  }

  // ---------- Helpers ----------
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  function fmtTime(ms) {
    if (ms == null || ms < 0) return '--:--.---';
    const m = Math.floor(ms/60000);
    const s = Math.floor((ms%60000)/1000);
    const mm = Math.floor(ms%1000);
    return m + ':' + String(s).padStart(2,'0') + '.' + String(mm).padStart(3,'0');
  }
  function getTrack() { return TRACKS[state.trackIndex]; }
  function getSpec() { return CARS[state.carType]; }

  function closestTrackPoint(x, z) {
    // coarse scan then local refine (cheap enough)
    let bestI = 0, bestD = Infinity;
    const step = 6;
    for (let i = 0; i < trackSamples.length; i += step) {
      const s = trackSamples[i];
      const dx = x - s.x, dz = z - s.z;
      const d = dx*dx + dz*dz;
      if (d < bestD) { bestD = d; bestI = i; }
    }
    // refine
    let start = Math.max(0, bestI - step - 2);
    let end = Math.min(trackSamples.length - 1, bestI + step + 2);
    for (let i = start; i <= end; i++) {
      const s = trackSamples[i];
      const dx = x - s.x, dz = z - s.z;
      const d = dx*dx + dz*dz;
      if (d < bestD) { bestD = d; bestI = i; }
    }
    const s = trackSamples[bestI];
    const dx = x - s.x, dz = z - s.z;
    const lateral = dx * s.nx + dz * s.nz; // signed
    return { index: bestI, sample: s, distSq: bestD, lateral, progress: s.len / (totalTrackLen || 1) };
  }

  function resetRace() {
    const track = getTrack();
    buildTrack(track);
    buildCarMesh(state.carType);
    carX = startPos.x;
    carZ = startPos.z;
    carAngle = startPos.angle;
    carSpeed = 0;
    lap = 1;
    finished = false;
    crossedHalf = false;
    lastProgress = 0;
    progress = 0;
    bestLap = null;
    raceStart = performance.now();
    lapStart = raceStart;
    lastT = 0;
    state.mode = 'racing';
    menu.classList.add('hidden');
    results.classList.add('hidden');
    updateHud(true);
    placeCar();
    updateCamera(true);
  }

  function placeCar() {
    if (!carMesh) return;
    carMesh.position.set(carX, 0, carZ);
    carMesh.rotation.y = carAngle;
  }

  function updateCamera(immediate) {
    // chase camera behind car
    const behind = 16;
    const height = 8;
    const lookAhead = 10;
    const targetX = carX - Math.sin(carAngle) * behind;
    const targetZ = carZ - Math.cos(carAngle) * behind;
    const targetY = height;
    if (immediate) {
      camera.position.set(targetX, targetY, targetZ);
    } else {
      camera.position.x += (targetX - camera.position.x) * 0.08;
      camera.position.y += (targetY - camera.position.y) * 0.08;
      camera.position.z += (targetZ - camera.position.z) * 0.08;
    }
    const lookX = carX + Math.sin(carAngle) * lookAhead;
    const lookZ = carZ + Math.cos(carAngle) * lookAhead;
    camera.lookAt(lookX, 1.2, lookZ);
  }
  function updateRace(dt) {
    if (state.mode !== 'racing') return;
    const spec = getSpec();
    const track = getTrack();

    if (!finished) {
      const up = keys.ArrowUp;
      const down = keys.ArrowDown;
      const left = keys.ArrowLeft;
      const right = keys.ArrowRight;

      if (up) carSpeed += spec.accel * dt;
      if (down) carSpeed -= spec.brake * dt;
      // rolling resistance
      if (!up && !down) carSpeed -= Math.sign(carSpeed) * Math.min(Math.abs(carSpeed), spec.friction * dt);
      carSpeed = clamp(carSpeed, -12, spec.maxSpeed);

      const speedFactor = clamp(Math.abs(carSpeed) / spec.maxSpeed, 0, 1);
      const steerStrength = spec.turnRate * (0.45 + speedFactor * 0.75);
      if (Math.abs(carSpeed) > 0.4) {
        const dir = carSpeed > 0 ? 1 : -1;
        if (left) carAngle += steerStrength * dt * dir;
        if (right) carAngle -= steerStrength * dt * dir;
      }

      // move
      carX += Math.sin(carAngle) * carSpeed * dt;
      carZ += Math.cos(carAngle) * carSpeed * dt;

      // track boundary
      const info = closestTrackPoint(carX, carZ);
      const limit = track.width / 2 - 1.2;
      if (Math.abs(info.lateral) > limit) {
        // push back in
        const push = (Math.abs(info.lateral) - limit);
        const sign = info.lateral > 0 ? 1 : -1;
        carX -= info.sample.nx * sign * push;
        carZ -= info.sample.nz * sign * push;
        // slow down off line / wall
        carSpeed *= 0.96;
        if (Math.abs(info.lateral) > limit + 2.5) carSpeed *= 0.94;
      }

      // progress/lap
      const prog = info.progress; // 0..1
      // detect half
      if (!crossedHalf && lastProgress < 0.5 && prog >= 0.5) crossedHalf = true;
      // detect finish crossing
      if (crossedHalf && lastProgress > 0.85 && prog < 0.15) {
        const now = performance.now();
        const lapTime = now - lapStart;
        if (bestLap == null || lapTime < bestLap) bestLap = lapTime;
        lap++;
        lapStart = now;
        crossedHalf = false;
        if (lap > track.laps) {
          finished = true;
          lap = track.laps;
          const total = now - raceStart;
          onFinish(total);
        }
      }
      lastProgress = prog;
      progress = prog;
    } else {
      // coast to stop
      carSpeed *= 0.95;
      carX += Math.sin(carAngle) * carSpeed * dt;
      carZ += Math.cos(carAngle) * carSpeed * dt;
    }

    placeCar();
    updateCamera(false);
    updateHud(false);
  }

  function updateHud(force) {
    const now = performance.now();
    if (!force && now - lastHudUpdate < 50) return;
    lastHudUpdate = now;
    const track = getTrack();
    hudLap.textContent = Math.min(lap, track.laps) + '/' + track.laps;
    const elapsed = finished ? (Number(results.dataset.ms) || 0) : (performance.now() - raceStart);
    hudTime.textContent = fmtTime(elapsed);
    hudBest.textContent = bestLap == null ? '--:--.---' : fmtTime(bestLap);
    hudSpeed.textContent = String(Math.max(0, Math.round(Math.abs(carSpeed) * 3.2)));
  }

  async function onFinish(totalMs) {
    state.mode = 'finished';
    results.dataset.ms = String(totalMs);
    resultsTitle.textContent = 'Track complete';
    resultsTime.textContent = fmtTime(totalMs);
    let sub = '';
    // save local best
    const key = getTrack().id + '|' + state.carType;
    const prevBest = state.bests[key];
    if (!prevBest || totalMs < prevBest) {
      state.bests[key] = totalMs;
      localStorage.setItem('tt_bests', JSON.stringify(state.bests));
      sub = 'New personal best.';
    } else {
      sub = 'Personal best: ' + fmtTime(prevBest) + '.';
    }

    // submit to leaderboard
    if (state.token) {
      try {
        const res = await fetch('/api/time', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: state.token, track: getTrack().id, car: state.carType, timeMs: totalMs })
        });
        const data = await res.json();
        if (data.ok) sub += ' Time submitted to leaderboard.';
        else if (data.error) sub += ' Leaderboard: ' + data.error;
      } catch (e) {
        sub += ' (Could not submit to leaderboard.)';
      }
    } else {
      sub += ' Log in to post to the public leaderboard.';
    }
    resultsSub.textContent = sub;
    results.classList.remove('hidden');
    loadLeaderboard();
  }

  // ---------- UI / Auth / Leaderboard ----------
  function renderTracks() {
    trackListEl.innerHTML = '';
    TRACKS.forEach((t, i) => {
      const btn = document.createElement('button');
      btn.className = 'track-btn' + (i === state.trackIndex ? ' selected' : '');
      btn.innerHTML = '<div><span class="track-name">' + escapeHtml(t.name) + '</span><span class="track-meta">' + t.laps + ' laps • ' + escapeHtml(t.badge) + '</span></div><span class="track-badge">Track ' + (i+1) + '</span>';
      btn.addEventListener('click', () => {
        state.trackIndex = i;
        renderTracks();
        loadLeaderboard();
      });
      trackListEl.appendChild(btn);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function setAuthMsg(msg, ok) {
    authMsg.textContent = msg || '';
    authMsg.className = 'auth-msg' + (ok ? ' ok' : '');
  }

  function updateAuthUI() {
    const signedIn = !!state.token && !!state.name;
    document.getElementById('auth-signed-out').classList.toggle('hidden', signedIn);
    document.getElementById('auth-signed-in').classList.toggle('hidden', !signedIn);
    document.getElementById('signed-name').textContent = state.name || '';
  }

  async function apiPost(path, body) {
    const res = await fetch(path, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
    return res.json();
  }

  async function doLogin(register) {
    const name = document.getElementById('name-input').value.trim();
    const password = document.getElementById('pass-input').value;
    if (!name || !password) { setAuthMsg('Enter name and password.'); return; }
    setAuthMsg('Please wait...');
    try {
      const data = await apiPost(register ? '/api/register' : '/api/login', { name, password });
      if (!data.ok) { setAuthMsg(data.error || 'Something went wrong.'); return; }
      state.token = data.token;
      state.name = data.name;
      localStorage.setItem('tt_token', state.token);
      localStorage.setItem('tt_name', state.name);
      setAuthMsg(register ? 'Account created.' : 'Logged in.', true);
      updateAuthUI();
      loadLeaderboard();
    } catch (e) {
      setAuthMsg('Could not reach server.');
    }
  }

  function logout() {
    state.token = '';
    state.name = '';
    localStorage.removeItem('tt_token');
    localStorage.removeItem('tt_name');
    updateAuthUI();
    setAuthMsg('Logged out.', true);
  }

  async function loadLeaderboard() {
    const track = getTrack();
    leaderboardTrackLabel.textContent = track.name;
    leaderboardEl.innerHTML = '<div class="lb-empty">Loading...</div>';
    try {
      const res = await fetch('/api/leaderboard?track=' + encodeURIComponent(track.id));
      const data = await res.json();
      const rows = (data && data.rows) || [];
      if (!rows.length) {
        leaderboardEl.innerHTML = '<div class="lb-empty">No times yet. Be the first.</div>';
        return;
      }
      leaderboardEl.innerHTML = rows.map(r => {
        const me = state.name && r.name.toLowerCase() === state.name.toLowerCase();
        return '<div class="lb-row' + (me ? ' me' : '') + '">' +
          '<div class="lb-rank">#' + r.rank + '</div>' +
          '<div class="lb-name">' + escapeHtml(r.name) + '</div>' +
          '<div class="lb-car">' + escapeHtml(r.car || '') + '</div>' +
          '<div class="lb-time">' + fmtTime(r.timeMs) + '</div>' +
        '</div>';
      }).join('');
    } catch (e) {
      leaderboardEl.innerHTML = '<div class="lb-empty">Leaderboard unavailable (start server for public times).</div>';
    }
  }

  function selectCar(type) {
    state.carType = type;
    document.getElementById('car-gt').classList.toggle('selected', type === 'gt');
    document.getElementById('car-f1').classList.toggle('selected', type === 'f1');
  }
  // ---------- Loop ----------
  function loop(t) {
    requestAnimationFrame(loop);
    if (!lastT) lastT = t;
    const dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    updateRace(dt);
    renderer.render(scene, camera);
  }

  // ---------- Wiring ----------
  window.addEventListener('keydown', (e) => {
    if (e.code in keys) { keys[e.code] = true; e.preventDefault(); }
    if (e.code === 'KeyR' && state.mode === 'racing') { resetRace(); }
    if (e.code === 'Escape' && state.mode === 'racing') { state.mode = 'menu'; menu.classList.remove('hidden'); }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code in keys) { keys[e.code] = false; e.preventDefault(); }
  });

  document.getElementById('car-gt').addEventListener('click', () => selectCar('gt'));
  document.getElementById('car-f1').addEventListener('click', () => selectCar('f1'));
  document.getElementById('start-btn').addEventListener('click', resetRace);
  document.getElementById('again-btn').addEventListener('click', resetRace);
  document.getElementById('menu-btn').addEventListener('click', () => {
    state.mode = 'menu';
    results.classList.add('hidden');
    menu.classList.remove('hidden');
    loadLeaderboard();
  });
  document.getElementById('login-btn').addEventListener('click', () => doLogin(false));
  document.getElementById('register-btn').addEventListener('click', () => doLogin(true));
  document.getElementById('logout-btn').addEventListener('click', logout);

  // ---------- Init ----------
  async function init() {
    initThree();
    renderTracks();
    selectCar('gt');
    buildTrack(getTrack());
    buildCarMesh(state.carType);
    carX = startPos.x; carZ = startPos.z; carAngle = startPos.angle;
    placeCar();
    updateCamera(true);
    updateAuthUI();

    // validate stored session
    if (state.token) {
      try {
        const res = await fetch('/api/me?token=' + encodeURIComponent(state.token));
        const data = await res.json();
        if (data.ok && data.user) {
          state.name = data.user.name;
          localStorage.setItem('tt_name', state.name);
        } else {
          // keep token but maybe invalid; don't force logout harshly
        }
      } catch (e) {}
      updateAuthUI();
    }
    loadLeaderboard();
    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
