// 3D rover exploration world built with Three.js (vendored locally in js/vendor/).
// Everything here is an ILLUSTRATED GAME WORLD: the places are fictional game
// locations inspired by real Martian landforms, shaped with simple math.
import * as THREE from "./vendor/three.module.min.js";

const WORLD = 340;          // terrain size (world units)
const SEG = 170;            // terrain resolution
const MAP_SCALE = 2.2;      // map percent -> world units
const ROVER_SCALE = 1.7;

let renderer, scene, camera, container, labelsEl, hudEl;
let rover, roverParts, blobShadow, dust, sparkle;
let beacons = {};           // id -> { group, ring, beam, hit, pos, label }
let dests = [];
let onSelect = () => {};
let running = false, driving = false, lastT = 0, clock = 0;
let selectedId = null, visitedIds = [];
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Camera orbit state (spherical around a target)
const cam = { target: new THREE.Vector3(0, 0, 0), theta: 0.6, phi: 0.95, radius: 175 };
const camGoal = { target: new THREE.Vector3(0, 0, 0), theta: 0.6, phi: 0.95, radius: 175 };
const chase = { on: false, pos: new THREE.Vector3(), look: new THREE.Vector3() };

/* ------------------------------------------------------------------ */
/* Deterministic randomness + smooth noise                             */
/* ------------------------------------------------------------------ */
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
function noise(x, z) {
  return Math.sin(x * 0.045) * Math.cos(z * 0.05) * 2.2 + Math.sin(x * 0.11 + z * 0.07) * 0.9
    + Math.cos(x * 0.21 - z * 0.17) * 0.45 + Math.sin(x * 0.53 + z * 0.41) * 0.18;
}

/* ------------------------------------------------------------------ */
/* Landforms (positions derived from the game's destination list)      */
/* ------------------------------------------------------------------ */
const toWorld = (d) => new THREE.Vector3((d.x - 50) * MAP_SCALE, 0, (d.y - 50) * MAP_SCALE);
let F = {};   // landform centres, filled in buildLandforms()

function buildLandforms() {
  const byId = Object.fromEntries(dests.map((d) => [d.id, toWorld(d)]));
  const away = (p, dist) => p.clone().add(p.clone().setY(0).normalize().multiplyScalar(dist));
  F = {
    volcano: byId.volcano ? away(byId.volcano, 34) : new THREE.Vector3(90, 0, -90),
    mountain: byId.mountain ? away(byId.mountain, 20) : new THREE.Vector3(95, 0, 30),
    canyonZ: byId.canyon ? byId.canyon.z + 13 : 70,
    delta: byId.delta || new THREE.Vector3(-60, 0, 18),
    dunes: byId.dunes || new THREE.Vector3(-33, 0, -44),
    iceZ: byId.ice ? byId.ice.z - 8 : -96,
  };
}

/** Terrain height at (x, z). Kept flat around the base so the rover parks nicely. */
function height(x, z) {
  let h = noise(x, z);
  // volcano: a wide cone with a caldera on top (like a shield volcano, much smaller!)
  const dv = Math.hypot(x - F.volcano.x, z - F.volcano.z);
  h += 46 * Math.pow(Math.max(0, 1 - dv / 62), 1.6) - 9 * smooth(1 - dv / 8);
  // layered mountain with terraces (rock layers)
  const dm = Math.hypot(x - F.mountain.x, z - F.mountain.z);
  const mh = 26 * smooth(1 - dm / 34);
  h += mh - (mh % 3.2) * 0.55;
  // canyon: a long winding trench
  const cz = F.canyonZ + Math.sin(x / 16) * 5;
  const along = smooth((x + 70) / 25) * smooth((110 - x) / 25);
  h -= 17 * smooth(1 - Math.abs(z - cz) / 11) * along;
  // crater with a raised rim and a delta fan inside
  const dd = Math.hypot(x - F.delta.x, z - F.delta.z);
  h += 6 * Math.exp(-Math.pow((dd - 27) / 4.5, 2)) - 3.5 * smooth(1 - dd / 24);
  // dunes: wavy ridges
  const du = Math.hypot(x - F.dunes.x, z - F.dunes.z);
  h += smooth(1 - du / 26) * 1.8 * Math.abs(Math.sin(x * 0.42 + z * 0.16));
  // polar plateau
  h += 4 * smooth((F.iceZ + 4 - z) / 10);
  // flatten the landing zone around the base
  const db = Math.hypot(x, z);
  h *= smooth((db - 14) / 16);
  return h;
}

