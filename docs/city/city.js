// Repo City renderer: one repo as a voxel city. Original blocky characters, three.js.
import * as THREE from './vendor/three.module.js';
import {OrbitControls} from './vendor/OrbitControls.js';
import {mergeGeometries} from './vendor/BufferGeometryUtils.js';
import {esc} from './data.js';

export function start(model) {
const $ = id => document.getElementById(id);
const REAL = model.mode === 'real';
let allowSign = !REAL;
const LOT = 10, FW = 4;
const RANKB = {high: 0, medium: 1, normal: 2, low: 3};
const order = model.buildings.slice().sort((a, b) => RANKB[a.level] - RANKB[b.level] || b.floors.length - a.floors.length);
const COLS = Math.min(5, order.length), ROWS = Math.ceil(order.length / COLS);
const REVIEWERS = ['Reviewer A', 'Reviewer B', 'Reviewer C', 'Reviewer D', 'Reviewer E', 'Reviewer F'];
const AGENT_NAMES = ['Copilot', 'Claude', 'Cursor'];
const B = order.map((b, i) => {
  const r = ROWS - 1 - Math.floor(i / COLS), c = i % COLS;
  const floors = b.floors.map((f, n) => ({...f, n}));
  return {...b, floors, i, r, c, x: (c - (COLS - 1) / 2) * LOT, z: (r - (ROWS - 1) / 2) * LOT, top: floors.length + 2, screened: false, open: 0};
});
const T = {changes: model.changes, ai: model.ai, risky: 0, signed: 0, open: 0};
const LV = {low: 0, normal: 1, code: 1, medium: 2, high: 3};
const changes = new Map(); // change key -> [{b, fl}]
B.forEach(b => b.floors.forEach(fl => {fl.key = fl.sha ? 's' + fl.sha : fl.pr ? 'p' + fl.pr : 'f' + b.i + '-' + fl.n;
  if (fl.risk) (changes.get(fl.key) || changes.set(fl.key, []).get(fl.key)).push({b, fl});}));
changes.forEach(list => {let best = list[0]; list.forEach(x => {if (LV[x.fl.lvl] > LV[best.fl.lvl]) best = x;}); best.fl.primary = true;});
const counted = new Set(), openKeys = new Set();

/* ---------- scene ---------- */
const renderer = new THREE.WebGLRenderer({antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0x141a33, 100, 240);
{const c = document.createElement('canvas'); c.width = 2; c.height = 256; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256);
 gr.addColorStop(0, '#0a0e22'); gr.addColorStop(.55, '#1d2350'); gr.addColorStop(.8, '#3b2d5c'); gr.addColorStop(1, '#6b3f55'); g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
 const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;}
const small = innerWidth < 820, tallest = Math.max(...B.map(b => b.top));
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .5, 600);
{const d = Math.max((COLS * LOT + 20) * 1.05, (ROWS * LOT + 20) * 1.5, tallest * 2.3) * (small ? 1.5 : 1);
 camera.position.set(d * .5, d * .46 + tallest * .25, d * .74);}
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, Math.min(tallest, 34) * .32, 0); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * .47; controls.minDistance = 10; controls.maxDistance = 220;
controls.autoRotate = true; controls.autoRotateSpeed = .3;
renderer.domElement.addEventListener('pointerdown', () => { controls.autoRotate = false; const h = $('hint'); if (h) h.remove(); });
scene.add(new THREE.HemisphereLight(0x8fa8ff, 0x2a1f2e, .9));
const sun = new THREE.DirectionalLight(0xffd2a8, 1.6); sun.position.set(-50, 80, 40); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, {left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 220}); sun.shadow.bias = -.0005; scene.add(sun);

/* ---------- textures & materials ---------- */
function tex(draw) {const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); draw(g);
 const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t;}
function noise(g, [r, gg, b], v) {for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {const k = (Math.random() - .5) * v; g.fillStyle = `rgb(${r + k | 0},${gg + k | 0},${b + k | 0})`; g.fillRect(x, y, 1, 1);}}
const WIN = [[3, 5, 3, 4], [10, 5, 3, 4]];
const stoneT = tex(g => {noise(g, [138, 142, 150], 26); g.fillStyle = '#5d6169'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); WIN.forEach(([x, y, w, h]) => {g.fillStyle = '#1b2333'; g.fillRect(x, y, w, h);});});
const stoneE = tex(g => {g.fillStyle = '#000'; g.fillRect(0, 0, 16, 16); WIN.forEach(([x, y, w, h]) => {g.fillStyle = Math.random() < .8 ? '#ffcf7a' : '#000'; g.fillRect(x, y, w, h);});});
const glassT = tex(g => {noise(g, [150, 205, 245], 30); g.fillStyle = '#e8f6ff'; g.fillRect(0, 0, 16, 1); g.fillRect(0, 0, 1, 16); g.fillStyle = '#4f8fc4'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(3, 3, 1, 4); g.fillRect(4, 3, 3, 1);});
const goldT = tex(g => {noise(g, [227, 179, 65], 50); g.fillStyle = '#9a6b12'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16); g.fillStyle = '#fff1b8'; g.fillRect(2, 2, 2, 2);});
const redT = tex(g => {noise(g, [220, 60, 55], 50); g.fillStyle = '#7a1712'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16);});
const plinthT = tex(g => {noise(g, [70, 74, 82], 22); g.fillStyle = '#3a3d44'; g.fillRect(0, 15, 16, 1); g.fillRect(15, 0, 1, 16);});
const M = {
 stone: new THREE.MeshStandardMaterial({map: stoneT, emissiveMap: stoneE, emissive: 0xffc66a, emissiveIntensity: .9, roughness: .9}),
 glass: new THREE.MeshStandardMaterial({map: glassT, transparent: true, opacity: .62, emissive: 0x3a8ee0, emissiveIntensity: .35, roughness: .15, metalness: .2, depthWrite: false}),
 gold: new THREE.MeshStandardMaterial({map: goldT, emissive: 0xffaa00, emissiveIntensity: .45, roughness: .5, metalness: .4}),
 red: new THREE.MeshStandardMaterial({map: redT, emissive: 0xff2a20, emissiveIntensity: 1, roughness: .6}),
 plinth: new THREE.MeshStandardMaterial({map: plinthT, roughness: 1})};
