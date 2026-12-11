import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { GLTFLoader } from 'https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'https://unpkg.com/three@0.160.0/examples/jsm/environments/RoomEnvironment.js';

(() => {
  'use strict';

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

  const TRACKS = [
    { id:'redbull', name:'Red Bull Ring (Spielberg)', badge:'Austria inspired', laps:3, width:20,
      points:[[0,0,140],[0,0,70],[0,1,-10],[0,3,-90],[10,5,-160],[60,8,-205],[130,10,-210],[185,9,-170],[200,7,-110],[185,6,-70],[140,5,-30],[120,4,20],[130,3,70],[165,2,110],[225,2,135],[290,3,130],[340,4,95],[355,4,35],[335,3,-25],[285,2,-45],[235,2,-35],[200,1,10],[225,1,70],[285,2,130],[335,3,190],[345,4,255],[305,4,300],[235,3,305],[165,2,285],[110,1,240],[65,0,190]] },
    { id:'monza', name:'Monza Circuit', badge:'Italy inspired', laps:3, width:20,
      points:[[-40,0,260],[-40,0,170],[-40,0,80],[-40,0,-10],[-30,0,-90],[-10,0,-150],[40,1,-190],[120,1,-210],[210,1,-210],[300,1,-190],[360,0,-140],[390,0,-70],[390,0,10],[370,0,80],[330,0,130],[270,1,150],[210,1,140],[170,1,110],[170,1,50],[200,1,0],[250,1,-30],[300,1,-30],[330,1,10],[320,1,60],[270,1,90],[210,0,90],[150,0,80],[100,0,110],[70,0,170],[40,0,230],[0,0,270]] },
    { id:'spa', name:'Spa-Francorchamps', badge:'Belgium inspired', laps:2, width:19,
      points:[[0,0,260],[40,0,230],[70,0,180],[70,1,120],[55,2,70],[20,4,30],[-20,7,-10],[-55,10,-55],[-70,12,-100],[-55,11,-150],[-10,9,-190],[60,8,-220],[140,7,-230],[220,6,-210],[280,6,-160],[310,7,-100],[300,9,-30],[260,10,20],[210,9,50],[150,8,45],[100,7,70],[90,6,130],[120,5,180],[170,4,220],[220,3,250],[260,2,290],[240,1,340],[180,0,360],[110,0,340],[60,0,300]] }
  ];

  const CARS = {
    gt: { name:'GT3', maxSpeed:72, accel:28, brake:44, friction:2.2, turnBase:1.55, grip:10.5, color:0x4db487, mass:1.0, modelUrl:null },
    f1: { name:'F1',  maxSpeed:96, accel:42, brake:58, friction:1.6, turnBase:1.25, grip:8.8,  color:0xdf6a52, mass:0.78, modelUrl:'assets/formula-car.glb' }
  };

  const state = {
    trackIndex: 0, carType: 'gt', quality: localStorage.getItem('tt_quality') || 'high',
    cameraMode: localStorage.getItem('tt_cam') || 'chase', mode: 'menu',
    token: localStorage.getItem('tt_token') || '', name: localStorage.getItem('tt_name') || '',
    bests: JSON.parse(localStorage.getItem('tt_bests') || '{}')
  };

  let renderer, scene, camera, sun, envMap;
  let carMesh, carModelTemplate = {}, trackGroup, envGroup;
  let trackSamples = [], totalTrackLen = 0, startPos = {x:0,y:0,z:0,angle:0};
  let carX=0, carY=0, carZ=0, carAngle=0, carSpeed=0, steer=0, carSlip=0, yawRate=0, vxLocal=0, vyLocal=0;
  let lap=1, lapStart=0, raceStart=0, bestLap=null, finished=false, crossedHalf=false, lastProgress=0, progress=0;
  let lastT=0, lastHudUpdate=0;
  const keys = { ArrowUp:false, ArrowDown:false, ArrowLeft:false, ArrowRight:false };
  function clamp(v,a,b){ return v<a?a:(v>b?b:v); }
  function lerp(a,b,t){ return a+(b-a)*t; }
  function fmtTime(ms){ if(ms==null||ms<0) return '--:--.---'; const m=Math.floor(ms/60000), s=Math.floor((ms%60000)/1000), mm=Math.floor(ms%1000); return m+':'+String(s).padStart(2,'0')+'.'+String(mm).padStart(3,'0'); }
  function escapeHtml(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function getTrack(){ return TRACKS[state.trackIndex]; }
  function getSpec(){ return CARS[state.carType]; }

  function makeAsphaltTexture() {
    const c = document.createElement('canvas'); c.width=512; c.height=512;
    const g = c.getContext('2d'); g.fillStyle='#5a6367'; g.fillRect(0,0,512,512);
    for(let i=0;i<12000;i++){ const v=60+Math.random()*60|0; g.fillStyle=`rgba(${v},${v},${v},${0.10})`; g.fillRect(Math.random()*512,Math.random()*512,2,2); }
    for(let i=0;i<500;i++){ g.strokeStyle='rgba(255,255,255,0.025)'; g.lineWidth=1; g.beginPath(); g.moveTo(Math.random()*512,Math.random()*512); g.lineTo(Math.random()*512,Math.random()*512); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(60,60); t.anisotropy=8; t.colorSpace=THREE.SRGBColorSpace; return t;
  }
  function makeGrassTexture() {
    const c = document.createElement('canvas'); c.width=512; c.height=512;
    const g = c.getContext('2d'); g.fillStyle='#6f8e63'; g.fillRect(0,0,512,512);
    for(let i=0;i<18000;i++){ const r=55+Math.random()*45|0, gg=95+Math.random()*70|0, b=40+Math.random()*35|0; g.fillStyle=`rgba(${r},${gg},${b},0.16)`; g.fillRect(Math.random()*512,Math.random()*512,2,2); }
    const t = new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(160,160); t.anisotropy=4; t.colorSpace=THREE.SRGBColorSpace; return t;
  }
  let asphaltTex=null, grassTex=null;

  function initThree() {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const dpr = state.quality === 'high' ? Math.min(window.devicePixelRatio||1, 2) : 1;
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0xbfd3df, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    wrap.innerHTML = '';
    wrap.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0xc7d8e3, 260, 1800);
    camera = new THREE.PerspectiveCamera(60, window.innerWidth/window.innerHeight, 0.1, 3500);
    camera.position.set(0,30,50);

    // environment/reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    envMap = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
    scene.environment = envMap;

    // sky
    const skyGeo = new THREE.SphereGeometry(2600, 20, 14);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { top:{value:new THREE.Color(0x6eaee8)}, mid:{value:new THREE.Color(0xbfd8ec)}, bottom:{value:new THREE.Color(0xeaf2f7)} },
      vertexShader:`varying vec3 vP; void main(){vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader:`uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; varying vec3 vP; void main(){ float h=normalize(vP).y*0.5+0.5; vec3 c = h>0.5 ? mix(mid,top,(h-0.5)*2.0) : mix(bottom,mid,h*2.0); gl_FragColor=vec4(c,1.0); }`
    });
    scene.add(new THREE.Mesh(skyGeo, skyMat));

    const hemi = new THREE.HemisphereLight(0xf6fbff, 0x7f8f79, 0.95);
    scene.add(hemi);
    sun = new THREE.DirectionalLight(0xfff1dc, 1.35);
    sun.position.set(260, 360, 180);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048,2048);
    sun.shadow.camera.left=-220; sun.shadow.camera.right=220; sun.shadow.camera.top=220; sun.shadow.camera.bottom=-220;
    sun.shadow.camera.near=20; sun.shadow.camera.far=1200; sun.shadow.bias=-0.00025;
    scene.add(sun); scene.add(sun.target);

    asphaltTex = asphaltTex || makeAsphaltTexture();
    grassTex = grassTex || makeGrassTexture();

    const groundGeo = new THREE.PlaneGeometry(10000,10000);
    const groundMat = new THREE.MeshStandardMaterial({ color:0x8ea87e, map:grassTex, roughness:1, metalness:0 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI/2; ground.position.y = -0.15; ground.receiveShadow = true;
    scene.add(ground);

    // hills
    const hillMat = new THREE.MeshStandardMaterial({ color:0xb8c8ad, roughness:1 });
    for(let i=0;i<40;i++){
      const r=100+(i%8)*35, h=50+(i%7)*30;
      const m = new THREE.Mesh(new THREE.ConeGeometry(r,h,7), hillMat);
      const a=(i/40)*Math.PI*2, d=1200+(i%6)*180;
      m.position.set(Math.cos(a)*d, h/2-10, Math.sin(a)*d);
      scene.add(m);
    }
    // clouds
    const cloudMat = new THREE.MeshStandardMaterial({ color:0xffffff, transparent:true, opacity:0.82, roughness:1 });
    for(let i=0;i<50;i++){
      const g = new THREE.Group();
      for(let j=0;j<4;j++){ const puff=new THREE.Mesh(new THREE.SphereGeometry(18+Math.random()*20,8,7), cloudMat); puff.position.set(j*20-20, Math.random()*6, Math.random()*12); g.add(puff); }
      const a=Math.random()*Math.PI*2, d=700+Math.random()*1200;
      g.position.set(Math.cos(a)*d, 200+Math.random()*140, Math.sin(a)*d);
      scene.add(g);
    }

    envGroup = new THREE.Group(); scene.add(envGroup);
    trackGroup = new THREE.Group(); scene.add(trackGroup);
    window.addEventListener('resize', onResize);
  }
  function onResize(){ if(!renderer||!camera) return; camera.aspect=window.innerWidth/window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); }
  function clearGroup(g){ while(g.children.length){ const o=g.children[0]; g.remove(o); if(o.geometry) o.geometry.dispose(); if(o.material){ if(Array.isArray(o.material)) o.material.forEach(m=>m.dispose()); else o.material.dispose(); } } }
  function buildTrack(track) {
    clearGroup(trackGroup); clearGroup(envGroup);
    trackSamples=[]; totalTrackLen=0;
    const basePts = track.points.map(p=>new THREE.Vector3(p[0],p[1],p[2]));
    const curve = new THREE.CatmullRomCurve3(basePts, true, 'catmullrom', 0.2);
    const segments = 1200;
    const width = track.width;

    const roadPos=[], uvs=[];
    for(let i=0;i<segments;i++){
      const t1=i/segments, t2=(i+1)/segments;
      const p1=curve.getPointAt(t1), p2=curve.getPointAt(t2);
      const tan1=curve.getTangentAt(t1).setY(0).normalize();
      const tan2=curve.getTangentAt(t2).setY(0).normalize();
      const n1=new THREE.Vector3(-tan1.z,0,tan1.x), n2=new THREE.Vector3(-tan2.z,0,tan2.x);
      const l1=p1.clone().addScaledVector(n1,-width/2), r1=p1.clone().addScaledVector(n1,width/2);
      const l2=p2.clone().addScaledVector(n2,-width/2), r2=p2.clone().addScaledVector(n2,width/2);
      roadPos.push(l1.x,l1.y+0.02,l1.z, r1.x,r1.y+0.02,r1.z, r2.x,r2.y+0.02,r2.z);
      roadPos.push(l1.x,l1.y+0.02,l1.z, r2.x,r2.y+0.02,r2.z, l2.x,l2.y+0.02,l2.z);
      // UVs
      const v1=i*0.2, v2=(i+1)*0.2;
      uvs.push(0,v1, 1,v1, 1,v2, 0,v1, 1,v2, 0,v2);
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos,3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs,2));
    roadGeo.computeVertexNormals();
    const roadMat = new THREE.MeshStandardMaterial({ color:0xd8d8d8, map:asphaltTex, roughness:0.88, metalness:0.04, envMapIntensity:0.4 });
    const road = new THREE.Mesh(roadGeo, roadMat); road.receiveShadow=true; trackGroup.add(road);

    // samples
    let prevP=null;
    for(let i=0;i<=segments;i++){
      const t=i/segments; const p=curve.getPointAt(t); const tan=curve.getTangentAt(t).normalize();
      const n=new THREE.Vector3(-tan.z,0,tan.x).normalize();
      if(prevP) totalTrackLen += p.distanceTo(prevP);
      trackSamples.push({x:p.x,y:p.y,z:p.z,tx:tan.x,ty:tan.y,tz:tan.z,nx:n.x,nz:n.z,len:totalTrackLen});
      prevP=p;
    }

    // curbs
    const curbRed=new THREE.MeshStandardMaterial({color:0xd9554d, roughness:0.7});
    const curbWhite=new THREE.MeshStandardMaterial({color:0xf2f2f2, roughness:0.7});
    for(let i=0;i<segments;i+=4){
      const s=trackSamples[i], s2=trackSamples[(i+3)%segments];
      const ang=Math.atan2(s2.x-s.x, s2.z-s.z);
      const mat=((i/4)%2===0)?curbRed:curbWhite;
      for(const side of [-1,1]){
        const m=new THREE.Mesh(new THREE.BoxGeometry(2.4,0.12,1.2), mat);
        m.position.set(s.x+s.nx*side*(width/2+1.2), s.y+0.06, s.z+s.nz*side*(width/2+1.2));
        m.rotation.y=ang; m.receiveShadow=true; trackGroup.add(m);
      }
    }

    // white lines
    const lineMat=new THREE.MeshBasicMaterial({color:0xf5f5f5});
    for(let i=0;i<segments;i+=6){
      const s=trackSamples[i], s2=trackSamples[(i+2)%segments];
      const ang=Math.atan2(s2.x-s.x, s2.z-s.z);
      for(const side of [-1,1]){
        const ln=new THREE.Mesh(new THREE.PlaneGeometry(0.35,2.4), lineMat);
        ln.rotation.x=-Math.PI/2; ln.rotation.z=-ang;
        ln.position.set(s.x+s.nx*side*(width/2-0.9), s.y+0.035, s.z+s.nz*side*(width/2-0.9));
        trackGroup.add(ln);
      }
    }

    // start/finish
    const s0=trackSamples[0], s6=trackSamples[8]||trackSamples[1];
    const ang0=Math.atan2(s6.x-s0.x, s6.z-s0.z);
    for(let r=0;r<4;r++){ for(let c=0;c<12;c++){
      const mat=new THREE.MeshBasicMaterial({color:((r+c)%2===0)?0xffffff:0x1d1f21});
      const sq=new THREE.Mesh(new THREE.PlaneGeometry((width-2)/12,0.85), mat);
      sq.rotation.x=-Math.PI/2; sq.rotation.z=-ang0;
      const across=(c-5.5)*((width-2)/12); const along=(r-1.5)*0.85;
      sq.position.set(s0.x + Math.sin(ang0)*across + Math.cos(ang0)*along, s0.y+0.04, s0.z + Math.cos(ang0)*across - Math.sin(ang0)*along);
      trackGroup.add(sq);
    }}

    // barriers, trees, grandstands
    const barrierMat=new THREE.MeshStandardMaterial({color:0xbec5c9, roughness:0.6, metalness:0.2});
    const armcoMat=new THREE.MeshStandardMaterial({color:0x9aa3a8, roughness:0.4, metalness:0.5});
    const treeTrunk=new THREE.MeshStandardMaterial({color:0x6f5642, roughness:1});
    const treeLeaf=new THREE.MeshStandardMaterial({color:0x5f8f5a, roughness:1});
    for(let i=0;i<segments;i+=8){
      const s=trackSamples[i]; const side=((i/8)%2===0)?1:-1;
      const bx=s.x+s.nx*side*(width/2+2.4), bz=s.z+s.nz*side*(width/2+2.4);
      const post=new THREE.Mesh(new THREE.BoxGeometry(0.35,1.3,0.35), barrierMat);
      post.position.set(bx,s.y+0.65,bz); post.castShadow=true; post.receiveShadow=true; trackGroup.add(post);
      if(i%16===0){
        const s2=trackSamples[(i+8)%segments];
        const rail=new THREE.Mesh(new THREE.BoxGeometry(0.15,0.5,4.5), armcoMat);
        const mx=(s.x+s2.x)/2 + s.nx*side*(width/2+2.6);
        const mz=(s.z+s2.z)/2 + s.nz*side*(width/2+2.6);
        rail.position.set(mx,(s.y+s2.y)/2+0.85,mz);
        rail.rotation.y=Math.atan2(s2.x-s.x,s2.z-s.z);
        trackGroup.add(rail);
      }
      if(i%48===0){
        const dist=width/2 + 12 + (i%96===0?10:0);
        const tx=s.x+s.nx*side*dist, tz=s.z+s.nz*side*dist;
        const trunk=new THREE.Mesh(new THREE.CylinderGeometry(0.5,0.8,3.6,7), treeTrunk);
        trunk.position.set(tx,s.y+1.8,tz); trunk.castShadow=true; envGroup.add(trunk);
        const leaf=new THREE.Mesh(new THREE.SphereGeometry(2.8,8,7), treeLeaf);
        leaf.position.set(tx,s.y+5.2,tz); leaf.castShadow=true; envGroup.add(leaf);
      }
      if(i%200===0){
        const dist=width/2+18; const gx=s.x+s.nx*side*dist, gz=s.z+s.nz*side*dist;
        const stand=new THREE.Mesh(new THREE.BoxGeometry(22,5,10), new THREE.MeshStandardMaterial({color:0x8a9096, roughness:0.8}));
        stand.position.set(gx,s.y+2.5,gz); stand.rotation.y=Math.atan2((trackSamples[(i+8)%segments].x-s.x),(trackSamples[(i+8)%segments].z-s.z));
        stand.castShadow=true; stand.receiveShadow=true; envGroup.add(stand);
      }
    }

    const a0=trackSamples[0], a1=trackSamples[10]||trackSamples[1];
    startPos={x:a0.x,y:a0.y,z:a0.z,angle:Math.atan2(a1.x-a0.x,a1.z-a0.z)};
  }
  const loader = new GLTFLoader();

  function buildProceduralGT() {
    const group = new THREE.Group();
    const paint = new THREE.MeshPhysicalMaterial({ color:0x3ea57a, metalness:0.6, roughness:0.25, clearcoat:0.8, clearcoatRoughness:0.15, envMapIntensity:1.2 });
    const dark = new THREE.MeshStandardMaterial({ color:0x1a1d20, roughness:0.7, metalness:0.2 });
    const glass = new THREE.MeshPhysicalMaterial({ color:0x9fd0ea, metalness:0, roughness:0.05, transparent:true, opacity:0.45, envMapIntensity:1.5 });
    const red = new THREE.MeshBasicMaterial({ color:0xff4a3d });
    const white = new THREE.MeshBasicMaterial({ color:0xfff0a8 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.25,0.58,4.7), paint); body.position.y=0.72; body.castShadow=true; group.add(body);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7,0.72,1.9), paint); cabin.position.set(0,1.28,-0.25); cabin.castShadow=true; group.add(cabin);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.5,0.56,1.0), glass); windshield.position.set(0,1.28,0.55); group.add(windshield);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.0,0.18,1.6), paint); hood.position.set(0,0.96,1.25); group.add(hood);
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(2.05,0.08,0.45), dark); spoiler.position.set(0,1.18,-2.1); group.add(spoiler);
    const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.2,0.08,0.6), dark); splitter.position.set(0,0.35,2.35); group.add(splitter);
    const wheelGeo = new THREE.CylinderGeometry(0.46,0.46,0.42,16);
    const rimGeo = new THREE.CylinderGeometry(0.28,0.28,0.43,12);
    [[-1.12,0.46,1.55],[1.12,0.46,1.55],[-1.12,0.46,-1.55],[1.12,0.46,-1.55]].forEach(p=>{
      const w=new THREE.Mesh(wheelGeo,dark); w.rotation.z=Math.PI/2; w.position.set(p[0],p[1],p[2]); w.castShadow=true; group.add(w);
      const rim=new THREE.Mesh(rimGeo,new THREE.MeshStandardMaterial({color:0xc8ccd0,metalness:0.8,roughness:0.2})); rim.rotation.z=Math.PI/2; rim.position.set(p[0],p[1],p[2]); group.add(rim);
    });
    const hl=new THREE.Mesh(new THREE.BoxGeometry(0.5,0.14,0.05), white); hl.position.set(-0.7,0.72,2.36); group.add(hl);
    const hr=hl.clone(); hr.position.set(0.7,0.72,2.36); group.add(hr);
    const tl=new THREE.Mesh(new THREE.BoxGeometry(0.55,0.14,0.05), red); tl.position.set(-0.7,0.78,-2.36); group.add(tl);
    const tr=tl.clone(); tr.position.set(0.7,0.78,-2.36); group.add(tr);
    return group;
  }

  async function loadCarModel(type) {
    if (carModelTemplate[type]) return carModelTemplate[type].clone();
    const spec = CARS[type];
    if (spec.modelUrl) {
      try {
        const gltf = await new Promise((resolve, reject) => loader.load(spec.modelUrl, resolve, undefined, reject));
        const model = gltf.scene;
        // normalize size/orientation roughly
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3(); box.getSize(size);
        const targetLen = 5.2;
        const scale = targetLen / Math.max(size.x, size.y, size.z, 0.001);
        model.scale.setScalar(scale);
        // center
        const box2 = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3(); box2.getCenter(center);
        model.position.sub(center);
        model.position.y += (size.y*scale)/2 * 0.1;
        // materials
        model.traverse(o => {
          if (o.isMesh) {
            o.castShadow = true; o.receiveShadow = true;
            if (o.material && o.material.isMeshStandardMaterial) { o.material.envMapIntensity = 1.2; o.material.needsUpdate = true; }
          }
        });
        carModelTemplate[type] = model;
        return model.clone();
      } catch (e) {
        console.warn('Model load failed, using procedural', e);
      }
    }
    // fallback/procedural
    const model = type === 'gt' ? buildProceduralGT() : buildProceduralGT(); // simple fallback
    carModelTemplate[type] = model;
    return model.clone();
  }

  async function buildCarMesh(type) {
    if (carMesh) { scene.remove(carMesh); carMesh = null; }
    carMesh = await loadCarModel(type);
    scene.add(carMesh);
    placeCar();
  }
  function closestTrackPoint(x,z){
    let bestI=0,bestD=Infinity; const stride=6;
    for(let i=0;i<trackSamples.length;i+=stride){ const s=trackSamples[i]; const dx=x-s.x,dz=z-s.z,d=dx*dx+dz*dz; if(d<bestD){bestD=d;bestI=i;} }
    let start=Math.max(0,bestI-stride-2), end=Math.min(trackSamples.length-1,bestI+stride+2);
    for(let i=start;i<=end;i++){ const s=trackSamples[i]; const dx=x-s.x,dz=z-s.z,d=dx*dx+dz*dz; if(d<bestD){bestD=d;bestI=i;} }
    const s=trackSamples[bestI]; const dx=x-s.x,dz=z-s.z; const lateral=dx*s.nx+dz*s.nz; const prog=s.len/(totalTrackLen||1);
    return {s,lateral,prog};
  }

  function placeCar() {
    if(!carMesh) return;
    const info = closestTrackPoint(carX,carZ);
    carY = lerp(carY, info.s.y, 0.25);
    carMesh.position.set(carX, carY, carZ);
    carMesh.rotation.y = carAngle;
    const forwardY = (trackSamples[Math.min(trackSamples.length-1,(Math.floor(info.prog*trackSamples.length)+8)%trackSamples.length)]?.y || info.s.y) - info.s.y;
    carMesh.rotation.x = lerp(carMesh.rotation.x || 0, clamp(-forwardY*0.08,-0.08,0.08), 0.1);
    carMesh.rotation.z = lerp(carMesh.rotation.z || 0, clamp(-steer*carSpeed*0.0008,-0.06,0.06), 0.1);
  }

  function updateCamera(immediate){
    const speedFactor = clamp(Math.abs(carSpeed)/getSpec().maxSpeed,0,1);
    let tx,ty,tz,lx,ly,lz;
    if(state.cameraMode==='hood'){
      tx=carX+Math.sin(carAngle)*0.8; tz=carZ+Math.cos(carAngle)*0.8; ty=carY+1.55;
      lx=carX+Math.sin(carAngle)*40; lz=carZ+Math.cos(carAngle)*40; ly=carY+1.1;
    } else if(state.cameraMode==='cockpit'){
      tx=carX-Math.sin(carAngle)*0.2; tz=carZ-Math.cos(carAngle)*0.2; ty=carY+1.3;
      lx=carX+Math.sin(carAngle)*35; lz=carZ+Math.cos(carAngle)*35; ly=carY+1.0;
    } else {
      const behind=11+speedFactor*5, height=5.0+speedFactor*1.3, lookAhead=18+speedFactor*10;
      tx=carX-Math.sin(carAngle)*behind; tz=carZ-Math.cos(carAngle)*behind; ty=carY+height;
      lx=carX+Math.sin(carAngle)*lookAhead; lz=carZ+Math.cos(carAngle)*lookAhead; ly=carY+1.5;
    }
    const smooth = state.cameraMode==='chase'?0.10:0.18;
    if(immediate){ camera.position.set(tx,ty,tz); } else {
      camera.position.x += (tx-camera.position.x)*smooth;
      camera.position.y += (ty-camera.position.y)*smooth;
      camera.position.z += (tz-camera.position.z)*smooth;
    }
    camera.lookAt(lx,ly,lz);
    const targetFov = state.cameraMode==='chase' ? (60+speedFactor*12) : (58+speedFactor*8);
    camera.fov += (targetFov-camera.fov)*0.05; camera.updateProjectionMatrix();
    if(sun){ sun.position.set(carX+260, carY+360, carZ+180); sun.target.position.set(carX,carY,carZ); sun.target.updateMatrixWorld(); }
  }

  function pacejkaSlip(slip,B,C,D,E){ return D*Math.sin(C*Math.atan(B*slip - E*(B*slip - Math.atan(B*slip)))); }

  function updateRace(dt){
    if(state.mode!=='racing') return;
    const spec=getSpec(); const track=getTrack();
    const steps=2; const h=dt/steps;
    for(let step=0;step<steps;step++){
      if(finished){ carSpeed*=0.96; vxLocal*=0.96; vyLocal*=0.9; yawRate*=0.9; carX += Math.sin(carAngle)*vxLocal*h + Math.cos(carAngle)*vyLocal*h; carZ += Math.cos(carAngle)*vxLocal*h - Math.sin(carAngle)*vyLocal*h; continue; }
      const up=keys.ArrowUp, down=keys.ArrowDown, left=keys.ArrowLeft, right=keys.ArrowRight;
      const targetSteer=(left?1:0)-(right?1:0);
      steer += (targetSteer-steer)*Math.min(1,2.1*h);
      if(Math.abs(targetSteer)<0.01){ const rr=1.8+(1-clamp(Math.abs(vxLocal)/spec.maxSpeed,0,1))*1.8; steer += (0-steer)*Math.min(1,rr*h); if(Math.abs(steer)<0.0015) steer=0; }
      steer=clamp(steer,-1,1);
      const speedAbs=Math.abs(vxLocal), speedFactor=clamp(speedAbs/spec.maxSpeed,0,1);
      const maxSteer=(state.carType==='f1'?0.42:0.55);
      const steerAngle=steer*maxSteer*(0.45+(1-speedFactor)*0.55);
      let Fx=0; if(up) Fx+=spec.accel*18; if(down) Fx-=spec.brake*18;
      Fx -= vxLocal*(spec.friction*1.8); Fx -= Math.sign(vxLocal)*vxLocal*vxLocal*0.0035; if(!up&&!down) Fx -= vxLocal*2.2;
      const wheelbase=2.8, a=wheelbase*0.52, b=wheelbase*0.48, minV=1.2, vForSlip=Math.max(minV,speedAbs);
      const frontSlip=Math.atan2(vyLocal + yawRate*a, vForSlip) - steerAngle*Math.sign(vxLocal||1);
      const rearSlip =Math.atan2(vyLocal - yawRate*b, vForSlip);
      const mass=spec.mass*420, Df=mass*spec.grip*0.52, Dr=mass*spec.grip*0.56;
      const FyF=-pacejkaSlip(frontSlip,8.5,1.4,Df,0.2)*clamp((speedAbs-0.5)/2.0,0,1);
      const FyR=-pacejkaSlip(rearSlip, 8.0,1.35,Dr,0.2)*clamp((speedAbs-0.5)/2.0,0,1);
      const Iz=mass*2.2; const yawAcc=(a*FyF - b*FyR)/Iz;
      vxLocal += (Fx/mass + yawRate*vyLocal)*h;
      vyLocal += ((FyF+FyR)/mass - yawRate*vxLocal)*h;
      vxLocal = clamp(vxLocal,-20,spec.maxSpeed);
      if(speedAbs<1.0) vyLocal*=0.9;
      yawRate += yawAcc*h; yawRate *= (1-Math.min(0.6,h*(1.8+speedFactor*0.6))); carAngle += yawRate*h;
      carSpeed=vxLocal; carSlip=vyLocal;
      const forwardX=Math.sin(carAngle), forwardZ=Math.cos(carAngle), sideX=Math.cos(carAngle), sideZ=-Math.sin(carAngle);
      carX += (forwardX*vxLocal + sideX*vyLocal)*h;
      carZ += (forwardZ*vxLocal + sideZ*vyLocal)*h;
      const info=closestTrackPoint(carX,carZ); const limit=track.width/2-1.6;
      if(Math.abs(info.lateral)>limit){ const over=Math.abs(info.lateral)-limit; const sign=info.lateral>0?1:-1; carX -= info.s.nx*sign*over; carZ -= info.s.nz*sign*over; vxLocal *= over>2?0.92:0.985; vyLocal*=0.75; yawRate*=0.8; steer*=0.9; }
      const prog=info.prog;
      if(!crossedHalf && lastProgress<0.5 && prog>=0.5) crossedHalf=true;
      if(crossedHalf && lastProgress>0.86 && prog<0.14){ const now=performance.now(); const lapTime=now-lapStart; if(bestLap==null||lapTime<bestLap) bestLap=lapTime; lap++; lapStart=now; crossedHalf=false; if(lap>track.laps){ finished=true; lap=track.laps; onFinish(now-raceStart); } }
      lastProgress=prog; progress=prog;
    }
    placeCar(); updateCamera(false); updateHud(false);
  }

  async function resetRace(){
    const track=getTrack();
    buildTrack(track);
    await buildCarMesh(state.carType);
    carX=startPos.x; carY=startPos.y; carZ=startPos.z; carAngle=startPos.angle;
    carSpeed=0; steer=0; carSlip=0; yawRate=0; vxLocal=0; vyLocal=0; lap=1; finished=false; crossedHalf=false; lastProgress=0; progress=0; bestLap=null;
    raceStart=performance.now(); lapStart=raceStart; lastT=0; state.mode='racing';
    menu.classList.add('hidden'); results.classList.add('hidden'); hudTrack.textContent=track.name;
    placeCar(); updateCamera(true); updateHud(true);
  }

  function updateHud(force){
    const now=performance.now(); if(!force && now-lastHudUpdate<50) return; lastHudUpdate=now;
    const track=getTrack(); hudLap.textContent=Math.min(lap,track.laps)+'/'+track.laps;
    const elapsed = finished ? (Number(results.dataset.ms)||0) : (performance.now()-raceStart);
    hudTime.textContent=fmtTime(elapsed); hudBest.textContent=bestLap==null?'--:--.---':fmtTime(bestLap);
    hudSpeed.textContent=String(Math.max(0,Math.round(Math.abs(carSpeed)*3.0)));
    const sp=Math.abs(carSpeed); let g='N'; if(sp>1) g='1'; if(sp>18) g='2'; if(sp>32) g='3'; if(sp>46) g='4'; if(sp>60) g='5'; if(sp>74) g='6'; if(carSpeed<-1) g='R'; hudGear.textContent=g;
  }

  async function onFinish(totalMs){
    state.mode='finished'; results.dataset.ms=String(totalMs);
    resultsTitle.textContent='Track complete'; resultsTime.textContent=fmtTime(totalMs);
    let sub=''; const key=getTrack().id+'|'+state.carType; const prevBest=state.bests[key];
    if(!prevBest || totalMs<prevBest){ state.bests[key]=totalMs; localStorage.setItem('tt_bests', JSON.stringify(state.bests)); sub='New personal best.'; }
    else { sub='Personal best: '+fmtTime(prevBest)+'.'; }
    if(state.token){ try{ const res=await fetch('/api/time',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:state.token,track:getTrack().id,car:state.carType,timeMs:totalMs})}); const data=await res.json(); if(data.ok) sub+=' Submitted to leaderboard.'; else if(data.error) sub+=' Leaderboard: '+data.error; } catch(e){ sub+=' (Could not submit to leaderboard.)'; } }
    else { sub+=' Log in to post to the public leaderboard.'; }
    resultsSub.textContent=sub; results.classList.remove('hidden'); loadLeaderboard();
  }
  // UI / Auth / Leaderboard
  function renderTracks() {
    trackListEl.innerHTML = '';
    TRACKS.forEach((t, i) => {
      const btn = document.createElement('button');
      btn.className = 'track-btn' + (i === state.trackIndex ? ' selected' : '');
      btn.innerHTML = '<div><span class="track-name">' + escapeHtml(t.name) + '</span><span class="track-meta">' + t.laps + ' laps • ' + escapeHtml(t.badge) + '</span></div><span class="track-badge">Track ' + (i+1) + '</span>';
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
  }

  function drawMinimap(){
    const c = document.getElementById('minimap');
    if(!c || !trackSamples.length) return;
    const ctx = c.getContext('2d');
    const w=c.width, h=c.height;
    ctx.clearRect(0,0,w,h);
    // bounds
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const s of trackSamples){ if(s.x<minX)minX=s.x; if(s.x>maxX)maxX=s.x; if(s.z<minZ)minZ=s.z; if(s.z>maxZ)maxZ=s.z; }
    const pad=18; const scale=Math.min((w-pad*2)/(maxX-minX||1),(h-pad*2)/(maxZ-minZ||1));
    const ox = (w - (maxX-minX)*scale)/2 - minX*scale;
    const oy = (h - (maxZ-minZ)*scale)/2 - minZ*scale;
    const tx=x=>x*scale+ox, tz=z=>z*scale+oy;
    ctx.lineWidth=6; ctx.strokeStyle='rgba(255,255,255,0.25)'; ctx.lineCap='round'; ctx.beginPath();
    trackSamples.forEach((s,i)=>{ if(i===0) ctx.moveTo(tx(s.x),tz(s.z)); else ctx.lineTo(tx(s.x),tz(s.z)); }); ctx.closePath(); ctx.stroke();
    ctx.lineWidth=2.5; ctx.strokeStyle='#7fd6b2'; ctx.stroke();
    // car
    ctx.fillStyle='#ff6b5b'; ctx.beginPath(); ctx.arc(tx(carX),tz(carZ),4,0,Math.PI*2); ctx.fill();
  }

  function loop(t){
    requestAnimationFrame(loop);
    if(!lastT) lastT=t;
    const dt=Math.min(0.05,(t-lastT)/1000);
    lastT=t;
    updateRace(dt);
    drawMinimap();
    renderer.render(scene,camera);
  }

  // wiring
  window.addEventListener('keydown', (e) => {
    if(e.code in keys){ keys[e.code]=true; e.preventDefault(); }
    if(e.code==='KeyR' && state.mode==='racing') resetRace();
    if(e.code==='Escape' && state.mode==='racing'){ state.mode='menu'; menu.classList.remove('hidden'); }
    if(e.code==='KeyC'){
      const modes=['chase','hood','cockpit'];
      state.cameraMode=modes[(modes.indexOf(state.cameraMode)+1)%modes.length];
      localStorage.setItem('tt_cam', state.cameraMode);
      updateCamera(true);
    }
  });
  window.addEventListener('keyup', (e) => { if(e.code in keys){ keys[e.code]=false; e.preventDefault(); } });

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
    selectCar(state.carType || 'gt');
    document.getElementById('q-low').classList.toggle('selected', state.quality==='low');
    document.getElementById('q-high').classList.toggle('selected', state.quality==='high');
    initThree();
    buildTrack(getTrack());
    await buildCarMesh(state.carType);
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