function groundColor(x, z, h) {
  const c = new THREE.Color();
  const n = (noise(x * 2.3, z * 2.1) + 3.5) / 7;
  c.setHSL(0.045 + n * 0.02, 0.62, 0.36 + n * 0.1 + h * 0.003);
  const cz = F.canyonZ + Math.sin(x / 16) * 5;
  if (h < -6 && Math.abs(z - cz) < 12) c.lerp(new THREE.Color("#5b2412"), 0.55);           // canyon floor
  const dd = Math.hypot(x - F.delta.x, z - F.delta.z);
  if (dd < 22) c.lerp(new THREE.Color("#8a7563"), 0.45 * smooth(1 - dd / 22));              // greyish delta sediments
  const ice = smooth((F.iceZ + 2 - z) / 9);
  if (ice > 0) c.lerp(new THREE.Color("#f4f1ee"), ice * 0.92);                               // polar ice
  if (Math.hypot(x - F.volcano.x, z - F.volcano.z) < 60) c.offsetHSL(0, -0.08, -0.04);       // dark basalt
  return c;
}

/* ------------------------------------------------------------------ */
/* Scene building                                                      */
/* ------------------------------------------------------------------ */
function std(color, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, flatShading: true, ...extra }); }

function buildTerrain() {
  const geo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = height(x, z);
    pos.setY(i, h);
    const c = groundColor(x, z, h);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  scene.add(mesh);

  // scattered rocks
  const rnd = mulberry32(7);
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), std("#7a3218"), 260);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let n = 0;
  while (n < 260) {
    const x = (rnd() - 0.5) * WORLD * 0.9, z = (rnd() - 0.5) * WORLD * 0.9;
    if (Math.hypot(x, z) < 20) continue;
    const k = 0.3 + rnd() * rnd() * 2.2;
    p.set(x, height(x, z) + k * 0.3, z);
    q.setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
    s.set(k, k * (0.5 + rnd() * 0.5), k);
    rocks.setMatrixAt(n++, m.compose(p, q, s));
  }
  scene.add(rocks);
}

function buildSky() {
  const sky = new THREE.Color("#d8a27a");
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 140, 420);
  scene.add(new THREE.HemisphereLight("#ffe0c4", "#5c2410", 1.1));
  const sun = new THREE.DirectionalLight("#fff1dc", 1.9);
  sun.position.set(-120, 160, 60);
  scene.add(sun);
  const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 16), new THREE.MeshBasicMaterial({ color: "#fff7e6", fog: false }));
  sunDisc.position.set(-260, 210, 140);
  scene.add(sunDisc);
  // two little moons (Phobos and Deimos are real!)
  [[180, 150, -260, 3.5], [-60, 190, -300, 2]].forEach(([x, y, z, r]) => {
    const moon = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), new THREE.MeshBasicMaterial({ color: "#b8a495", fog: false }));
    moon.position.set(x, y, z);
    scene.add(moon);
  });
}

