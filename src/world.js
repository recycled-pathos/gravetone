// GRAVETONE world. The camera stays near the origin; the churchyard scrolls through it.
// Path space: u = metres sideways from the path centre, p = metres along the path.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const METAL = { silver: 0xcfe3f2, iron: 0xb08a72, gold: 0xffc65a, bronze: 0xe0964a, bone: 0xe8dfc8, moon: 0xb9a4ff, ghost: 0xc8402f, unknown: 0x6fe3c1 };
const SITE_U = 1.5, SITE_AHEAD = 3.7, PACE = 0.72;
const rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const crv = p => Math.sin(p * 0.11) * 1.1 + Math.sin(p * 0.047 + 1) * 1.2;
const hgt = (u, p) => ss(1.6, 9, Math.abs(u)) * (0.4 + 0.35 * Math.sin(u * 0.35 + p * 0.21) + 0.3 * Math.sin(p * 0.37 - u * 0.2));

const GLSL_PATH = /* glsl */`
uniform float uDist; uniform float uTime; uniform vec4 uPit; uniform float uSink;
float crv(float p){ return sin(p*.11)*1.1 + sin(p*.047+1.)*1.2; }
float hgt(float u,float p){ return smoothstep(1.6,9.,abs(u))*(.4+.35*sin(u*.35+p*.21)+.3*sin(p*.37-u*.2)); }
`;

function noiseTexture(n = 256) {
  const lat = [];
  const layer = (freq, seed) => {
    const g = lat[seed] || (lat[seed] = Float32Array.from({ length: 128 * 128 }, Math.random));
    return (x, y) => {
      const fx = x / n * freq, fy = y / n * freq, ix = Math.floor(fx), iy = Math.floor(fy);
      let a = fx - ix, b = fy - iy; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const at = (i, j) => g[(j % freq) * 128 + (i % freq)];
      return mix(mix(at(ix, iy), at(ix + 1, iy), a), mix(at(ix, iy + 1), at(ix + 1, iy + 1), a), b);
    };
  };
  const chans = [[4, 8, 16, 32, 64], [5, 10, 20, 40, 80], [32, 64, 128]].map((fs, c) => fs.map((f, i) => layer(f, c * 6 + i)));
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (y * n + x) * 4;
    chans.forEach((ls, c) => { let s = 0, a = 1, t = 0; for (const l of ls) { s += l(x, y) * a; t += a; a *= 0.55; } d[o + c] = 255 * clamp((s / t - 0.5) * 1.5 + 0.5); });
    d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------- procedural stand-ins for every GLB ----------
function fallbacks(M) {
  const mesh = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };
  const box = (w, h, d, m, ...r) => mesh(new THREE.BoxGeometry(w, h, d), m, ...r);
  const cyl = (a, b, h, m, ...r) => mesh(new THREE.CylinderGeometry(a, b, h, 14), m, ...r);
  const grp = (...o) => { const g = new THREE.Group(); g.add(...o); return g; };
  const lathe = (pts, m) => mesh(new THREE.LatheGeometry(pts.map(a => new THREE.Vector2(...a)), 28), m);
  const round = (w, h, d) => {
    const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true); s.lineTo(w / 2, 0);
    return mesh(new THREE.ExtrudeGeometry(s, { depth: d, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 }), M.stone, 0, 0, -d / 2);
  };
  const tree = seed => {
    const g = new THREE.Group(); let s = seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const up = new THREE.Vector3(0, 1, 0);
    const branch = (pos, dir, len, rad, n) => {
      const end = pos.clone().addScaledVector(dir, len);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.62, rad, len, 6, 1), M.bark);
      m.position.copy(pos).lerp(end, 0.5); m.quaternion.setFromUnitVectors(up, dir); g.add(m);
      if (n) for (let i = 0; i < (n > 3 ? 2 : 3); i++) branch(end, dir.clone().add(new THREE.Vector3(r() - 0.5, r() * 0.5 - 0.12, r() - 0.5).multiplyScalar(1.7)).normalize(), len * (0.62 + r() * 0.22), rad * 0.6, n - 1);
    };
    branch(new THREE.Vector3(), new THREE.Vector3(0.08, 1, 0).normalize(), 2, 0.24, 4);
    return mergeByMaterial(g);
  };
  return {
    grave_round: () => grp(round(0.75, 1.15, 0.16), box(0.95, 0.14, 0.4, M.stone, 0, 0.05)),
    grave_slab: () => grp(box(0.7, 1, 0.14, M.stone, 0, 0.5), box(0.8, 0.1, 0.2, M.stone, 0, 1)),
    grave_broken: () => grp(box(0.7, 0.55, 0.15, M.stone, 0, 0.25, 0, 0, 0, 0.1), box(0.6, 0.4, 0.14, M.stone, 0.5, 0.1, 0.3, 1.2, 0.4)),
    grave_cross: () => grp(box(0.18, 1.5, 0.16, M.stone, 0, 0.75), box(0.8, 0.18, 0.16, M.stone, 0, 1.1), box(0.6, 0.25, 0.4, M.stone, 0, 0.12)),
    grave_obelisk: () => grp(mesh(new THREE.CylinderGeometry(0.13, 0.26, 1.8, 4), M.stone, 0, 1.3), box(0.6, 0.45, 0.6, M.stone, 0, 0.22)),
    grave_angel: () => grp(box(0.7, 0.6, 0.6, M.stone, 0, 0.3), cyl(0.12, 0.27, 1, M.stone, 0, 1.1), mesh(new THREE.SphereGeometry(0.13, 12, 10), M.stone, 0, 1.7),
      box(0.5, 0.8, 0.05, M.stone, 0.32, 1.35, -0.1, 0, 0.4, -0.35), box(0.5, 0.8, 0.05, M.stone, -0.32, 1.35, -0.1, 0, -0.4, 0.35)),
    chapel: () => grp(box(5, 4.5, 8, M.dark, 0, 2.25), mesh(new THREE.CylinderGeometry(0.1, 3.7, 2.8, 4), M.dark, 0, 5.9, 0, 0, Math.PI / 4), box(2.4, 8, 2.4, M.dark, -3, 4, 2.5),
      mesh(new THREE.ConeGeometry(1.8, 4, 4), M.dark, -3, 10, 2.5, 0, Math.PI / 4), box(0.8, 1.9, 0.1, M.window, 0.5, 2.4, 4.02)),
    tree_a: () => tree(7331), tree_b: () => tree(90210),
    fence: () => { const g = new THREE.Group(); for (let i = 0; i < 9; i++) g.add(box(0.035, 1.25, 0.035, M.iron, -1.2 + i * 0.3, 0.62), mesh(new THREE.ConeGeometry(0.045, 0.16, 4), M.iron, -1.2 + i * 0.3, 1.32)); g.add(box(2.7, 0.04, 0.04, M.iron, 0, 0.25), box(2.7, 0.04, 0.04, M.iron, 0, 1.08)); return mergeByMaterial(g); },
    lychgate: () => grp(box(0.2, 2.3, 0.2, M.bark, -1.4, 1.15), box(0.2, 2.3, 0.2, M.bark, 1.4, 1.15), box(3.6, 0.1, 1.2, M.dark, 0, 2.6, 0.5, 0.7), box(3.6, 0.1, 1.2, M.dark, 0, 2.6, -0.5, -0.7)),
    lantern: () => grp(cyl(0.09, 0.11, 0.04, M.brass, 0, 0.02), cyl(0.07, 0.07, 0.2, M.glass, 0, 0.14), cyl(0.03, 0.1, 0.08, M.brass, 0, 0.28), mesh(new THREE.TorusGeometry(0.08, 0.008, 6, 20), M.brass, 0, 0.36)),
    detector: () => {
      const g = grp(mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.45, 10), M.brass, 0, -0.38, -0.6, Math.PI / 2 - 0.56), box(0.05, 0.12, 0.06, M.bark), box(0.12, 0.08, 0.16, M.brass, 0, 0.02, -0.18));
      const c = grp(mesh(new THREE.TorusGeometry(0.19, 0.022, 10, 40), M.brass, 0, 0, 0, Math.PI / 2), box(0.36, 0.015, 0.03, M.brass)); c.name = 'coil'; c.position.set(0, -0.77, -1.22); g.add(c); return g;
    },
    trowel: () => grp(cyl(0.02, 0.025, 0.16, M.bark, 0, 0.3), cyl(0.05, 0.005, 0.24, M.iron, 0, 0.1)),
    item_locket: () => grp(mesh(new THREE.SphereGeometry(0.4, 32, 20).scale(1, 1.15, 0.3), M.silver), mesh(new THREE.TorusGeometry(0.09, 0.025, 8, 24), M.silver, 0, 0.53)),
    item_thimble: () => grp(cyl(0.24, 0.36, 0.8, M.silver)),
    item_nail: () => grp(cyl(0.06, 0.01, 0.9, M.rust), box(0.26, 0.08, 0.26, M.rust, 0, 0.46)),
    item_ring: () => grp(mesh(new THREE.TorusGeometry(0.36, 0.07, 16, 48), M.gold), mesh(new THREE.OctahedronGeometry(0.13), M.silver, 0, 0.47)),
    item_bell: () => grp(lathe([[0.42, -0.45], [0.33, -0.3], [0.26, 0], [0.18, 0.16], [0, 0.2]], M.bronze), cyl(0.05, 0.06, 0.35, M.bark, 0, 0.36)),
    item_key: () => grp(mesh(new THREE.TorusGeometry(0.17, 0.045, 10, 28), M.rust, 0, 0.33), cyl(0.04, 0.04, 0.68, M.rust, 0, -0.15), box(0.22, 0.16, 0.05, M.rust, 0.12, -0.38)),
    item_gravetone: () => grp(box(0.1, 0.8, 0.12, M.silver, -0.2, 0.2), box(0.1, 0.8, 0.12, M.silver, 0.2, 0.2), box(0.5, 0.1, 0.12, M.silver, 0, -0.2), cyl(0.05, 0.03, 0.4, M.gold, 0, -0.42)),
    item_tooth: () => grp(mesh(new THREE.TorusGeometry(0.38, 0.1, 10, 24, Math.PI), M.bone, 0, -0.1, 0, Math.PI / 2), box(0.1, 0.18, 0.1, M.gold, 0, 0, 0.38)),
    caller: () => grp(lathe([[0.5, 0], [0.42, 0.5], [0.36, 0.95], [0.3, 1.2], [0.13, 1.36], [0.16, 1.5], [0.15, 1.62], [0, 1.74]], M.shroud),
      cyl(0.03, 0.07, 0.75, M.shroud, -0.3, 1.1, 0.3, 1.2, 0, 0.2), cyl(0.03, 0.07, 0.75, M.shroud, 0.3, 1.1, 0.3, 1.2, 0, -0.2), mesh(new THREE.SphereGeometry(0.03, 8, 8), M.dark, -0.055, 1.56, 0.14), mesh(new THREE.SphereGeometry(0.03, 8, 8), M.dark, 0.055, 1.56, 0.14)),
  };
}
// Collapses many small meshes into one draw call per material.
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const by = new Map();
  root.traverse(o => { if (o.isMesh) { const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld); if (!by.has(o.material)) by.set(o.material, []); by.get(o.material).push(g); } });
  const out = new THREE.Group();
  for (const [m, gs] of by) {
    const g = new THREE.BufferGeometry();
    for (const [name, k] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const a = new Float32Array(gs.reduce((n, q) => n + q.attributes.position.count * k, 0)); let off = 0;
      for (const q of gs) { if (q.attributes[name]) a.set(q.attributes[name].array, off); off += q.attributes.position.count * k; }
      g.setAttribute(name, new THREE.BufferAttribute(a, k));
    }
    out.add(new THREE.Mesh(g, m));
  }
  return out;
}

