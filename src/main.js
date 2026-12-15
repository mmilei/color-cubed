import * as THREE from 'three';
import { Sound } from './audio.js';

// ---------------------------------------------------------------- tuning

const D = 2.4; // box depth
const EZ = 12; // eye distance from the box opening
const MAX_TILT = Math.sin((28 * Math.PI) / 180); // tilt that gives full acceleration
const DEAD = 0.06; // tilt below this counts as flat
const GRAV = 30;
const DRAG = 2.4;
const BOUNCE = 0.5;

const SIZE0 = 1.4; // player size at the start
const SIZE_MIN = 0.45;
const SHRINK = 0.01; // per thing eaten

const THING = 0.3;
const THING_SPEED = 3;
const DANGER = 2.5; // things flee inside this radius
const MAX_THINGS = 5; // this many alive = game over

const FIRST_SPAWN = 2.5;
const INTERVAL0 = 2.4;
const INTERVAL_STEP = 0.03;
const INTERVAL_MIN = 0.85;
const TELEGRAPH = 0.8;

const COMBO_WINDOW = 1.3;
const COMBO_MAX = 5;

const POWER_EVERY = 8; // things eaten between power-ups
const POWER_LIFE = 7; // seconds a power-up stays on the floor
const POWER_TIME = 5; // seconds SLOW and MAGNET last
const POWERS = ['bomb', 'slow', 'magnet', 'big'];

const PX = 52; // HUD canvas pixels per world unit

// ---------------------------------------------------------------- setup

const $ = (id) => document.getElementById(id);
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const canvas = $('game');
const params = new URLSearchParams(location.search);

let W = 10;
let H = 20;

const sound = new Sound();
let muted = params.has('mute') || localStorage.getItem('color3.muted') === '1';
sound.setMuted(muted);
$('mute').classList.toggle('off', muted);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera();

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const planeGeo = new THREE.PlaneGeometry(1, 1);

// One of the two colors is the box, the other one is neon that lights it.
const neonColor = new THREE.Color();
const matBox = new THREE.MeshLambertMaterial();
const matNeonFlat = new THREE.MeshBasicMaterial();
const matNeonSide = new THREE.MeshBasicMaterial();
const matNeon = [matNeonSide, matNeonSide, matNeonSide, matNeonSide, matNeonFlat, matNeonFlat]; // box faces: sides, then top
const matTrail = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

const ambient = new THREE.AmbientLight(0xffffff, 1.5);
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.bias = -0.001;
sun.shadow.normalBias = 0.03;
sun.target.position.set(0, 0, -D);
scene.add(ambient, sun, sun.target);

// Fixed pool of neon lights: 0 = player, 1..5 = things, 6 = explosion flash.
const glow = [];
for (let i = 0; i < 7; i++) {
  const light = new THREE.PointLight(0xffffff, 0, 10, 2);
  glow.push(light);
  scene.add(light);
}

const floor = new THREE.Mesh(planeGeo, matBox);
floor.receiveShadow = true;
scene.add(floor);
const walls = [0, 1, 2, 3].map(() => {
  const wall = new THREE.Mesh(planeGeo, matBox);
  wall.receiveShadow = true;
  scene.add(wall);
  return wall;
});
// HUD: text painted on the floor of the box.
const hudCanvas = document.createElement('canvas');
const hudCtx = hudCanvas.getContext('2d');
const hudTex = new THREE.CanvasTexture(hudCanvas);
hudTex.colorSpace = THREE.SRGBColorSpace;
const hud = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ map: hudTex, transparent: true, depthWrite: false }));
hud.position.z = -D + 0.01;
scene.add(hud);

const playerMesh = new THREE.Mesh(boxGeo, matNeon);
playerMesh.castShadow = true;
playerMesh.visible = false;
scene.add(playerMesh);

const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.5, 4), matNeonFlat);
ring.position.z = -D + 0.02;
ring.visible = false;
scene.add(ring);

const TITLE_MAX = 80;
const titleMesh = new THREE.InstancedMesh(boxGeo, matNeon, TITLE_MAX);
titleMesh.castShadow = true;
titleMesh.frustumCulled = false;
scene.add(titleMesh);

const PARTICLES = 600;
const particleMesh = new THREE.InstancedMesh(boxGeo, matNeonFlat, PARTICLES);
particleMesh.frustumCulled = false;
particleMesh.count = 0;
scene.add(particleMesh);
const pData = new Float32Array(PARTICLES * 8); // x y z vx vy vz size life
let pCount = 0;

const TRAIL = 26;
const trailMesh = new THREE.InstancedMesh(planeGeo, matTrail, TRAIL);
trailMesh.frustumCulled = false;
scene.add(trailMesh);
const trail = Array.from({ length: TRAIL }, () => ({ x: 0, y: 0, size: 0, age: 9 }));
let trailHead = 0;
let trailTimer = 0;