function buildBase() {
  const base = new THREE.Group();
  const white = std("#eef2f8", { flatShading: false, roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: "#9fdcff", emissive: "#2a7fb8", emissiveIntensity: 0.6, roughness: 0.2, transparent: true, opacity: 0.85 });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(15, 15.5, 0.4, 40), std("#8d8f99"));
  pad.position.y = 0.2; base.add(pad);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), white);
  dome.position.y = 0.4; base.add(dome);
  const window1 = new THREE.Mesh(new THREE.TorusGeometry(6.55, 0.35, 8, 40), glass);
  window1.rotation.x = Math.PI / 2; window1.position.y = 2.6; base.add(window1);
  const tunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 9, 16), white);
  tunnel.rotation.z = Math.PI / 2; tunnel.position.set(9.5, 1.8, 0); base.add(tunnel);
  const lab = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 4.5, 20), white);
  lab.position.set(15, 2.6, 0); base.add(lab);
  const greenhouse = new THREE.Mesh(new THREE.SphereGeometry(3.4, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  greenhouse.position.set(-8, 0.4, 7); base.add(greenhouse);
  const plants = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.8, 16), std("#3ddc97"));
  plants.position.set(-8, 0.8, 7); base.add(plants);
  // solar panel field
  const panelMat = new THREE.MeshStandardMaterial({ color: "#1d4ed8", emissive: "#0a2a7a", emissiveIntensity: 0.4, metalness: 0.6, roughness: 0.25 });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
    const g = new THREE.Group();
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 2), std("#aab2c5")); leg.position.y = 1; g.add(leg);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(4, 0.15, 2.4), panelMat); panel.position.y = 2.1; panel.rotation.x = -0.45; g.add(panel);
    g.position.set(-14 + i * 4.6, 0, -9 - j * 3.6); base.add(g);
  }
  // antenna with a blinking light
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 10), std("#cfd8ea")); mast.position.set(4, 5, -6); base.add(mast);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3.2), std("#e6ebf5", { side: THREE.DoubleSide }));
  dish.position.set(4, 10, -6); dish.rotation.x = -2.2; base.add(dish);
  const blink = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), new THREE.MeshBasicMaterial({ color: "#ff4d3d" }));
  blink.position.set(4, 10.3, -6); blink.userData.blink = true; base.add(blink);
  base.userData.blink = blink;
  scene.add(base);
  return base;
}
let baseGroup;

function buildRover() {
  const g = new THREE.Group();
  const white = std("#f2f4f8", { flatShading: false, roughness: 0.55 });
  const dark = std("#30364a");
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.9, 2.2), white); body.position.y = 1.35; g.add(body);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.8), new THREE.MeshStandardMaterial({ color: "#2563eb", metalness: 0.5, roughness: 0.3 }));
  deck.position.set(-0.4, 1.86, 0); g.add(deck);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.42, 0.18, 2.22), std("#ff6b35")); stripe.position.y = 1.0; g.add(stripe);
  // mast + camera head
  const mastPivot = new THREE.Group(); mastPivot.position.set(1.2, 1.8, 0.5); g.add(mastPivot);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.8), white); mast.position.y = 0.9; mastPivot.add(mast);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.8), white); head.position.y = 1.9; mastPivot.add(head);
  const eyeMat = new THREE.MeshStandardMaterial({ color: "#38e1ff", emissive: "#38e1ff", emissiveIntensity: 1.2 });
  [-0.2, 0.2].forEach((zz) => { const e = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 10), eyeMat); e.rotation.z = Math.PI / 2; e.position.set(0.28, 1.9, zz); mastPivot.add(e); });
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1), white); ant.position.set(-1.3, 2.4, -0.7); g.add(ant);
  // robotic arm with a drill (extends when sampling)
  const arm = new THREE.Group(); arm.position.set(1.75, 1.2, -0.5); g.add(arm);
  const armSeg = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.16, 0.16), white); armSeg.position.x = 0.7; arm.add(armSeg);
  const drill = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 8), std("#ffc145")); drill.position.set(1.4, -0.3, 0); drill.rotation.z = Math.PI; arm.add(drill);
  arm.rotation.z = 1.2;
  // six wheels on rocker arms
  const wheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.42, 14);
  const hubMat = std("#9aa6c2");
  for (const x of [-1.35, 0, 1.35]) for (const z of [-1.3, 1.3]) {
    const w = new THREE.Group();
    const tyre = new THREE.Mesh(wheelGeo, dark); tyre.rotation.x = Math.PI / 2; w.add(tyre);
    const hub = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.44), hubMat); w.add(hub);
    w.position.set(x, 0.5, z); g.add(w); wheels.push(w);
  }
  [-1.3, 1.3].forEach((z) => { const bar = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 0.14), hubMat); bar.position.set(0, 0.95, z); g.add(bar); });
  g.scale.setScalar(ROVER_SCALE);
  scene.add(g);
  roverParts = { wheels, mastPivot, arm, drill };
  // soft blob shadow under the rover
  const shadowTex = new THREE.CanvasTexture((() => {
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d");
    const gr = x.createRadialGradient(32, 32, 4, 32, 32, 32); gr.addColorStop(0, "rgba(0,0,0,.55)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
  })());
  blobShadow = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  blobShadow.rotation.x = -Math.PI / 2;
  scene.add(blobShadow);
  return g;
}