const BASE_OP = {stone: 1, glass: .62, gold: 1, red: 1, plinth: 1};
const openMat = new THREE.MeshStandardMaterial({map: glassT, transparent: true, opacity: .45, emissive: 0x9fd8ff, emissiveIntensity: .6, depthWrite: false});

/* ---------- ground ---------- */
const W = COLS * LOT + 20, D = ROWS * LOT + 20;
const roadX = k => -W / 2 + 9.5 + k * LOT, roadZ = k => -D / 2 + 9.5 + k * LOT, EDGE = D / 2 - 1.5;
{const px = 4; const c = document.createElement('canvas'); c.width = W * px; c.height = D * px; const g = c.getContext('2d');
 const fill = (x0, z0, x1, z1, [r, gg, b], v) => {for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) {const k = (Math.random() - .5) * v; g.fillStyle = `rgb(${r + k | 0},${gg + k | 0},${b + k | 0})`; g.fillRect(x * px, z * px, px, px);}};
 fill(0, 0, W, D, [62, 118, 58], 30);
 B.forEach(b => {if (b.level === 'high' || b.level === 'medium') {const cx = Math.round(b.x + W / 2), cz = Math.round(b.z + D / 2); fill(cx - 4, cz - 4, cx + 4, cz + 4, b.level === 'high' ? [122, 74, 58] : [120, 98, 52], 26);}});
 for (let c2 = 0; c2 <= COLS; c2++) fill(10 + c2 * LOT - 2, 0, 10 + c2 * LOT + 1, D, [48, 50, 56], 14);
 for (let r2 = 0; r2 <= ROWS; r2++) fill(0, 10 + r2 * LOT - 2, W, 10 + r2 * LOT + 1, [48, 50, 56], 14);
 g.fillStyle = '#c9b458'; for (let c2 = 0; c2 <= COLS; c2++) for (let j = 0; j < D; j += 3) g.fillRect((10 + c2 * LOT - 1) * px + 1, j * px, 2, px * 1.5);
 const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
 const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({map: t, roughness: 1}));
 ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
 const under = new THREE.Mesh(new THREE.BoxGeometry(W, 6, D), new THREE.MeshStandardMaterial({color: 0x5a3e2b, roughness: 1})); under.position.y = -3.01; scene.add(under);}

/* ---------- labels ---------- */
function label(text, color = '#f0f6fc', border = '#30363d', h = 1.1) {
  const cv = document.createElement('canvas'), g = cv.getContext('2d'), fs = 44, font = `600 ${fs}px "Monaspace Neon", ui-monospace, monospace`; g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 40; cv.width = w; cv.height = 72; g.font = font;
  g.fillStyle = 'rgba(13,17,23,.88)'; g.strokeStyle = border; g.lineWidth = 4; g.beginPath(); g.roundRect(2, 2, w - 4, 68, 14); g.fill(); g.stroke();
  g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, 20, 38);
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tx, transparent: true, depthWrite: false})); sp.scale.set(h * w / 72, h, 1); return sp;}
if (B.some(b => b.level === 'high')) {const s = label('HIGH-RISK PATHS', '#ff9a8f', '#f85149', 1.6); s.position.set(0, 1.4, roadZ(ROWS) + 2.2); scene.add(s);}

/* ---------- voxels ---------- */
const box = new THREE.BoxGeometry(1, 1, 1);
const buckets = {stone: [], glass: [], plinth: []};
B.forEach(b => {
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) buckets.plinth.push({x: b.x + i - 2.5, y: .5, z: b.z + j - 2.5, lvl: 0, B: b.i, f: -1});
  b.floors.forEach(fl => {for (let i = 0; i < FW; i++) for (let j = 0; j < FW; j++) {if (!(i === 0 || j === 0 || i === FW - 1 || j === FW - 1)) continue;
    buckets[fl.ai ? 'glass' : 'stone'].push({x: b.x + i - (FW - 1) / 2, y: fl.n + 1.5, z: b.z + j - (FW - 1) / 2, lvl: fl.n + 1, B: b.i, f: fl.n});}});
  for (let i = 0; i < FW; i++) for (let j = 0; j < FW; j++) buckets.stone.push({x: b.x + i - (FW - 1) / 2, y: b.floors.length + 1.5, z: b.z + j - (FW - 1) / 2, lvl: b.floors.length + 1, B: b.i, f: -2});
  const col = {high: ['#ffb4ab', '#f85149'], medium: ['#f2cc60', '#bb8009'], normal: ['#f0f6fc', '#30363d'], low: ['#9198a1', '#30363d']}[b.level];
  const lb = label(b.path.length > 28 ? '…' + b.path.slice(-27) : b.path, col[0], col[1]); lb.position.set(b.x, b.top + 2.4, b.z); lb.visible = false; scene.add(lb); b.label = lb;
});
const meshes = {}, maxLvl = Math.max(...B.map(b => b.floors.length)) + 2, mtx = new THREE.Matrix4();
for (const k in buckets) {const arr = buckets[k].sort((a, b) => a.lvl - b.lvl); if (!arr.length) continue; const im = new THREE.InstancedMesh(box, M[k], arr.length);
  arr.forEach((v, idx) => {mtx.makeTranslation(v.x, v.y, v.z); im.setMatrixAt(idx, mtx);});
  im.castShadow = k !== 'glass'; im.receiveShadow = true; im.userData = {arr}; im.count = 0; im.frustumCulled = false; scene.add(im); meshes[k] = im;}
