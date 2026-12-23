// Mars Photos: real pictures from the NASA Image and Video Library, explained in kid-friendly words.
// The browser asks OUR server (/api/nasa/images); the server asks NASA.
import { api } from "./api.js";
import { $, $$, esc, safeUrl, loading, modal } from "./ui.js";

// Kid-friendly topics -> search words sent to NASA
const TOPICS = [
  { label: "🏜️ Mars ground", q: "mars surface" },
  { label: "🚙 Perseverance rover", q: "perseverance rover" },
  { label: "🛻 Curiosity rover", q: "curiosity rover selfie" },
  { label: "🚁 Mars helicopter", q: "ingenuity helicopter" },
  { label: "🌋 Giant volcano", q: "olympus mons" },
  { label: "🏞️ Huge canyon", q: "valles marineris" },
  { label: "❄️ Polar ice", q: "mars polar ice cap" },
  { label: "🔴 Mars from space", q: "mars globe" },
];

// Simple words for where the photos came from (no technical jargon for kids)
const FRESHNESS = {
  live: { icon: "🟢", text: "Fresh from NASA just now" },
  cached: { icon: "🔵", text: "Saved from NASA a little while ago" },
  "stale-cache": { icon: "🟡", text: "NASA is not answering right now, so these are photos we saved earlier" },
  error: { icon: "🔴", text: "We can't reach NASA's photo library right now" },
};

let query = TOPICS[0].q;
let items = [];
let casablancaClockTimer = null;

const DISPLAY_TIME_ZONE = "Africa/Casablanca";

function formatCasablancaTime(date = new Date()) {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: DISPLAY_TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const valueFor = (type) => parts.find((part) => part.type === type).value;
  return `${valueFor("day")}/${valueFor("month")}/${valueFor("year")} ${valueFor("hour")}:${valueFor("minute")}:${valueFor("second")}`;
}

function startCasablancaClock() {
  if (casablancaClockTimer) clearInterval(casablancaClockTimer);
  const updateClock = () => {
    const clock = $("#casablanca-clock");
    if (clock) clock.textContent = formatCasablancaTime();
  };
  updateClock();
  casablancaClockTimer = setInterval(() => {
    if (!$("#screen-photos").classList.contains("active")) {
      clearInterval(casablancaClockTimer);
      casablancaClockTimer = null;
      return;
    }
    updateClock();
  }, 60_000);
}

function sourceBox(env) {
  const f = FRESHNESS[env.status] || FRESHNESS.error;
  return `<div class="meta-bar simple-meta">
    <span class="fresh">${f.icon} <strong>${esc(f.text)}</strong></span>
    <span>📚 From: <strong>NASA Image and Video Library</strong></span>
    <span>🕒  <time id="casablanca-clock">${esc(formatCasablancaTime())}</time></span>
    <a href="${safeUrl(env.source_url)}" target="_blank" rel="noopener">See where it came from ↗</a>
  </div>`;
}

function shortText(t, n) {
  const s = (t || "").trim();
  if (s.length <= n) return s;
  return s.slice(0, s.lastIndexOf(" ", n) > 40 ? s.lastIndexOf(" ", n) : n) + "…";
}

export async function renderPhotos() {
  const box = $("#photos-content");
  box.innerHTML = `
    <div class="chips-row">${TOPICS.map((t) => `<button class="btn btn-sm ${t.q === query ? "btn-cyan" : "btn-ghost"}" data-q="${esc(t.q)}">${esc(t.label)}</button>`).join("")}</div>
    <form class="search-row" id="photo-form">
      <input id="photo-q" placeholder="Type a word, like crater or dust storm" aria-label="Search for Mars photos" maxlength="60">
      <button class="btn btn-cyan">🔍 Find photos</button>
    </form>
    <div id="photo-results">${loading("Asking NASA for photos…")}</div>`;
  $$("[data-q]", box).forEach((b) => (b.onclick = () => { query = b.dataset.q; renderPhotos(); }));
  $("#photo-form").onsubmit = (e) => {
    e.preventDefault();
    const word = $("#photo-q").value.trim();
    if (!word) return;
    // keep searches about Mars
    query = /mars|rover|ingenuity|olympus|jezero|gale|phobos|deimos/i.test(word) ? word : `mars ${word}`;
    renderPhotos();
  };

  let env;
  try { env = await api.images(query, 12); }
  catch (e) { env = { status: "error", items: [], source_url: "https://images-api.nasa.gov", error: e.message }; }
  const res = $("#photo-results");
  if (!res) return;
  items = env.items;
  if (env.status === "error") {
    res.innerHTML = sourceBox(env) + `<div class="error-box">😕 No photos right now. Check the internet connection and try again.
      <br><small>We never show made-up pictures instead of real NASA ones.</small><br>
      <button class="btn btn-sm btn-ghost" id="photo-retry" style="margin-top:.6rem">🔄 Try again</button></div>`;
    startCasablancaClock();
    $("#photo-retry").onclick = renderPhotos;
    return;
  }
  res.innerHTML = sourceBox(env) + (items.length ? `<div class="card-grid photo-grid">${items.map((p, i) => `
    <article class="card photo-card">
      <button class="photo-btn" data-photo="${i}" aria-label="Open photo: ${esc(p.title)}">
        <img src="${safeUrl(p.thumb)}" alt="${esc(p.title)}" loading="lazy" data-fallback></button>
      <div class="card-body"><h4>${esc(p.title)}</h4>
        <span class="small">📅 ${esc((p.date || "").slice(0, 4)) || "Unknown year"} ${p.center ? "· 🏢 " + esc(p.center) : ""}</span>
        <p>${esc(shortText(p.description, 120))}</p>
      </div></article>`).join("")}</div>`
    : `<div class="empty">🔭 No photos found for “${esc(query)}”. Try another word!</div>`);
  startCasablancaClock();
  $$("img[data-fallback]", res).forEach((img) => (img.onerror = () => {
    img.replaceWith(Object.assign(document.createElement("div"), { className: "empty", textContent: "📷 This photo didn't load" }));
  }));
  $$("[data-photo]", res).forEach((b) => (b.onclick = () => openPhoto(items[Number(b.dataset.photo)])));
}

function openPhoto(p) {
  modal(`<h2 id="modal-title">${esc(p.title)}</h2>
    <img class="nasa-img big" src="${safeUrl(p.image)}" alt="${esc(p.title)}">
    <p><span class="tag tag-nasa">Real NASA photo</span> 📅 ${esc((p.date || "").slice(0, 10))} ${p.center ? "· 🏢 " + esc(p.center) : ""}</p>
    <p>${esc(shortText(p.description, 400))}</p>
    <p class="small muted">Photo number at NASA: ${esc(p.nasa_id)} · <a class="nasa-link" href="${safeUrl(p.page)}" target="_blank" rel="noopener">See it on NASA's website ↗</a></p>
    <button class="btn btn-primary" data-action="close-modal">Close</button>`);
}
