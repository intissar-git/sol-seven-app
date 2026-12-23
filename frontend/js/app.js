// App bootstrap: loads game metadata, wires navigation, tutorial and global actions.
import { api } from "./api.js";
import { G, startMission, resumeMission, choose, endSol, showResourceInfo, requireMission, onUpdate } from "./game.js";
import { renderRover } from "./rover.js";
import { renderPhotos } from "./photos.js";
import { renderAcademy } from "./academy.js";
import { initEarth, renderEarth } from "./earth.js";
import { renderTwin, renderReport, replay } from "./twin.js";
import { $, showScreen, goBack, toast, closeModal, store, landingArt } from "./ui.js";

const TUTORIAL = {
  explorer: [
    ["🧑‍🚀", "Hi Commander! You are in charge of a pretend base on Mars for <strong>7 days</strong>. A Mars day is called a <strong>sol</strong>."],
    ["📊", "On the left you see 5 bars: <strong>energy, oxygen, water, food and protection</strong>. Keep them out of the red!"],
    ["🃏", "Every sol something happens. Pick a card! Each choice helps something and costs something."],
    ["🚙", "After your choice, you can drive the <strong>rover</strong> to discover real facts about Mars."],
    ["🌙", "When you are ready, press <strong>End sol</strong>. Have fun and good luck!"],
  ],
  junior: [
    ["🧑‍🚀", "Welcome, Junior Engineer! Your mission: keep the simulated outpost running for <strong>seven Martian sols</strong>."],
    ["📊", "Watch your five resources. They are linked: oxygen and clean water need <strong>energy</strong>, and the greenhouse needs <strong>water and light</strong>."],
    ["🃏", "Each sol brings a challenge with 3 choices. The numbers show what changes right away. No choice is perfect: compare the trade-offs!"],
    ["🚙", "Use the rover once per sol to explore. New places give research points. You need 2 research points."],
    ["📷", "Visit Mars Photos to see real pictures taken by NASA rovers and orbiters. Ready?"],
  ],
  commander: [
    ["🎖️", "Commander, you lead a simulated outpost for <strong>seven sols</strong> with tighter supplies than other levels."],
    ["📈", "Your dashboard shows an <strong>end-of-sol forecast</strong> computed from the simulation rules (solar output, consumption, recycling)."],
    ["☀️", "One sol brings a solar activity alert inspired by a <strong>real NASA DONKI event</strong>. Interpret the data, but remember it was not measured at Mars."],
    ["🔬", "Balance safety and science: research missions cost oxygen and energy. Low protection makes risks worse."],
    ["👯", "After the mission, the <strong>Mission Twin</strong> replays the same sols with another strategy. Good luck!"],
  ],
};
let tutStep = 0;
const loadingStartedAt = performance.now();
const minimumLoadingDuration = 1600;

function renderTutorial() {
  const steps = TUTORIAL[G.view.state.mode];
  const [icon, text] = steps[tutStep];
  $("#tutorial-step").innerHTML = `<div class="tut-icon">${icon}</div><p>${text}</p>`;
  $("#tut-dots").innerHTML = steps.map((_, i) => `<span class="${i === tutStep ? "on" : ""}"></span>`).join("");
  $("#tut-next").textContent = tutStep === steps.length - 1 ? "🚀 Start mission!" : "Next →";
}

const NAV = {
  command: () => showScreen("command"),
  rover: () => { renderRover(); showScreen("rover"); },
  photos: () => { renderPhotos(); showScreen("photos"); },
  academy: () => { renderAcademy(); showScreen("academy"); },
  earth: () => { renderEarth(); showScreen("earth"); },
  twin: () => { renderTwin(); showScreen("twin"); },
};
const NEEDS_MISSION = ["command", "rover", "earth", "twin"];

function navigate(target) {
  if (NEEDS_MISSION.includes(target) && !requireMission(target)) return;
  NAV[target]();
}

const ACTIONS = {
  "go-landing": () => { refreshResume(); showScreen("landing"); },
  "go-age": () => showScreen("age"),
  "go-command": () => navigate("command"),
  "open-photos": () => navigate("photos"),
  "open-academy": () => navigate("academy"),
  back: () => goBack(G.view ? "command" : "landing"),
  resume: async () => {
    try { await resumeMission(); showScreen(G.view.state.phase === "complete" ? "report" : "command"); if (G.view.state.phase === "complete") renderReport(); toast("Welcome back, Commander!"); }
    catch (e) { store.del("mars_mission_id"); refreshResume(); toast("Could not resume: " + e.message); }
  },
  "tut-next": () => {
    const steps = TUTORIAL[G.view.state.mode];
    if (tutStep < steps.length - 1) { tutStep++; renderTutorial(); } else showScreen("command");
  },
  "tut-prev": () => { if (tutStep > 0) { tutStep--; renderTutorial(); } },
  "tut-skip": () => showScreen("command"),
  "end-sol": () => endSol(),
  "close-modal": () => {
    closeModal();
    if (G.view && G.view.state.phase === "complete" && $("#screen-command").classList.contains("active")) toast("Mission over! Open your report 📋");
  },
  "open-report": () => { if (requireMission("report")) { renderReport(); showScreen("report"); } },
  replay: () => replay(),
};

function refreshResume() {
  $("#btn-resume").classList.toggle("hidden", !store.get("mars_mission_id"));
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-action],[data-nav],[data-mode],[data-choice],[data-res-info]");
  if (!t || t.disabled) return;
  if (t.dataset.action) return ACTIONS[t.dataset.action] && ACTIONS[t.dataset.action]();
  if (t.dataset.nav) { closeModal(); return navigate(t.dataset.nav); }
  if (t.dataset.choice) { t.closest(".choices").querySelectorAll("button").forEach((b) => (b.disabled = true)); return choose(t.dataset.choice); }
  if (t.dataset.resInfo) return showResourceInfo(t.dataset.resInfo);
  if (t.dataset.mode) {
    try {
      t.disabled = true;
      await startMission(t.dataset.mode);
      tutStep = 0; renderTutorial(); showScreen("tutorial");
    } catch (err) { toast(err.message); } finally { t.disabled = false; }
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").classList.contains("hidden")) ACTIONS["close-modal"](); });
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") ACTIONS["close-modal"](); });

// Keep secondary screens in sync when the mission changes.
onUpdate(() => {
  if ($("#screen-rover").classList.contains("active")) renderRover();
});

async function init() {
  $("#landing-art").innerHTML = landingArt();
  refreshResume();
  initEarth();
  try {
    G.meta = await api.meta();
  } catch (e) {
    toast("⚠️ " + e.message, 8000);
  }
  const remainingLoadingTime = minimumLoadingDuration - (performance.now() - loadingStartedAt);
  if (remainingLoadingTime > 0) {
    await new Promise((resolve) => setTimeout(resolve, remainingLoadingTime));
  }
  showScreen("landing", { push: false });
}
init();