const FIT = { grave_cross: 1.6, grave_round: 1.15, grave_slab: 1.05, grave_obelisk: 2.3, grave_angel: 2.2, grave_broken: 0.8, chapel: 13, tree_a: 6.6, tree_b: 5.6, fence: 1.35, lychgate: 3.6, lantern: 0.36, caller: 1.8 };
const NAMES = ['grave_cross', 'grave_round', 'grave_slab', 'grave_obelisk', 'grave_angel', 'grave_broken', 'chapel', 'tree_a', 'tree_b', 'fence', 'lychgate', 'lantern', 'detector', 'trowel',
  'item_locket', 'item_nail', 'item_ring', 'item_bell', 'item_thimble', 'item_key', 'item_tooth', 'item_gravetone', 'caller'];

export async function createWorld(canvas, onProgress = () => {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NoToneMapping; // ACES + sRGB happen in the final pass
  renderer.setClearColor(0x07090c);
  let pixelRatio = Math.min(1.5, window.devicePixelRatio || 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.08, 400);
  const fog = scene.fog = new THREE.FogExp2(0x34454f, 0.03);
  const noise = noiseTexture();

  // --- environment for metals ---
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec3 d;void main(){float h=normalize(d).y;vec3 c=mix(vec3(.10,.15,.19),vec3(.02,.03,.05),smoothstep(0.,.8,h));c=mix(c,vec3(.025,.018,.012),smoothstep(-.02,-.25,h));gl_FragColor=vec4(c,1.);}' })));
  const panel = (c, i, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m); };
  panel(0xffa850, 9, 4, 6, -8, 2, 7); panel(0xbfdcf0, 6, 5, 5, 8, 6, -8); panel(0xbfdcf0, 1.6, 1.5, 10, 10, 1, 4); panel(0xffc890, 1.2, 8, 1, 0, -3, 10);
  const pm = new THREE.PMREMGenerator(renderer), env = pm.fromScene(envScene, 0.03).texture; pm.dispose();
  scene.environment = env; scene.environmentIntensity = 0.55;

  // --- materials ---
  const std = (color, roughness = 0.9, metalness = 0, x = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...x });
  const met = (c, r) => std(c, r, 1, { envMap: env, envMapIntensity: 1.7 });
  const M = {
    stone: std(0x7f8a8c), dark: std(0x1b2227), bark: std(0x2b2520), iron: std(0x1a1e22, 0.55, 0.7), brass: met(0xb98a4a, 0.34),
    glass: std(0xffb45a, 0.4, 0, { emissive: 0xff9a3c, emissiveIntensity: 5 }), window: std(0, 1, 0, { emissive: 0xffa040, emissiveIntensity: 5, fog: false }),
    silver: met(0xdfeaf2, 0.2), gold: met(0xffc050, 0.2), bronze: met(0xc98a4b, 0.32), rust: met(0x8a6a58, 0.6), bone: std(0xe8dfc8, 0.6),
    shroud: std(0xcfd6d2, 0.95, 0, { side: THREE.DoubleSide, emissive: 0x4a5a5c, emissiveIntensity: 0.25 }),
  };
  const make = fallbacks(M), protos = {}, slots = {};

  // --- shared uniforms ---
  const U = {
    uDist: { value: 0 }, uTime: { value: 0 }, uPit: { value: new THREE.Vector4(0, -99, 0.95, 0.72) }, uSink: { value: 0 }, uNoise: { value: noise },
    uRing: { value: new THREE.Vector4(0, 0, 0, 0) }, uRingCol: { value: new THREE.Color(0x6fe3c1) }, uSig: { value: new THREE.Vector4(0, 0, 0, 0) }, uSigCol: { value: new THREE.Color(0x6fe3c1) },
    uBeat: { value: 0 }, uDawn: { value: 0 }, uMist: { value: 1 }, uFogCol: { value: fog.color }, uRed: { value: 0 }, uMoon: { value: new THREE.Vector3(0.29, 0.215, -0.94).normalize() }, uDim: { value: 1 },
  };

  // --- sky, moon, moor ridges ---
  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: U,
    vertexShader: 'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: /* glsl */`
      varying vec3 vD; uniform sampler2D uNoise; uniform vec3 uMoon,uFogCol; uniform float uTime,uDawn,uRed,uDim;
      void main(){
        vec3 d=normalize(vD); float az=atan(d.x,-d.z), h=d.y;
        float md=acos(clamp(dot(d,uMoon),-1.,1.));
        vec2 cu=vec2(az*.55,h*1.5);
        float c1=texture2D(uNoise,cu*vec2(.9,1.5)+vec2(uTime*.0022,0.)).r, c2=texture2D(uNoise,cu*vec2(2.1,4.)+vec2(uTime*.004,.3)).g;
        float cloud=smoothstep(.38,.78,c1*.65+c2*.35);
        vec3 zen=mix(vec3(.018,.032,.05),vec3(.16,.22,.34),uDawn);
        vec3 col=mix(uFogCol*1.05,zen,smoothstep(-.02,.5,h));
        vec3 glowC=mix(vec3(.50,.66,.74),vec3(.75,.2,.13),uRed);
        float glow=exp(-md*4.6)*.75+exp(-md*13.)*.75;
        col+=glowC*glow*(1.-uDawn)*(.45+.75*cloud)*uDim;
        col=mix(col,col*.55+uFogCol*.25,cloud*.5*smoothstep(.0,.25,h));
        vec2 st=floor(vec2(az,h)*230.); float s=fract(sin(dot(st,vec2(12.98,78.23)))*43758.5);
        vec2 sf=fract(vec2(az,h)*230.)-.5;
        col+=step(.9965,s)*smoothstep(.35,.0,length(sf))*(.5+.5*sin(uTime*1.5+s*900.))*(1.-cloud)*(1.-uDawn)*smoothstep(.1,.4,h)*.8;
        float R=.077; vec3 up=vec3(0.,1.,0.), rx=normalize(cross(uMoon,up)), ry=cross(rx,uMoon);
        vec2 mp=vec2(dot(d,rx),dot(d,ry))/R;
        float mr=texture2D(uNoise,mp*.11+.37).r*.65+texture2D(uNoise,mp*.3+.1).g*.35;
        float disc=smoothstep(1.,.965,length(mp))*step(0.,dot(d,uMoon));
        vec3 mc=mix(vec3(.93,.97,.92),vec3(1.,.33,.2),uRed)*(.62+.75*smoothstep(.3,.66,mr))*.92;
        mc*=1.-.25*smoothstep(.5,1.,length(mp));
        col=mix(col,mc*(1.-.45*cloud)*uDim,disc*(1.-uDawn));
        vec3 sd=normalize(vec3(.27,.075,-.96)); float sa=acos(clamp(dot(d,sd),-1.,1.));
        col+=uDawn*(vec3(1.,.5,.24)*exp(-sa*3.)*1.1+vec3(1.,.72,.42)*exp(-sa*11.)*1.8+vec3(3.4,2.6,1.7)*smoothstep(.042,.036,sa));
        for(int i=0;i<3;i++){ float f=float(i);
          float r=.085-.026*f+.05*(texture2D(uNoise,vec2(az*(.16+.1*f)+f*.37,.21+f*.3)).r-.5)*2.+.004*texture2D(uNoise,vec2(az*3.,f*.3)).b;
          vec3 rc=mix(uFogCol*(.86-.2*f),uFogCol*1.02,smoothstep(.03,-.05,h-r+.02));
          rc+=glowC*exp(-abs(az-.3)*4.)*.10*(1.-uDawn)*uDim;
          col=mix(col,rc,smoothstep(.0025,-.0025,h-r)); }
        gl_FragColor=vec4(col,1.);
      }` }));
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

  // --- ground ---
  const groundMat = std(0xffffff, 0.95);
  groundMat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GLSL_PATH + 'varying vec2 vUP; varying vec2 vXZ;')
      .replace('#include <begin_vertex>', `vec3 transformed=position; float P=uDist-position.z; float W=position.x-(crv(P)-crv(uDist)); vUP=vec2(W,P); vXZ=position.xz; transformed.y+=hgt(W,P);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uNoise; uniform vec4 uPit,uRing,uSig; uniform vec3 uRingCol,uSigCol; uniform float uSink,uBeat,uTime; varying vec2 vUP; varying vec2 vXZ;
      float gh(vec2 q,float path){ float a=texture2D(uNoise,q*.11).r, b=texture2D(uNoise,q*.47).b, c=texture2D(uNoise,q*1.3).b; return a*.35+b*.13*(1.+path)+c*.05*(1.+path); }`)
      .replace('#include <color_fragment>', `
        vec2 q=vUP; float n1=texture2D(uNoise,q*.07).r, n2=texture2D(uNoise,q*.31).g, n3=texture2D(uNoise,q*1.1).b;
        float path=1.-smoothstep(.55,1.15,abs(q.x)+(n2-.5)*.9);
        vec2 pd=(q-uPit.xy)/uPit.zw; float pr=pow(pow(abs(pd.x),4.)+pow(abs(pd.y),4.),.25)+(n3-.5)*.16;
        if(uSink>.01 && pr<sqrt(uSink)) discard;
        float bare=smoothstep(1.55,1.1,pr+(n2-.5)*.3);
        float spk=.65*exp(-length(vViewPosition)*.07); n3=mix(.5,n3,spk); n2=mix(.5,n2,.35+spk);
        vec3 grassC=mix(vec3(.030,.048,.034),vec3(.085,.105,.062),n2)*(.6+.8*n1);
        vec3 mud=mix(vec3(.055,.042,.032),vec3(.15,.118,.088),n3*.6+n2*.4);
        vec3 stoneC=mix(vec3(.13,.125,.115),vec3(.24,.23,.21),smoothstep(.35,.75,n3));
        vec3 gc=mix(grassC,mud,smoothstep(.52,.72,n1)*.8); gc=mix(gc,mix(mud,stoneC,.65),path); gc=mix(gc,mud*.75,bare);
        diffuseColor.rgb=gc;`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor=mix(.95,.42,clamp(smoothstep(.55,.35,n1)*path+smoothstep(.62,.36,n3)*path*.5,0.,1.));`)
      .replace('#include <normal_fragment_maps>', `{ float e=.035; float h0=gh(q,path); vec2 g=vec2(gh(q+vec2(e,0.),path)-h0,gh(q+vec2(0.,e),path)-h0)/e;
        g*=exp(-length(vViewPosition)*.06); vec3 wn=vec3(-g.x,0.,g.y)*.32; normal=normalize(normal+(viewMatrix*vec4(wn,0.)).xyz); }`)
      .replace('#include <emissivemap_fragment>', `
        { float r=length(vXZ-uRing.xy); float w=.05+uRing.z*.07; float x=(r-uRing.z)/w;
          float edge=exp(-x*x*(x>0.?3.:.8)); float trail=(1.-smoothstep(0.,uRing.z,r))*smoothstep(uRing.z*.2,uRing.z,r)*.22;
          totalEmissiveRadiance+=uRingCol*(edge*1.5+trail)*uRing.w*(.55+.9*n3);
          float s=length(vXZ-uSig.xy); float vein=(1.-smoothstep(0.,.11,abs(n2-.5)))*1.6+.25;
          totalEmissiveRadiance+=uSigCol*uSig.w*exp(-s*s*1.5)*vein*(.45+.55*uBeat); }`);
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(90, 76, 110, 110).rotateX(-Math.PI / 2).translate(0, 0, -30), groundMat);
  ground.receiveShadow = true; ground.frustumCulled = false; scene.add(ground);

  // --- instanced scatter (grass, pebbles), wrapped along the path on the GPU ---
  function scatter(geo, mat, n, span, place, sway) {
    const g = new THREE.InstancedBufferGeometry(); g.index = geo.index; for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
    const a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set(place(i), i * 4);
    g.setAttribute('aI', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n;
    const sp = span.toFixed(1);
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + GLSL_PATH + 'attribute vec4 aI;')
        .replace('#include <begin_vertex>', `float P=uDist-3.+mod(aI.y-uDist,${sp}); float c=cos(aI.z),s=sin(aI.z);
          vec2 pd=(vec2(aI.x,P)-uPit.xy)/uPit.zw; float k=aI.w*smoothstep(1.2,1.6,length(pd))*(1.-smoothstep(${sp}-9.,${sp}-3.,P-uDist));
          vec3 transformed=position*k; transformed.xz=mat2(c,-s,s,c)*transformed.xz;
          float bend=position.y*position.y*${sway.toFixed(2)}; transformed.x+=bend*(sin(uTime*1.3+aI.x*.8+P*.6)+.4*sin(uTime*3.1+aI.z*5.))*k;
          transformed+=vec3(aI.x+crv(P)-crv(uDist),hgt(aI.x,P),uDist-P);`);
    };
    mat.customProgramCacheKey = () => 'scatter' + sp;
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; scene.add(m); return m;
  }
  {
    const pos = [], nor = [], col = [], c1 = new THREE.Color(0x0d1510), c2 = new THREE.Color(0x77805a);
    for (let b = 0; b < 7; b++) {
      const a = b * 2.4, r = 0.05 + 0.05 * (b % 3), x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.7 + 0.3 * ((b * 7) % 5) / 4, lx = Math.cos(a) * 0.3 * h, lz = Math.sin(a) * 0.3 * h, w = 0.022;
      const px = -Math.sin(a) * w, pz = Math.cos(a) * w, A = [x - px, 0, z - pz, 0], B = [x + px, 0, z + pz, 0], my = h * 0.55, mx = x + lx * 0.3, mz = z + lz * 0.3;
      const C = [mx + px * 0.8, my, mz + pz * 0.8, 0.5], D = [mx - px * 0.8, my, mz - pz * 0.8, 0.5], E = [x + lx, h, z + lz, 1];
      for (const q of [A, B, C, A, C, D, D, C, E]) { pos.push(q[0], q[1], q[2]); nor.push(0, 0.9, 0.4); const c = c1.clone().lerp(c2, q[3]); col.push(c.r, c.g, c.b); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    scatter(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 3600, 27, () => {
      const s = Math.random() < 0.5 ? -1 : 1, u = s * (0.85 + Math.pow(Math.random(), 1.5) * 10); return [u, rnd(27), rnd(6.28), rnd(0.14, 0.4) * (Math.abs(u) < 1.3 ? 0.6 : 1)];
    }, 0.16);
    scatter(new THREE.DodecahedronGeometry(1, 0).scale(1, 0.45, 0.8), std(0x6c6a64, 0.75), 480, 20, () => [(rnd(-1, 1) + rnd(-1, 1)) * 0.65, rnd(20), rnd(6.28), rnd(0.015, 0.06)], 0);
  }

  // --- model slots: a slot shows the stand-in until its GLB lands ---
  const proto = name => protos[name] || (protos[name] = prep(name, make[name]()));
  function prep(name, o) {
    const outer = new THREE.Group(); outer.add(o);
    const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3());
    if (FIT[name]) o.scale.multiplyScalar(FIT[name] / (s.y || 1));
    else if (name.startsWith('item_')) { const k = 1 / Math.max(s.x, s.y, s.z, 0.01); o.scale.multiplyScalar(k); b.getCenter(o.position).multiplyScalar(-k); }
    o.traverse(m => {
      if (!m.isMesh) return;
      m.castShadow = !/item|lantern|detector|trowel|chapel|caller/.test(name); m.receiveShadow = !/item|chapel|lantern|detector/.test(name);
      const mt = m.material;
      if (/item|lantern|detector|trowel/.test(name) && mt.isMeshStandardMaterial) { mt.envMap = env; mt.envMapIntensity = name === 'detector' ? 1 : name.startsWith('item_') ? 0.75 : 1.6; if (name.startsWith('item_')) mt.roughness = Math.max(0.3, mt.roughness); if (/lantern|detector/.test(name) && !mt.userData.dimmed) { mt.color.multiplyScalar(0.42); mt.userData.dimmed = true; } }
    });
    return outer;
  }
  function fill(g, name) { g.userData.model = name; (slots[name] || (slots[name] = new Set())).add(g); if (g.children[0]) g.remove(g.children[0]); g.add(proto(name).clone()); return g; }
  function swap(g, name) { const o = g.userData.model; if (o === name) return; if (o) slots[o].delete(g); fill(g, name); }

  const props = [];
  function prop(name, u, p, span, o = {}) {
    const g = fill(new THREE.Group(), name); g.rotation.order = 'YXZ'; g.rotation.set(o.tx || 0, o.ry || 0, o.tz || 0); g.scale.setScalar(o.s || 1); scene.add(g);
    props.push({ g, u, p, span, sink: 0, h: (FIT[name] || 2) * (o.s || 1) + 0.6, clear: o.clear || 0, back: o.back || 3 }); return g;
  }
  const kinds = ['grave_round', 'grave_cross', 'grave_slab', 'grave_broken', 'grave_round', 'grave_obelisk', 'grave_slab', 'grave_angel', 'grave_cross'];
  for (let i = 0; i < 18; i++) for (const s of [-1, 1]) if (rnd() < 0.9) prop(kinds[(i * 2 + (s > 0 ? 4 : 0)) % 9], s * rnd(1.75, 2.7), i * 2 + rnd(-0.5, 0.5), 36, { ry: -s * rnd(0.05, 0.5), tx: rnd(-0.13, 0.08), tz: rnd(-0.14, 0.14), s: rnd(0.85, 1.15), clear: 1 });
  for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1; prop(kinds[(i * 5) % 9], s * rnd(3.6, 6.2 + (s > 0 ? 3 : 0)), i * 1.4 + rnd(-0.5, 0.5), 36.4, { ry: rnd(-0.5, 0.5), tx: rnd(-0.1, 0.1), tz: rnd(-0.16, 0.16), s: rnd(0.8, 1.2), clear: 1 }); }
  [[-5.2, 9], [6.6, 14], [-8.5, 19], [9.5, 25], [-6.2, 33], [7.8, 41]].forEach(([u, p], i) => prop(i % 2 ? 'tree_b' : 'tree_a', u, p, 48, { ry: rnd(6.28), s: rnd(0.85, 1.25), back: 4 }));
  for (let i = 0; i < 14; i++) prop('fence', -6.9, i * 2.7, 37.8, { ry: Math.PI / 2, tz: rnd(-0.03, 0.03), tx: rnd(-0.1, 0.1) });
  prop('lychgate', 0, 30, 72, { back: 5 });

  const chapel = fill(new THREE.Group(), 'chapel'); chapel.position.set(5.5, -0.4, -40); chapel.rotation.y = -0.35; scene.add(chapel);
  const softTex = (() => { const n = 64, d = new Uint8Array(n * n * 4); for (let i = 0; i < n * n; i++) { const r = Math.hypot((i % n) - 31.5, Math.floor(i / n) - 31.5) / 32, a = Math.pow(clamp(1 - r), 2.2) * 255; d.set([255, 255, 255, a], i * 4); } const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; })();
  const glowSprite = (c, s, o) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: c, opacity: o, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); m.scale.setScalar(s); scene.add(m); return m; };
  const winGlow = glowSprite(0xff8a30, 7, 0.4);

  // --- lights ---
  const hemi = new THREE.HemisphereLight(0x8fb0c4, 0x141a1c, 0.75);
  const moon = new THREE.DirectionalLight(0xb4d2e6, 2.6); moon.castShadow = true; moon.shadow.mapSize.set(1024, 1024);
  Object.assign(moon.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 70 }); moon.shadow.bias = -0.002; moon.shadow.normalBias = 0.04;
  moon.position.set(11, 14, -30); moon.target.position.set(0, 0, -8);
  const lamp = new THREE.PointLight(0xff9d45, 10, 15, 1.7), pitLight = new THREE.PointLight(0x6fe3c1, 0, 7, 1.6), rim = new THREE.PointLight(0xbfe0ff, 0, 6, 1.6), key = new THREE.PointLight(0xffc890, 0, 6, 1.6);
  scene.add(hemi, moon, moon.target, lamp, pitLight, rim, key);

  // --- ground mist ---
  for (let i = 0; i < 9; i++) {
    const z = [-2.6, -4.2, -6.4, -9, -12, -16, -21, -27, -34][i], h = 0.9 + i * 0.42;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(14 - z * 2.4, h), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, uniforms: { ...U, uSeed: { value: i * 0.37 }, uA: { value: i < 2 ? 0.2 : 0.42 } },
      vertexShader: 'varying vec2 vUv;varying float vX;void main(){vUv=uv;vX=(modelMatrix*vec4(position,1.)).x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 vUv;varying float vX;uniform sampler2D uNoise;uniform float uTime,uSeed,uA,uMist,uBeat,uDawn,uDim;uniform vec3 uFogCol;
        void main(){ vec2 q=vec2(vX*.045+uSeed+uTime*.006,vUv.y*.16+uSeed*1.7);
          float n=texture2D(uNoise,q).r*.6+texture2D(uNoise,q*2.3+vec2(-uTime*.011,uTime*.004)).g*.4;
          float prof=smoothstep(0.,.22,vUv.y)*pow(max(0.,1.-vUv.y),1.3);
          float a=smoothstep(.3,.75,n)*prof*1.7*uA*uMist*(.92+.14*uBeat)*smoothstep(0.,.12,vUv.x)*(1.-smoothstep(.88,1.,vUv.x));
          vec3 c=uFogCol*1.35+mix(vec3(.05,.075,.09)*uDim,vec3(.16,.08,.03),uDawn); gl_FragColor=vec4(c,clamp(a,0.,.92)); }` }));
    m.position.set(0, h / 2 - 0.12, z); m.renderOrder = 2 + (9 - i) * 0.01; m.frustumCulled = false; scene.add(m);
  }

  // --- first-person rig ---
  const rig = fill(new THREE.Group(), 'detector'); scene.add(rig);
  const lantern = fill(new THREE.Group(), 'lantern'); scene.add(lantern);
  const lampGlow = glowSprite(0xff9a3c, 0.9, 0.5), coilGlow = glowSprite(0x6fe3c1, 0.8, 0.2);
  const trowel = fill(new THREE.Group(), 'trowel'); trowel.visible = false; scene.add(trowel);
  let coil = null; const coilBase = new THREE.Quaternion(), coilLocal = new THREE.Vector3();
  function bindRig() {
    rig.position.set(0, 0, 0); rig.quaternion.identity(); rig.scale.setScalar(1); rig.updateMatrixWorld(true);
    coil = null; rig.traverse(o => { if (!coil && /coil/i.test(o.name)) coil = o; });
    if (coil) { coil.getWorldPosition(coilLocal); coilBase.copy(coil.quaternion); }
    if (!coil || coilLocal.length() < 0.2) coilLocal.set(0, -0.77, -1.22);
  }
  bindRig();

  // --- dig site ---
  const site = new THREE.Group(); site.visible = false; scene.add(site);
  const stone = fill(new THREE.Group(), 'grave_round'); stone.position.z = -1.25; site.add(stone);
  const pitMat = std(0x3b2c20, 1, 0, { side: THREE.BackSide });
  pitMat.onBeforeCompile = sh => {
    sh.uniforms.uNoise = U.uNoise; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; uniform sampler2D uNoise;').replace('#include <color_fragment>', 'float pn=texture2D(uNoise,vec2(vL.x+vL.z,vL.y*1.6)*.6).b*.6+texture2D(uNoise,vec2(vL.x-vL.z,vL.y)*.2).r*.4; diffuseColor.rgb*=(.35+1.3*pn)*smoothstep(-1.05,.05,vL.y);');
  };
  const pit = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1, 1.52, 8, 4, 8).translate(0, -0.5, 0), [pitMat, pitMat, new THREE.MeshBasicMaterial({ visible: false }), pitMat, pitMat, pitMat]); pit.visible = false; site.add(pit);
  const moundGeo = side => {
    const g = new THREE.SphereGeometry(1, 80, 32, 0, 6.2832, 0, 1.571), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i), n = Math.sin(x * 3.1 + side * 2 + z * 1.7) * 0.11 + Math.sin(x * 19 + side) * Math.sin(z * 23 + x * 7) * 0.04 + Math.sin(x * 47 + z * 31) * Math.sin(z * 53 - x * 17) * 0.035; a.setXYZ(i, x * (1 + n), y * (0.85 + n * 1.6), z * (1 + n)); }
    g.computeVertexNormals(); return g;
  };
  const bumpT = noise.clone(), moundMat = std(0x3a332b, 1, 0, { bumpMap: bumpT, bumpScale: 9 }), mounds = [-1, 1].map(s => { const m = new THREE.Mesh(moundGeo(s), moundMat); m.position.set(s * 1.5, -0.02, 0.02); m.receiveShadow = m.castShadow = true; m.scale.setScalar(0.001); site.add(m); return m; });
  const clods = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), std(0x40382f, 1), 230); bumpT.repeat.set(2, 1); bumpT.needsUpdate = true;
  { const o = new THREE.Object3D();
    for (let i = 0; i < 230; i++) { const a = rnd(6.283), c = Math.cos(a), s = Math.sin(a), r = rnd(1.02, 1.25), k = Math.pow(c ** 4 + s ** 4, -0.25); if (i < 70) o.position.set(c * k * 0.98 * r, 0.02, s * k * 0.76 * r); else { const q = Math.sqrt(rnd(1.25)); o.position.set((i % 2 ? 1.5 : -1.5) + c * q * 0.52, 0.165 * Math.sqrt(Math.max(0, 1 - q * q)) + 0.005, 0.02 + s * q * 0.74); } o.rotation.set(rnd(6), rnd(6), 0); o.scale.setScalar(i < 70 ? rnd(0.015, 0.055) : 0.012 + 0.04 * Math.pow(Math.random(), 2.5)); o.updateMatrix(); clods.setMatrixAt(i, o.matrix); }
    clods.castShadow = true; clods.visible = false; site.add(clods); }
  const caller = fill(new THREE.Group(), 'caller'); caller.visible = false; scene.add(caller);
  const item = new THREE.Group(); item.visible = false; scene.add(item);
  const itemGlow = glowSprite(0xffc890, 2.4, 0);

  // --- note pulses ---
  const quad = new THREE.PlaneGeometry(1, 1), pulses = [];
  for (let i = 0; i < 10; i++) {
    const u = { uC: { value: new THREE.Color() }, uA: { value: 0 }, uT: { value: 0 }, uG: { value: 0 } }, add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: u, side: THREE.DoubleSide, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}' };
    const shaft = new THREE.Mesh(quad, new THREE.ShaderMaterial({ ...add, fragmentShader: 'varying vec2 v;uniform vec3 uC;uniform float uA,uT,uG;void main(){float y=v.y;float x=(v.x-.5)*2.+uG*sin(y*22.+uT*30.)*.14;float w=.16+.3*y;float b=exp(-x*x/(w*w)*1.6)*pow(max(0.,1.-y),1.5);float c=exp(-x*x*150.)*pow(max(0.,1.-y),.8);b*=(1.-smoothstep(.75,1.,abs(v.x-.5)*2.))*smoothstep(0.,.05,y);gl_FragColor=vec4((uC*b*2.4+mix(uC,vec3(1.),.4)*c*1.7)*uA,1.);}' }));
    const ring = new THREE.Mesh(quad, new THREE.ShaderMaterial({ ...add, depthTest: false, fragmentShader: 'varying vec2 v;uniform vec3 uC;uniform float uA,uT;void main(){float r=length(v-.5)*2.;float R=.25+.7*(1.-exp(-uT*6.));float x=(r-R)/.075;gl_FragColor=vec4(uC*(exp(-x*x)*2.2+(1.-smoothstep(0.,R,r))*.6)*uA*(1.-smoothstep(.92,1.,r)),1.);}' }));
    ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(1.15); shaft.visible = ring.visible = false; shaft.renderOrder = ring.renderOrder = 5; scene.add(shaft, ring);
    pulses.push({ u, shaft, ring, t: 9, x: 0, voice: 0 });
  }
  let pulseI = 0;

  // --- particles: dirt (lit clods) and motes/sparkles ---
  const DN = 180, dirt = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1, 0), std(0x5a4230, 1), DN), dP = new Float32Array(DN * 8); let dI = 0, dLive = 0;
  dirt.instanceMatrix.setUsage(THREE.DynamicDrawUsage); dirt.frustumCulled = false; scene.add(dirt);
  const mt = new THREE.Matrix4(), qt = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), e1 = new THREE.Euler(), col1 = new THREE.Color();
  mt.makeScale(0, 0, 0); for (let i = 0; i < DN; i++) dirt.setMatrixAt(i, mt);
  const MN = 220, mPos = new Float32Array(MN * 3), mSeed = new Float32Array(MN); for (let i = 0; i < MN; i++) { mPos.set([rnd(-5, 5), rnd(0, 2.6), rnd(-9, -0.8)], i * 3); mSeed[i] = rnd(100); }
  const moteG = new THREE.BufferGeometry(); moteG.setAttribute('position', new THREE.BufferAttribute(mPos, 3)); moteG.setAttribute('aS', new THREE.BufferAttribute(mSeed, 1));
  const moteU = { uTime: U.uTime, uPR: { value: 1 }, uSpark: { value: 0 }, uAt: { value: new THREE.Vector3() }, uC: { value: new THREE.Color(0xffc890) }, uDim: U.uDim };
  const motes = new THREE.Points(moteG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: moteU,
    vertexShader: `attribute float aS;uniform float uTime,uPR,uSpark;uniform vec3 uAt;varying float vA;void main(){vec3 p=position+vec3(sin(uTime*.23+aS)*.4,sin(uTime*.31+aS*2.)*.25,cos(uTime*.19+aS)*.4);float k=step(fract(aS*.731),.42)*step(.01,uSpark);
      float life=fract(uTime*.35+aS*1.7);float a=aS*7.,r=.3+.55*life;vec3 sp=uAt+vec3(cos(a)*r,(fract(aS*3.3)-.45)*1.1+life*.3,sin(a)*r);p=mix(p,sp,k);
      vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;float tw=pow(.5+.5*sin(uTime*6.+aS*40.),4.);vA=mix(.16+.1*sin(uTime+aS),tw*sin(life*3.14)*1.6*uSpark,k);gl_PointSize=uPR*mix(9.,17.*tw,k)/max(.5,-mv.z)*1.7;}`,
    fragmentShader: 'varying float vA;uniform vec3 uC;uniform float uDim;void main(){vec2 q=gl_PointCoord-.5;float d=length(q);float a=1.-smoothstep(0.,.5,d);a=a*a+.35*max(0.,1.-abs(q.x*q.y)*180.)*a;gl_FragColor=vec4(uC*a*vA*uDim,1.);}' }));
  motes.frustumCulled = false; motes.renderOrder = 6; scene.add(motes);

  // --- post ---
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 });
  const composer = new EffectComposer(renderer, rt); composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.65, 0.8));
  const grade = new ShaderPass(new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uUn: { value: 0 }, uFlash: { value: new THREE.Color() }, uFA: { value: 0 }, uExp: { value: 1.25 }, uVig: { value: 1 }, uDawn: { value: 0 } },
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: /* glsl */`varying vec2 v;uniform sampler2D tDiffuse;uniform float uT,uUn,uFA,uExp,uVig,uDawn;uniform vec3 uFlash;
      vec3 aces(vec3 c){ const mat3 A=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777),B=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602);
        c=A*c; c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(B*c,0.,1.); }
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      void main(){ vec2 d=v-.5; float r2=dot(d,d); vec2 o=d*r2*(.006+.034*uUn);
        vec3 c=vec3(texture2D(tDiffuse,v+o).r,texture2D(tDiffuse,v).g,texture2D(tDiffuse,v-o).b);
        c*=uExp; c+=uFlash*uFA; c*=1.-min(1.,uVig*smoothstep(.12,.62,r2)*.85);
        c=aces(c);
        float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.12-.35*uUn);
        c+=mix(vec3(.004,.012,.018),vec3(.02,.008,.004),uDawn)*(1.-l); c=mix(c,c*vec3(1.06,.95,.93),uUn*.7);
        c=max(c,vec3(0.)); c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(vec3(.0031308),c));
        c+=(h(v*vec2(1931.,1117.)+fract(uT)*61.)-.5)*(.035+.03*uUn)*(1.-.6*l);
        gl_FragColor=vec4(c,1.); }` }));
  composer.addPass(grade);
  const G = grade.uniforms; // ShaderPass keeps the material's own uniforms

  // --- framing per mode ---
  const V = o => ({ u: 0, y: 1.42, f: 0, pitch: -0.2, yaw: 0, fov: 62, lamp: 10, moon: 2.6, hemi: 0.75, fog: 0.028, mist: 1, exp: 1.3, dawn: 0, rig: 1, slope: 1, reach: 2.75, red: 0, vig: 1, ...o });
  const VIEWS = {
    title: V({ y: 1.95, pitch: -0.015, yaw: 0.325, slope: 0, fov: 54, rig: 0, lamp: 9, fog: 0.026, mist: 1.25, exp: 1.35 }), walk: V({}),
    listen: V({ u: SITE_U, y: 1.5, f: 0.2, pitch: -0.25, lamp: 9, reach: 3.1, fov: 55, vig: 1.3 }), dig: V({ u: SITE_U, y: 1.75, f: 0.45, pitch: -0.36, rig: 0, lamp: 11, fov: 60 }),
    reveal: V({ u: SITE_U, y: 1.62, f: 0.35, pitch: -0.16, rig: 0, lamp: 7, moon: 2.2, fov: 54, vig: 1.15 }),
    finale: V({ u: SITE_U, y: 1.6, f: 0.2, pitch: -0.19, rig: 0, lamp: 8, mist: 1.5 }),
    dawn: V({ y: 1.7, pitch: -0.03, fov: 58, rig: 0, lamp: 0.6, moon: 3.6, hemi: 1.9, fog: 0.024, mist: 1.1, exp: 1.05, dawn: 1, vig: 0.6 }),
    taken: V({ u: SITE_U, y: -0.8, f: 3.15, pitch: 0.62, rig: 0, lamp: 2.5, moon: 1.6, hemi: 0.4, fog: 0.04, exp: 1, vig: 1.6, red: 0.8 }),
  };
  const cam = { ...VIEWS.title }; let mode = 'title', view = VIEWS.title;
  const FOGN = new THREE.Color(0x2c3f4b), FOGD = new THREE.Color(0xc98f6c), FOGR = new THREE.Color(0x1d191d), MOONN = new THREE.Color(0xb4d2e6), MOOND = new THREE.Color(0xffa766), MOONR = new THREE.Color(0xc0604a), HEMN = new THREE.Color(0x8fb0c4), HEMD = new THREE.Color(0xf0c0a0), VERD = new THREE.Color(0x6fe3c1), DULL = new THREE.Color(0x6a5a50);
  const DIMS = [0.8, 0.5, 0.28, 0.2], REDS = [0.1, 0.3, 0.6, 0.85], RISE = [0.05, 0.36, 0.74, 1];

  const S = { dist: 0, distT: 0, bob: 0, swing: 0, from: 0, to: 0, swT: 9, ringT: 9, ringK: 0, sig: 0, sigT: 0, siteP: -99, siteOn: false, siteRise: 0, dig: 0, digT: 0, pitL: 0, pitX: 0, flash: 0, itemT: 0, itemOn: false, stage: -1, call: 0, strikeT: 9, strikeS: 1, roll: 0, shake: 0, close: 0, dim: 1 };
  let now = 0, slow = 0, frames = 0, last = 0;

  function resize() {
    const W = canvas.clientWidth || window.innerWidth, H = canvas.clientHeight || window.innerHeight;
    renderer.setPixelRatio(pixelRatio); renderer.setSize(W, H, false); composer.setPixelRatio(pixelRatio); composer.setSize(W, H);
    camera.aspect = W / H; camera.updateProjectionMatrix(); moteU.uPR.value = pixelRatio * H / 720;
  }
  const worldX = (u, p) => u + crv(p) - crv(S.dist);
  function burst(x, y, z, n, pow) {
    for (let i = 0; i < n; i++) { const o = dI * 8; dI = (dI + 1) % DN; dP[o] = x + rnd(-0.12, 0.12); dP[o + 1] = y; dP[o + 2] = z + rnd(-0.12, 0.12); dP[o + 3] = rnd(-1, 1) * pow; dP[o + 4] = rnd(1.4, 3.4) * pow; dP[o + 5] = rnd(-0.6, 1) * pow; dP[o + 6] = rnd(0.8, 1.3); dP[o + 7] = rnd(0.008, 0.032); }
    dLive = 1.5;
  }
  const coilPos = new THREE.Vector3(0, 0.1, -3.1), hand = new THREE.Vector3(), lampPos = new THREE.Vector3(-0.7, 1, -1);

  const api = {
    renderer, scene, camera, resize,
    setMode(m) {
      if (!VIEWS[m]) return; mode = m; view = VIEWS[m];
      if (m === 'title' || m === 'dawn') { S.stage = -1; S.call = S.close = S.digT = 0; caller.visible = false; }
      if (S.siteOn && (m === 'listen' || m === 'dig' || m === 'reveal' || m === 'finale' || m === 'taken')) S.distT = S.siteP - SITE_AHEAD; // absorb any missed steps
      if (m === 'taken') { S.shake = 1; S.digT = 1; }
    },
    step(q) { S.distT += PACE * (q === 'miss' ? 0.55 : 1); S.bob = 1; },
    sweep(dir, q) {
      S.from = S.swing; S.to = dir * (q === 'miss' ? 0.72 : 1); S.swT = 0;
      S.ringT = 0; S.ringK = q === 'perfect' ? 1 : q === 'good' ? 0.6 : 0.22; U.uRingCol.value.copy(q === 'miss' ? DULL : VERD);
      U.uRing.value.x = coilPos.x; U.uRing.value.y = coilPos.z;
    },
    setSignal(m, s = 0) { S.sigT = m ? s : 0; if (m) U.uSigCol.value.setHex(METAL[m] || 0x6fe3c1); },
    beginSite(metal, kind = 'grave', stepsAhead = 5) {
      S.siteP = S.distT + SITE_AHEAD + PACE * stepsAhead; S.siteOn = true; S.siteRise = 0; S.digT = kind === 'open' ? 0.85 : 0; S.dig = 0; S.stage = -1; S.call = S.close = 0; caller.visible = false;
      swap(stone, kind === 'caller' ? 'grave_angel' : ['grave_round', 'grave_cross', 'grave_slab'][Math.floor(rnd(3))]);
      stone.rotation.set(rnd(-0.1, 0.02), rnd(-0.12, 0.12), rnd(-0.07, 0.07)); stone.scale.setScalar(1.12); site.visible = true;
    },
    endSite() { S.siteOn = false; S.sigT = 0; api.hideItem(); },
    callNote(voice, metal, ghost) {
      const p = pulses[pulseI]; pulseI = (pulseI + 1) % pulses.length;
      p.t = 0; p.voice = voice; p.x = voice ? 0.48 : -0.48; p.u.uC.value.setHex(ghost ? METAL.ghost : METAL[metal] || METAL.silver); p.u.uG.value = ghost ? 1 : 0;
      pitLight.color.copy(p.u.uC.value); S.pitL = 1; S.pitX = p.x;
      if (S.siteP > -90) burst(worldX(SITE_U, S.siteP) + p.x, S.dig > 0.05 ? -0.1 : 0.05, S.dist - S.siteP, 4, 0.55);
    },
    strike(voice, q) {
      const bad = q === 'miss' || q === 'wrong';
      S.strikeT = 0; S.strikeS = voice ? 1 : -1; S.shake = Math.max(S.shake, bad ? 0.35 : 0.14);
      burst(worldX(SITE_U, S.siteP) + S.strikeS * 0.48, 0.02, S.dist - S.siteP + 0.1, q === 'perfect' ? 26 : q === 'good' ? 16 : 7, q === 'perfect' ? 1.1 : 0.8);
    },
    setDig(o) { if (o > S.digT + 0.05) { S.shake = Math.max(S.shake, 0.3); const x = worldX(SITE_U, S.siteP), z = S.dist - S.siteP; burst(x - 0.7, 0, z, 26, 1); burst(x + 0.7, 0, z, 26, 1); } S.digT = clamp(o); },
    reveal(id, metal) {
      const n = id && id.startsWith('item_') ? id : 'item_' + id, name = make[n] ? n : 'item_' + ({ iron: 'nail', gold: 'ring', bronze: 'bell', bone: 'tooth' }[metal] || 'locket');
      swap(item, name); item.visible = true; S.itemOn = true; S.itemT = 0; col1.setHex(METAL[metal] || METAL.silver); moteU.uC.value.copy(col1); itemGlow.material.color.copy(col1);
    },
    hideItem() { S.itemOn = false; },
    finale(st) { S.stage = Math.min(3, st); if (st >= 0) caller.visible = true; if (st === 3) S.shake = 0.5; },
    flash(hex, k = 1) { G.uFlash.value.set(hex); S.flash = k; },
    get mode() { return mode; },
  };

  api.render = (dt, s) => {
    const wall = performance.now(), ms = wall - last; last = wall; // adaptive resolution from wall-clock frame time
    if (frames > 60 && ms < 200) { slow = slow * 0.97 + ms * 0.03; if (slow > 18.2 && pixelRatio > 0.65 && frames % 90 === 0) { pixelRatio = Math.max(0.65, pixelRatio * 0.85); slow = 14; resize(); } }
    dt = Math.min(0.05, Math.max(0, dt || 0)); now += dt; frames++;
    const beatPhase = s && s.beatPhase || 0, un = s && s.unrest || 0;
    const pulse = Math.exp(-beatPhase * 3.2); U.uBeat.value = pulse; U.uTime.value = now;
    const vk = mode === 'taken' ? 1.5 : mode === 'dawn' ? 0.9 : 2.6;
    for (const k in cam) cam[k] = damp(cam[k], view[k], vk, dt);
    if (mode === 'title') S.distT += dt * 0.1;
    S.dist = damp(S.dist, S.distT, 5.2, dt); U.uDist.value = S.dist;
    const st = S.stage; S.dim = damp(S.dim, st >= 0 && mode !== 'dawn' ? DIMS[st] : 1, 1.8, dt); U.uDim.value = mix(0.35, 1, S.dim);
    U.uRed.value = damp(U.uRed.value, clamp(cam.red + (st >= 0 && mode === 'finale' ? REDS[st] : 0)), 1, dt);

    // camera
    S.bob = damp(S.bob, 0, 3.5, dt); S.shake = damp(S.shake, 0, 5, dt);
    const slope = (crv(S.dist + 7) - crv(S.dist)) / 7, drift = mode === 'title' ? Math.sin(now * 0.11) : 0, bob = Math.sin(S.bob * Math.PI) * 0.045;
    camera.position.set(cam.u + drift * 0.5, cam.y - bob + Math.sin(now * 1.1) * 0.008 + rnd(-1, 1) * S.shake * 0.03, -cam.f + rnd(-1, 1) * S.shake * 0.02);
    S.roll = damp(S.roll, -S.swing * 0.014 * cam.rig, 7, dt);
    const siteYaw = S.siteP > -90 && S.siteOn ? 1 - Math.min(1, Math.abs(cam.u - SITE_U)) : 0, sx = worldX(SITE_U, S.siteP), sz = S.dist - S.siteP;
    const faceSite = siteYaw > 0 ? -Math.atan2(sx - cam.u, 3.4) : 0;
    camera.rotation.set(cam.pitch + pulse * 0.0015 + S.close * 0.05, cam.yaw + mix(-slope * 0.4 * cam.slope, faceSite, siteYaw) - S.swing * 0.022 * cam.rig + drift * 0.025, S.roll + un * Math.sin(now * 0.7) * 0.012, 'YXZ');
    if (Math.abs(camera.fov - cam.fov) > 0.01) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(); sky.position.copy(camera.position);

    // fog and lights
    const D = cam.dawn; U.uDawn.value = G.uDawn.value = D; U.uMist.value = cam.mist * (1 + un * 0.4);
    fog.color.copy(FOGN).lerp(FOGR, U.uRed.value * 0.75).multiplyScalar(mix(0.6, 1, S.dim)).lerp(FOGD, D); fog.density = cam.fog * (1 + un * 0.35 + (1 - S.dim) * 1.3);
    moon.color.copy(MOONN).lerp(MOONR, U.uRed.value).lerp(MOOND, D); moon.intensity = cam.moon * mix(0.55, 1, S.dim); moon.position.y = mix(14, 7, D);
    hemi.color.copy(HEMN).lerp(HEMD, D); hemi.intensity = cam.hemi * mix(0.5, 1, S.dim); scene.environmentIntensity = mix(0.55, 0.9, D) * mix(0.5, 1, S.dim);
    const flick = 0.9 + 0.07 * Math.sin(now * 11.3) * Math.sin(now * 7.1) + 0.06 * Math.sin(now * 23.7 + Math.sin(now * 5)) + pulse * 0.1 - un * 0.25 * Math.max(0, Math.sin(now * 17) * Math.sin(now * 3.3));
    lamp.intensity = cam.lamp * flick * mix(0.12, 1, S.dim);

    // lantern: in the hand while walking, set down beside the grave while digging
    const planted = S.siteP > -90 && (mode === 'dig' || mode === 'finale' || mode === 'reveal'), ti = mode === 'title';
    if (planted) v1.set(sx - 1.35, 0.02, sz - 0.95); else v1.set(ti ? -1.35 : -0.86 + S.swing * 0.02, (ti ? -0.86 : -0.46) + Math.sin(now * 1.7) * 0.012, ti ? -2.6 : -1.35).applyMatrix4(camera.matrixWorld);
    const lk = planted ? 7 : 16; lampPos.x = damp(lampPos.x, v1.x, lk, dt); lampPos.y = damp(lampPos.y, v1.y, lk, dt); lampPos.z = damp(lampPos.z, v1.z, lk, dt);
    lantern.position.copy(lampPos); lantern.rotation.z = planted ? 0 : Math.sin(now * 1.9) * 0.05 + S.roll * 3;
    lamp.position.copy(lampPos); lamp.position.y += planted ? 0.75 : 0.55; lamp.position.z += planted ? 0.5 : -0.45; lamp.position.x += planted ? 0.35 : -0.1;
    lampGlow.position.copy(lampPos); lampGlow.position.y += 0.15; lampGlow.material.opacity = 0.42 * flick * mix(0.15, 1, S.dim) * (1 - D); lampGlow.scale.setScalar(0.95 + pulse * 0.08);

    // scrolling props
    for (let i = 0; i < props.length; i++) {
      const q = props[i]; while (q.p < S.dist - q.back) q.p += q.span;
      const du = q.u - SITE_U, dp = q.p - S.siteP; // clear the plot, 2.3 m round its headstone, and the sightline behind it
      const near = q.clear && S.siteP > -90 && ((Math.abs(du) < 1.9 && dp > -3.2 && dp < 2.1) || du * du + (dp - 1.25) * (dp - 1.25) < 5.3 || (dp > 0 && dp < 9 && Math.abs(worldX(q.u, q.p) - sx) < 1.35));
      q.sink = damp(q.sink, near ? 1 : 0, 6, dt); q.g.visible = q.sink < 0.97; q.g.position.set(worldX(q.u, q.p), hgt(q.u, q.p) - 0.04 - q.sink * q.h, S.dist - q.p);
    }
    chapel.position.x = 6.2 + (1 - cam.slope) * 2.4 - Math.sin(S.dist * 0.02) * 1.2;
    winGlow.position.set(chapel.position.x + 0.1, 3.4, -34.5); winGlow.material.opacity = (0.34 + pulse * 0.05 + 0.03 * Math.sin(now * 9)) * S.dim * (1 - D * 0.8);

    // detector: whips to the pressed side in 0.18 s, overshoots, then floats there until the next press
    S.swT += dt; { const k = Math.min(1, S.swT / 0.18), a = 1 - Math.pow(1 - k, 2.4), over = S.swT > 0.12 ? Math.sin((S.swT - 0.12) * 15) * Math.exp(-(S.swT - 0.12) * 7) * 0.13 : 0;
      S.swing = mix(S.from, S.to, a + over) - S.to * 0.07 * ss(0.3, 0.9, S.swT); }
    if (mode !== 'walk' && S.swT > 0.5) { S.from = damp(S.from, 0, 4, dt); S.to = damp(S.to, 0, 4, dt); }
    const arc = S.swing * 0.46 + camera.rotation.y * -0.5, reach = cam.reach;
    coilPos.set(cam.u + 0.05 + Math.sin(arc) * reach, 0.13 + Math.abs(S.swing) * 0.03 + Math.sin(now * 2.3) * 0.01, -cam.f - Math.cos(arc) * reach - 0.2);
    rig.visible = cam.rig > 0.03;
    if (rig.visible) {
      const down = (1 - cam.rig) * 1.2; hand.set(0.4 + S.swing * 0.06, -0.5 - down + bob * 0.4, -0.62).applyMatrix4(camera.matrixWorld);
      v2.copy(coilPos).sub(hand); v2.y -= down; const len = v2.length(); v2.normalize(); v3.copy(coilLocal).normalize();
      rig.quaternion.setFromUnitVectors(v3, v2); rig.position.copy(hand); rig.scale.setScalar(len / coilLocal.length());
      if (coil) coil.quaternion.copy(rig.quaternion).invert().multiply(coilBase);
    }
    S.ringT += dt; const rr = U.uRing.value; rr.z = 0.15 + 3.4 * (1 - Math.exp(-S.ringT * 2.6)); rr.w = S.ringK * Math.exp(-S.ringT * 3.4) * 1.5 * (rig.visible ? 1 : 0);
    S.sig = damp(S.sig, S.sigT, 5, dt); const sg = U.uSig.value; if (S.siteP > -90) { sg.x = sx; sg.y = sz; } else { sg.x = worldX(0.3, S.dist + 4.4); sg.y = -4.4; } sg.w = S.sig * 0.75 * (S.dig > 0.2 ? 0.4 : 1);
    coilGlow.position.copy(coilPos); coilGlow.material.color.copy(VERD).lerp(U.uSigCol.value, clamp(S.sig * 1.4)); coilGlow.material.opacity = cam.rig * (0.12 + S.sig * 0.5 * (0.5 + 0.5 * pulse) + S.ringK * Math.exp(-S.ringT * 6) * 0.55); coilGlow.scale.setScalar(0.8 + S.sig * 0.5);

    // site, pit, mounds
    if (site.visible) {
      if (!S.siteOn && S.siteP < S.dist - 2.5) { site.visible = false; S.siteP = -99; S.dig = S.digT = 0; }
      S.siteRise = damp(S.siteRise, 1, 4.5, dt); S.dig = damp(S.dig, S.digT, 4, dt);
      site.position.set(sx, 0, sz); stone.position.y = -(1 - S.siteRise) * 2.3;
      const sq = Math.sqrt(S.dig); pit.visible = S.dig > 0.02; pit.scale.y = 0.25 + S.dig * 1.1; clods.visible = S.dig > 0.12; clods.scale.y = 0.15 + S.dig * 0.95;
      for (let i = 0; i < 2; i++) mounds[i].scale.set(0.06 + (0.5 + i * 0.08) * sq, 0.01 + (0.21 - i * 0.03) * S.dig, 0.1 + (0.72 + i * 0.1) * sq);
      U.uPit.value.set(SITE_U, S.siteP, 0.95, 0.72); U.uSink.value = S.dig > 0.02 ? Math.min(1, 0.12 + S.dig) : 0;
    } else { U.uPit.value.y = -99; U.uSink.value = 0; }

    // notes: instant attack, 300 ms decay
    for (let i = 0; i < pulses.length; i++) {
      const p = pulses[i]; p.t += dt; const on = p.t < 0.6; p.shaft.visible = p.ring.visible = on; if (!on) continue;
      p.u.uA.value = p.t < 0.05 ? 1 : Math.exp(-(p.t - 0.05) * 8.5); p.u.uT.value = p.t; const h = (p.voice ? 1.9 : 1.25) * (0.8 + 0.2 * Math.min(1, p.t * 12)), base = S.dig > 0.1 ? -0.25 : 0;
      p.shaft.position.set(sx + p.x, base + h / 2, sz); p.shaft.scale.set(p.voice ? 0.75 : 1.05, h, 1); p.shaft.rotation.y = camera.rotation.y; p.ring.position.set(sx + p.x, 0.05, sz);
    }
    S.pitL = damp(S.pitL, 0, 8, dt); pitLight.position.set(sx + S.pitX, 0.45, sz + 0.1); pitLight.intensity = S.pitL * 9;

    // finale figure
    S.call = damp(S.call, st < 0 ? 0 : RISE[st], st === 3 ? 2.6 : 1.1, dt); S.close = damp(S.close, st === 3 ? 1 : 0, 2.4, dt); if (st < 0 && S.call < 0.02) caller.visible = false;
    if (caller.visible) {
      caller.position.set(mix(sx, camera.position.x + 0.2, S.close), -1.95 + S.call * 1.75 + S.close * 0.03 + Math.sin(now * 0.9) * 0.02, mix(sz - 0.1, camera.position.z - 0.92, S.close));
      caller.rotation.set(0.08 * (1 - S.close), Math.sin(now * 0.5) * 0.05, S.close * 0.2 + Math.sin(now * 0.37) * 0.03);
    }

    // revealed find: key and rim light, slow spin
    if (item.visible) {
      S.itemT = Math.min(6, S.itemT + dt * (S.itemOn ? 1 : -9)); if (S.itemT < 0) { item.visible = false; S.itemT = 0; }
      const r = 1 - Math.pow(1 - clamp(S.itemT / 1.3), 3); v1.set(-0.3, 0.14, -1.95).applyMatrix4(camera.matrixWorld); v2.set(sx, -0.8, sz); item.position.lerpVectors(v2, v1, r); item.position.y += Math.sin(now * 1.3) * 0.015;
      item.scale.setScalar(0.25 + 0.43 * r); item.rotation.set(0.12 * Math.sin(now * 0.6) + 0.12, now * 0.8, 0.12);
      key.position.copy(item.position); key.position.x -= 0.7; key.position.y += 0.7; key.position.z += 0.9; key.intensity = 1.7 * r * flick; rim.position.copy(item.position); rim.position.x += 0.7; rim.position.y += 0.5; rim.position.z -= 0.8; rim.intensity = 1.6 * r;
      moteU.uSpark.value = r; moteU.uAt.value.copy(item.position); itemGlow.position.copy(item.position); itemGlow.position.z -= 0.5; itemGlow.material.opacity = 0.07 * r + 0.02 * pulse;
    } else {
      moteU.uSpark.value = 0; itemGlow.material.opacity = 0; key.intensity = 0;
      if (caller.visible) { rim.position.copy(caller.position); rim.position.y += 1.2; rim.position.x -= 0.9; rim.position.z += 0.7; rim.intensity = 2.2 * S.call - 0.9 * S.close; } else rim.intensity = 0;
    }

    // trowel
    S.strikeT += dt; trowel.visible = mode === 'dig' && S.strikeT < 0.9;
    if (trowel.visible) { const a = S.strikeT < 0.06 ? 1 : Math.exp(-(S.strikeT - 0.06) * 6); trowel.position.set(sx + S.strikeS * (0.5 + 0.25 * (1 - a)), 0.02 + 0.55 * (1 - a), sz + 0.35 + 0.3 * (1 - a)); trowel.rotation.set(-0.45, 0, S.strikeS * -0.5); trowel.scale.setScalar((1 - ss(0.6, 0.9, S.strikeT)) * 1.4 + 0.001); }

    // dirt
    if (dLive > 0) {
      dLive -= dt;
      for (let i = 0; i < DN; i++) {
        const o = i * 8; if (dP[o + 6] <= 0) continue; dP[o + 6] -= dt; dP[o + 4] -= 9.8 * dt; dP[o] += dP[o + 3] * dt; dP[o + 1] += dP[o + 4] * dt; dP[o + 2] += dP[o + 5] * dt;
        v1.set(dP[o], dP[o + 1], dP[o + 2]); v2.setScalar(dP[o + 6] > 0 ? dP[o + 7] * Math.min(1, dP[o + 6] * 4) : 0); e1.set(now * 9 + i, i, now * 7); mt.compose(v1, qt.setFromEuler(e1), v2); dirt.setMatrixAt(i, mt);
      }
      dirt.instanceMatrix.needsUpdate = true;
    }

    // post
    S.flash = damp(S.flash, 0, 7, dt); G.uFA.value = S.flash * 0.5; G.uT.value = now % 10; G.uUn.value = damp(G.uUn.value, un, 3, dt); G.uExp.value = cam.exp * mix(0.85, 1, S.dim); G.uVig.value = cam.vig * (1 + un * 0.35 + (1 - S.dim) * 0.4);
    renderer.shadowMap.needsUpdate = (frames & 1) === 1; // half-rate shadows: invisible at this pace, big saving
    composer.render(dt);
  };
  window.addEventListener('resize', resize);
  resize();

  // --- load GLBs; anything missing keeps its stand-in, late arrivals swap in ---
  const loader = new GLTFLoader(); let done = 0;
  const base = new URL('../assets/models/', import.meta.url).href;
  const all = Promise.all(NAMES.map(n => loader.loadAsync(base + n + '.glb').then(g => {
    protos[n] = prep(n, g.scene); if (slots[n]) for (const s of [...slots[n]]) fill(s, n); if (n === 'detector') bindRig();
  }).catch(() => {}).finally(() => onProgress(++done / NAMES.length))));
  await Promise.race([all, new Promise(r => setTimeout(r, 12000))]);
  try { renderer.compile(scene, camera); } catch { /* compiled lazily instead */ }
  return api;
}