const pickupMesh = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
pickupMesh.visible = false;
scene.add(pickupMesh);
const icons = Object.fromEntries(POWERS.map((type) => [type, drawIcon(type)]));

// Neon glow: additive halos around everything that shines.
const HALOS = 720;
const haloMesh = new THREE.InstancedMesh(planeGeo, new THREE.MeshBasicMaterial({
  map: haloTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
}), HALOS);
haloMesh.frustumCulled = false;
haloMesh.count = 0;
scene.add(haloMesh);
const haloColor = new THREE.Color();
let haloCount = 0;

const dummy = new THREE.Object3D();
const vec = new THREE.Vector3();

function haloTexture() {
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d');
  const img = x.createImageData(n, n);
  for (let py = 0; py < n; py++) {
    for (let px = 0; px < n; px++) {
      const r = Math.hypot(px - n / 2 + 0.5, py - n / 2 + 0.5) / (n / 2);
      const v = 255 * Math.pow(Math.max(0, 1 - r), 2.4);
      img.data.set([v, v, v, 255], (py * n + px) * 4);
    }
  }
  x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function halo(x, y, z, size, power) {
  if (haloCount >= HALOS) return;
  dummy.position.set(x, y, z);
  dummy.rotation.set(0, 0, 0);
  dummy.scale.set(size, size, 1);
  dummy.updateMatrix();
  haloMesh.setMatrixAt(haloCount, dummy.matrix);
  haloMesh.setColorAt(haloCount++, haloColor.copy(neonColor).multiplyScalar(power));
}

// ---------------------------------------------------------------- state

const fg = [200, 200, 200];
const bg = [100, 100, 100];
let fgCss = '';
let driftAcc = 0;

const G = {
  state: 'title', // title | play | over
  score: 0,
  best: +localStorage.getItem('color3.best') || 0,
  eats: 0,
  combo: 0,
  lastEat: -9,
  time: 0,
  countdown: FIRST_SPAWN,
  interval: INTERVAL0,
  nextPos: null,
  things: [],
  pickup: null,
  slow: 0,
  magnet: 0,
  overT: 0,
};
const P = { x: 0, y: 0, vx: 0, vy: 0, size: SIZE0, pulse: 0, sqx: 0, sqy: 0 };
const fx = { shake: 0, flash: 0, boom: 0, hitstop: 0, flashX: 0, flashY: 0 };
const inp = { tx: 0, ty: 0, gx: 0, gy: 0, gyro: false, px: 0, py: 0, keys: new Set() };
const titleCells = [];
let hudKey = '';
let last = performance.now();

window.__color3 = { G, P, inp };

// ---------------------------------------------------------------- layout

function layout() {
  const w = innerWidth;
  const h = innerHeight;
  if (w < h) { W = 10; H = (10 * h) / w; } else { H = 10; W = (10 * w) / h; }
  const ratio = Math.min(devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);

  floor.scale.set(W, H, 1);
  floor.position.z = -D;
  hud.scale.set(W, H, 1);
  // left, right, top, bottom
  walls[0].position.set(-W / 2, 0, -D / 2); walls[0].rotation.set(0, Math.PI / 2, 0); walls[0].scale.set(D, H, 1);
  walls[1].position.set(W / 2, 0, -D / 2); walls[1].rotation.set(0, -Math.PI / 2, 0); walls[1].scale.set(D, H, 1);
  walls[2].position.set(0, H / 2, -D / 2); walls[2].rotation.set(Math.PI / 2, 0, 0); walls[2].scale.set(W, D, 1);
  walls[3].position.set(0, -H / 2, -D / 2); walls[3].rotation.set(-Math.PI / 2, 0, 0); walls[3].scale.set(W, D, 1);

  const reach = Math.max(W, H) / 2 + 1;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 40 });
  sun.shadow.camera.updateProjectionMatrix();

  hudCanvas.width = Math.round(W * PX);
  hudCanvas.height = Math.round(H * PX);
  hudTex.dispose();
  hudKey = '';

  buildTitle();
  P.x = clamp(P.x, -W / 2 + P.size / 2, W / 2 - P.size / 2);
  P.y = clamp(P.y, -H / 2 + P.size / 2, H / 2 - P.size / 2);
  $('rotate').classList.toggle('on', inp.gyro && w > h);
}

// ---------------------------------------------------------------- title

// Letter matrices from the original 2013 Java game, column by column.
const LETTERS = {
  C: [[0, 1, 1, 0], [1, 0, 0, 1], [1, 0, 0, 1]],
  O: [[0, 1, 1, 0], [1, 0, 0, 1], [0, 1, 1, 0]],
  L: [[1, 1, 1, 1], [0, 0, 0, 1]],
  R: [[1, 1, 1, 1], [1, 0, 1, 0], [0, 1, 0, 1]],
};
const THREE_DIGIT = [[1, 0, 1, 0, 1], [1, 0, 1, 0, 1], [1, 1, 1, 1, 1]];