function buildBeacons() {
  dests.forEach((d) => {
    const p = toWorld(d);
    p.y = height(p.x, p.z);
    const g = new THREE.Group(); g.position.copy(p);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.35, 8, 40), new THREE.MeshBasicMaterial({ color: "#38e1ff" }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.6; g.add(ring);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 34, 16, 1, true),
      new THREE.MeshBasicMaterial({ color: "#38e1ff", transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    beam.position.y = 17; g.add(beam);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 40, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 18; hit.userData.dest = d.id; g.add(hit);
    scene.add(g);
    const label = document.createElement("button");
    label.className = "map-label"; label.type = "button"; label.dataset.destLabel = d.id; label.textContent = d.name;
    label.setAttribute("aria-label", `${d.name}, inspired by ${d.inspired_by}`);
    label.addEventListener("click", (e) => { e.stopPropagation(); onSelect(d.id); });
    labelsEl.appendChild(label);
    beacons[d.id] = { group: g, ring, beam, hit, pos: p, label, top: p.clone().setY(p.y + 36) };
  });
}

function buildParticles() {
  const N = 90;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#e7b48b", size: 1.4, transparent: true, opacity: 0.75, depthWrite: false }));
  dust.userData = { life: new Float32Array(N), vel: new Float32Array(N * 3), next: 0, N };
  dust.frustumCulled = false;
  scene.add(dust);
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(40 * 3), 3));
  sparkle = new THREE.Points(sgeo, new THREE.PointsMaterial({ color: "#ffe28a", size: 1.1, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparkle.frustumCulled = false;
  scene.add(sparkle);
}

/* ------------------------------------------------------------------ */
/* Camera controls: drag to orbit, wheel / pinch to zoom, tap to pick  */
/* ------------------------------------------------------------------ */
function bindControls(el) {
  const ptrs = new Map();
  let downAt = null, pinch0 = 0, r0 = 0;
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); r0 = camGoal.radius; }
  });
  el.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) { hover(e); return; }
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (driving) return;
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      camGoal.radius = THREE.MathUtils.clamp(r0 * pinch0 / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), 35, 260);
    } else {
      camGoal.theta -= (e.clientX - prev.x) * 0.006;
      camGoal.phi = THREE.MathUtils.clamp(camGoal.phi - (e.clientY - prev.y) * 0.005, 0.32, 1.38);
    }
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6 && performance.now() - downAt.t < 600) pick(e);
    downAt = null;
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", (e) => ptrs.delete(e.pointerId));
  el.addEventListener("wheel", (e) => {
    if (driving) return;
    e.preventDefault();
    camGoal.radius = THREE.MathUtils.clamp(camGoal.radius * (1 + Math.sign(e.deltaY) * 0.1), 35, 260);
  }, { passive: false });
}

const raycaster = new THREE.Raycaster();
function rayDest(e) {
  const r = renderer.domElement.getBoundingClientRect();
  const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(v, camera);
  const hit = raycaster.intersectObjects(Object.values(beacons).map((b) => b.hit))[0];
  return hit ? hit.object.userData.dest : null;
}
function pick(e) { if (driving) return; const id = rayDest(e); if (id) onSelect(id); }
function hover(e) { if (!driving) container.style.cursor = rayDest(e) ? "pointer" : ""; }

