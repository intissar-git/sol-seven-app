// Earth Connection: simulated, delayed messaging with Mission Control.
import { api } from "./api.js";
import { G, setView } from "./game.js";
import { $, $$, esc, toast } from "./ui.js";

let timer = null;
const QUICK = ["How can we save energy?", "Our oxygen is low, any tips?", "The rover found cool rocks!", "Is the Sun safe today?"];

function secondsLeft(m) {
  if (m.status !== "sent") return null;
  const sent = new Date(m.sent_at).getTime();
  return Math.max(0, Math.round((sent + m.reply_after_seconds * 1000 - Date.now()) / 1000));
}

export function renderEarth() {
  if (!G.view) return;
  const v = G.view;
  const min = v.light_minutes;
  const blackout = v.state.modifiers.comm_blackout_sols;
  $("#earth-explain").innerHTML = `<h3>How far away is Earth?</h3>
    <p>Messages travel as radio waves at the speed of light — about 300,000 km every second. Even so, Mars is so far away that a
      one-way message takes <strong>about 3 to 22 minutes</strong>, depending on where Earth and Mars are in their orbits.</p>
    <div class="signal">${signalSvg()}</div>
    <ul class="kv"><li><b>Delay used in this mission</b><span>${min} min one way · ${min * 2} min round trip</span></li>
      <li><b>Game speed</b><span>1 simulated minute = 1 real second</span></li>
      <li><b>Link status</b><span>${blackout ? `❌ Down for ${blackout} sol(s)` : "✅ Connected (simulated)"}</span></li></ul>
    <p class="sim-label">Simplified simulation: the delay is a fixed value chosen inside the real 3–22 minute range, not today's exact distance.</p>
    <p class="muted">Real missions use NASA's Deep Space Network and orbiters as relays. Every couple of years the Sun passes between Earth and Mars
      (solar conjunction) and teams pause most commands for a few weeks.</p>`;
  $("#quick-msgs").innerHTML = QUICK.map((q) => `<button type="button" class="btn btn-sm btn-ghost" data-quick="${esc(q)}">${esc(q)}</button>`).join("");
  $$("[data-quick]").forEach((b) => b.onclick = () => { $("#msg-text").value = b.dataset.quick; $("#msg-text").focus(); });
  drawMessages();
  clearInterval(timer);
  timer = setInterval(() => { if ($("#screen-earth").classList.contains("active")) drawMessages(); else clearInterval(timer); }, 1000);
}

function signalSvg() {
  return `<svg viewBox="0 0 400 90" aria-hidden="true"><circle cx="30" cy="45" r="22" fill="#3c7bff"/><circle cx="370" cy="45" r="16" fill="#d4572a"/>
    <line x1="55" y1="45" x2="350" y2="45" stroke="#38e1ff" stroke-opacity=".3" stroke-dasharray="6 6"/>
    <circle r="6" fill="#38e1ff" cy="45"><animate attributeName="cx" from="350" to="55" dur="3s" repeatCount="indefinite"/></circle>
    <text x="30" y="85" fill="#fff" font-size="12" text-anchor="middle">Earth</text><text x="370" y="85" fill="#fff" font-size="12" text-anchor="middle">Mars</text></svg>`;
}

function drawMessages() {
  const list = G.view.messages || [];
  const messages = $("#messages");
  if (!list.length) {
    messages.classList.add("empty-state");
    messages.innerHTML = `<li class="empty">No messages yet. Say hello to Mission Control!</li>`;
    return;
  }
  messages.classList.remove("empty-state");
  messages.innerHTML = list.map((m) => {
    const left = secondsLeft(m);
    let reply = "";
    if (m.status === "queued") reply = `<li class="msg pending">📦 Waiting: the link to Earth is down. It will be sent when the link returns.</li>`;
    else if (left > 0) {
      const half = m.reply_after_seconds / 2;
      reply = `<li class="msg pending">${left > half ? `📡 Travelling to Earth… arrives in ${left - half} s` : `🌍 Earth is replying… answer arrives in ${left} s`}</li>`;
    } else reply = `<li class="msg in">${esc(m.reply)}<small>Simulated Mission Control reply · after ${m.one_way_minutes * 2} simulated minutes</small></li>`;
    return `<li class="msg out">${esc(m.text)}<small>You · Sol ${m.sol}</small></li>${reply}`;
  }).join("");
}

export function initEarth() {
  $("#msg-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("#msg-text").value.trim();
    if (!text || !G.view) return;
    try {
      setView(await api.sendMessage(G.view.mission_id, text));
      $("#msg-text").value = "";
      toast("📡 Message sent! Light-speed travel takes time…");
      renderEarth();
    } catch (err) { toast(err.message); }
  });
}