const titleY = () => H * 0.12;
const titleCell = () => (Math.min(W, H) * 0.78) / 18;

function buildTitle() {
  titleCells.length = 0;
  const cell = titleCell();
  const x0 = -9 * cell;
  const top = titleY() + 2 * cell;
  let col = 0;
  for (const ch of 'COLOR') {
    LETTERS[ch].forEach((column, i) => column.forEach((on, j) => {
      if (on) titleCells.push({ x: x0 + (col + i + 0.5) * cell, y: top - (j + 0.5) * cell, s: cell * 0.9 });
    }));
    col += LETTERS[ch].length + 1;
  }
  const small = cell / 3;
  const x2 = x0 + (col - 1) * cell + small * 0.8;
  THREE_DIGIT.forEach((column, i) => column.forEach((on, j) => {
    if (on) titleCells.push({ x: x2 + (i + 0.5) * small, y: top + cell * 0.9 - (j + 0.5) * small, s: small * 0.9 });
  }));
  titleCells.forEach((c, i) => {
    dummy.position.set(c.x, c.y, -D + c.s / 2);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(c.s);
    dummy.updateMatrix();
    titleMesh.setMatrixAt(i, dummy.matrix);
  });
  titleMesh.count = titleCells.length;
  titleMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- colors

// "The essence of the game is here" (2013): both colors random-walk forever.
function driftStep(c) {
  const r = (Math.random() * 7) | 0;
  if (r >= 1 && r <= 3) { if (c[r - 1] < 255) c[r - 1]++; } else if (r >= 4) { if (c[r - 4] > 0) c[r - 4]--; }
}

function kick(c) {
  const i = (Math.random() * 3) | 0;
  c[i] = Math.round(clamp(c[i] + (Math.random() < 0.5 ? -1 : 1) * rand(10, 28), 0, 255));
}

function updateColors(dt) {
  if (G.state !== 'title') {
    driftAcc += dt;
    while (driftAcc >= 0.01) { driftAcc -= 0.01; driftStep(fg); driftStep(bg); }
  }
  // Neon keeps the hue of its color at full brightness; the box stays dim so the glow reads.
  const top = Math.max(fg[0], fg[1], fg[2], 1);
  const neon = fg.map((v) => v / top);
  neonColor.setRGB(neon[0], neon[1], neon[2], THREE.SRGBColorSpace);
  matNeonFlat.color.copy(neonColor);
  matNeonSide.color.copy(neonColor).multiplyScalar(0.45);
  pickupMesh.material.color.copy(neonColor);
  matBox.color.setRGB((bg[0] / 255) * 0.6, (bg[1] / 255) * 0.6, (bg[2] / 255) * 0.6, THREE.SRGBColorSpace);
  for (const light of glow) light.color.copy(neonColor).lerp(WHITE, 0.35);
  const css = `rgb(${neon.map((v) => Math.round(v * 255))})`;
  if (css !== fgCss) {
    fgCss = css;
    document.documentElement.style.setProperty('--fg', css);
    document.documentElement.style.setProperty('--bg', `rgb(${bg.map((v) => Math.round(v * 0.45))})`);
  }
}
const WHITE = new THREE.Color(1, 1, 1);

// ---------------------------------------------------------------- HUD

function drawIcon(type) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.strokeStyle = x.fillStyle = '#fff';
  x.lineWidth = 7;
  x.lineJoin = x.lineCap = 'round';
  x.translate(64, 64);
  // Diamond frame so a power-up never reads as a thing.
  x.beginPath(); x.moveTo(0, -58); x.lineTo(58, 0); x.lineTo(0, 58); x.lineTo(-58, 0); x.closePath(); x.stroke();
  if (type === 'bomb') {
    x.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 ? 11 : 30;
      x.lineTo(Math.cos((i * Math.PI) / 8) * r, Math.sin((i * Math.PI) / 8) * r);
    }
    x.closePath(); x.fill();
  } else if (type === 'slow') {
    x.beginPath(); x.arc(0, 0, 24, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(0, -15); x.lineTo(0, 0); x.lineTo(11, 7); x.stroke();
  } else if (type === 'magnet') {
    x.lineWidth = 15; x.lineCap = 'butt';
    x.beginPath(); x.moveTo(-17, -24); x.lineTo(-17, 4); x.arc(0, 4, 17, Math.PI, 0, true); x.lineTo(17, -24); x.stroke();
  } else {
    x.fillRect(-11, -11, 22, 22);
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      x.beginPath(); x.moveTo(sx * 27, sy * 15); x.lineTo(sx * 27, sy * 27); x.lineTo(sx * 15, sy * 27); x.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawHud() {
  const effect = G.slow > 0 ? `SLOW ${G.slow.toFixed(1)}` : G.magnet > 0 ? `MAGNET ${G.magnet.toFixed(1)}` : '';
  const key = [G.state, G.score, G.things.length, G.countdown.toFixed(1), effect, G.time < 18, G.overT > 0.7, fgCss].join('|');
  if (key === hudKey) return;
  hudKey = key;

  const c = hudCtx;
  const cw = hudCanvas.width;
  const ch = hudCanvas.height;
  const u = PX;
  const font = (size, weight = 'bold') => { c.font = `${weight} ${Math.round(size * u)}px Arial, Helvetica, sans-serif`; };
  const yOf = (worldY) => ch / 2 - worldY * u;
  c.clearRect(0, 0, cw, ch);
  c.fillStyle = c.strokeStyle = fgCss;
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  if (G.state === 'title') {
    const y = titleY() - 2 * titleCell() - 1.1;
    font(0.56); c.fillText('TAP TO BEGIN', cw / 2, yOf(y));
    font(0.27); c.fillText('TILT TO SLIDE  ·  5 THINGS AND YOU LOSE', cw / 2, yOf(y - 0.9));
    if (G.best > 0) { font(0.36); c.fillText(`BEST ${G.best}`, cw / 2, yOf(y - 1.8)); }
    font(0.24); c.textAlign = 'right'; c.fillText('V 3.0', cw - 0.5 * u, ch - 0.5 * u);
  } else if (G.state === 'play') {
    c.globalAlpha = 0.17;
    font(3.6); c.fillText(G.countdown.toFixed(1), cw / 2, ch / 2);
    c.globalAlpha = 1;
    if (effect) { font(0.6); c.fillText(effect, cw / 2, ch / 2 + 2.5 * u); }
    else if (G.time < 18) { font(0.42, 'normal'); c.fillText('WAIT THE COLORS', cw / 2, ch / 2 + 2.5 * u); }
    c.textAlign = 'left';
    font(0.58); c.fillText(`SCORE ${G.score}`, 0.5 * u, 0.95 * u);
    const s = 0.36 * u;
    c.lineWidth = Math.max(2, 0.05 * u);
    for (let i = 0; i < MAX_THINGS; i++) {
      const x = cw - 0.5 * u - (MAX_THINGS - i) * (s + 0.16 * u);
      if (i < G.things.length) c.fillRect(x, 0.95 * u - s / 2, s, s);
      else c.strokeRect(x, 0.95 * u - s / 2, s, s);
    }
  } else {
    font(1.2); c.fillText('YOU LOST!', cw / 2, ch / 2 - 2.6 * u);
    font(0.6, 'normal'); c.fillText('Score', cw / 2, ch / 2 - 0.9 * u);
    font(1.9); c.fillText(String(G.score), cw / 2, ch / 2 + 0.5 * u);
    font(0.42); c.fillText(G.score >= G.best && G.score > 0 ? 'NEW BEST!' : `BEST ${G.best}`, cw / 2, ch / 2 + 2 * u);
    if (G.overT > 0.7) { font(0.42, 'normal'); c.fillText('TAP TO TRY AGAIN', cw / 2, ch / 2 + 3.4 * u); }
  }
  hudTex.needsUpdate = true;
}

function pop(text, x, y, big) {
  vec.set(x, y, -D + 1).project(cam);
  const el = document.createElement('div');
  el.className = big ? 'pop big' : 'pop';
  el.textContent = text;
  el.style.left = `${(vec.x * 0.5 + 0.5) * innerWidth}px`;
  el.style.top = `${(-vec.y * 0.5 + 0.5) * innerHeight}px`;
  el.addEventListener('animationend', () => el.remove());
  $('pops').append(el);
}

// ---------------------------------------------------------------- particles

function spark(x, y, z, vx, vy, vz, size, life) {
  if (pCount >= PARTICLES) return;
  pData.set([x, y, z, vx, vy, vz, size, life], pCount++ * 8);
}

function burst(x, y, n, power, ivx = 0, ivy = 0, size = 0.16) {
  for (let i = 0; i < n; i++) {
    const a = rand(Math.PI * 2);
    const s = power * rand(0.3, 1);
    spark(x, y, -D + 0.3, Math.cos(a) * s + ivx, Math.sin(a) * s + ivy, rand(4, 13), size * rand(0.6, 1.4), rand(0.5, 1.2));
  }
}

function updateParticles(dt) {
  const d = pData;
  for (let k = 0; k < pCount;) {
    const i = k * 8;
    d[i + 7] -= dt;
    if (d[i + 7] <= 0) { pCount--; d.copyWithin(i, pCount * 8, pCount * 8 + 8); continue; }
    d[i + 3] += inp.tx * 14 * dt;
    d[i + 4] += inp.ty * 14 * dt;
    d[i + 5] -= 30 * dt;
    d[i] += d[i + 3] * dt; d[i + 1] += d[i + 4] * dt; d[i + 2] += d[i + 5] * dt;
    const half = d[i + 6] / 2;
    if (d[i + 2] < -D + half) { d[i + 2] = -D + half; d[i + 5] *= -0.5; d[i + 3] *= 0.8; d[i + 4] *= 0.8; }
    if (d[i + 2] < 0) {
      if (Math.abs(d[i]) > W / 2 - half) { d[i] = Math.sign(d[i]) * (W / 2 - half); d[i + 3] *= -0.6; }
      if (Math.abs(d[i + 1]) > H / 2 - half) { d[i + 1] = Math.sign(d[i + 1]) * (H / 2 - half); d[i + 4] *= -0.6; }
    }
    dummy.position.set(d[i], d[i + 1], d[i + 2]);
    dummy.rotation.set(d[i + 7] * 7, d[i + 7] * 5, 0);
    dummy.scale.setScalar(d[i + 6] * Math.min(1, d[i + 7] / 0.3));
    dummy.updateMatrix();
    particleMesh.setMatrixAt(k, dummy.matrix);
    halo(d[i], d[i + 1], d[i + 2], dummy.scale.x * 5, 0.5);
    k++;
  }
  particleMesh.count = pCount;
  particleMesh.instanceMatrix.needsUpdate = true;
}

function updateTrail(dt) {
  trailTimer -= dt;
  if (G.state === 'play' && trailTimer <= 0 && Math.hypot(P.vx, P.vy) > 3) {
    trailTimer = 0.018;
    Object.assign(trail[trailHead], { x: P.x, y: P.y, size: P.size, age: 0 });
    trailHead = (trailHead + 1) % TRAIL;
  }
  trail.forEach((t, i) => {
    t.age += dt;
    dummy.position.set(t.x, t.y, -D + 0.015);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(t.size, t.size, 1);
    dummy.updateMatrix();
    trailMesh.setMatrixAt(i, dummy.matrix);
    trailMesh.setColorAt(i, haloColor.copy(neonColor).multiplyScalar(0.045 * Math.max(0, 1 - t.age / 0.45)));
  });
  trailMesh.instanceMatrix.needsUpdate = true;
  trailMesh.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------- game

function farPoint(minDist, margin) {
  let x = 0;
  let y = 0;
  for (let i = 0; i < 30; i++) {
    x = rand(-W / 2 + margin, W / 2 - margin);
    y = rand(-H / 2 + margin, H / 2 - margin);
    if (Math.hypot(x - P.x, y - P.y) >= minDist) break;
  }
  return { x, y };
}

function startGame() {
  if (G.state === 'title') {
    for (const c of titleCells) spark(c.x, c.y, -D + c.s / 2, rand(-7, 7), rand(-7, 7), rand(6, 16), c.s, rand(0.8, 1.5));
    titleMesh.visible = false;
  }
  for (const t of G.things) scene.remove(t.mesh);
  fg.fill(200); bg.fill(100);
  Object.assign(G, {
    state: 'play', score: 0, eats: 0, combo: 0, lastEat: -9, time: 0, countdown: FIRST_SPAWN,
    interval: INTERVAL0, nextPos: null, things: [], pickup: null, slow: 0, magnet: 0, overT: 0,
  });
  Object.assign(P, { x: 0, y: 0, vx: 0, vy: 0, size: SIZE0, pulse: 0.6, sqx: 0, sqy: 0 });
  playerMesh.visible = true;
  pickupMesh.visible = false;
  fx.boom = 0.5;
  sound.begin();
  sound.slow = false;
  sound.musicOn();
}

function spawnThing(pos) {
  const mesh = new THREE.Mesh(boxGeo, matNeon);
  mesh.castShadow = true;
  scene.add(mesh);
  G.things.push({ x: pos.x, y: pos.y, dx: 0, dy: 0, t: 0, age: 0, mesh });
  burst(pos.x, pos.y, 6, 3, 0, 0, 0.1);
  sound.spawn();
}

function killThing(thing, power) {
  scene.remove(thing.mesh);
  G.things.splice(G.things.indexOf(thing), 1);
  burst(thing.x, thing.y, power, 9, P.vx * 0.4, P.vy * 0.4);
}

function eat(thing) {
  G.combo = G.time - G.lastEat < COMBO_WINDOW ? G.combo + 1 : 1;
  G.lastEat = G.time;
  const gain = Math.min(G.combo, COMBO_MAX);
  G.score += gain;
  G.eats++;
  P.size = Math.max(SIZE_MIN, P.size - SHRINK);
  P.pulse = 1;
  killThing(thing, 14 + gain * 5);
  kick(fg); kick(bg);
  sound.eat(G.combo);
  fx.hitstop = 0.04 + 0.012 * gain;
  fx.shake += 0.1 + 0.05 * gain;
  fx.flash = 1; fx.flashX = thing.x; fx.flashY = thing.y;
  navigator.vibrate?.(12);
  pop(gain > 1 ? `+${gain}` : '+1', thing.x, thing.y, gain >= 3);
  if (G.eats % POWER_EVERY === 0 && !G.pickup) spawnPickup();
}

function spawnPickup() {
  let type;
  do {
    const r = Math.random();
    const bombChance = G.things.length >= 3 ? 0.55 : 0.3;
    type = r < bombChance ? 'bomb' : POWERS[1 + (((r - bombChance) / (1 - bombChance)) * 3 | 0)];
  } while (type === 'big' && P.size > SIZE0 * 0.8);
  G.pickup = { type, ...farPoint(3, 1), life: POWER_LIFE };
  pickupMesh.material.map = icons[type];
  pickupMesh.visible = true;
  sound.appear();
}

function takePickup() {
  const { type, x, y } = G.pickup;
  G.pickup = null;
  pickupMesh.visible = false;
  burst(x, y, 20, 8);
  fx.flash = 1; fx.flashX = x; fx.flashY = y;
  sound.power();
  navigator.vibrate?.(25);
  pop(type.toUpperCase() + '!', x, y, true);
  if (type === 'bomb') {
    const n = G.things.length;
    for (const t of [...G.things]) killThing(t, 26);
    G.score += n;
    fx.boom = 1; fx.shake += 0.6; fx.hitstop = 0.09;
    sound.bomb();
    navigator.vibrate?.([30, 30, 60]);
  } else if (type === 'slow') {
    G.slow = POWER_TIME;
  } else if (type === 'magnet') {
    G.magnet = POWER_TIME;
  } else {
    P.size = SIZE0 * 1.2;
    P.pulse = 1.5;
  }
}

function lose() {
  G.state = 'over';
  G.overT = 0;
  G.nextPos = null;
  G.pickup = null;
  G.slow = G.magnet = 0;
  pickupMesh.visible = false;
  ring.visible = false;
  playerMesh.visible = false;
  burst(P.x, P.y, 70, 12, P.vx * 0.3, P.vy * 0.3, 0.22);
  fx.boom = 1; fx.shake += 1; fx.hitstop = 0.12;
  fx.flash = 1; fx.flashX = P.x; fx.flashY = P.y;
  if (G.score > G.best) { G.best = G.score; localStorage.setItem('color3.best', G.best); }
  sound.slow = false;
  sound.musicOff();
  sound.lose();
  navigator.vibrate?.([60, 40, 120]);
}

function hitWall(speed, nx, ny) {
  const s = Math.abs(speed);
  if (s < 2) return;
  sound.thump(s / 12);
  fx.shake += s * 0.012;
  if (nx) P.sqx = Math.min(0.35, s * 0.03); else P.sqy = Math.min(0.35, s * 0.03);
  burst(P.x + (nx * P.size) / 2, P.y + (ny * P.size) / 2, Math.min(10, s | 0), s * 0.35, -nx * s * 0.3, -ny * s * 0.3, 0.1);
  if (s > 7) navigator.vibrate?.(8);
}

function updateThings(dt, speedMul) {
  for (const t of G.things) {
    t.age += dt;
    t.t -= dt;
    const dist = Math.hypot(t.x - P.x, t.y - P.y);
    const danger = G.state === 'play' && dist < DANGER;
    if (G.magnet > 0) {
      t.dx = (P.x - t.x) / (dist || 1);
      t.dy = (P.y - t.y) / (dist || 1);
    } else if (t.t <= 0) {
      // Random 8-way walk like the original, but now they run away when you get close.
      let a = ((Math.random() * 8) | 0) * (Math.PI / 4);
      if (danger && Math.random() < 0.65) a = Math.atan2(t.y - P.y, t.x - P.x) + rand(-0.6, 0.6);
      t.dx = Math.cos(a); t.dy = Math.sin(a);
      t.t = rand(0.05, 0.3);
    }
    const speed = THING_SPEED * speedMul * (G.magnet > 0 ? 2 : danger ? 1.5 : 1) * (G.slow > 0 ? 0.35 : 1);
    t.x += (t.dx * speed + inp.tx * 1.2) * dt;
    t.y += (t.dy * speed + inp.ty * 1.2) * dt;
    const hx = W / 2 - THING / 2;
    const hy = H / 2 - THING / 2;
    if (Math.abs(t.x) > hx) { t.x = Math.sign(t.x) * hx; t.dx *= -1; }
    if (Math.abs(t.y) > hy) { t.y = Math.sign(t.y) * hy; t.dy *= -1; }
  }
}

function updatePlay(dt) {
  G.time += dt;
  const speedMul = 1 + Math.min(G.score, 80) / 160;
  G.slow = Math.max(0, G.slow - dt);
  G.magnet = Math.max(0, G.magnet - dt);
  sound.slow = G.slow > 0;

  P.vx += (inp.tx * GRAV * (0.75 + speedMul / 4) - DRAG * P.vx) * dt;
  P.vy += (inp.ty * GRAV * (0.75 + speedMul / 4) - DRAG * P.vy) * dt;
  P.x += P.vx * dt;
  P.y += P.vy * dt;
  const hx = W / 2 - P.size / 2;
  const hy = H / 2 - P.size / 2;
  if (Math.abs(P.x) > hx) { const n = Math.sign(P.x); P.x = n * hx; hitWall(P.vx, n, 0); P.vx *= -BOUNCE; }
  if (Math.abs(P.y) > hy) { const n = Math.sign(P.y); P.y = n * hy; hitWall(P.vy, 0, n); P.vy *= -BOUNCE; }

  updateThings(dt, speedMul);
  const reach = (P.size + THING) / 2;
  for (const t of [...G.things]) {
    if (Math.abs(t.x - P.x) < reach && Math.abs(t.y - P.y) < reach) eat(t);
  }

  if (G.pickup) {
    G.pickup.life -= dt;
    const r = P.size / 2 + 0.45;
    if (Math.abs(G.pickup.x - P.x) < r && Math.abs(G.pickup.y - P.y) < r) takePickup();
    else if (G.pickup.life <= 0) { G.pickup = null; pickupMesh.visible = false; }
  }

  G.countdown -= dt * (G.slow > 0 ? 0.4 : 1);
  if (!G.nextPos && G.countdown <= TELEGRAPH) G.nextPos = farPoint(3, 0.6);
  if (G.countdown <= 0) {
    spawnThing(G.nextPos || farPoint(3, 0.6));
    G.nextPos = null;
    G.interval = Math.max(INTERVAL_MIN, G.interval - INTERVAL_STEP);
    G.countdown = G.interval;
    if (G.things.length >= MAX_THINGS) lose();
  }
  sound.layer = Math.min(4, G.things.length);
  sound.intensity = clamp((INTERVAL0 - G.interval) / (INTERVAL0 - INTERVAL_MIN), 0, 1) * 0.6 + (G.things.length / 4) * 0.4;
}

// ---------------------------------------------------------------- input

addEventListener('deviceorientation', (e) => {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180;
  const g = (e.gamma * Math.PI) / 180;
  // Gravity projected on the screen plane: flat phone = (0, 0).
  inp.gx = (Math.cos(b) * Math.sin(g)) / MAX_TILT;
  inp.gy = -Math.sin(b) / MAX_TILT;
  if (!inp.gyro) { inp.gyro = true; layout(); }
});

addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch' && !e.isPrimary) return;
  inp.px = ((e.clientX / innerWidth) * 2 - 1) * 1.3;
  inp.py = -((e.clientY / innerHeight) * 2 - 1) * 1.3;
});
addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') inp.px = inp.py = 0; });
addEventListener('pointercancel', () => { inp.px = inp.py = 0; });
addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
addEventListener('contextmenu', (e) => e.preventDefault());

const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] };
addEventListener('keydown', (e) => {
  if (e.key in KEYS) inp.keys.add(e.key);
  if (e.key === 'Enter' || e.key === 'F2') tap();
});
addEventListener('keyup', (e) => inp.keys.delete(e.key));

