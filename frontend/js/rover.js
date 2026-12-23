// Rover exploration mode: 3D world (Three.js) with a 2D map fallback,
// trips, discoveries and real NASA photos.
import { api } from "./api.js";
import { G, setView } from "./game.js";
import { $, $$, esc, safeUrl, toast, roverMapSvg, loading } from "./ui.js";

let selected = null;
let busy = false;
let world = null;          // the rover3d module once loaded
let mode3d = null;         // null = not tried yet, true = 3D running, false = 2D fallback

function dests() { return G.meta ? G.meta.destinations : []; }

async function ensureWorld() {
  if (mode3d !== null) return mode3d;
  mode3d = false;
  try {
    const mod = await import("./rover3d.js");
    if (mod.init($("#rover-map"), dests(), { onSelect: selectDest })) {
      world = mod;
      mode3d = true;
    }
  } catch (e) {
    console.warn("3D view unavailable, using the 2D map:", e);
  }
  if (!mode3d) $("#map-help").textContent = "Tap a 📍 place on the map to choose where to explore.";
  return mode3d;
}

export async function renderRover() {
  if (!G.view) return;
  const s = G.view.state;
  $("#rover-energy").textContent = `⚡ Energy ${s.resources.energy}`;
  await ensureWorld();
  if (mode3d) {
    world.update({ visited: s.rover.visited, selected });
    world.start();
  } else {
    draw2d();
  }
  if (busy) return;
  if (!selected) renderList();
  else renderInfo();
}

function draw2d() {
  const s = G.view.state;
  $("#rover-map").innerHTML = roverMapSvg(dests(), s.rover.visited, selected);
  $$("#rover-map .dest").forEach((g) => {
    const pick = () => selectDest(g.dataset.dest);
    g.addEventListener("click", pick);
    g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  });
}

function renderList() {
  const s = G.view.state;
  $("#rover-info").innerHTML = `<h3>Choose a destination</h3>
    <p>Pick a place ${mode3d ? "in the 3D world or" : "on the map or"} from the list. Each trip uses <strong>energy</strong>,
      and the rover can make <strong>one trip per sol</strong>. A new place gives a research point and a real science fact!</p>
    <div class="dest-list">${dests().map((d) => `<button class="dest-btn ${s.rover.visited.includes(d.id) ? "visited" : ""}" data-dest="${d.id}">
      ${s.rover.visited.includes(d.id) ? "✅" : "📍"} ${esc(d.name)}<small>⚡ ${G.view.rover_costs[d.id]} · ${esc(d.inspired_by)}</small></button>`).join("")}</div>
    ${status()}
    <h3>Samples collected</h3>${samples()}`;
  $$("#rover-info [data-dest]").forEach((b) => (b.onclick = () => selectDest(b.dataset.dest)));
}

function status() {
  const s = G.view.state;
  if (s.phase === "complete") return `<p class="muted">The mission is over. You can still read about each place.</p>`;
  if (s.modifiers.rover_disabled_sols) return `<ul class="alerts"><li>🚙 The rover is parked for repairs (${s.modifiers.rover_disabled_sols} sol).</li></ul>`;
  if (s.rover.trip_today) return `<p class="muted">🔋 The rover already explored this sol. It recharges overnight.</p>`;
  return `<p class="muted">🔋 Rover ready.</p>`;
}

function samples() {
  const list = G.view.state.discoveries;
  if (!list.length) return `<div class="empty">No samples yet. Go explore!</div>`;
  return `<ul class="timeline">${list.map((d) => `<li><strong>Sol ${d.sol}: ${esc(d.sample)}</strong><br><small class="muted">${esc(d.name)}</small></li>`).join("")}</ul>`;
}

function selectDest(id) {
  if (busy) return;
  selected = id;
  renderRover();
}