const isCorner = (i, j) => (i === 0 || i === FW - 1) && (j === 0 || j === FW - 1);
const ringPart = corners => {const gs = []; for (let i = 0; i < FW; i++) for (let j = 0; j < FW; j++) {if (!(i === 0 || j === 0 || i === FW - 1 || j === FW - 1)) continue; if (isCorner(i, j) !== corners) continue;
  const g = new THREE.BoxGeometry(corners ? 1.04 : 1, corners ? 1.02 : 1, corners ? 1.04 : 1); g.translate(i - (FW - 1) / 2, 0, j - (FW - 1) / 2); gs.push(g);} return mergeGeometries(gs);};
const edgeGeo = ringPart(false), cornerGeo = ringPart(true), fullGeo = mergeGeometries([edgeGeo, cornerGeo]);

/* ---------- beacons ---------- */
const beamGeo = new THREE.CylinderGeometry(.42, .42, 110, 12, 1, true); beamGeo.translate(0, 55, 0);
B.forEach(b => {if (!b.floors.some(f => f.risk) && !model.open.some(o => o.path === b.path && o.risk)) return;
  const g = new THREE.Group(); g.position.set(b.x, b.top, b.z);
  const core = new THREE.Mesh(box, new THREE.MeshStandardMaterial({color: 0x3fdc6a, emissive: 0x3fdc6a, emissiveIntensity: 0})); core.position.y = .5;
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({color: 0x3fdc6a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false}));
  const light = new THREE.PointLight(0x3fdc6a, 0, 24, 1.6); light.position.y = 2; g.add(core, beam, light); g.visible = false; scene.add(g); b.beacon = {g, core, beam, light, bad: false};});
function setBeacon(b) {if (!b.beacon) return; const bad = b.open > 0, bc = b.beacon; bc.g.position.y = b.top; b.label.position.y = b.top + 2.4;
  if (bad === bc.bad) return; bc.bad = bad; const col = bad ? 0xff3b30 : 0x3fdc6a; bc.core.material.color.set(col); bc.core.material.emissive.set(col); bc.beam.material.color.set(col); bc.light.color.set(col);}
const sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({color: 0xffffff})); sel.visible = false; scene.add(sel);

/* ---------- flags ---------- */
const fx = [], flags = [];
const flagCloth = new THREE.MeshStandardMaterial({color: 0xff3b30, emissive: 0xff2a20, emissiveIntensity: 1.2});
const poleMat = new THREE.MeshStandardMaterial({color: 0xe6edf3});
function addFlag(b, y) {const g = new THREE.Group(); g.position.set(b.x + 2, y, b.z + 2); g.rotation.y = -Math.PI / 4;
  const pole = new THREE.Mesh(new THREE.BoxGeometry(3.4, .16, .16), poleMat); pole.rotation.z = .55; pole.position.set(1.45, .9, 0);
  const pivot = new THREE.Group(); pivot.position.set(2.9, 1.8, 0); const cloth = new THREE.Mesh(new THREE.BoxGeometry(.07, 1.4, 2.1), flagCloth); cloth.position.set(0, -.35, 1.05);
  pivot.add(cloth); g.add(pole, pivot); g.scale.setScalar(.01); g.userData = {pivot, ph: Math.random() * 6}; scene.add(g); flags.push(g); fx.push({o: g, t: 0, dur: .4, pop: true}); return g;}
function dropFlag(g) {const i = flags.indexOf(g); if (i >= 0) flags.splice(i, 1); fx.push({o: g, t: 0, dur: .7, drop: true, y0: g.position.y});}

