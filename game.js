(() => {
  'use strict';

  // TurboTrack v3 - realistic-feel low-poly time trial
  // Arrow keys only. GT/F1. Real-world inspired tracks. Low/High quality.

  const wrap = document.getElementById('scene-wrap');
  const hudLap = document.getElementById('hud-lap');
  const hudTime = document.getElementById('hud-time');
  const hudBest = document.getElementById('hud-best');
  const hudSpeed = document.getElementById('hud-speed');
  const hudGear = document.getElementById('hud-gear');
  const hudTrack = document.getElementById('hud-track');
  const menu = document.getElementById('menu');
  const results = document.getElementById('results');
  const resultsTitle = document.getElementById('results-title');
  const resultsTime = document.getElementById('results-time');
  const resultsSub = document.getElementById('results-sub');
  const trackListEl = document.getElementById('track-list');
  const leaderboardEl = document.getElementById('leaderboard');
  const leaderboardTrackLabel = document.getElementById('leaderboard-track-label');
  const authMsg = document.getElementById('auth-msg');

  // Track format: points [x, y(elevation), z]
  // Real-world inspired simplified layouts (not exact copies).
  const TRACKS = [
    {
      id: 'redbull',
      name: 'Red Bull Ring (Spielberg)',
      badge: 'Austria inspired',
      laps: 3,
      width: 20,
      points: [
        [0,0,140],[0,0,70],[0,1,-10],[0,3,-90],[10,5,-160],[60,8,-205],[130,10,-210],
        [185,9,-170],[200,7,-110],[185,6,-70],[140,5,-30],[120,4,20],[130,3,70],
        [165,2,110],[225,2,135],[290,3,130],[340,4,95],[355,4,35],[335,3,-25],
        [285,2,-45],[235,2,-35],[200,1,10],[225,1,70],[285,2,130],[335,3,190],
        [345,4,255],[305,4,300],[235,3,305],[165,2,285],[110,1,240],[65,0,190]
      ]
    },
    {
      id: 'monza',
      name: 'Monza Circuit',
      badge: 'Italy inspired',
      laps: 3,
      width: 20,
      points: [
        [-40,0,260],[-40,0,170],[-40,0,80],[-40,0,-10],[-30,0,-90],[-10,0,-150],
        [40,1,-190],[120,1,-210],[210,1,-210],[300,1,-190],[360,0,-140],[390,0,-70],
        [390,0,10],[370,0,80],[330,0,130],[270,1,150],[210,1,140],[170,1,110],
        [170,1,50],[200,1,0],[250,1,-30],[300,1,-30],[330,1,10],[320,1,60],
        [270,1,90],[210,0,90],[150,0,80],[100,0,110],[70,0,170],[40,0,230],
        [0,0,270]
      ]
    },
    {
      id: 'spa',
      name: 'Spa-Francorchamps',
      badge: 'Belgium inspired',
      laps: 2,
      width: 19,
      points: [
        [0,0,260],[40,0,230],[70,0,180],[70,1,120],[55,2,70],[20,4,30],[-20,7,-10],
        [-55,10,-55],[-70,12,-100],[-55,11,-150],[-10,9,-190],[60,8,-220],[140,7,-230],
        [220,6,-210],[280,6,-160],[310,7,-100],[300,9,-30],[260,10,20],[210,9,50],
        [150,8,45],[100,7,70],[90,6,130],[120,5,180],[170,4,220],[220,3,250],
        [260,2,290],[240,1,340],[180,0,360],[110,0,340],[60,0,300]
      ]
    }
  ];

  const CARS = {
    gt: { name:'GT3', maxSpeed:72, accel:28, brake:44, friction:2.2, turnBase:1.55, grip:10.5, color:0x4db487, mass:1.0 },
    f1: { name:'F1',  maxSpeed:96, accel:42, brake:58, friction:1.6, turnBase:1.25, grip:8.8,  color:0xdf6a52, mass:0.78 }
  };

  const state = {
    trackIndex: 0,
    carType: 'gt',
    quality: localStorage.getItem('tt_quality') || 'high',
    mode: 'menu',
    user: null,
    token: localStorage.getItem('tt_token') || '',
    name: localStorage.getItem('tt_name') || '',
    bests: JSON.parse(localStorage.getItem('tt_bests') || '{}')
  };

  let renderer, scene, camera, sun;
  let carMesh, trackGroup, envGroup;
  let trackSamples = [];
  let totalTrackLen = 0;
  let startPos = {x:0,y:0,z:0,angle:0};

  // physics
  let carX=0, carY=0, carZ=0, carAngle=0, carSpeed=0, steer=0, carSlip=0, yawRate=0, vxLocal=0, vyLocal=0;
  let lap=1, lapStart=0, raceStart=0, bestLap=null, finished=false;
  let crossedHalf=false, lastProgress=0, progress=0;
  let lastT=0, lastHudUpdate=0;

  const keys = { ArrowUp:false, ArrowDown:false, ArrowLeft:false, ArrowRight:false };

  function makeAsphaltTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#5b6468'; g.fillRect(0,0,256,256);
    for (let i=0;i<3500;i++){ const v = 70 + Math.random()*50|0; g.fillStyle = `rgba(${v},${v},${v},${0.12})`; g.fillRect(Math.random()*256,Math.random()*256,2,2); }
    for (let i=0;i<220;i++){ g.strokeStyle='rgba(255,255,255,0.03)'; g.beginPath(); g.moveTo(Math.random()*256,Math.random()*256); g.lineTo(Math.random()*256,Math.random()*256); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(40,40); t.anisotropy = 4; return t;
  }
  function makeGrassTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d'); g.fillStyle = '#6f8f63'; g.fillRect(0,0,256,256);
    for (let i=0;i<5000;i++){ const r=60+Math.random()*40|0, gg=100+Math.random()*60|0, b=45+Math.random()*30|0; g.fillStyle=`rgba(${r},${gg},${b},0.18)`; g.fillRect(Math.random()*256,Math.random()*256,2,2); }
    const t = new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(120,120); t.anisotropy=2; return t;
  }
  let asphaltTex = null, grassTex = null;

  function initThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    applyQuality();
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0xbfd3df, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    wrap.innerHTML = '';
    wrap.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    const fogDist = state.quality === 'high' ? 1600 : 800;
    scene.fog = new THREE.Fog(0xc7d8e3, state.quality === 'high' ? 220 : 120, fogDist);

    camera = new THREE.PerspectiveCamera(60, window.innerWidth/window.innerHeight, 0.1, 3000);
    camera.position.set(0,30,50);

    // Sky dome
    const skyGeo = new THREE.SphereGeometry(2200, 16, 12);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { top: {value: new THREE.Color(0x7fb2e6)}, bottom: {value: new THREE.Color(0xe8f1f7)} },
      vertexShader: 'varying vec3 vPos; void main(){ vPos=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vPos; void main(){ float h=normalize(vPos).y*0.5+0.5; gl_FragColor=vec4(mix(bottom,top,clamp(h,0.0,1.0)),1.0); }'
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    const hemi = new THREE.HemisphereLight(0xf7fbff, 0x7f8f79, state.quality === 'high' ? 1.0 : 0.9);
    scene.add(hemi);
    sun = new THREE.DirectionalLight(0xfff3df, state.quality === 'high' ? 1.25 : 0.8);
    sun.position.set(220, 320, 160);
    if (state.quality === 'high') {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -180; sun.shadow.camera.right = 180;
      sun.shadow.camera.top = 180; sun.shadow.camera.bottom = -180;
      sun.shadow.camera.near = 20; sun.shadow.camera.far = 900;
      sun.shadow.bias = -0.0002;
    } else {
      renderer.shadowMap.enabled = false;
    }
    scene.add(sun);
    scene.add(sun.target);

    asphaltTex = asphaltTex || makeAsphaltTexture();
    grassTex = grassTex || makeGrassTexture();

    const groundGeo = new THREE.PlaneGeometry(8000, 8000);
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x8fa77f, map: grassTex, roughness: 1, metalness: 0 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI/2;
    ground.position.y = -0.15;
    ground.receiveShadow = state.quality === 'high';
    scene.add(ground);

    // distant hills
    const hillMat = new THREE.MeshStandardMaterial({ color: 0xb9c8ad, roughness: 1 });
    const hillCount = state.quality === 'high' ? 34 : 14;
    for (let i=0;i<hillCount;i++) {
      const r = 90 + (i%7)*34;
      const h = 45 + (i%6)*28;
      const m = new THREE.Mesh(new THREE.ConeGeometry(r,h,7), hillMat);
      const a = (i/hillCount)*Math.PI*2;
      const d = 1000 + (i%5)*160;
      m.position.set(Math.cos(a)*d, h/2 - 10, Math.sin(a)*d);
      m.receiveShadow = false;
      scene.add(m);
    }

    // clouds (simple billboards)
    const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent:true, opacity:0.75 });
    const cloudCount = state.quality==='high' ? 40 : 12;
    for (let i=0;i<cloudCount;i++){
      const g = new THREE.Group();
      for (let j=0;j<3;j++){
        const puff = new THREE.Mesh(new THREE.SphereGeometry(18+Math.random()*16, 7, 6), cloudMat);
        puff.position.set(j*18, Math.random()*4, Math.random()*10);
        g.add(puff);
      }
      const a = Math.random()*Math.PI*2; const d = 500 + Math.random()*900;
      g.position.set(Math.cos(a)*d, 180 + Math.random()*120, Math.sin(a)*d);
      scene.add(g);
    }

    envGroup = new THREE.Group(); scene.add(envGroup);
    trackGroup = new THREE.Group(); scene.add(trackGroup);

    window.addEventListener('resize', onResize);
  }

  function applyQuality() {
    const dpr = state.quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    renderer.setPixelRatio(dpr);
  }

  function onResize() {
    if (!renderer || !camera) return;
    camera.aspect = window.innerWidth/window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  }

  function clearGroup(g) {
    while (g.children.length) {
      const o = g.children[0]; g.remove(o);
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (Array.isArray(o.material)) o.material.forEach(m=>m.dispose()); else o.material.dispose(); }
    }
  }

  function getTrack(){ return TRACKS[state.trackIndex]; }
  function getSpec(){ return CARS[state.carType]; }
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  function lerp(a,b,t){ return a+(b-a)*t; }
  function fmtTime(ms){
    if (ms == null || ms < 0) return '--:--.---';
    const m = Math.floor(ms/60000), s = Math.floor((ms%60000)/1000), mm = Math.floor(ms%1000);
    return m + ':' + String(s).padStart(2,'0') + '.' + String(mm).padStart(3,'0');
  }
  function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function buildTrack(track) {
    clearGroup(trackGroup);
    clearGroup(envGroup);
    trackSamples = [];
    totalTrackLen = 0;

    const basePts = track.points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(basePts, true, 'catmullrom', 0.2);
    const segments = state.quality === 'high' ? 1100 : 700;
    const width = track.width;

    // Road geometry
    const roadPos = [];
    const roadCol = [];
    const roadColor = new THREE.Color(0x5a6467);
    for (let i=0;i<segments;i++){
      const t1 = i/segments, t2 = (i+1)/segments;
      const p1 = curve.getPointAt(t1);
      const p2 = curve.getPointAt(t2);
      const tan1 = curve.getTangentAt(t1).setY(0).normalize();
      const tan2 = curve.getTangentAt(t2).setY(0).normalize();
      const n1 = new THREE.Vector3(-tan1.z,0,tan1.x);
      const n2 = new THREE.Vector3(-tan2.z,0,tan2.x);
      const l1 = p1.clone().addScaledVector(n1, -width/2);
      const r1 = p1.clone().addScaledVector(n1, width/2);
      const l2 = p2.clone().addScaledVector(n2, -width/2);
      const r2 = p2.clone().addScaledVector(n2, width/2);
      // two tris
      roadPos.push(l1.x,l1.y+0.02,l1.z, r1.x,r1.y+0.02,r1.z, r2.x,r2.y+0.02,r2.z);
      roadPos.push(l1.x,l1.y+0.02,l1.z, r2.x,r2.y+0.02,r2.z, l2.x,l2.y+0.02,l2.z);
      for (let k=0;k<6;k++) roadCol.push(roadColor.r, roadColor.g, roadColor.b);
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos,3));
    roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(roadCol,3));
    // simple UVs based on world x/z
    const uvs = [];
    for (let i=0;i<roadPos.length;i+=3){ uvs.push(roadPos[i]*0.08, roadPos[i+2]*0.08); }
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs,2));
    roadGeo.computeVertexNormals();
    const roadMat = new THREE.MeshStandardMaterial({ color:0xffffff, map: asphaltTex, roughness:0.92, metalness:0.03 });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.receiveShadow = state.quality === 'high';
    trackGroup.add(road);

    // samples for physics/camera
    let prevP = null;
    for (let i=0;i<=segments;i++){
      const t = i/segments;
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t).normalize();
      const n = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
      if (prevP) totalTrackLen += p.distanceTo(prevP);
      trackSamples.push({x:p.x,y:p.y,z:p.z,tx:tan.x,ty:tan.y,tz:tan.z,nx:n.x,nz:n.z,len:totalTrackLen});
      prevP = p;
    }

    // curbs / rumble strips
    const curbRed = new THREE.MeshLambertMaterial({color:0xd85a52});
    const curbWhite = new THREE.MeshLambertMaterial({color:0xf0f0f0});
    const curbStep = state.quality === 'high' ? 4 : 7;
    for (let i=0;i<segments;i+=curbStep){
      const s = trackSamples[i];
      const s2 = trackSamples[(i+3)%segments];
      const ang = Math.atan2(s2.x-s.x, s2.z-s.z);
      const mat = ((i/curbStep)%2===0)?curbRed:curbWhite;
      const w = 2.2, h=0.12, d=1.1;
      for (const side of [-1,1]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat);
        m.position.set(s.x + s.nx*side*(width/2+1.1), s.y+0.06, s.z + s.nz*side*(width/2+1.1));
        m.rotation.y = ang;
        m.receiveShadow = state.quality==='high';
        trackGroup.add(m);
      }
    }

    // white edge lines
    const lineMat = new THREE.MeshBasicMaterial({color:0xf2f4f3});
    for (let i=0;i<segments;i+= (state.quality==='high'?8:14)){
      const s = trackSamples[i];
      const s2 = trackSamples[(i+2)%segments];
      const ang = Math.atan2(s2.x-s.x, s2.z-s.z);
      for (const side of [-1,1]) {
        const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 2.2), lineMat);
        ln.rotation.x = -Math.PI/2;
        ln.rotation.z = -ang;
        ln.position.set(s.x + s.nx*side*(width/2-0.8), s.y+0.03, s.z + s.nz*side*(width/2-0.8));
        trackGroup.add(ln);
      }
    }

    // start/finish
    const s0 = trackSamples[0], s6 = trackSamples[8] || trackSamples[1];
    const ang0 = Math.atan2(s6.x-s0.x, s6.z-s0.z);
    for (let r=0;r<4;r++){
      for (let c=0;c<10;c++){
        const mat = new THREE.MeshBasicMaterial({color: ((r+c)%2===0)?0xffffff:0x1e1f20});
        const sq = new THREE.Mesh(new THREE.PlaneGeometry((width-2)/10, 0.8), mat);
        sq.rotation.x = -Math.PI/2; sq.rotation.z = -ang0;
        const across = (c-4.5)*((width-2)/10);
        const along = (r-1.5)*0.8;
        sq.position.set(s0.x + Math.sin(ang0)*across + Math.cos(ang0)*along, s0.y+0.035, s0.z + Math.cos(ang0)*across - Math.sin(ang0)*along);
        trackGroup.add(sq);
      }
    }

    // barriers / scenery
    const barrierMat = new THREE.MeshLambertMaterial({color:0xc9ced0});
    const treeTrunk = new THREE.MeshLambertMaterial({color:0x7a5b44});
    const treeLeaf = new THREE.MeshLambertMaterial({color:0x6d9d67});
    const propStep = state.quality==='high'?10:20;
    for (let i=0;i<segments;i+=propStep){
      const s = trackSamples[i];
      const side = ((i/propStep)%2===0)?1:-1;
      // barrier posts
      const bx = s.x + s.nx*side*(width/2+2.2);
      const bz = s.z + s.nz*side*(width/2+2.2);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.4,1.2,0.4), barrierMat);
      post.position.set(bx, s.y+0.6, bz);
      post.castShadow = state.quality==='high';
      trackGroup.add(post);

      // trees / stands farther out
      if (i % (propStep*3) === 0) {
        const dist = width/2 + 10 + (i%40);
        const tx = s.x + s.nx*side*dist;
        const tz = s.z + s.nz*side*dist;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.7,3.2,5), treeTrunk);
        trunk.position.set(tx, s.y+1.6, tz); trunk.castShadow = state.quality==='high';
        envGroup.add(trunk);
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(2.8,6.5,6), treeLeaf);
        leaf.position.set(tx, s.y+6.0, tz); leaf.castShadow = state.quality==='high';
        envGroup.add(leaf);
      }
      // grandstand on a few spots (high mode extra)
      if (state.quality==='high' && i % 180 === 0) {
        const dist = width/2 + 16;
        const gx = s.x + s.nx*side*dist;
        const gz = s.z + s.nz*side*dist;
        const stand = new THREE.Mesh(new THREE.BoxGeometry(18,4,8), new THREE.MeshLambertMaterial({color:0x8a9095}));
        const ang = Math.atan2((trackSamples[(i+5)%segments].x-s.x),(trackSamples[(i+5)%segments].z-s.z));
        stand.position.set(gx, s.y+2, gz); stand.rotation.y = ang;
        envGroup.add(stand);
      }
    }

    // start pos
    const a0 = trackSamples[0], a1 = trackSamples[10] || trackSamples[1];
    startPos = { x:a0.x, y:a0.y, z:a0.z, angle: Math.atan2(a1.x-a0.x, a1.z-a0.z) };
  }
  function buildCarMesh(type) {
    if (carMesh) {
      scene.remove(carMesh);
      carMesh.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    }
    const spec = getSpec();
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness:0.45, metalness:0.25 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1f2327, roughness:0.8, metalness:0.1 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xaed3e6, roughness:0.1, metalness:0.3 });

    if (type === 'f1') {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.5,0.42,4.9), bodyMat); body.position.y=0.52; body.castShadow=state.quality==='high'; group.add(body);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(0.9,0.22,1.8), bodyMat); nose.position.set(0,0.4,2.9); group.add(nose);
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.85,0.5,1.2), dark); pod.position.set(0,0.86,-0.1); group.add(pod);
      const halo = new THREE.Mesh(new THREE.BoxGeometry(0.12,0.45,0.7), dark); halo.position.set(0,1.0,0.5); group.add(halo);
      const fw = new THREE.Mesh(new THREE.BoxGeometry(2.8,0.08,0.7), dark); fw.position.set(0,0.32,3.7); group.add(fw);
      const rw = new THREE.Mesh(new THREE.BoxGeometry(2.1,0.75,0.12), dark); rw.position.set(0,1.0,-2.25); group.add(rw);
      const wheelGeo = new THREE.CylinderGeometry(0.42,0.42,0.36,12);
      [[-0.95,0.42,1.9],[0.95,0.42,1.9],[-0.95,0.42,-1.5],[0.95,0.42,-1.5]].forEach(p=>{
        const w=new THREE.Mesh(wheelGeo,dark); w.rotation.z=Math.PI/2; w.position.set(p[0],p[1],p[2]); w.castShadow=state.quality==='high'; group.add(w);
      });
    } else {
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.2,0.62,4.5), bodyMat); body.position.y=0.72; body.castShadow=state.quality==='high'; group.add(body);
      const top = new THREE.Mesh(new THREE.BoxGeometry(1.65,0.72,1.9), bodyMat); top.position.set(0,1.26,-0.2); group.add(top);
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.45,0.55,1.0), glass); win.position.set(0,1.26,0.55); group.add(win);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.8,0.2,1.4), bodyMat); hood.position.set(0,0.92,1.2); group.add(hood);
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(2.0,0.08,0.4), dark); spoiler.position.set(0,1.15,-2.05); group.add(spoiler);
      const wheelGeo = new THREE.CylinderGeometry(0.46,0.46,0.42,12);
      [[-1.1,0.46,1.5],[1.1,0.46,1.5],[-1.1,0.46,-1.5],[1.1,0.46,-1.5]].forEach(p=>{
        const w=new THREE.Mesh(wheelGeo,dark); w.rotation.z=Math.PI/2; w.position.set(p[0],p[1],p[2]); w.castShadow=state.quality==='high'; group.add(w);
      });
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.45,0.12,0.06), new THREE.MeshBasicMaterial({color:0xfff1a8}));
      hl.position.set(-0.65,0.72,2.26); group.add(hl);
      const hr = hl.clone(); hr.position.set(0.65,0.72,2.26); group.add(hr);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.5,0.12,0.06), new THREE.MeshBasicMaterial({color:0xff5a4a}));
      tl.position.set(-0.7,0.78,-2.26); group.add(tl);
      const tr = tl.clone(); tr.position.set(0.7,0.78,-2.26); group.add(tr);
    }
    carMesh = group;
    scene.add(carMesh);
  }

  function closestTrackPoint(x,z){
    // sample around estimate using coarse stride
    let bestI=0, bestD=Infinity;
    const stride = 6;
    for (let i=0;i<trackSamples.length;i+=stride){
      const s=trackSamples[i]; const dx=x-s.x, dz=z-s.z; const d=dx*dx+dz*dz;
      if (d<bestD){bestD=d; bestI=i;}
    }
    let start=Math.max(0,bestI-stride-2), end=Math.min(trackSamples.length-1,bestI+stride+2);
    for (let i=start;i<=end;i++){
      const s=trackSamples[i]; const dx=x-s.x, dz=z-s.z; const d=dx*dx+dz*dz;
      if (d<bestD){bestD=d; bestI=i;}
    }
    const s=trackSamples[bestI];
    const dx=x-s.x, dz=z-s.z;
    const lateral = dx*s.nx + dz*s.nz;
    const prog = s.len / (totalTrackLen || 1);
    return {s, lateral, prog};
  }

  function resetRace() {
    const track = getTrack();
    buildTrack(track);
    buildCarMesh(state.carType);
    carX=startPos.x; carY=startPos.y; carZ=startPos.z; carAngle=startPos.angle;
    carSpeed=0; steer=0; carSlip=0; yawRate=0; vxLocal=0; vyLocal=0; lap=1; finished=false; crossedHalf=false; lastProgress=0; progress=0; bestLap=null;
    raceStart=performance.now(); lapStart=raceStart; lastT=0;
    state.mode='racing';
    menu.classList.add('hidden'); results.classList.add('hidden');
    hudTrack.textContent = track.name;
    placeCar(); updateCamera(true); updateHud(true);
  }

  function placeCar() {
    if (!carMesh) return;
    const info = closestTrackPoint(carX, carZ);
    // follow road height smoothly
    carY = lerp(carY, info.s.y, 0.25);
    carMesh.position.set(carX, carY, carZ);
    carMesh.rotation.y = carAngle;
    // small pitch/roll from slope and steering (visual only)
    const forwardY = (trackSamples[Math.min(trackSamples.length-1, (Math.floor(info.prog*trackSamples.length)+8)%trackSamples.length)]?.y || info.s.y) - info.s.y;
    carMesh.rotation.x = lerp(carMesh.rotation.x, clamp(-forwardY*0.08, -0.08, 0.08), 0.1);
    carMesh.rotation.z = lerp(carMesh.rotation.z, clamp(-steer*carSpeed*0.0008, -0.06, 0.06), 0.1);
  }

  function updateCamera(immediate){
    const speedFactor = clamp(Math.abs(carSpeed)/getSpec().maxSpeed, 0, 1);
    let tx, ty, tz, lx, ly, lz;
    if (state.cameraMode === 'hood') {
      tx = carX + Math.sin(carAngle) * 0.6;
      tz = carZ + Math.cos(carAngle) * 0.6;
      ty = carY + 1.45;
      lx = carX + Math.sin(carAngle) * 30;
      lz = carZ + Math.cos(carAngle) * 30;
      ly = carY + 1.1;
    } else if (state.cameraMode === 'cockpit') {
      tx = carX - Math.sin(carAngle) * 0.3;
      tz = carZ - Math.cos(carAngle) * 0.3;
      ty = carY + 1.25;
      lx = carX + Math.sin(carAngle) * 28;
      lz = carZ + Math.cos(carAngle) * 28;
      ly = carY + 1.0;
    } else {
      const behind = 11 + speedFactor*5;
      const height = 4.8 + speedFactor*1.2;
      const lookAhead = 16 + speedFactor*8;
      tx = carX - Math.sin(carAngle)*behind;
      tz = carZ - Math.cos(carAngle)*behind;
      ty = carY + height;
      lx = carX + Math.sin(carAngle)*lookAhead;
      lz = carZ + Math.cos(carAngle)*lookAhead;
      ly = carY + 1.5;
    }
    const smooth = state.cameraMode === 'chase' ? 0.10 : 0.18;
    if (immediate) { camera.position.set(tx,ty,tz); }
    else {
      camera.position.x += (tx-camera.position.x)*smooth;
      camera.position.y += (ty-camera.position.y)*smooth;
      camera.position.z += (tz-camera.position.z)*smooth;
    }
    camera.lookAt(lx,ly,lz);
    const targetFov = state.cameraMode === 'chase' ? (60 + speedFactor*10) : (58 + speedFactor*8);
    camera.fov += (targetFov - camera.fov) * 0.05;
    camera.updateProjectionMatrix();

    if (state.quality === 'high' && sun) {
      sun.position.set(carX + 180, carY + 260, carZ + 120);
      sun.target.position.set(carX, carY, carZ);
      sun.target.updateMatrixWorld();
    }
  }

  function pacejkaSlip(slip, B, C, D, E) {
    // Simplified Pacejka-like lateral force curve
    return D * Math.sin(C * Math.atan(B * slip - E * (B * slip - Math.atan(B * slip))));
  }

  function updateRace(dt) {
    if (state.mode !== 'racing') return;
    const spec = getSpec();
    const track = getTrack();
    const steps = 2; // small substeps for stability
    const h = dt / steps;

    for (let step = 0; step < steps; step++) {
      if (finished) {
        carSpeed *= 0.96; vxLocal *= 0.96; vyLocal *= 0.9; yawRate *= 0.9;
        carX += Math.sin(carAngle) * vxLocal * h + Math.cos(carAngle) * vyLocal * h;
        carZ += Math.cos(carAngle) * vxLocal * h - Math.sin(carAngle) * vyLocal * h;
        continue;
      }

      const up = keys.ArrowUp;
      const down = keys.ArrowDown;
      const left = keys.ArrowLeft;
      const right = keys.ArrowRight;

      // Steering input (smooth, realistic self-centering)
      const targetSteer = (left ? 1 : 0) - (right ? 1 : 0);
      const steerRate = 2.1;
      steer += (targetSteer - steer) * Math.min(1, steerRate * h);
      if (Math.abs(targetSteer) < 0.01) {
        const returnRate = 1.8 + (1 - clamp(Math.abs(vxLocal)/spec.maxSpeed,0,1)) * 1.8;
        steer += (0 - steer) * Math.min(1, returnRate * h);
        if (Math.abs(steer) < 0.0015) steer = 0;
      }
      steer = clamp(steer, -1, 1);

      // Steering angle (radians) - reduced at speed
      const speedAbs = Math.abs(vxLocal);
      const speedFactor = clamp(speedAbs / spec.maxSpeed, 0, 1);
      const maxSteer = (state.carType === 'f1' ? 0.42 : 0.55);
      const steerAngle = steer * maxSteer * (0.45 + (1-speedFactor)*0.55);

      // Longitudinal force
      let Fx = 0;
      if (up) Fx += spec.accel * 18;
      if (down) Fx -= spec.brake * 18;
      // drag / rolling resistance
      Fx -= vxLocal * (spec.friction * 1.8);
      Fx -= Math.sign(vxLocal) * vxLocal * vxLocal * 0.0035;
      if (!up && !down) Fx -= vxLocal * 2.2;

      // Tire slip angles (bicycle model)
      const wheelbase = 2.8;
      const a = wheelbase * 0.52; // CG to front
      const b = wheelbase * 0.48; // CG to rear
      const minV = 1.2;
      const vForSlip = Math.max(minV, speedAbs);
      const frontSlip = Math.atan2(vyLocal + yawRate * a, vForSlip) - steerAngle * Math.sign(vxLocal || 1);
      const rearSlip  = Math.atan2(vyLocal - yawRate * b, vForSlip);

      // Lateral forces (Pacejka-like). D scales with grip.
      const mass = spec.mass * 420;
      const Df = mass * spec.grip * 0.52;
      const Dr = mass * spec.grip * 0.56;
      const FyFront = -pacejkaSlip(frontSlip, 8.5, 1.4, Df, 0.2);
      const FyRear  = -pacejkaSlip(rearSlip,  8.0, 1.35, Dr, 0.2);

      // Clamp forces at very low speed to avoid jitter
      const lowSpeedFade = clamp((speedAbs - 0.5) / 2.0, 0, 1);
      const FyF = FyFront * lowSpeedFade;
      const FyR = FyRear * lowSpeedFade;

      // Yaw inertia
      const Iz = mass * 2.2;
      const yawAcc = (a * FyF - b * FyR) / Iz;

      // Update local velocities
      vxLocal += (Fx / mass + yawRate * vyLocal) * h;
      vyLocal += ((FyF + FyR) / mass - yawRate * vxLocal) * h;

      // limit reverse/top speed
      vxLocal = clamp(vxLocal, -20, spec.maxSpeed);
      // natural lateral damping when nearly stopped
      if (speedAbs < 1.0) vyLocal *= 0.9;

      // integrate yaw
      yawRate += yawAcc * h;
      yawRate *= (1 - Math.min(0.6, h * (1.8 + speedFactor*0.6))); // damping
      carAngle += yawRate * h;

      // carSpeed for HUD/logic
      carSpeed = vxLocal;
      carSlip = vyLocal;

      // world position
      const forwardX = Math.sin(carAngle);
      const forwardZ = Math.cos(carAngle);
      const sideX = Math.cos(carAngle);
      const sideZ = -Math.sin(carAngle);
      carX += (forwardX * vxLocal + sideX * vyLocal) * h;
      carZ += (forwardZ * vxLocal + sideZ * vyLocal) * h;

      // Track boundary / surface
      const info = closestTrackPoint(carX, carZ);
      const limit = track.width/2 - 1.6;
      if (Math.abs(info.lateral) > limit) {
        const over = Math.abs(info.lateral) - limit;
        const sign = info.lateral > 0 ? 1 : -1;
        carX -= info.s.nx * sign * over;
        carZ -= info.s.nz * sign * over;
        // wall/grass scrub
        const scrub = over > 2.0 ? 0.92 : 0.985;
        vxLocal *= scrub;
        vyLocal *= 0.75;
        yawRate *= 0.8;
        steer *= 0.9;
      }

      // Lap logic
      const prog = info.prog;
      if (!crossedHalf && lastProgress < 0.5 && prog >= 0.5) crossedHalf = true;
      if (crossedHalf && lastProgress > 0.86 && prog < 0.14) {
        const now = performance.now();
        const lapTime = now - lapStart;
        if (bestLap == null || lapTime < bestLap) bestLap = lapTime;
        lap++; lapStart = now; crossedHalf = false;
        if (lap > track.laps) {
          finished = true; lap = track.laps;
          onFinish(now - raceStart);
        }
      }
      lastProgress = prog; progress = prog;
    }

    placeCar();
    updateCamera(false);
    updateHud(false);
  }

  function updateHud(force){
    const now = performance.now();
    if (!force && now - lastHudUpdate < 50) return;
    lastHudUpdate = now;
    const track = getTrack();
    hudLap.textContent = Math.min(lap, track.laps) + '/' + track.laps;
    const elapsed = finished ? (Number(results.dataset.ms)||0) : (performance.now() - raceStart);
    hudTime.textContent = fmtTime(elapsed);
    hudBest.textContent = bestLap == null ? '--:--.---' : fmtTime(bestLap);
    hudSpeed.textContent = String(Math.max(0, Math.round(Math.abs(carSpeed) * 3.0)));
    // simple gear
    const sp = Math.abs(carSpeed);
    let g = 'N';
    if (sp > 1) g = '1';
    if (sp > 18) g = '2';
    if (sp > 32) g = '3';
    if (sp > 46) g = '4';
    if (sp > 60) g = '5';
    if (sp > 74) g = '6';
    if (carSpeed < -1) g = 'R';
    hudGear.textContent = g;
  }

  async function onFinish(totalMs){
    state.mode = 'finished';
    results.dataset.ms = String(totalMs);
    resultsTitle.textContent = 'Track complete';
    resultsTime.textContent = fmtTime(totalMs);
    let sub = '';
    const key = getTrack().id + '|' + state.carType;
    const prevBest = state.bests[key];
    if (!prevBest || totalMs < prevBest) {
      state.bests[key] = totalMs;
      localStorage.setItem('tt_bests', JSON.stringify(state.bests));
      sub = 'New personal best.';
    } else {
      sub = 'Personal best: ' + fmtTime(prevBest) + '.';
    }
    if (state.token) {
      try {
        const res = await fetch('/api/time', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ token: state.token, track: getTrack().id, car: state.carType, timeMs: totalMs }) });
        const data = await res.json();
        if (data.ok) sub += ' Submitted to leaderboard.';
        else if (data.error) sub += ' Leaderboard: ' + data.error;
      } catch(e) { sub += ' (Could not submit to leaderboard.)'; }
    } else {
      sub += ' Log in to post to the public leaderboard.';
    }
    resultsSub.textContent = sub;
    results.classList.remove('hidden');
    loadLeaderboard();
  }
  // UI / Auth / Leaderboard
  function renderTracks() {
    trackListEl.innerHTML = '';
    TRACKS.forEach((t, i) => {
      const btn = document.createElement('button');
      btn.className = 'track-btn' + (i === state.trackIndex ? ' selected' : '');
      btn.innerHTML = '<div><span class="track-name">' + escapeHtml(t.name) + '</span><span class="track-meta">' + t.laps + ' laps â€¢ ' + escapeHtml(t.badge) + '</span></div><span class="track-badge">Track ' + (i+1) + '</span>';
      btn.addEventListener('click', () => { state.trackIndex = i; renderTracks(); loadLeaderboard(); });
      trackListEl.appendChild(btn);
    });
  }
  function setAuthMsg(msg, ok){ authMsg.textContent = msg || ''; authMsg.className = 'auth-msg' + (ok ? ' ok' : ''); }
  function updateAuthUI(){
    const signedIn = !!state.token && !!state.name;
    document.getElementById('auth-signed-out').classList.toggle('hidden', signedIn);
    document.getElementById('auth-signed-in').classList.toggle('hidden', !signedIn);
    document.getElementById('signed-name').textContent = state.name || '';
  }
  async function apiPost(path, body){
    const res = await fetch(path, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
    return res.json();
  }
  async function doLogin(register){
    const name = document.getElementById('name-input').value.trim();
    const password = document.getElementById('pass-input').value;
    if (!name || !password) { setAuthMsg('Enter name and password.'); return; }
    setAuthMsg('Please wait...');
    try {
      const data = await apiPost(register ? '/api/register' : '/api/login', { name, password });
      if (!data.ok) { setAuthMsg(data.error || 'Something went wrong.'); return; }
      state.token = data.token; state.name = data.name;
      localStorage.setItem('tt_token', state.token); localStorage.setItem('tt_name', state.name);
      setAuthMsg(register ? 'Account created.' : 'Logged in.', true);
      updateAuthUI(); loadLeaderboard();
    } catch(e) { setAuthMsg('Could not reach server.'); }
  }
  function logout(){ state.token=''; state.name=''; localStorage.removeItem('tt_token'); localStorage.removeItem('tt_name'); updateAuthUI(); setAuthMsg('Logged out.', true); }
  async function loadLeaderboard(){
    const track = getTrack();
    leaderboardTrackLabel.textContent = track.name;
    leaderboardEl.innerHTML = '<div class="lb-empty">Loading...</div>';
    try {
      const res = await fetch('/api/leaderboard?track=' + encodeURIComponent(track.id));
      const data = await res.json();
      const rows = (data && data.rows) || [];
      if (!rows.length) { leaderboardEl.innerHTML = '<div class="lb-empty">No times yet. Be the first.</div>'; return; }
      leaderboardEl.innerHTML = rows.map(r => {
        const me = state.name && r.name.toLowerCase() === state.name.toLowerCase();
        return '<div class="lb-row'+(me?' me':'')+'">' +
          '<div class="lb-rank">#'+r.rank+'</div>' +
          '<div class="lb-name">'+escapeHtml(r.name)+'</div>' +
          '<div class="lb-car">'+escapeHtml(r.car||'')+'</div>' +
          '<div class="lb-time">'+fmtTime(r.timeMs)+'</div></div>';
      }).join('');
    } catch(e) {
      leaderboardEl.innerHTML = '<div class="lb-empty">Leaderboard unavailable (start server for public times).</div>';
    }
  }

  function selectCar(type){
    state.carType = type;
    document.getElementById('car-gt').classList.toggle('selected', type==='gt');
    document.getElementById('car-f1').classList.toggle('selected', type==='f1');
  }
  function selectQuality(q){
    state.quality = q;
    localStorage.setItem('tt_quality', q);
    document.getElementById('q-low').classList.toggle('selected', q==='low');
    document.getElementById('q-high').classList.toggle('selected', q==='high');
    // rebuild renderer/scene for quality change
    const wasRacing = state.mode === 'racing';
    initThree();
    buildTrack(getTrack());
    buildCarMesh(state.carType);
    if (wasRacing) {
      placeCar(); updateCamera(true);
    } else {
      carX=startPos.x; carY=startPos.y; carZ=startPos.z; carAngle=startPos.angle;
      placeCar(); updateCamera(true);
    }
  }

  function loop(t){
    requestAnimationFrame(loop);
    if (!lastT) lastT = t;
    const dt = Math.min(0.05, (t-lastT)/1000);
    lastT = t;
    updateRace(dt);
    renderer.render(scene, camera);
  }

  // wiring
  window.addEventListener('keydown', (e) => {
    if (e.code in keys) { keys[e.code] = true; e.preventDefault(); }
    if (e.code === 'KeyR' && state.mode === 'racing') resetRace();
    if (e.code === 'Escape' && state.mode === 'racing') { state.mode='menu'; menu.classList.remove('hidden'); }
  });
  window.addEventListener('keyup', (e) => { if (e.code in keys) { keys[e.code] = false; e.preventDefault(); } });

  document.getElementById('car-gt').addEventListener('click', ()=>selectCar('gt'));
  document.getElementById('car-f1').addEventListener('click', ()=>selectCar('f1'));
  document.getElementById('q-low').addEventListener('click', ()=>selectQuality('low'));
  document.getElementById('q-high').addEventListener('click', ()=>selectQuality('high'));
  document.getElementById('start-btn').addEventListener('click', resetRace);
  document.getElementById('again-btn').addEventListener('click', resetRace);
  document.getElementById('menu-btn').addEventListener('click', ()=>{ state.mode='menu'; results.classList.add('hidden'); menu.classList.remove('hidden'); loadLeaderboard(); });
  document.getElementById('login-btn').addEventListener('click', ()=>doLogin(false));
  document.getElementById('register-btn').addEventListener('click', ()=>doLogin(true));
  document.getElementById('logout-btn').addEventListener('click', logout);

  async function init(){
    renderTracks();
    selectCar('gt');
    initThree();
    buildTrack(getTrack());
    buildCarMesh(state.carType);
    // default quality button state
    document.getElementById('q-low').classList.toggle('selected', state.quality==='low');
    document.getElementById('q-high').classList.toggle('selected', state.quality==='high');
    carX=startPos.x; carY=startPos.y; carZ=startPos.z; carAngle=startPos.angle;
    placeCar(); updateCamera(true); updateAuthUI();

    if (state.token) {
      try {
        const res = await fetch('/api/me?token=' + encodeURIComponent(state.token));
        const data = await res.json();
        if (data.ok && data.user) { state.name = data.user.name; localStorage.setItem('tt_name', state.name); }
      } catch(e) {}
      updateAuthUI();
    }
    loadLeaderboard();
    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();








