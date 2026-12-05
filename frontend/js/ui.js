// Shared UI helpers: screens, toasts, modal, safe HTML, illustrations.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Escape text before inserting it into HTML (NASA text is untrusted data). */
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
/** Only allow http(s) links from API data. */
export function safeUrl(u) {
  return /^https?:\/\//i.test(u || "") ? esc(u) : "#";
}

export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

const NAV_SCREENS = ["command", "rover", "photos", "academy", "earth", "twin", "report"];
let history = [];

export function showScreen(name, { push = true } = {}) {
  const current = $(".screen.active");
  const currentName = current ? current.id.replace("screen-", "") : null;
  if (push && currentName && currentName !== name) history.push(currentName);
  $$(".screen").forEach((s) => s.classList.toggle("active", s.id === `screen-${name}`));
  $("#bottom-nav").classList.toggle("hidden", !NAV_SCREENS.includes(name));
  $$("#bottom-nav button").forEach((b) => b.classList.toggle("active", b.dataset.nav === name));
  window.scrollTo({ top: 0, behavior: "smooth" });
  const h = $(`#screen-${name} h2, #screen-${name} h1`);
  if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
}
export function goBack(fallback = "landing") {
  showScreen(history.pop() || fallback, { push: false });
}

let toastTimer;
export function toast(msg, ms = 3200) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), ms);
}

export function modal(html) {
  $("#modal-body").innerHTML = html;
  $("#modal").classList.remove("hidden");
  const btn = $("#modal-body button");
  if (btn) btn.focus();
}
export function closeModal() { $("#modal").classList.add("hidden"); }

export const loading = (msg = "Loading…") => `<div class="loading"><div class="spinner"></div>${esc(msg)}</div>`;
export const errorBox = (msg) => `<div class="error-box">⚠️ ${esc(msg)}</div>`;