/* ---------- characters ---------- */
function part(w, h, d, color, extra = {}) {const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({color, roughness: .85, ...extra})); m.castShadow = true; return m;}
function limb(w, h, d, color, x, y) {const g = new THREE.Group(); g.position.set(x, y, 0); const m = part(w, h, d, color); m.position.y = -h / 2; g.add(m); return g;}
const SKIN = [0xe0ac69, 0xc68642, 0x8d5524, 0xf1c27d], SHIRT = [0xd73a49, 0x2da44e, 0xbf8700, 0x8250df, 0x1f6feb, 0xbc4c00], HAIR = [0x2b1d14, 0x111111, 0x5a3a1a, 0x3b2a20];
const carryMat = new THREE.MeshStandardMaterial({map: glassT, transparent: true, opacity: .8, emissive: 0x3a8ee0, emissiveIntensity: .5});
let nAgent = 0, nHuman = 0;
function makeChar(kind, x, z) {
  const agent = kind === 'agent', i = agent ? nAgent++ : nHuman++, g = new THREE.Group(), skin = SKIN[i % 4];
  const legC = agent ? 0x1b3b6f : 0x23324a, armC = agent ? 0x2f81f7 : skin;
  const legL = limb(.24, .7, .26, legC, -.13, .7), legR = limb(.24, .7, .26, legC, .13, .7);
  const body = part(.56, .72, .32, agent ? 0x2f81f7 : SHIRT[i % 6]); body.position.y = 1.06;
  const armL = limb(.2, .66, .22, armC, -.39, 1.4), armR = limb(.2, .66, .22, armC, .39, 1.4);
  const head = part(.5, .5, .5, agent ? 0x161b22 : skin); head.position.y = 1.68;
  g.add(legL, legR, body, armL, armR, head);
  const c = {kind, g, legL, legR, armL, armR, ph: Math.random() * 6, state: 'spawn', k: 0, path: [], timer: 0};
  if (agent) {
    const visor = part(.42, .12, .04, 0x00e5ff, {emissive: 0x00e5ff, emissiveIntensity: 2.5}); visor.position.set(0, 1.72, .26);
    const ant = part(.05, .3, .05, 0x8b949e); ant.position.y = 2.08;
    const tip = part(.11, .11, .11, 0x3fdc6a, {emissive: 0x3fdc6a, emissiveIntensity: 2}); tip.position.y = 2.26;
    const pack = part(.4, .46, .16, 0x30363d); pack.position.set(0, 1.1, -.24);
    const jet = new THREE.Mesh(new THREE.ConeGeometry(.16, .6, 8), new THREE.MeshBasicMaterial({color: 0xffa53d, transparent: true, opacity: .9, blending: THREE.AdditiveBlending}));
    jet.rotation.x = Math.PI; jet.position.set(0, .6, -.26); jet.visible = false;
    const carry = new THREE.Mesh(new THREE.BoxGeometry(.55, .55, .55), carryMat); carry.position.set(0, 1.15, .5); carry.visible = false;
    g.add(visor, ant, tip, pack, jet, carry); Object.assign(c, {jet, carry, tip, name: AGENT_NAMES[i % 3]});
  } else {
    const hair = part(.53, .15, .53, HAIR[i % 4]); hair.position.y = 1.98;
    const eL = part(.08, .08, .02, 0x111111), eR = eL.clone(); eL.position.set(-.11, 1.7, .26); eR.position.set(.11, 1.7, .26);
    const badge = part(.12, .12, .02, 0xe3b341, {emissive: 0xe3b341, emissiveIntensity: .6}); badge.position.set(.14, 1.2, .17);
    g.add(hair, eL, eR, badge); c.name = REVIEWERS[i % 6];
    const glass = new THREE.Group(); const rim = new THREE.Mesh(new THREE.TorusGeometry(.22, .05, 6, 14), new THREE.MeshStandardMaterial({color: 0xe3b341, metalness: .6, roughness: .3}));
    const lens = new THREE.Mesh(new THREE.CircleGeometry(.2, 14), new THREE.MeshBasicMaterial({color: 0x9fd8ff, transparent: true, opacity: .45, side: THREE.DoubleSide}));
    const handle = new THREE.Mesh(new THREE.BoxGeometry(.06, .3, .06), new THREE.MeshStandardMaterial({color: 0x5a3a1a})); handle.position.y = -.36;
    glass.add(rim, lens, handle); glass.position.set(0, -.95, .05); glass.visible = false; armR.add(glass); c.glass = glass;
  }
  g.position.set(x, 0, z); g.rotation.y = Math.PI; g.scale.setScalar(.01); scene.add(g); return c;
}
const agents = [], people = [];
const gateX = k => roadX(Math.floor(COLS / 2) + (k % 2 && COLS > 1 ? 1 : 0));
function pathTo(c, b, ox) {const p = c.g.position, rz = roadZ(b.r + 1); return [new THREE.Vector3(p.x, 0, rz), new THREE.Vector3(b.x + ox, 0, rz), new THREE.Vector3(b.x + ox, 0, b.z + 3.7)];}
function pathHome(c, b) {const p = c.g.position, rz = roadZ(b.r + 1), gx = gateX(Math.round(Math.random())); return [new THREE.Vector3(p.x, 0, rz), new THREE.Vector3(gx, 0, rz), new THREE.Vector3(gx, 0, EDGE)];}
function walk(c, dt, speed) {
  if (!c.path.length) return true; const p = c.g.position, tg = c.path[0], dx = tg.x - p.x, dz = tg.z - p.z, d = Math.hypot(dx, dz);
  if (d < .05) {c.path.shift(); return !c.path.length;}
  const s = Math.min(d, speed * dt); p.x += dx / d * s; p.z += dz / d * s;
  let diff = Math.atan2(dx, dz) - c.g.rotation.y; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); c.g.rotation.y += diff * Math.min(1, dt * 12);
  c.ph += dt * speed * 2.2; const a = Math.sin(c.ph) * .7; c.legL.rotation.x = a; c.legR.rotation.x = -a;
  if (!(c.carry && c.carry.visible)) {c.armL.rotation.x = -a * .8; c.armR.rotation.x = a * .8;} return false;
}
function still(c) {c.legL.rotation.x *= .8; c.legR.rotation.x *= .8; if (!(c.carry && c.carry.visible)) {c.armL.rotation.x *= .8; c.armR.rotation.x *= .8;}}
function sprite(txt, color, pos) {const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
  g.fillStyle = color; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fill(); g.fillStyle = '#0d1117'; g.font = 'bold 40px "Mona Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 32, 35);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false})); sp.scale.set(1.8, 1.8, 1); sp.position.copy(pos); scene.add(sp); fx.push({o: sp, t: 0, dur: 2.2, up: 2.5, y0: pos.y});}
function beam(a, b) {const d = b.clone().sub(a), len = d.length(); const m = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, len, 6), new THREE.MeshBasicMaterial({color: 0xffd34d, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false}));
  m.position.copy(a).addScaledVector(d, .5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); scene.add(m); fx.push({o: m, t: 0, dur: .9, fade: true});}
const feed = $('feed');
function event(html, cls) {const e = document.createElement('div'); e.className = 'ev ' + cls; e.innerHTML = html; feed.prepend(e); while (feed.children.length > 3) feed.lastChild.remove(); setTimeout(() => {e.style.opacity = 0; setTimeout(() => e.remove(), 700);}, 5600);}
const prRef = f => f.pr ? `PR #${f.pr}` : esc(f.sha || 'commit');
let screenedAny = false;
function updateStats() {$('sChanges').textContent = T.changes; $('sAI').textContent = Math.round(T.ai / Math.max(1, T.changes) * 100) + '%';
  if (!screenedAny) return; $('sRisky').textContent = T.risky; $('sSigned').textContent = T.signed; $('sFlags').textContent = T.open;
  $('signoff').hidden = !(REAL && !allowSign && T.open > 0);}

/* ---------- reviewers: one per flag ---------- */
const flagQueue = []; let simT = 0;
function summon(b, fl, delay = 0) {flagQueue.push({b, fl, at: simT + delay}); flagQueue.sort((x, y) => x.at - y.at);}
function spawnReviewer(job) {const c = makeChar('human', gateX(nHuman) + (Math.random() - .5) * 1.2, EDGE); c.job = job; people.push(c);
  const same = people.filter(p => p.job && p.job.b === job.b).length; c.ox = [1.1, -1.1, .1, 1.6][(same - 1) % 4];
  event(`<b style="color:var(--gold)">${c.name}</b> is on the way to <span class="mono">${esc(job.b.path)}</span> ${prRef(job.fl)}`, 'info');}