function renderInfo() {
  const d = dests().find((x) => x.id === selected);
  const s = G.view.state;
  const cost = G.view.rover_costs[d.id];
  const visited = s.rover.visited.includes(d.id);
  const can = s.phase !== "complete" && !s.rover.trip_today && !s.modifiers.rover_disabled_sols && s.resources.energy >= cost + 5;
  $("#rover-info").innerHTML = `<h3>${esc(d.name)}</h3>
    <p><span class="tag tag-game">Game location</span> inspired by <strong>${esc(d.inspired_by)}</strong></p>
    <ul class="kv"><li><b>Energy cost</b><span>⚡ ${cost}</span></li><li><b>Sample</b><span>${esc(d.sample)}</span></li>
      <li><b>Status</b><span>${visited ? "✅ Already visited" : "New place: +1 research"}</span></li></ul>
    <div class="btn-row">
      <button class="btn btn-primary" id="btn-send" ${can ? "" : "disabled"}>🚙 Send rover</button>
      <button class="btn btn-ghost" id="btn-clear">Choose another place</button>
    </div>
    ${!can && s.phase !== "complete" ? `<small class="muted">${s.rover.trip_today ? "One trip per sol." : s.modifiers.rover_disabled_sols ? "The rover is parked." : "Not enough energy: the base must keep a reserve of 5."}</small>` : ""}
    <div id="discovery-box">${visited ? factBox(d) : `<p class="muted">Send the rover to discover a real science fact about this kind of place!</p>`}</div>
    <h3>Real NASA photo</h3><div id="dest-image">${loading("Asking NASA for a photo…")}</div>`;
  $("#btn-send").onclick = () => send(d);
  $("#btn-clear").onclick = () => { selected = null; renderRover(); };
  loadImage(d);
}

function factBox(d) {
  return `<div class="outcome"><span class="tag tag-real">Real science</span> ${esc(d.fact)}</div>`;
}

async function loadImage(d) {
  const box = $("#dest-image");
  try {
    const env = await api.images(d.image_query, 6);
    if (!box.isConnected) return;
    const img = env.items[0];
    if (!img) {
      box.innerHTML = env.status === "error"
        ? `<div class="error-box">😕 We can't reach NASA's photos right now. We never show a made-up picture instead.</div>`
        : `<div class="empty">No NASA photo found for this place.</div>`;
      return;
    }
    box.innerHTML = `<img class="nasa-img" src="${safeUrl(img.image)}" alt="${esc(img.title)}" loading="lazy">
      <div class="img-credit"><span class="tag tag-nasa">Real NASA photo</span> ${esc(img.title)} ${img.date ? "· " + esc(img.date.slice(0, 4)) : ""}<br>
      <a class="nasa-link" href="${safeUrl(img.page)}" target="_blank" rel="noopener">See it on NASA's website ↗</a></div>`;
    const el = box.querySelector("img");
    el.onerror = () => { el.replaceWith(Object.assign(document.createElement("div"), { className: "empty", textContent: "📷 This photo didn't load." })); };
  } catch (e) {
    if (box.isConnected) box.innerHTML = `<div class="error-box">${esc(e.message)}</div>`;
  }
}

function animate2d(x, y) {
  return new Promise((resolve) => {
    const g = document.getElementById("map-rover");
    if (!g || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return resolve();
    const from = { x: 400, y: 300 }, to = { x: x * 8, y: y * 6 };
    const dur = 1400; let start;
    const step = (t) => {
      start ??= t;
      const p = Math.min(1, (t - start) / dur);
      const q = p > 0.5 ? (1 - p) * 2 : p * 2;
      const e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2;
      g.setAttribute("transform", `translate(${from.x + (to.x - from.x) * e},${from.y + (to.y - from.y) * e})`);
      if (p < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });
}

async function send(d) {
  if (busy) return;
  busy = true;
  $("#btn-send").disabled = true;
  $("#btn-clear").disabled = true;
  try {
    const res = await api.rover(G.view.mission_id, d.id);  // the server checks the rules first
    $("#discovery-box").innerHTML = `<div class="outcome">🚙 The rover is on its way to <strong>${esc(d.name)}</strong>… watch it drive!</div>`;
    if (mode3d) await world.driveTo(d.id, d.name);
    else await animate2d(d.x, d.y);
    busy = false;
    G.lastDiscovery = res.discovery;
    setView(res);
    await renderRover();
    $("#discovery-box").innerHTML = `<div class="outcome">🎉 <strong>Discovery!</strong> The rover collected <strong>${esc(res.discovery.sample)}</strong>
      and returned to base.${res.discovery.new ? " +1 research point!" : " (Already visited: no new research point.)"}</div>${factBox(d)}`;
    toast("🚙 The rover is back at base with a sample!");
  } catch (e) {
    busy = false;
    toast(e.message);
    renderRover();
  } finally { busy = false; }
}
