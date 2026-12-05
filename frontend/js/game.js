// Command Center: resources, current event, decisions and sol progression.
import { api } from "./api.js";
import { $, esc, toast, modal, closeModal, showScreen, store, marsScene, RES_META } from "./ui.js";

export const G = {
  meta: null,
  view: null,         // last view from the server (state, event, objectives, ...)
  lastOutcome: null,
  lastDiscovery: null,
  listeners: [],
};
export const onUpdate = (fn) => G.listeners.push(fn);

export function setView(view) {
  G.view = view;
  store.set("mars_mission_id", view.mission_id);
  document.body.className = `mode-${view.state.mode}`;
  G.listeners.forEach((fn) => fn(view));
}

export async function startMission(mode) {
  const view = await api.newGame(mode, store.get("mars_player_id"));
  if (view.player_id) store.set("mars_player_id", view.player_id);
  G.lastOutcome = null; G.lastDiscovery = null;
  setView(view);
  return view;
}

export async function resumeMission() {
  const id = store.get("mars_mission_id");
  if (!id) throw new Error("No saved mission");
  const view = await api.getGame(id);
  setView(view);
  return view;
}

const mode = () => G.view.state.mode;
const isExplorer = () => mode() === "explorer";

function levelClass(v) { return v <= 20 ? "bad" : v <= 40 ? "warn" : "good"; }

function effectChips(delta = {}, research = 0, modifiers = {}) {
  const chips = Object.entries(delta).filter(([, v]) => v).map(([k, v]) => {
    const m = RES_META[k];
    const arrows = isExplorer() ? (v > 0 ? "⬆" : "⬇").repeat(Math.min(3, Math.ceil(Math.abs(v) / 7))) : (v > 0 ? `+${v}` : `${v}`);
    return `<span class="chip ${v > 0 ? "up" : "down"}" title="${m.name} ${v > 0 ? "+" : ""}${v}">${m.icon} ${arrows}</span>`;
  });
  if (research) chips.push(`<span class="chip sci">🔬 +${research} research</span>`);
  const later = { solar_bonus: "☀️ more power every sol", dust_sols: "🌪️ dusty panels", rover_disabled_sols: "🚙 rover parked",
    rover_extra_cost: "🚙 trips cost more", comm_blackout_sols: "📡 no Earth link", maintenance_debt: "🛠️ habitat wears faster" };
  Object.keys(modifiers).forEach((k) => later[k] && chips.push(`<span class="chip">${later[k]}</span>`));
  return chips.join("") || `<span class="chip">No cost now</span>`;
}