/* ---------- screening ---------- */
const sweep = new THREE.Mesh(new THREE.BoxGeometry(.6, 60, D), new THREE.MeshBasicMaterial({color: 0x58a6ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false}));
sweep.position.y = 30; scene.add(sweep);
let sweepT = -1, built = false;
function screen(b, t) {
  b.screened = true; b.label.visible = true; let delay = .15;
  b.floors.forEach(fl => {if (!fl.risk) return;
    if (!counted.has(fl.key)) {counted.add(fl.key); T.risky++; if (fl.signed) T.signed++;}
    if (fl.signed && fl.lvl === 'code') return; // ordinary reviewed code: no band, keeps the city readable
    const m = new THREE.Mesh(cornerGeo, fl.signed ? M.gold : M.red); m.position.set(b.x, fl.n + 1.5, b.z); m.castShadow = true; m.scale.y = .01; scene.add(m); fl.corner = m; fx.push({o: m, t: 0, dur: .35, grow: true});
    if (fl.signed) return;
    b.open++; if (!openKeys.has(fl.key)) {openKeys.add(fl.key); T.open++;}
    if (fl.primary) {fl.flag = addFlag(b, fl.n + 1.5); summon(b, fl, delay += .5);
      const n = changes.get(fl.key).length;
      event(`<b style="color:var(--red)">⚑ Flagged</b> · <span class="mono">${esc(fl.file)}</span> ${prRef(fl)}: ${esc(fl.why || '').toLowerCase()}${n > 1 ? ` (touches ${n} folders)` : ''}`, 'bad');}});
  if (b.beacon) {b.beacon.g.visible = true; b.beacon.born = t; setBeacon(b);}
  updateStats();
}

/* ---------- new floors: sample bots forever, or real open PRs ---------- */
const openQueue = model.open.slice();
function addFloor(b, c, pr) {
  const n = b.floors.length, risky = pr ? pr.risk : b.level === 'high' || b.level === 'medium' || (b.level === 'normal' && Math.random() < .06);
  const fl = pr ? {n, ai: pr.ai, pr: pr.pr, url: pr.url, author: pr.author, file: pr.file, reason: pr.reason, risk: risky, open: true, live: true}
    : {n, ai: true, pr: ++fakePR, author: c.name, live: true, risk: risky, file: (b.files && b.files[Math.floor(Math.random() * b.files.length)]) || b.path, reason: b.level === 'medium' ? 'Dependency change' : 'High-risk path'};
  const y = b.top + .5; const e = new THREE.Mesh(risky ? edgeGeo : fullGeo, pr ? openMat : M.glass); e.position.set(b.x, y, b.z); e.scale.y = .01; scene.add(e); fx.push({o: e, t: 0, dur: .3, grow: true}); fl.mesh = e;
  b.floors.push(fl); b.top++;
  if (!pr) {T.changes++; T.ai++;}
  if (risky) {
    const signed = pr && pr.signed;
    const cm = new THREE.Mesh(cornerGeo, signed ? M.gold : M.red); cm.position.set(b.x, y, b.z); cm.scale.y = .01; scene.add(cm); fx.push({o: cm, t: 0, dur: .3, grow: true}); fl.corner = cm;
    fl.key = 'live' + fl.pr + '-' + n; fl.primary = true; changes.set(fl.key, [{b, fl}]); T.risky++;
    if (signed) {fl.signed = true; fl.by = pr.by; T.signed++; event(`Open ${prRef(fl)} on <span class="mono">${esc(fl.file)}</span> already approved by ${esc(pr.by)}`, 'ok');}
    else {fl.why = pr ? 'Open pull request, not approved yet' : 'Waiting for a human reviewer'; T.open++; b.open++; openKeys.add(fl.key); fl.flag = addFlag(b, y); summon(b, fl, .2);
      event(`<b style="color:var(--red)">⚑ Gate blocked</b> · ${esc(fl.author)} ${pr ? 'has open' : 'opened'} ${prRef(fl)} on <span class="mono">${esc(fl.file)}</span>, needs a human`, 'bad');}
  }
  setBeacon(b); updateStats();
}
let fakePR = 3900;
function pickBuilding() {const w = B.map(b => b.floors.length < 50 ? (b.level === 'high' ? 1.6 : b.level === 'low' ? .4 : 1) : 0);
  let s = w.reduce((a, b) => a + b, 0) * Math.random(); for (let i = 0; i < w.length; i++) {s -= w[i]; if (s <= 0) return B[i];} return B[0];}

/* ---------- UI ---------- */
let filter = 'all';
function applyFilter() {const op = {all: BASE_OP, ai: {stone: .1, glass: .9, gold: .35, red: .35, plinth: 1}, flags: {stone: .06, glass: .06, gold: .15, red: 1, plinth: 1}}[filter];
  for (const k in M) {M[k].opacity = op[k]; M[k].transparent = op[k] < 1; M[k].depthWrite = op[k] >= 1; M[k].needsUpdate = true;}}
document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {document.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); filter = b.dataset.f; applyFilter();});
applyFilter();
$('signoff').onclick = () => {allowSign = true; $('signoff').hidden = true;
  event('Simulating what the gate enforces: every flag gets a sign-off from someone other than the author', 'info');
  people.forEach(c => {if (c.state === 'hold') {c.state = 'inspect'; c.timer = .7; c.done = false; c.glass.visible = true;}});};

const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
function pick(e) {const r = renderer.domElement.getBoundingClientRect(); ptr.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ptr, camera);
  const hit = ray.intersectObjects(Object.values(meshes), false)[0]; if (!hit || hit.instanceId == null) return null; const v = hit.object.userData.arr[hit.instanceId]; return {b: B[v.B], f: v.f};}