function updateInput(dt) {
  let x = inp.px;
  let y = inp.py;
  if (inp.keys.size) {
    x = y = 0;
    for (const k of inp.keys) { x += KEYS[k][0]; y += KEYS[k][1]; }
  } else if (inp.gyro) {
    x = inp.gx; y = inp.gy;
  }
  const len = Math.hypot(x, y);
  const out = len < DEAD ? 0 : Math.min(1, (len - DEAD) / (1 - DEAD)) / len;
  const k = 1 - Math.exp(-dt * 18);
  inp.tx += (x * out - inp.tx) * k;
  inp.ty += (y * out - inp.ty) * k;
}

function tap() {
  if (G.state === 'play' || (G.state === 'over' && G.overT < 0.7)) return;
  sound.start();
  // iOS only hands out the gyroscope after a tap.
  try { window.DeviceOrientationEvent?.requestPermission?.().catch(() => {}); } catch { /* not iOS */ }
  navigator.wakeLock?.request('screen').catch(() => {});
  startGame();
}
canvas.addEventListener('click', tap);

$('mute').addEventListener('click', () => {
  muted = !muted;
  localStorage.setItem('color3.muted', muted ? '1' : '0');
  sound.setMuted(muted);
  $('mute').classList.toggle('off', muted);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { sound.suspend(); return; }
  sound.resume();
  last = performance.now();
  if (G.state === 'play') navigator.wakeLock?.request('screen').catch(() => {});
});
addEventListener('resize', layout);

