// Mission Report and Mission Twin (strategy comparison) with Chart.js.
import { api } from "./api.js";
import { G, setView } from "./game.js";
import { $, $$, esc, loading, errorBox, showScreen, toast, RES_META } from "./ui.js";

const charts = {};
const COLORS = { energy: "#ffc145", oxygen: "#38e1ff", water: "#38bdf8", food: "#4ade80", protection: "#ff6b35" };

function chart(id, config) {
  if (charts[id]) charts[id].destroy();
  const el = document.getElementById(id);
  if (!el) return;
  if (!window.Chart) {
    el.replaceWith(Object.assign(document.createElement("div"), { className: "empty", textContent: "Charts could not load (Chart.js comes from the internet). The numbers are listed in the tables on this page." }));
    return;
  }
  Chart.defaults.color = "#a9b8de";
  Chart.defaults.font.family = "Nunito, sans-serif";
  charts[id] = new Chart(el, config);
}

const axes = { y: { min: 0, max: 100, grid: { color: "rgba(255,255,255,.07)" } }, x: { grid: { color: "rgba(255,255,255,.04)" } } };

/* ---------------- Report ---------------- */
export async function renderReport() {
  const box = $("#report-content");
  box.innerHTML = loading("Writing your mission report…");
  try {
    const r = await api.report(G.view.mission_id);
    const ok = r.result.survived;
    const labels = r.history.map((h) => (h.sol === 0 ? "Start" : `Sol ${h.sol}`));
    box.innerHTML = `<div class="report-grid">
      <div class="panel result-hero full"><div class="big">${ok ? "🏆" : "🛟"}</div>
        <h2>${ok ? "Mission complete!" : "Mission ended early"}</h2><p class="muted">${esc(r.result.reason)} · ${esc(G.meta.modes[r.mode].label)}</p>
        <div class="stars-row" aria-label="${r.result.stars} out of 3 stars">${"⭐".repeat(r.result.stars)}${"☆".repeat(3 - r.result.stars)}</div>
        <div class="btn-row" style="justify-content:center"><button class="btn btn-cyan" data-nav="twin">👯 Compare with Mission Twin</button>
          <button class="btn btn-primary" data-action="replay">🔁 Replay this mission</button>
          <button class="btn btn-ghost" data-action="go-age">🚀 New mission</button></div></div>
      <div class="panel full"><h3>Resource history</h3><div class="resource-chart-container"><div class="chart-box"><canvas id="ch-history" aria-label="Resource levels for each sol"></canvas></div></div>
        <details style="margin-top:.6rem"><summary>Show the numbers</summary><div style="overflow-x:auto"><table class="compare-table resource-table"><thead><tr><th></th>${labels.map((l) => `<th>${esc(l)}</th>`).join("")}</tr></thead><tbody>
        ${Object.keys(RES_META).map((k) => `<tr><td>${RES_META[k].icon} ${RES_META[k].name}</td>${r.history.map((h) => `<td>${h[k]}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details></div>
      <div class="panel report-half"><h3>Mission objectives</h3><ul class="objectives">${r.objectives.map((o) => `<li class="${o.done ? "done" : ""}"><span class="check">${o.done ? "✓" : ""}</span><span>${esc(o.label)}<small>${esc(o.progress)}</small></span></li>`).join("")}</ul></div>
      <div class="panel report-half"><h3>Lessons learned</h3><ul class="reasons">${r.lessons.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>
      <div class="panel report-decisions"><h3>Decisions taken</h3><ul class="timeline">${r.decisions.map((d) => `<li><strong>Sol ${d.sol}: ${esc(d.event_title)}</strong><br>${esc(d.choice_label)}<br><small class="muted">${esc(d.why)}</small></li>`).join("")}</ul></div>
      <div class="panel report-discoveries"><h3>Discoveries (${r.discoveries.length}) · Research points: ${r.research}</h3>
        ${r.discoveries.length ? `<ul class="timeline">${r.discoveries.map((d) => `<li><strong>${esc(d.sample)}</strong> — ${esc(d.name)} <span class="tag tag-game">inspired by ${esc(d.inspired_by)}</span><br><small><span class="tag tag-real">Real science</span> ${esc(d.fact)}</small></li>`).join("")}</ul>` : `<div class="empty">No rover discoveries this time. Try exploring next mission!</div>`}
        <div class="discovery-certificate"><span class="discovery-seal" aria-hidden="true">🪨</span><div><strong>Martian field notes</strong><small>${r.discoveries.length} samples recorded · ${r.research} research points</small></div></div></div>
      <p class="report-disclaimer full">All resource numbers are simulated game values.</p></div>`;
    chart("ch-history", { type: "line", data: { labels, datasets: Object.keys(RES_META).map((k) => ({
      label: RES_META[k].name,
      data: r.history.map((h) => h[k]),
      borderColor: COLORS[k],
      backgroundColor: COLORS[k],
      borderWidth: 3,
      pointRadius: 3,
      pointBackgroundColor: COLORS[k],
      pointBorderColor: "#e0f2fe",
      pointBorderWidth: 1.5,
      tension: 0.3,
    })) },
      options: { responsive: true, maintainAspectRatio: false, scales: axes },
      plugins: [{
        id: "resource-history-glow",
        beforeDatasetDraw(chartInstance) {
          chartInstance.ctx.save();
          chartInstance.ctx.filter = "drop-shadow(0 0 3px rgba(56, 189, 248, 0.4))";
        },
        afterDatasetDraw(chartInstance) {
          chartInstance.ctx.restore();
        },
      }] });
  } catch (e) { box.innerHTML = errorBox(e.message); }
}

/* ---------------- Twin ---------------- */
let strategy = "cautious";
export async function renderTwin() {
  const box = $("#twin-content");
  if (G.view.state.phase !== "complete") {
    box.innerHTML = `<div class="panel center-panel"><h3>Finish your mission first</h3><p>After seven sols, your Mission Twin will replay the exact same events with a different strategy so you can compare.</p>
      <button class="btn btn-primary" data-nav="command">Back to base</button></div>`;
    return;
  }
  box.innerHTML = loading("Your Mission Twin is replaying the same seven sols…");
  try {
    const t = await api.twin(G.view.mission_id, strategy);
    const A = t.player, B = t.twin;
    const labels = A.history.map((h) => (h.sol === 0 ? "Start" : `Sol ${h.sol}`));
    const rows = [
      ["Survived", A.survived ? "✅ Yes" : "❌ No", B.survived ? "✅ Yes" : "❌ No", null],
      ["Energy used by actions", A.energy_used, B.energy_used, "low"],
      ["Water used by actions", A.water_used, B.water_used, "low"],
      ["Lowest oxygen level", A.min_oxygen, B.min_oxygen, "high"],
      ["Research points", A.research, B.research, "high"],
      ["Discoveries", A.discoveries, B.discoveries, "high"],
      ["Objectives completed", `${A.objectives_done}/5`, `${B.objectives_done}/5`, null],
      ...Object.keys(RES_META).map((k) => [`Final ${RES_META[k].name.toLowerCase()}`, A.final[k], B.final[k], "high"]),
    ];
    const win = (a, b, better) => (better === "high" ? a > b : better === "low" ? a < b : false);
    const reasonCards = t.reasons.map((reason) => {
      const decision = reason.match(/^Sol (\d+) \((.*?)\):\s*(.*)$/);
      const delta = reason.match(/and kept (\d+) (more|less) ([^.]+)\.$/);
      const research = reason.match(/^(You|The twin) did more research/);
      let detail = decision ? decision[3] : reason;
      let deltaLabel = "";
      let deltaTone = "";
      if (delta) {
        detail = detail.replace(/ and kept \d+ (?:more|less) [^.]+\.$/, ".");
        deltaLabel = `Twin Δ ${delta[2] === "more" ? "+" : "−"}${delta[1]} ${delta[3]}`;
        deltaTone = delta[2] === "more" ? "positive" : "negative";
      } else if (research) {
        const playerLeads = research[1] === "You";
        deltaLabel = `Research Δ ${playerLeads ? "+" : "−"}${Math.abs(A.research - B.research)}`;
        deltaTone = playerLeads ? "positive" : "negative";
      }
      const heading = decision ? `Sol ${decision[1]} · ${decision[2]}` : "Mission summary";
      return `<article class="explanation-card"><strong>${esc(heading)}</strong>
        ${deltaLabel ? `<span class="stat-delta ${deltaTone}">${esc(deltaLabel)}</span>` : ""}
        <p>${esc(detail)}</p></article>`;
    });
    box.innerHTML = `
      <p class="label-note">Strategy A is <strong>you</strong>. Strategy B is an automatic “twin” that faced exactly the same events.
        ${esc(t.disclaimer)}</p>
      <div class="strategy-switcher">${Object.entries(G.meta.strategies).map(([k, d]) => `<button class="btn btn-sm ${k === strategy ? "btn-cyan active" : "btn-ghost"}" data-strat="${k}" title="${esc(d)}">Twin: ${esc(k)}</button>`).join("")}</div>
      <p><strong>Twin strategy:</strong> ${esc(t.policy_description)}</p>
      <div class="twin-grid">
        <div class="panel"><h3>⚡ Energy over time</h3><div class="chart-box"><canvas id="ch-energy"></canvas></div></div>
        <div class="panel"><div class="resource-chart-header"><h3>🫁 Oxygen & 💧 water over time</h3>
          <div class="resource-metric-controls" role="group" aria-label="Choose a resource metric">
            <button type="button" class="resource-metric-toggle" data-resource-metric="Oxygen" aria-pressed="true">Oxygen</button>
            <button type="button" class="resource-metric-toggle" data-resource-metric="Water" aria-pressed="false">Water</button>
          </div></div>
          <div class="chart-box"><canvas id="ch-ow" aria-label="Oxygen levels for You and the Mission Twin"></canvas></div></div>
        <div class="panel"><h3>📊 Side by side</h3>
          <p class="winner-legend"><span aria-hidden="true"></span>Highlighted values mark the more favorable outcome</p>
          <div style="overflow-x:auto"><table class="compare-table"><thead><tr><th></th><th>A · You</th><th>B · Twin</th></tr></thead><tbody>
          ${rows.map(([n, a, b, better]) => `<tr><td>${esc(n)}</td><td class="${win(a, b, better) ? "win" : ""}">${esc(a)}</td><td class="${win(b, a, better) ? "win" : ""}">${esc(b)}</td></tr>`).join("")}
        </tbody></table></div></div>
        <div class="panel"><h3>🤔 Why are the results different?</h3><div class="explanation-cards">${reasonCards.join("")}</div></div>
        <section class="panel full decisions-section"><h3>Decisions compared</h3><ul class="timeline compare-timeline">${A.decisions.map((d, i) => {
          const userChoice = d.choice;
          const twinDecision = B.decisions[i];
          const twinChoice = twinDecision ? twinDecision.choice : "—";
          const split = Boolean(twinDecision) && userChoice !== twinChoice;
          return `<li class="timeline-step${split ? " split-decision" : ""}"><div><strong>Sol ${d.sol}: ${esc(d.event)}</strong>
            ${split ? `<span class="split-tag">Split Decision</span>` : ""}</div>A: ${esc(userChoice)}<br>B: ${esc(twinChoice)}</li>`;
        }).join("")}</ul></section>
        <div class="panel full"><h3>🔬 Science & safety score</h3>
          <p class="muted">Each metric keeps its own units; compare A and B within each card.</p>
          <div class="score-card-grid">${[
            ["Research points", A.research, B.research],
            ["Discoveries", A.discoveries, B.discoveries],
            ["Objectives done", A.objectives_done, B.objectives_done],
            ["Lowest oxygen", A.min_oxygen, B.min_oxygen],
          ].map(([label, a, b]) => `<article class="score-card"><h4>${esc(label)}</h4>
            <div class="score-card-values"><span><small>A · You</small><strong>${esc(a)}</strong></span>
              <span><small>B · Twin</small><strong>${esc(b)}</strong></span></div></article>`).join("")}</div>
        </div>
      </div>
      <div class="btn-row" style="justify-content:center"><button class="btn btn-primary btn-xl twin-replay" data-action="replay">🔁 Replay with a new strategy</button></div>`;
    $$("[data-strat]", box).forEach((b) => b.onclick = () => { strategy = b.dataset.strat; renderTwin(); });
    const twinLabels = B.history.map((h) => (h.sol === 0 ? "Start" : `Sol ${h.sol}`));
    const L = labels.length >= twinLabels.length ? labels : twinLabels;
    chart("ch-energy", { type: "line", data: { labels: L, datasets: [
      { label: "A · You", data: A.history.map((h) => h.energy), borderColor: "#ff6b35", backgroundColor: "#ff6b35", tension: 0.3 },
      { label: "B · Twin", data: B.history.map((h) => h.energy), borderColor: "#38e1ff", backgroundColor: "#38e1ff", borderDash: [6, 4], tension: 0.3 }] },
      options: { responsive: true, maintainAspectRatio: false, scales: axes } });
    let selectedMetric = "Oxygen";
    chart("ch-ow", { type: "line", data: { labels: L, datasets: [
      { label: "Oxygen A", data: A.history.map((h) => h.oxygen), borderColor: "#ff6b35", tension: 0.3 },
      { label: "Oxygen B", data: B.history.map((h) => h.oxygen), borderColor: "#38e1ff", borderWidth: 2.5, borderDash: [6, 4], tension: 0.3 },
      { label: "Water A", data: A.history.map((h) => h.water), borderColor: "#ffc145", hidden: true, tension: 0.3 },
      { label: "Water B", data: B.history.map((h) => h.water), borderColor: "#3c7bff", borderWidth: 2.5, borderDash: [6, 4], hidden: true, tension: 0.3 }] },
      options: { responsive: true, maintainAspectRatio: false, scales: axes, plugins: {
        legend: { labels: { filter: (item, data) => data.datasets[item.datasetIndex].label.startsWith(selectedMetric) } },
      } },
      plugins: [{
        id: "comparison-line-glow",
        beforeDatasetDraw(chartInstance, args) {
          const label = chartInstance.data.datasets[args.index].label;
          if (label === "Oxygen B" || label === "Water B") {
            chartInstance.ctx.save();
            chartInstance.ctx.filter = "drop-shadow(0 0 3px rgba(56, 189, 248, 0.4))";
          }
        },
        afterDatasetDraw(chartInstance, args) {
          const label = chartInstance.data.datasets[args.index].label;
          if (label === "Oxygen B" || label === "Water B") chartInstance.ctx.restore();
        },
      }] });
    const metricButtons = $$("[data-resource-metric]", box);
    const resourceChart = charts["ch-ow"];
      if (resourceChart && resourceChart.canvas === document.getElementById("ch-ow")) {
      metricButtons.forEach((button) => {
        button.onclick = () => {
          selectedMetric = button.dataset.resourceMetric;
          metricButtons.forEach((toggle) => toggle.setAttribute("aria-pressed", String(toggle === button)));
          resourceChart.data.datasets.forEach((dataset) => {
            dataset.hidden = !dataset.label.startsWith(selectedMetric);
          });
          resourceChart.canvas.setAttribute("aria-label", `${selectedMetric} levels for You and the Mission Twin`);
          resourceChart.update();
        };
      });
    } else {
      metricButtons.forEach((button) => { button.disabled = true; });
    }
  } catch (e) { box.innerHTML = errorBox(e.message); }
}

export async function replay() {
  try {
    const v = await api.replay(G.view.mission_id);
    G.lastOutcome = null; G.lastDiscovery = null;
    setView(v);
    toast("🔁 Same events, new choices. Good luck, Commander!");
    showScreen("command");
  } catch (e) { toast(e.message); }
}