const tip = $('tip');
renderer.domElement.addEventListener('pointermove', e => {if (e.pointerType !== 'mouse') return; const p = pick(e);
  if (!p) {tip.style.display = 'none'; document.body.style.cursor = ''; return;} document.body.style.cursor = 'pointer'; const b = p.b, fl = b.floors[p.f];
  tip.innerHTML = `<b class="mono">${esc(b.path)}</b>` + (fl ? `<br>floor ${fl.n + 1} · ${prRef(fl)} · ${fl.ai ? 'AI: ' : ''}${esc(fl.author)}${b.screened && fl.risk ? (fl.signed ? ' · <span style="color:var(--gold)">signed</span>' : ' · <span style="color:var(--red)">flagged</span>') : ''}` : `<br>${b.floors.length} changes`);
  tip.style.display = 'block'; tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px';});
let downAt = null;
renderer.domElement.addEventListener('pointerdown', e => downAt = [e.clientX, e.clientY]);
renderer.domElement.addEventListener('pointerup', e => {if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return; const p = pick(e); if (p) open(p.b, p.f); else close();});
const panel = $('panel');
function open(b, fIdx) {
  sel.visible = true; sel.scale.set(6.4, b.top + .4, 6.4); sel.position.set(b.x, (b.top + .4) / 2, b.z);
  const n = b.floors.length, aiN = b.floors.filter(f => f.ai).length, ai = Math.round(aiN / n * 100), risky = b.floors.filter(f => f.risk);
  const lvl = {high: 'Mostly high-risk paths', medium: 'Mostly dependency changes', normal: 'Normal code: only risky diffs need a human', low: 'Low risk: the gate lets these through'}[b.level];
  const verdict = !b.screened ? `<div class="verdict low">Not screened yet.</div>` : !risky.length ? `<div class="verdict low">${lvl}. No risky changes here.</div>` : b.open
    ? `<div class="verdict bad"><b style="color:var(--red)">${b.open} open flag${b.open > 1 ? 's' : ''}.</b> ${b.open > 1 ? 'These risky changes have' : 'This risky change has'} no approval from anyone but the author.</div>`
    : `<div class="verdict ok"><b style="color:var(--green)">All signed.</b> Every one of ${risky.length} risky change${risky.length > 1 ? 's has' : ' has'} an independent human approval.</div>`;
  const link = f => f.url ? `<a class="mono" href="${esc(f.url)}" target="_blank" rel="noopener">${prRef(f)}</a>` : `<span class="mono">${prRef(f)}</span>`;
  panel.innerHTML = `<button class="close" aria-label="Close">✕</button><h2 class="mono">${esc(b.path)}</h2>
  <div class="split"><div style="width:${ai}%;background:var(--glass)"></div><div style="flex:1;background:#8d9199"></div></div>
  <div style="font-size:12px;color:var(--body)">${ai}% of ${n} changes written with an AI agent${b.trimmed ? ` · showing the latest ${n - (b.floors.filter(f => f.live).length)} of ${n + b.trimmed}` : ''}</div>${verdict}
  <div class="row"><span>Changes (floors)</span><span>${n}</span></div><div class="row"><span>Need a human</span><span>${risky.length}</span></div>
  ${risky.length ? `<div class="row"><span>SOC 2 CC8.1 change control</span><span style="color:${!b.screened ? 'var(--body)' : b.open ? 'var(--red)' : 'var(--green)'}">${!b.screened ? '–' : b.open ? 'gap' : 'evidence complete'}</span></div>` : ''}
  ${b.screened && risky.length ? `<h3>Changes that need a human</h3>` + risky.slice().reverse().slice(0, 15).map(f => `<div class="floor" ${f.n === fIdx ? 'style="background:#21262d;margin:0 -8px;padding:8px"' : ''}>
    <b>Floor ${f.n + 1}</b> · ${link(f)} <span class="pill ${f.signed ? 'ok' : 'bad'}">${f.signed ? 'signed' : f.open ? 'open, unapproved' : 'flagged'}</span><br>
    <span class="path mono">${esc(f.file)}</span><br><span style="color:var(--body)">Written by</span> ${esc(f.author)}${f.ai ? ' (AI)' : ''}<br>
    ${f.signed ? `<span style="color:var(--body)">Signed by</span> ${esc(f.by)}${f.sim ? ' (simulated)' : ''}` : `<span style="color:var(--red)">${esc(f.why || 'Waiting for a human reviewer')}</span>`}</div>`).join('') : ''}`;
  panel.style.display = 'block'; panel.querySelector('.close').onclick = close;}
function close() {panel.style.display = 'none'; sel.visible = false;}

let follow = null;
const stopFollow = () => {follow = null; $('follow').textContent = 'Follow the action'; $('follow').classList.remove('on');};
$('follow').onclick = () => {if (follow) {stopFollow(); return;} controls.autoRotate = false;
  follow = people.find(a => ['in', 'step', 'climb', 'inspect', 'hold'].includes(a.state)) || agents.find(a => a.state === 'in') || people[0] || agents[0] || null;
  if (follow) {$('follow').textContent = 'Stop following'; $('follow').classList.add('on');}};
renderer.domElement.addEventListener('pointerdown', () => {if (follow) stopFollow();});

/* ---------- tick ---------- */
const tmpV = new THREE.Vector3();
function grow(c, dt) {c.k = Math.min(1, c.k + dt * 2.5); c.g.scale.setScalar(1.7 * (c.k < 1 ? Math.sin(c.k * Math.PI / 2) * 1.08 : 1)); return c.k >= 1;}
function sign(c, p) {const {b, fl} = c.job; c.done = true; c.glass.visible = false; c.armR.rotation.x = -2.8;
  (changes.get(fl.key) || [{b, fl}]).forEach(({b: bb, fl: f}) => {if (f.signed !== false && !(f === fl && f.signed === undefined)) return;
    f.signed = true; f.by = c.name; f.sim = REAL; if (f.corner) f.corner.material = M.gold; if (f.flag) dropFlag(f.flag);
    if (bb.screened || f.live) {bb.open = Math.max(0, bb.open - 1); setBeacon(bb);}});
  T.open = Math.max(0, T.open - 1); T.signed++; openKeys.delete(fl.key); updateStats();
  beam(new THREE.Vector3(p.x - .7, p.y + 3.3, p.z - .3), new THREE.Vector3(b.x, fl.corner.position.y, b.z + 2));
  sprite('✓', '#e3b341', new THREE.Vector3(b.x, fl.corner.position.y + 1.6, b.z + 2.6));
  event(`<b style="color:var(--gold)">✓ ${c.name}</b> ${fl.live ? 'approved' : 'signed off'} ${prRef(fl)} on <span class="mono">${esc(fl.file)}</span>`, 'ok');
  if (b.open === 0) event(`<span class="mono">${esc(b.path)}</span>: <b style="color:var(--green)">every risky change signed</b>`, 'ok');}
function tick(dt, t) {
  while (flagQueue.length && flagQueue[0].at <= t) spawnReviewer(flagQueue.shift());
  for (let i = agents.length - 1; i >= 0; i--) {const c = agents[i], p = c.g.position; c.tip.material.emissiveIntensity = 1 + Math.sin(t * 6 + c.ph);
    switch (c.state) {
    case 'spawn': if (grow(c, dt)) {c.state = 'wait'; c.timer = Math.random() * 1.5;} break;
    case 'wait': still(c); if ((c.timer -= dt) <= 0) {
        if (REAL) {if (c.done) {c.state = 'leave'; c.k2 = 0; break;} c.pr = openQueue.shift(); if (!c.pr) {c.state = 'leave'; c.k2 = 0; break;} c.b = B.find(b => b.path === c.pr.path) || B[0];}
        else c.b = pickBuilding();
        c.path = pathTo(c, c.b, -.9); c.carry.visible = true; c.armL.rotation.x = c.armR.rotation.x = -1.3; c.state = 'in';} break;
    case 'in': if (walk(c, dt, 6.5)) {c.state = 'up'; c.g.rotation.y = Math.PI; c.jet.visible = true;} break;
    case 'up': still(c); p.y += dt * 10; c.jet.scale.y = .8 + Math.random() * .5; if (p.y >= c.b.top + .3) {c.state = 'hop'; c.k2 = 0; c.from = p.clone();} break;
    case 'hop': c.k2 = Math.min(1, c.k2 + dt * 2.2); p.lerpVectors(c.from, tmpV.set(c.b.x, c.b.top + .3, c.b.z), c.k2); p.y += Math.sin(c.k2 * Math.PI) * 1.2;
      if (c.k2 >= 1) {addFloor(c.b, c, c.pr); c.done = true; c.carry.visible = false; c.armL.rotation.x = c.armR.rotation.x = 0; p.y = c.b.top; c.state = 'rest'; c.timer = .5;} break;
    case 'rest': c.jet.visible = false; c.armR.rotation.x = -2.6 + Math.sin(t * 10) * .3; if ((c.timer -= dt) <= 0) {c.state = 'off'; c.k2 = 0; c.from = p.clone(); c.jet.visible = true; c.armR.rotation.x = 0;} break;
    case 'off': c.k2 = Math.min(1, c.k2 + dt * 2); p.lerpVectors(c.from, tmpV.set(c.b.x - .9, c.b.top + .5, c.b.z + 3.7), c.k2); if (c.k2 >= 1) c.state = 'down'; break;
    case 'down': p.y = Math.max(0, p.y - dt * 12); c.jet.scale.y = .8 + Math.random() * .5; if (p.y <= 0) {c.jet.visible = false; c.path = pathHome(c, c.b); c.state = 'out';} break;
    case 'out': if (walk(c, dt, 6.5)) {c.state = 'wait'; c.timer = REAL ? 0 : 1 + Math.random() * 3;} break;
    case 'leave': c.k2 = Math.min(1, c.k2 + dt * 2.5); c.g.scale.setScalar(1.7 * (1 - c.k2)); if (c.k2 >= 1) {scene.remove(c.g); agents.splice(i, 1); if (follow === c) stopFollow();} break;}}
  for (let i = people.length - 1; i >= 0; i--) {const c = people[i], p = c.g.position, {b, fl} = c.job;
    switch (c.state) {
    case 'spawn': if (grow(c, dt)) {c.path = pathTo(c, b, c.ox); c.state = 'in';} break;
    case 'in': if (walk(c, dt, 3.4)) {c.state = 'step'; c.g.rotation.y = Math.PI; c.k2 = 0;} break;
    case 'step': c.k2 = Math.min(1, c.k2 + dt * 3); p.z = b.z + 3.7 - c.k2 * 1.25; if (c.k2 >= 1) {c.state = 'climb'; c.goal = Math.max(0, fl.corner.position.y - 2.2);} break;
    case 'climb': {p.y = Math.min(c.goal, p.y + dt * 3.2); c.ph += dt * 9; const a = Math.sin(c.ph);
      c.armL.rotation.x = -2.9 + a * .35; c.armR.rotation.x = -2.9 - a * .35; c.legL.rotation.x = -.5 + a * .5; c.legR.rotation.x = -.5 - a * .5;
      if (p.y >= c.goal) {c.state = 'inspect'; c.timer = 1.5; c.done = false; c.glass.visible = true;}} break;
    case 'inspect': c.armL.rotation.x = -2.9; c.armR.rotation.x = -1.6 + Math.sin(t * 4) * .25; c.legL.rotation.x = -.3; c.legR.rotation.x = -.1;
      if (!c.done && c.timer < .55) {
        if (allowSign) sign(c, p);
        else {c.state = 'hold'; c.timer = 0;
          event(`${c.name} reached ${prRef(fl)}: no approval on record, so this change still has no owner`, 'bad'); break;}}
      if ((c.timer -= dt) <= 0) {c.state = 'slide'; c.armL.rotation.x = c.armR.rotation.x = -2.9;} break;
    case 'hold': c.armL.rotation.x = -2.9; c.armR.rotation.x = -1.6 + Math.sin(t * 2 + c.ph) * .2; c.g.rotation.y = Math.PI + Math.sin(t * .7 + c.ph) * .25; break;
    case 'slide': p.y = Math.max(0, p.y - dt * 9); c.legL.rotation.x = c.legR.rotation.x = -.2; c.g.rotation.y = Math.PI;
      if (p.y <= 0) {c.armL.rotation.x = c.armR.rotation.x = 0; p.z = b.z + 3.7; c.path = pathHome(c, b); c.state = 'out';} break;
    case 'out': if (walk(c, dt, 3.8)) {c.state = 'leave'; c.k2 = 0;} break;
    case 'leave': c.k2 = Math.min(1, c.k2 + dt * 2.5); c.g.scale.setScalar(1.7 * (1 - c.k2)); if (c.k2 >= 1) {scene.remove(c.g); people.splice(i, 1); if (follow === c) stopFollow();} break;}}
  for (let i = fx.length - 1; i >= 0; i--) {const f = fx[i]; f.t += dt; const k = Math.min(1, f.t / f.dur);
    if (f.grow) f.o.scale.y = Math.max(.01, k);
    if (f.pop) f.o.scale.setScalar(Math.max(.01, k < 1 ? Math.sin(k * Math.PI / 2) * 1.15 : 1));
    if (f.drop) {f.o.rotation.z = k * 1.6; f.o.position.y = f.y0 - k * k * 3; f.o.scale.setScalar(Math.max(.01, 1 - k * .9));}
    if (f.up) {f.o.position.y = f.y0 + f.up * k; f.o.material.opacity = 1 - Math.max(0, (k - .6) / .4);}
    if (f.fade) f.o.material.opacity = .9 * (1 - k);
    if (k >= 1) {fx.splice(i, 1); if (f.pop) f.o.scale.setScalar(1); if (f.up || f.fade || f.drop) {scene.remove(f.o); if (f.o.material) f.o.material.dispose();}}}
  flags.forEach(g => {g.userData.pivot.rotation.y = Math.sin(t * 3 + g.userData.ph) * .4;}); flagCloth.emissiveIntensity = .9 + .5 * Math.sin(t * 5);
  B.forEach(b => {const bc = b.beacon; if (!bc || !bc.g.visible) return; const age = Math.min(1, (t - bc.born) / .6), pulse = bc.bad ? .55 + .45 * Math.sin(t * 5) : .85 + .15 * Math.sin(t * 1.5);
    bc.beam.material.opacity = age * (bc.bad ? .5 : .28) * pulse * (filter === 'flags' && !bc.bad ? .15 : 1); bc.core.material.emissiveIntensity = age * 2 * pulse; bc.light.intensity = age * (bc.bad ? 55 : 28) * pulse; bc.beam.scale.y = age;});
  M.red.emissiveIntensity = .6 + .6 * Math.max(0, Math.sin(t * 4));
  if (follow) {const p = follow.g.position, k = 1 - Math.pow(.004, dt / (window.__speed || 1)); controls.target.set(p.x, p.y + 2.5, p.z); camera.position.lerp(tmpV.set(p.x + 6, p.y + 5, p.z + 10), k * .7);}
}

/* ---------- loop ---------- */
const clock = new THREE.Clock(), GROW = 4;
updateStats();
function frame() {
  const dt = Math.min(clock.getDelta(), .05) * (window.__speed || 1), t = (simT += dt);
  const g = t / GROW * maxLvl;
  for (const k in meshes) {const im = meshes[k], arr = im.userData.arr; if (im.count < arr.length) {let n = im.count; while (n < arr.length && arr[n].lvl <= g) n++; im.count = n;}}
  if (!built && g > maxLvl + 1) {built = true; sweepT = 0; screenedAny = true; ['sRisky', 'sSigned', 'sFlags'].forEach(id => $(id).textContent = '0');
    event(`<b style="color:var(--blue)">gh trust</b> is screening <span class="mono">${esc(model.repo)}</span>: ${T.changes} changes, ${Math.round(T.ai / Math.max(1, T.changes) * 100)}% written with AI`, 'info');}
  if (sweepT >= 0) {sweepT += dt / 4; const x = -W / 2 + sweepT * W; sweep.position.x = x; sweep.material.opacity = sweepT < 1 ? .45 : 0;
    B.forEach(b => {if (!b.screened && x >= b.x) screen(b, t);});
    if (sweepT >= 1) {sweepT = -1;
      event(T.open ? `Screening done: <b style="color:var(--red)">${T.open} flag${T.open === 1 ? '' : 's'} raised</b>, ${T.open} reviewer${T.open === 1 ? '' : 's'} summoned` : `Screening done: <b style="color:var(--green)">every risky change has a human signature</b>`, T.open ? 'bad' : 'ok');
      const nBots = REAL ? Math.min(4, openQueue.length) : (small ? 3 : 4);
      if (REAL && openQueue.length) event(`${openQueue.length} open pull request${openQueue.length === 1 ? '' : 's'} arriving`, 'info');
      for (let k = 0; k < nBots; k++) setTimeout(() => agents.push(makeChar('agent', gateX(k) + (k - 1.5) * .6, EDGE)), 2500 + k * 1400);}}
  tick(dt, t); controls.update(); renderer.render(scene, camera); requestAnimationFrame(frame);
}
frame();
addEventListener('resize', () => {camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);});
function focus(path) {const b = B.find(x => x.path === path) || B.find(x => x.path.endsWith(path)); if (!b) return false;
  controls.autoRotate = false; follow = null; controls.target.set(b.x, Math.min(b.top, 30) / 2, b.z);
  camera.position.set(b.x + 14, Math.min(b.top, 30) / 2 + 12, b.z + 24); open(b, -1); return true;}
window.__city = {B, T, agents, people, focus, cam: (a, b, c, d, e, f) => {controls.autoRotate = false; camera.position.set(a, b, c); controls.target.set(d, e, f); controls.update();}};
}