/* ------------------------------------------------------------------ */
/* Rover placement on the terrain                                      */
/* ------------------------------------------------------------------ */
const HOME = new THREE.Vector3(0, 0, 11);
function placeRover(x, z, heading) {
  const y = height(x, z);
  const L = 2.6, W = 2.0;
  const fx = Math.cos(heading), fz = -Math.sin(heading);
  const pitch = Math.atan2(height(x + fx * L, z + fz * L) - height(x - fx * L, z - fz * L), 2 * L);
  const roll = Math.atan2(height(x - fz * W, z + fx * W) - height(x + fz * W, z - fx * W), 2 * W);
  rover.position.set(x, y, z);
  rover.rotation.set(0, 0, 0);
  rover.rotateY(heading);
  rover.rotateZ(pitch);
  rover.rotateX(-roll);
  blobShadow.position.set(x, y + 0.15, z);
  blobShadow.rotation.z = heading;
}

function spawnDust(x, y, z) {
  const u = dust.userData, pos = dust.geometry.attributes.position;
  const i = u.next; u.next = (u.next + 1) % u.N;
  pos.setXYZ(i, x + (Math.random() - 0.5) * 2, y + 0.5, z + (Math.random() - 0.5) * 2);
  u.vel.set([(Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 2], i * 3);
  u.life[i] = 1;
}
function updateParticles(dt) {
  const u = dust.userData, pos = dust.geometry.attributes.position;
  for (let i = 0; i < u.N; i++) {
    if (u.life[i] <= 0) { pos.setY(i, -999); continue; }
    u.life[i] -= dt * 0.8;
    pos.setXYZ(i, pos.getX(i) + u.vel[i * 3] * dt, pos.getY(i) + u.vel[i * 3 + 1] * dt, pos.getZ(i) + u.vel[i * 3 + 2] * dt);
  }
  pos.needsUpdate = true;
}

/* ------------------------------------------------------------------ */
/* Main loop                                                           */
/* ------------------------------------------------------------------ */
function applyCamera(dt) {
  const k = 1 - Math.pow(0.002, dt);
  if (chase.on) {
    camera.position.lerp(chase.pos, k);
    cam.target.lerp(chase.look, k);
    camera.lookAt(cam.target);
    // keep orbit state in sync so control resumes smoothly afterwards
    const off = camera.position.clone().sub(cam.target);
    cam.radius = off.length(); cam.phi = Math.acos(THREE.MathUtils.clamp(off.y / cam.radius, -1, 1)); cam.theta = Math.atan2(off.x, off.z);
    return;
  }
  cam.target.lerp(camGoal.target, k);
  cam.theta += (camGoal.theta - cam.theta) * k;
  cam.phi += (camGoal.phi - cam.phi) * k;
  cam.radius += (camGoal.radius - cam.radius) * k;
  const sp = Math.sin(cam.phi);
  camera.position.set(cam.target.x + cam.radius * sp * Math.sin(cam.theta), cam.target.y + cam.radius * Math.cos(cam.phi), cam.target.z + cam.radius * sp * Math.cos(cam.theta));
  const ground = height(camera.position.x, camera.position.z) + 6;
  if (camera.position.y < ground) camera.position.y = ground;
  camera.lookAt(cam.target);
}

const tmp = new THREE.Vector3();
function updateLabels() {
  const r = renderer.domElement;
  const w = r.clientWidth, h = r.clientHeight;
  for (const [id, b] of Object.entries(beacons)) {
    tmp.copy(b.top).project(camera);
    const hidden = tmp.z > 1 || tmp.x < -1.2 || tmp.x > 1.2 || tmp.y < -1.2 || tmp.y > 1.2;
    b.label.classList.toggle("hidden-label", hidden || (driving && id !== selectedId));
    b.label.style.left = `${(tmp.x * 0.5 + 0.5) * w}px`;
    b.label.style.top = `${(-tmp.y * 0.5 + 0.5) * h}px`;
  }
}

function frame(t) {
  if (!running) return;
  const screen = document.getElementById("screen-rover");
  if (!container.isConnected || (screen && !screen.classList.contains("active"))) { running = false; return; }
  const realDt = (t - (lastT || t)) / 1000;
  const dt = Math.min(0.05, realDt);          // smooth visuals
  lastT = t; clock += dt;
  if (tick) tick(Math.min(0.25, realDt));     // trips follow real time, even on slow devices
  for (const [id, b] of Object.entries(beacons)) {
    const sel = id === selectedId;
    const pulse = 1 + Math.sin(clock * (sel ? 5 : 2)) * (sel ? 0.12 : 0.05);
    b.ring.scale.setScalar(pulse);
    b.beam.material.opacity = sel ? 0.45 + Math.sin(clock * 5) * 0.1 : 0.22;
  }
  baseGroup.userData.blink.visible = Math.floor(clock * 1.5) % 2 === 0;
  updateParticles(dt);
  applyCamera(dt);
  updateLabels();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
let tick = null;

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */
export function init(el, destinations, handlers = {}) {
  container = el;
  dests = destinations;
  onSelect = handlers.onSelect || onSelect;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
  } catch {
    return false;
  }
  if (!renderer.getContext()) return false;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 16 / 11, 0.5, 900);
  container.innerHTML = "";
  container.classList.add("is-3d");
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute("aria-label", "3D view of the Mars exploration area");
  renderer.domElement.setAttribute("role", "img");
  labelsEl = Object.assign(document.createElement("div"), { className: "map-labels" });
  hudEl = Object.assign(document.createElement("div"), { className: "map-hud", textContent: "🏠 Rover parked at base" });
  container.append(labelsEl, hudEl);

  buildLandforms();
  buildSky();
  buildTerrain();
  baseGroup = buildBase();
  rover = buildRover();
  buildBeacons();
  buildParticles();
  placeRover(HOME.x, HOME.z, Math.PI / 2);
  bindControls(renderer.domElement);

  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();
  return true;
}