function renderResources(v) {
  const s = v.state;
  const prevHist = s.history[s.history.length - 2];
  const usage = {
    energy: "Made by solar panels; used by heaters & machines",
    oxygen: "Made from electricity; breathed by the crew",
    water: "Recycled using electricity; drunk & used in the greenhouse",
    food: "Packed supplies + greenhouse (needs water & light)",
    protection: "Habitat walls; wear out a little every sol",
  };
  const changed = G.lastOutcome ? G.lastOutcome.change : {};
  $("#resources").innerHTML = Object.keys(RES_META).map((k) => {
    const val = s.resources[k];
    const d = changed[k];
    return `<div class="res">
      <div class="res-head"><span class="res-name">${RES_META[k].icon} ${RES_META[k].name}
        <button class="res-info" data-res-info="${k}" aria-label="What is ${RES_META[k].name}?">?</button></span>
        <span><span class="num">${val}</span>${d ? `<span class="res-delta ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}</span>` : ""}</span></div>
      <div class="bar ${levelClass(val)}" role="progressbar" aria-label="${RES_META[k].name}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${val}"><i style="width:${val}%"></i></div>
      <div class="res-usage">${usage[k]}${val <= 20 ? ` · <strong style="color:var(--bad)">CRITICAL</strong>` : ""}</div>
    </div>`;
  }).join("");
  if (v.projection) {
    $("#projection").innerHTML = `<strong>📈 End-of-sol forecast</strong>
      <table>${Object.entries(v.projection).map(([k, d]) => `<tr><td>${RES_META[k].icon} ${RES_META[k].name}</td><td style="color:${d >= 0 ? "var(--good)" : "var(--bad)"}">${d >= 0 ? "+" : ""}${d}</td></tr>`).join("")}</table>
      <small class="muted">Solar factor ×${s.modifiers.solar_factor}${s.modifiers.dust_sols ? " (halved by dust)" : ""}. Simulated rules.</small>`;
  } else { $("#projection").innerHTML = ""; }
  void prevHist;
}

function renderGoals(v) {
  const s = v.state;
  $("#objectives").innerHTML = v.objectives.map((o) => `<li class="${o.done ? "done" : ""}"><span class="check">${o.done ? "✓" : ""}</span>
    <span>${esc(o.label)}<small>${esc(o.progress)}</small></span></li>`).join("");
  $("#sol-track").innerHTML = Array.from({ length: 7 }, (_, i) => {
    const n = i + 1;
    const cls = n < s.sol || s.phase === "complete" ? "done" : n === s.sol ? "now" : "";
    return `<span class="${cls}" aria-label="Sol ${n}">${n}</span>`;
  }).join("");
  const alerts = [...s.alerts];
  const m = s.modifiers;
  if (m.dust_sols) alerts.push(`🌪️ Dusty panels: half solar power (${m.dust_sols} sol${m.dust_sols > 1 ? "s" : ""})`);
  if (m.rover_disabled_sols) alerts.push(`🚙 Rover parked for ${m.rover_disabled_sols} sol(s)`);
  if (m.comm_blackout_sols) alerts.push(`📡 No link with Earth for ${m.comm_blackout_sols} sol(s)`);
  if (m.maintenance_debt) alerts.push(`🛠️ Repairs postponed: habitat wears ${m.maintenance_debt} faster`);
  $("#alerts").innerHTML = alerts.length ? alerts.map((a) => `<li>${esc(a)}</li>`).join("") : `<li class="ok">✅ All systems normal</li>`;
  $("#sol-badge").textContent = s.phase === "complete" ? "Mission over" : `Sol ${s.sol} / 7`;
  $("#mode-badge").textContent = G.meta ? G.meta.modes[s.mode].label : s.mode;
}

function realDataBox(rd) {
  if (!rd) return "";
  if (!rd.available) return `<div class="real-data"><span class="tag tag-sim">Simulated alert</span> ${esc(rd.note)}</div>`;
  const meas = Object.entries(rd.measurements || {}).slice(0, mode() === "commander" ? 6 : 2)
    .map(([k, val]) => `<li><b>${esc(k)}</b><span>${esc(val)}</span></li>`).join("");
  return `<div class="real-data"><span class="tag tag-nasa">Real NASA data</span><span class="tag st-${esc(rd.status)}">${esc(rd.status)}</span>
    <strong>Inspired by a real ${esc(rd.type)}</strong> recorded on ${esc((rd.date || "").replace("T", " ").replace("Z", " UTC"))}
    ${meas ? `<ul class="kv">${meas}</ul>` : ""}
    <div class="img-credit">${esc(rd.note)} Source: ${esc(rd.source)}.
      ${rd.link ? `<a href="${rd.link.startsWith("http") ? esc(rd.link) : "#"}" target="_blank" rel="noopener">Official DONKI record ↗</a>` : ""}</div></div>`;
}

function renderEvent(v) {
  const s = v.state;
  const el = $("#event-panel");
  if (s.phase === "complete") {
    const r = s.result;
    el.innerHTML = `<div class="event-head"><span class="event-icon">${r.survived ? "🏆" : "🛟"}</span>
      <div><h3>${r.survived ? "Mission complete!" : "Mission ended early"}</h3><p class="muted">${esc(r.reason)}</p></div></div>
      <p class="event-text">${r.survived ? "Your crew survived seven sols on Mars. Amazing work, Commander!" :
        "The crew safely returned to the lander. Every real mission learns from problems: let's see what happened."}</p>
      <div class="action-bar"><button class="btn btn-primary" data-action="open-report">📋 See mission report</button>
      <button class="btn btn-cyan" data-nav="twin">👯 Compare with Mission Twin</button></div>`;
    return;
  }
  if (s.phase === "event" && v.event) {
    const ev = v.event;
    const text = isExplorer() ? ev.simple : `${ev.simple} <span class="muted">${mode() === "commander" ? esc(ev.advanced) : ""}</span>`;
    el.innerHTML = `<div class="event-head"><span class="event-icon">${ev.icon}</span>
        <div><small class="muted">Sol ${s.sol} challenge</small><h3>${esc(ev.title)}</h3></div></div>
      <p class="event-text">${text}</p>
      ${ev.space_weather ? realDataBox(ev.real_data) : ""}
      <div class="choices">${ev.choices.map((c, i) => `<button class="choice" data-choice="${c.id}">
          <span><span class="choice-letter">${"ABC"[i]}</span></span>
          <span class="choice-title">${esc(c.label)}</span>
          <span>${esc(c.simple)}</span>
          <span class="effects">${effectChips(c.delta, c.research, c.modifiers)}</span>
        </button>`).join("")}</div>
      <span class="sim-label">All effects are simulated game rules</span>`;
    return;
  }
  // action phase: show outcome + actions
  const o = G.lastOutcome || s.decisions[s.decisions.length - 1];
  const roverBlocked = s.rover.trip_today ? "The rover already explored today" : s.modifiers.rover_disabled_sols ? "Rover is parked" : "";
  el.innerHTML = `<div class="event-head"><span class="event-icon">✅</span><div><small class="muted">Sol ${s.sol}</small><h3>Decision made</h3></div></div>
    ${o ? `<div class="outcome"><strong>You chose: ${esc(o.choice_label)}</strong><br>${esc(o.why)}
      ${o.risk_scaled ? `<br><em>⚠️ Weak habitat walls made this risk 50% worse.</em>` : ""}
      <div class="effects" style="margin-top:.4rem">${effectChips(o.change, o.research)}</div></div>` : ""}
    ${G.lastDiscovery ? `<div class="outcome">🔬 Rover discovery: <strong>${esc(G.lastDiscovery.sample)}</strong> at ${esc(G.lastDiscovery.name)}</div>` : ""}
    <p>${isExplorer() ? "What next? You can explore with the rover, or finish the day." : "Before the sol ends you can send the rover exploring, look at real Mars photos or message Earth."}</p>
    <div class="action-bar">
      <button class="btn btn-cyan" data-nav="rover" ${roverBlocked ? "disabled" : ""} title="${esc(roverBlocked)}">🚙 Explore with the rover</button>
      <button class="btn btn-primary" data-action="end-sol">🌙 End sol ${s.sol}</button>
    </div>${roverBlocked ? `<small class="muted">${esc(roverBlocked)}.</small>` : ""}`;
}

function renderScene(v) {
  const s = v.state;
  const lastChoice = s.decisions[s.decisions.length - 1];
  const shelter = lastChoice && lastChoice.sol === s.sol && lastChoice.choice === "shelter" && s.phase !== "event";
  $("#scene").innerHTML = marsScene({ storm: s.modifiers.dust_sols > 0 || (v.event && v.event.id === "dust_storm"), shelter, sol: Math.min(s.sol, 7) });
}

export function renderCommand(v = G.view) {
  if (!v) return;
  renderResources(v); renderGoals(v); renderEvent(v); renderScene(v);
}
onUpdate(renderCommand);

export async function choose(choiceId) {
  try {
    const res = await api.decide(G.view.mission_id, choiceId);
    G.lastOutcome = res.outcome; G.lastDiscovery = null;
    setView(res);
    if (res.state.phase === "complete") toast("The mission has ended. Open your report!");
  } catch (e) { toast(e.message); }
}

export async function endSol() {
  try {
    const res = await api.endSol(G.view.mission_id);
    G.lastOutcome = null; G.lastDiscovery = null;
    const d = res.daily;
    const lines = Object.entries(d).map(([k, val]) => `<li>${RES_META[k].icon} ${RES_META[k].name}: <strong style="color:${val >= 0 ? "var(--good)" : "var(--bad)"}">${val >= 0 ? "+" : ""}${val}</strong></li>`).join("");
    setView(res);
    const done = res.state.phase === "complete";
    modal(`<h2 id="modal-title">🌙 Night falls on Mars</h2>
      <p>${isExplorer() ? "While the crew sleeps, the base keeps working:" : "Overnight the base systems ran by the simulation rules:"}</p>
      <ul class="kv">${lines}</ul>
      <p class="muted" style="font-size:.9rem">A Martian sol lasts about 24 hours and 40 minutes — a little longer than an Earth day.</p>
      <button class="btn btn-primary" data-action="close-modal">${done ? "See what happened" : `☀️ Start sol ${res.state.sol}`}</button>`);
  } catch (e) { toast(e.message); }
}

export function showResourceInfo(k) {
  const info = G.meta ? G.meta.resource_info[k] : "";
  modal(`<h2 id="modal-title">${RES_META[k].icon} ${RES_META[k].name}</h2><p>${esc(info)}</p>
    <p class="muted">If ${RES_META[k].name.toLowerCase()} drops to 20 or less, an alert sounds.${["oxygen", "water", "food"].includes(k) ? " If it reaches 0, the crew must leave the base!" : k === "energy" ? " At 0, the oxygen generator and water recycler slow down and heaters go into emergency mode." : " Low protection makes risky choices during solar storms worse."}</p>
    <button class="btn btn-primary" data-action="close-modal">Got it!</button>`);
}
export { closeModal };
export function requireMission(target) {
  if (!G.view) { toast("Start or resume a mission first!"); showScreen("landing"); return false; }
  if (target && ["twin", "report"].includes(target) && G.view.state.phase !== "complete") {
    toast("Finish all seven sols first, then compare your strategy!");
    return false;
  }
  return true;
}