export function fmtDate(iso) {
  if (!iso) return "unknown date";
  const d = new Date(iso);
  if (isNaN(d)) return esc(iso);
  return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const RES_META = {
  energy: { icon: "⚡", name: "Energy" },
  oxygen: { icon: "🫁", name: "Oxygen" },
  water: { icon: "💧", name: "Water" },
  food: { icon: "🥕", name: "Food" },
  protection: { icon: "🛡️", name: "Protection" },
};

/* ------------------------------------------------------------------
   Original illustrations (inline SVG). Simple shapes, no copyrighted art.
------------------------------------------------------------------- */
function astronaut(x, y, color = "#ffffff", visor = "#38e1ff", delay = 0) {
  return `<g transform="translate(${x},${y})"><g class="astro" style="animation-delay:${delay}s">
    <rect x="-9" y="-6" width="18" height="24" rx="8" fill="${color}"/>
    <rect x="-12" y="-4" width="6" height="14" rx="3" fill="#cfd8ea"/>
    <circle cx="0" cy="-16" r="12" fill="${color}"/>
    <ellipse cx="2" cy="-16" rx="8" ry="6.5" fill="${visor}"/>
    <ellipse cx="5" cy="-18" rx="2.5" ry="1.5" fill="#fff" opacity=".8"/>
    <rect x="-8" y="16" width="6" height="10" rx="3" fill="${color}"/>
    <rect x="2" y="16" width="6" height="10" rx="3" fill="${color}"/>
    <rect x="-4" y="0" width="8" height="5" rx="1.5" fill="#ff6b35"/>
  </g></g>`;
}
function rover(x, y, cls = "") {
  return `<g transform="translate(${x},${y})"><g class="${cls}">
    <rect x="-34" y="-20" width="68" height="18" rx="5" fill="#e8ecf5"/>
    <rect x="-28" y="-30" width="34" height="10" rx="3" fill="#3c7bff"/>
    <line x1="18" y1="-20" x2="22" y2="-42" stroke="#cfd8ea" stroke-width="3"/>
    <rect x="14" y="-50" width="16" height="10" rx="3" fill="#cfd8ea"/><circle cx="26" cy="-45" r="3" fill="#38e1ff" class="blink"/>
    ${[-26, -2, 22].map((wx) => `<circle cx="${wx}" cy="2" r="9" fill="#333a4f" stroke="#9aa6c2" stroke-width="3"/>`).join("")}
  </g></g>`;
}

export function marsScene({ storm = false, shelter = false, sol = 1 } = {}) {
  const sky = storm ? ["#a4542b", "#d9894f"] : ["#0b1533", "#e88a5a"];
  return `<svg viewBox="0 0 960 420" role="img" aria-label="Illustration of the Mars outpost">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient>
      <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c8562a"/><stop offset="1" stop-color="#7a2c12"/></linearGradient>
      <radialGradient id="dome" cx=".4" cy=".3" r=".8"><stop offset="0" stop-color="#e9f6ff"/><stop offset="1" stop-color="#8fb1d6"/></radialGradient>
      <linearGradient id="panel" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1e4fd6"/><stop offset="1" stop-color="#38e1ff"/></linearGradient>
    </defs>
    <rect width="960" height="420" fill="url(#sky)"/>
    <circle cx="820" cy="70" r="${storm ? 18 : 26}" fill="#fff6d8" opacity="${storm ? 0.4 : 0.95}"/>
    <circle cx="120" cy="60" r="6" fill="#d9c7b0" opacity=".8"/>
    <path d="M0 250 Q120 180 240 230 T500 210 T760 200 T960 230 V420 H0Z" fill="#9c3f1c" opacity=".7"/>
    <path d="M0 290 Q200 240 380 280 T720 270 T960 280 V420 H0Z" fill="url(#ground)"/>
    <g fill="#5e210d" opacity=".55"><ellipse cx="150" cy="350" rx="38" ry="8"/><ellipse cx="760" cy="380" rx="55" ry="10"/><ellipse cx="560" cy="330" rx="20" ry="5"/></g>
    <!-- solar panels -->
    ${[0, 1, 2].map((i) => `<g transform="translate(${90 + i * 85},275)"><line x1="30" y1="22" x2="30" y2="42" stroke="#9aa6c2" stroke-width="4"/>
      <polygon points="0,22 60,22 70,0 10,0" fill="url(#panel)" stroke="#bfe9ff" stroke-width="1.5" opacity="${storm ? 0.55 : 1}"/>
      <line x1="20" y1="0" x2="13" y2="22" stroke="#bfe9ff" opacity=".5"/><line x1="40" y1="0" x2="33" y2="22" stroke="#bfe9ff" opacity=".5"/></g>`).join("")}
    <!-- habitat -->
    <g transform="translate(470,300)">
      <rect x="-150" y="-10" width="300" height="40" rx="12" fill="#d7dfee"/>
      <path d="M-120 -10 A120 95 0 0 1 120 -10Z" fill="url(#dome)" stroke="#fff" stroke-width="3"/>
      <path d="M-80 -10 A80 60 0 0 1 80 -10" fill="none" stroke="#8fb1d6" stroke-width="2"/>
      <rect x="-30" y="-50" width="60" height="22" rx="6" fill="${shelter ? "#ff4d6d" : "#38e1ff"}" opacity=".85" class="${shelter ? "blink" : ""}"/>
      <rect x="-14" y="0" width="28" height="30" rx="5" fill="#3c4a6b"/>
      <circle cx="-70" cy="10" r="8" fill="#38e1ff"/><circle cx="70" cy="10" r="8" fill="#38e1ff"/>
      <rect x="150" y="0" width="70" height="26" rx="10" fill="#c3ccdf"/><circle cx="200" cy="13" r="7" fill="#3ddc97"/>
      <line x1="-130" y1="-10" x2="-130" y2="-70" stroke="#cfd8ea" stroke-width="3"/>
      <path d="M-150 -72 Q-130 -95 -110 -72Z" fill="#cfd8ea"/><circle cx="-130" cy="-74" r="3" fill="#ff6b35" class="blink"/>
    </g>
    ${rover(690, 360, "scene-rover")}
    ${shelter ? "" : astronaut(660, 345, "#ffffff", "#38e1ff", 0) + astronaut(315, 350, "#ffe3c4", "#ffc145", 1.2)}
    <text x="24" y="398" fill="#fff" opacity=".8" font-family="Baloo 2" font-size="20" font-weight="700">SOL ${sol} · Simulated outpost</text>
    ${storm ? `<g class="storm-overlay"><rect width="960" height="420" fill="#c9783f" opacity=".35"/></g>
      <g class="dust" fill="#f1b37a" opacity=".5">${Array.from({ length: 14 }, (_, i) => `<circle cx="${(i * 71) % 960}" cy="${200 + (i * 37) % 200}" r="${3 + (i % 4)}"/>`).join("")}</g>` : ""}
  </svg>`;
}

export function landingArt() {
  return `<svg viewBox="0 0 520 520" role="img" aria-label="Planet Mars with a small outpost and rover">
    <defs>
      <radialGradient id="mars" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffb37a"/><stop offset=".5" stop-color="#e2602e"/><stop offset="1" stop-color="#7a2410"/></radialGradient>
      <radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset=".7" stop-color="#ff6b35" stop-opacity=".35"/><stop offset="1" stop-color="#ff6b35" stop-opacity="0"/></radialGradient>
    </defs>
    <circle cx="260" cy="260" r="250" fill="url(#glow)"/>
    <circle cx="260" cy="260" r="200" fill="url(#mars)"/>
    <g fill="#8e3214" opacity=".55"><ellipse cx="200" cy="200" rx="40" ry="18"/><ellipse cx="330" cy="300" rx="55" ry="22"/><ellipse cx="250" cy="370" rx="30" ry="12"/><ellipse cx="160" cy="300" rx="16" ry="8"/></g>
    <path d="M110 230 Q260 250 410 225" stroke="#5e1d0a" stroke-width="6" fill="none" opacity=".5"/>
    <ellipse cx="260" cy="78" rx="70" ry="16" fill="#fff" opacity=".85"/>
    <g transform="translate(260,150)">
      <path d="M-46 0 A46 36 0 0 1 46 0Z" fill="#e9f6ff" stroke="#fff" stroke-width="2"/><rect x="-56" y="0" width="112" height="12" rx="5" fill="#cfd8ea"/>
      <rect x="-10" y="-26" width="20" height="8" rx="3" fill="#38e1ff"/>
    </g>
    <ellipse cx="260" cy="260" rx="245" ry="60" fill="none" stroke="#38e1ff" stroke-width="2" stroke-dasharray="6 10" opacity=".7" transform="rotate(-18 260 260)"/>
    <g transform="translate(455,180) rotate(-18)"><rect x="-14" y="-6" width="28" height="12" rx="3" fill="#cfd8ea"/><rect x="-44" y="-4" width="26" height="8" fill="#3c7bff"/><rect x="18" y="-4" width="26" height="8" fill="#3c7bff"/></g>
  </svg>`;
}

export function roverMapSvg(destinations, visited, selected) {
  const W = 800, H = 600;
  return `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Illustrated exploration map">
    <defs>
      <radialGradient id="mapbg" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="#d9733f"/><stop offset="1" stop-color="#6e2810"/></radialGradient>
      <pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse"><path d="M50 0H0V50" fill="none" stroke="#fff" stroke-opacity=".07"/></pattern>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#mapbg)"/><rect width="${W}" height="${H}" fill="url(#grid)"/>
    <ellipse cx="400" cy="50" rx="200" ry="40" fill="#f3f7ff" opacity=".7"/>
    <path d="M300 460 Q450 420 560 470 T760 450" stroke="#4a1a08" stroke-width="22" fill="none" opacity=".55"/>
    <path d="M560 70 l60 90 h-120z" fill="#8a3516" opacity=".8"/><path d="M590 110 l30 50 h-60z" fill="#b24a1f"/>
    <path d="M130 330 q40 -30 80 0 t80 0" stroke="#5a7fb0" stroke-width="5" fill="none" opacity=".55"/>
    <g fill="#a94a1e" opacity=".6">${Array.from({ length: 9 }, (_, i) => `<path d="M${220 + i * 18} 170 q9 -12 18 0" stroke="#f4a259" stroke-width="2" fill="none"/>`).join("")}</g>
    <g transform="translate(400,300)"><circle r="30" fill="#e9f6ff" opacity=".9"/><text y="6" text-anchor="middle" font-size="22">🏠</text>
      <text y="52" text-anchor="middle" fill="#fff" font-family="Baloo 2" font-weight="700" font-size="16" paint-order="stroke" stroke="rgba(0,0,0,.6)" stroke-width="4">BASE</text></g>
    ${destinations.map((d) => {
      const x = d.x * W / 100, y = d.y * H / 100;
      const cls = ["dest", visited.includes(d.id) ? "visited" : "", selected === d.id ? "selected" : ""].join(" ");
      return `<g class="${cls}" data-dest="${d.id}" tabindex="0" role="button" aria-label="${esc(d.name)}, inspired by ${esc(d.inspired_by)}${visited.includes(d.id) ? ", already visited" : ""}">
        <line x1="400" y1="300" x2="${x}" y2="${y}" stroke="#fff" stroke-opacity=".18" stroke-dasharray="6 8"/>
        <circle class="ring" cx="${x}" cy="${y}" r="24"/><text x="${x}" y="${y + 6}" text-anchor="middle" font-size="20">${visited.includes(d.id) ? "✅" : "📍"}</text>
        <text x="${x}" y="${y + 46}" text-anchor="middle">${esc(d.name)}</text></g>`;
    }).join("")}
    <g id="map-rover" transform="translate(400,300)"><g transform="scale(.6) translate(0,-10)">${rover(0, 0)}</g></g>
  </svg>`;
}