export function start() {
  if (running || !renderer) return;
  running = true; lastT = 0;
  requestAnimationFrame(frame);
}

export function update({ visited = [], selected = null } = {}) {
  visitedIds = visited;
  const changed = selected !== selectedId;
  selectedId = selected;
  for (const [id, b] of Object.entries(beacons)) {
    const color = id === selected ? "#ffffff" : visitedIds.includes(id) ? "#3ddc97" : "#38e1ff";
    b.ring.material.color.set(color);
    b.beam.material.color.set(color);
    b.label.classList.toggle("visited", visitedIds.includes(id));
    b.label.classList.toggle("selected", id === selected);
  }
  if (changed && !driving) {
    if (selected) {
      const p = beacons[selected].pos;
      camGoal.target.set(p.x * 0.55, p.y * 0.5, p.z * 0.55);
      camGoal.theta = Math.atan2(-p.x, -p.z) + Math.PI + 0.35;
      camGoal.radius = Math.max(70, p.length() * 0.9 + 25);
      camGoal.phi = 0.95;
    } else {
      camGoal.target.set(0, 0, 0); camGoal.radius = 175; camGoal.phi = 0.95;
    }
  }
}

export function setHud(text) { if (hudEl) hudEl.textContent = text; }

/** Drive to a destination, collect a sample, and come back. Resolves when parked. */
export function driveTo(id, name = "") {
  const b = beacons[id];
  if (!b || driving) return Promise.resolve();
  driving = true;
  const target = b.pos.clone();
  const dir = target.clone().sub(HOME).setY(0);
  const dist = dir.length();
  const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(dist * 0.1);
  const stop = HOME.clone().add(dir.clone().multiplyScalar((dist - 6) / dist));
  // leave the base on a ring road (r = 24) so the rover never drives through buildings
  const R = 24;
  const a0 = Math.atan2(HOME.z, HOME.x);
  let a1 = Math.atan2(target.z, target.x);
  while (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
  while (a1 - a0 < -Math.PI) a1 += Math.PI * 2;
  const pts = [HOME.clone()];
  const steps = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 0.45));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    pts.push(new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R));
  }
  const gate = pts[pts.length - 1];
  if (stop.distanceTo(gate) > 20) pts.push(gate.clone().lerp(stop, 0.5).add(side));
  if (stop.distanceTo(gate) > 4) pts.push(stop);
  const path = new THREE.CatmullRomCurve3(pts);
  const pathLen = path.getLength();
  const legTime = reduceMotion ? 0.35 : THREE.MathUtils.clamp(pathLen / 32, 2.4, 5.2);
  const sampleTime = reduceMotion ? 0.3 : 1.8;
  let t = 0, phase = "out", wheelSpin = 0, dustTimer = 0;
  chase.on = !reduceMotion;
  setHud(`🚙 Driving to ${name}…`);

  return new Promise((resolve) => {
    tick = (dt) => {
      t += dt;
      if (phase === "out" || phase === "back") {
        const raw = Math.min(1, t / legTime);
        const e = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
        const u = phase === "out" ? e : 1 - e;
        const p = path.getPointAt(u);
        const tan = path.getTangentAt(u);
        if (phase === "back") tan.negate();
        const heading = Math.atan2(-tan.z, tan.x);
        placeRover(p.x, p.z, heading);
        wheelSpin += dt * 9 * Math.sin(Math.PI * raw + 0.2);
        roverParts.wheels.forEach((w) => (w.rotation.z = -wheelSpin));
        dustTimer += dt;
        if (dustTimer > 0.03) { dustTimer = 0; spawnDust(p.x - tan.x * 3, rover.position.y, p.z - tan.z * 3); }
        // chase camera behind and above the rover
        chase.pos.set(p.x - tan.x * 26, rover.position.y + 13, p.z - tan.z * 26);
        chase.pos.y = Math.max(chase.pos.y, height(chase.pos.x, chase.pos.z) + 5);
        if (Math.hypot(chase.pos.x, chase.pos.z) < 30) chase.pos.y = Math.max(chase.pos.y, 22); // stay above the base buildings
        chase.look.set(p.x + tan.x * 8, rover.position.y + 2, p.z + tan.z * 8);
        if (raw >= 1) {
          t = 0;
          if (phase === "out") { phase = "sample"; setHud(`🔬 Collecting a sample at ${name}…`); burst(); }
          else { finish(); }
        }
      } else if (phase === "sample") {
        const k = Math.min(1, t / sampleTime);
        roverParts.arm.rotation.z = 1.2 - Math.sin(k * Math.PI) * 1.75;
        roverParts.drill.rotation.y += dt * 25;
        roverParts.mastPivot.rotation.y = Math.sin(k * Math.PI * 2) * 0.9;
        sparkle.material.opacity = Math.sin(k * Math.PI);
        const sp = sparkle.geometry.attributes.position;
        for (let i = 0; i < sp.count; i++) sp.setY(i, sp.getY(i) + dt * (1 + (i % 5)));
        sp.needsUpdate = true;
        // slow orbit around the rover while it works
        const a = clock * 0.5;
        chase.pos.set(rover.position.x + Math.cos(a) * 18, rover.position.y + 9, rover.position.z + Math.sin(a) * 18);
        chase.look.copy(rover.position).setY(rover.position.y + 2);
        if (k >= 1) { t = 0; phase = "back"; sparkle.material.opacity = 0; setHud("🏠 Driving back to base…"); }
      }
    };
    function finish() {
      tick = null; driving = false; chase.on = false;
      placeRover(HOME.x, HOME.z, Math.PI / 2);
      camGoal.target.set(0, 0, 0); camGoal.radius = 120; camGoal.phi = 0.9;
      setHud("🏠 Rover parked at base");
      resolve();
    }
  });
}

function burst() {
  const sp = sparkle.geometry.attributes.position;
  const fx = rover.position.x, fz = rover.position.z, fy = rover.position.y;
  for (let i = 0; i < sp.count; i++) {
    const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 3;
    sp.setXYZ(i, fx + Math.cos(a) * r, fy + Math.random() * 2, fz + Math.sin(a) * r);
  }
  sp.needsUpdate = true;
}

export const isDriving = () => driving;