// ---------------------------------------------------------------- frame

function render(dt, now) {
  const t = now / 1000;
  fx.shake *= Math.exp(-dt * 9);
  fx.flash *= Math.exp(-dt * 7);
  fx.boom *= Math.exp(-dt * 4);
  P.pulse *= Math.exp(-dt * 9);
  P.sqx *= Math.exp(-dt * 12);
  P.sqy *= Math.exp(-dt * 12);

  // Off-axis projection: the screen is the opening of the box, tilting moves the eye.
  const ex = -inp.tx * W * 0.42 + rand(-1, 1) * fx.shake;
  const ey = -inp.ty * W * 0.5 + rand(-1, 1) * fx.shake;
  const near = 0.5;
  const k = near / EZ;
  cam.position.set(ex, ey, EZ);
  cam.updateMatrixWorld();
  cam.projectionMatrix.makePerspective((-W / 2 - ex) * k, (W / 2 - ex) * k, (H / 2 - ey) * k, (-H / 2 - ey) * k, near, 60);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

  // The light stays put in the room, so inside the box it leans against the tilt.
  sun.position.set(-inp.tx * 6 + 1.5, -inp.ty * 6 + 2.5, 12);
  const alarm = G.state === 'play' && G.things.length >= MAX_THINGS - 1;
  ambient.intensity = 1.5 + (alarm ? 0.9 * (0.5 + 0.5 * Math.sin(t * 12)) : 0) + fx.boom * 4;

  const s = P.size * (1 + P.pulse * 0.25);
  const h = P.size * 0.55;
  playerMesh.position.set(P.x, P.y, -D + h / 2);
  playerMesh.scale.set(s * (1 - P.sqx + P.sqy * 0.5), s * (1 - P.sqy + P.sqx * 0.5), h);
  playerMesh.rotation.set(-P.vy * 0.012, P.vx * 0.012, 0);

  if (G.state === 'title') {
    glow[0].position.set(0, titleY(), -D + 2);
    glow[0].intensity = 30 + 6 * Math.sin(t * 2);
  } else {
    glow[0].position.set(P.x, P.y, -D + h + 0.7);
    glow[0].intensity = G.state === 'play' ? 22 + P.pulse * 30 : 0;
    if (G.state === 'play') halo(P.x, P.y, -D + h + 0.02, s * 3.2, 0.7 + P.pulse * 0.8);
  }
  for (let i = 0; i < MAX_THINGS; i++) {
    const thing = G.things[i];
    const light = glow[i + 1];
    light.intensity = thing ? 4 : 0;
    if (!thing) continue;
    const grow = Math.min(1, thing.age / 0.18);
    const size = THING * (grow + Math.sin(grow * Math.PI) * 0.6);
    const hop = Math.abs(Math.sin(thing.age * (G.state === 'over' ? 14 : 10))) * (G.state === 'over' ? 0.5 : 0.22);
    thing.mesh.position.set(thing.x, thing.y, -D + THING / 2 + hop);
    thing.mesh.rotation.z = Math.sin(thing.age * 7) * 0.25;
    thing.mesh.scale.setScalar(size);
    light.position.set(thing.x, thing.y, -D + 0.8);
    halo(thing.x, thing.y, thing.mesh.position.z + THING / 2 + 0.02, THING * 6, 0.9);
  }
  glow[6].position.set(fx.flashX, fx.flashY, -D + 1.2);
  glow[6].intensity = fx.flash * 90;
  if (fx.flash > 0.02) halo(fx.flashX, fx.flashY, -D + 0.5, 5 + fx.flash * 6, fx.flash * 1.5);

  ring.visible = G.state === 'play' && !!G.nextPos;
  if (ring.visible) {
    ring.position.set(G.nextPos.x, G.nextPos.y, -D + 0.02);
    ring.scale.setScalar(0.7 + (Math.max(0, G.countdown) / TELEGRAPH) * 1.5);
    ring.rotation.z = t * 3;
  }
  if (G.pickup) {
    const blink = G.pickup.life < 2 && Math.sin(t * 22) < 0;
    pickupMesh.visible = !blink;
    pickupMesh.position.set(G.pickup.x, G.pickup.y, -D + 0.6 + Math.sin(t * 4) * 0.12);
    pickupMesh.scale.setScalar(1.15 + Math.sin(t * 6) * 0.08);
    if (!blink) halo(G.pickup.x, G.pickup.y, pickupMesh.position.z - 0.05, 4, 0.7);
  }

  haloMesh.count = haloCount;
  haloMesh.instanceMatrix.needsUpdate = true;
  if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true;
  drawHud();
  renderer.render(scene, cam);
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.034);
  last = now;
  if ($('rotate').classList.contains('on')) return;
  haloCount = 0;
  updateInput(dt);
  updateColors(dt);
  let sim = dt;
  if (fx.hitstop > 0) { fx.hitstop -= dt; sim = 0; }
  if (G.state === 'play') updatePlay(sim);
  else if (G.state === 'over') { G.overT += dt; updateThings(sim, 1); }
  updateParticles(sim);
  updateTrail(sim);
  render(dt, now);
}

layout();
updateColors(0);
requestAnimationFrame(frame);
