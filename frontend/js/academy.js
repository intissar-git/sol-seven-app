// Astronaut Academy: short lessons, illustrations, mini quizzes and a glossary.
import { api } from "./api.js";
import { G, setView } from "./game.js";
import { $, $$, esc, store, toast } from "./ui.js";

const svg = (body) => `<svg viewBox="0 0 300 200" role="img" aria-hidden="true">${body}</svg>`;
const ILLUS = {
  mars: svg(`<circle cx="110" cy="100" r="70" fill="#d4572a"/><ellipse cx="90" cy="80" rx="18" ry="8" fill="#9c3f1c"/><ellipse cx="130" cy="125" rx="24" ry="9" fill="#9c3f1c"/>
    <circle cx="240" cy="100" r="40" fill="#3c7bff"/><path d="M220 85q15-10 30 0t20 15" stroke="#3ddc97" stroke-width="10" fill="none"/>
    <text x="110" y="190" text-anchor="middle" fill="#fff" font-size="14">Mars</text><text x="240" y="160" text-anchor="middle" fill="#fff" font-size="14">Earth (not to scale)</text>`),
  sol: svg(`<circle cx="150" cy="100" r="60" fill="#d4572a"/><path d="M150 40a60 60 0 0 1 0 120z" fill="#1b0d08" opacity=".7"/>
    <circle cx="40" cy="100" r="22" fill="#ffd166"/><text x="150" y="190" text-anchor="middle" fill="#fff" font-size="15">1 sol ≈ 24 h 40 min</text>`),
  rover: svg(`<rect x="70" y="80" width="160" height="40" rx="10" fill="#e8ecf5"/><rect x="90" y="60" width="70" height="20" rx="5" fill="#3c7bff"/>
    <line x1="200" y1="80" x2="210" y2="35" stroke="#cfd8ea" stroke-width="6"/><rect x="195" y="20" width="34" height="20" rx="5" fill="#cfd8ea"/>
    ${[95, 150, 205].map((x) => `<circle cx="${x}" cy="130" r="20" fill="#333a4f" stroke="#9aa6c2" stroke-width="5"/>`).join("")}`),
  oxygen: svg(`<circle cx="80" cy="100" r="40" fill="#bfe9ff"/><text x="80" y="108" text-anchor="middle" font-size="22">CO₂</text>
    <path d="M130 100h50" stroke="#38e1ff" stroke-width="6" marker-end="url(#a)"/><defs><marker id="a" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0 0L8 4L0 8z" fill="#38e1ff"/></marker></defs>
    <circle cx="230" cy="100" r="40" fill="#3ddc97"/><text x="230" y="108" text-anchor="middle" font-size="22">O₂</text><text x="155" y="170" text-anchor="middle" fill="#fff" font-size="14">machine + electricity</text>`),
  water: svg(`<path d="M150 30C120 80 100 105 100 130a50 50 0 0 0 100 0c0-25-20-50-50-100z" fill="#38e1ff"/><ellipse cx="135" cy="125" rx="10" ry="16" fill="#fff" opacity=".5"/>`),
  weather: svg(`<circle cx="60" cy="100" r="45" fill="#ffd166"/><path d="M105 90q60-40 120 0" stroke="#ff6b35" stroke-width="8" fill="none"/><path d="M105 110q60 40 120 0" stroke="#ff6b35" stroke-width="5" fill="none" opacity=".6"/>
    <circle cx="255" cy="100" r="22" fill="#d4572a"/>`),
  radiation: svg(`<rect x="160" y="40" width="40" height="120" rx="8" fill="#9aa6c2"/><circle cx="240" cy="100" r="22" fill="#fff"/><circle cx="244" cy="95" r="10" fill="#38e1ff"/>
    ${[50, 80, 110, 140].map((y) => `<path d="M30 ${y}h120" stroke="#ff4d6d" stroke-width="4" stroke-dasharray="10 6"/>`).join("")}<text x="180" y="185" text-anchor="middle" fill="#fff" font-size="14">shield</text>`),
  solar: svg(`<circle cx="50" cy="50" r="30" fill="#ffd166"/><polygon points="110,150 270,150 240,90 140,90" fill="#1e4fd6" stroke="#bfe9ff" stroke-width="3"/>
    <path d="M75 70l60 30M80 50l70 40" stroke="#ffd166" stroke-width="4"/><text x="190" y="185" text-anchor="middle" fill="#fff" font-size="14">sunlight → electricity</text>`),
  comms: svg(`<circle cx="40" cy="100" r="28" fill="#3c7bff"/><circle cx="265" cy="100" r="20" fill="#d4572a"/>
    <path d="M75 100h160" stroke="#38e1ff" stroke-width="4" stroke-dasharray="8 8"/><text x="150" y="85" text-anchor="middle" fill="#fff" font-size="14">3 to 22 minutes one way</text>`),
};

export const LESSONS = [
  { id: "mars", icon: "🔴", title: "What is Mars?",
    simple: "Mars is the fourth planet from the Sun. It looks red because its dust contains rusty iron. Mars is smaller than Earth and very cold, with thin air.",
    advanced: "Mars is about half as wide as Earth and its gravity is about 38% of Earth's. Its thin atmosphere is about 95% carbon dioxide. It has two small moons, Phobos and Deimos.",
    quiz: { q: "Why does Mars look red?", options: ["It is very hot", "Its dust contains rusty iron (iron oxide)", "It is covered in red plants"], a: 1,
      why: "Iron oxide — rust — gives Martian dust and rocks their reddish color." } },
  { id: "sol", icon: "🌅", title: "What is a Martian sol?",
    simple: "A sol is one day on Mars. It is a little longer than a day on Earth: about 24 hours and 40 minutes.",
    advanced: "A sol lasts 24 h 39 min 35 s. A Mars year is about 687 Earth days. Rover teams count mission days in sols.",
    quiz: { q: "How long is one sol?", options: ["Exactly 12 hours", "A little more than 24 hours", "One Earth week"], a: 1,
      why: "A sol is about 24 hours and 40 minutes, just a bit longer than an Earth day." } },
  { id: "rover", icon: "🚙", title: "What does a rover do?",
    simple: "A rover is a robot car that drives on another world. It takes pictures, studies rocks and sends what it learns back to Earth.",
    advanced: "NASA rovers include Sojourner, Spirit, Opportunity, Curiosity and Perseverance. Perseverance collects rock samples and carried the Ingenuity helicopter to Mars.",
    quiz: { q: "Which NASA rover carried a small helicopter to Mars?", options: ["Perseverance", "Sojourner", "Spirit"], a: 0,
      why: "Perseverance carried Ingenuity, the first aircraft to make a powered, controlled flight on another planet." } },
  { id: "oxygen", icon: "🫁", title: "Why do astronauts need oxygen?",
    simple: "Our bodies need oxygen from the air every minute. Mars air has almost no oxygen, so astronauts must bring it or make it.",
    advanced: "Mars air is mostly carbon dioxide with much less than 1% oxygen. NASA's MOXIE experiment on Perseverance showed that oxygen can be made from Martian CO₂ using electricity.",
    quiz: { q: "What is Mars air mostly made of?", options: ["Oxygen", "Carbon dioxide", "Water vapor"], a: 1,
      why: "About 95% of the thin Martian atmosphere is carbon dioxide, so humans cannot breathe it." } },
  { id: "water", icon: "💧", title: "Why is water important?",
    simple: "Water is for drinking, growing plants and staying clean. On Mars, water is mostly frozen as ice, so explorers will recycle every drop.",
    advanced: "Liquid water cannot last long on the Martian surface because the air is so thin and cold. There is water ice at the poles and under the ground. The International Space Station recycles about 98% of its water.",
    quiz: { q: "Where can we find water on Mars today?", options: ["In big blue oceans", "Mostly as ice at the poles and underground", "There is no water at all"], a: 1,
      why: "Mars has water ice in its polar caps and below the surface in many places." } },
  { id: "weather", icon: "☀️", title: "What is space weather?",
    simple: "Space weather is what the Sun is doing: flashes of light, fast particles and giant clouds of gas flying through space.",
    advanced: "Solar flares, coronal mass ejections (CMEs) and solar energetic particles are tracked by NASA. Earth's magnetic field protects us, but Mars has no global magnetic field and only a thin atmosphere.",
    quiz: { q: "What is a coronal mass ejection (CME)?", options: ["A huge cloud of gas and magnetic field thrown out by the Sun", "A dust storm on Mars", "A type of rocket"], a: 0,
      why: "A CME is a giant eruption of gas and magnetic field from the Sun's outer atmosphere, the corona." } },
  { id: "radiation", icon: "☢️", title: "What is radiation?",
    simple: "Radiation is energy that travels through space, a bit like invisible light. Too much can be harmful, so astronauts stay behind thick shields.",
    advanced: "In space, radiation comes from the Sun and from distant galaxies (cosmic rays). Water, thick walls and even Mars soil (regolith) can help block it. Curiosity's RAD instrument measures radiation on the Martian surface.",
    quiz: { q: "What helps protect astronauts from space radiation?", options: ["Sunglasses", "Thick walls, water or soil around the habitat", "Opening the windows"], a: 1,
      why: "Mass between the crew and space — walls, water tanks or regolith — absorbs much of the radiation." } },
  { id: "solar", icon: "🔆", title: "How do solar panels work?",
    simple: "Solar panels catch sunlight and turn it into electricity. On Mars, dust can cover them, so they need cleaning.",
    advanced: "Solar cells (photovoltaic cells) turn light into electric current. Mars is farther from the Sun, so it gets less than half the sunlight Earth does. Dust ended two solar-powered missions: a giant dust storm for Opportunity, and slowly settling dust for InSight.",
    quiz: { q: "Why can solar power be harder on Mars?", options: ["Mars is closer to the Sun", "Mars gets less sunlight and dust covers panels", "Solar panels melt on Mars"], a: 1,
      why: "Mars is farther from the Sun, and dust storms and settling dust block sunlight." } },
  { id: "comms", icon: "📡", title: "Why is talking to Earth delayed?",
    simple: "Messages travel as radio waves at the speed of light. Mars is so far away that each message takes several minutes to arrive!",
    advanced: "Depending on where the planets are in their orbits, a one-way signal takes about 3 to 22 minutes. NASA's Deep Space Network antennas on Earth and orbiters around Mars carry the messages.",
    quiz: { q: "Why do messages to Mars take minutes?", options: ["The radio is slow to turn on", "Mars is very far away, even for light", "Mars blocks messages at night"], a: 1,
      why: "Even light, the fastest thing there is, needs minutes to cross the huge distance between the planets." } },
];

const GLOSSARY = [
  ["Atmosphere", "The layer of gas around a planet. Mars has a very thin atmosphere."],
  ["CME", "Coronal mass ejection: a huge cloud of gas and magnetic field from the Sun."],
  ["Deep Space Network", "Giant NASA antennas on Earth that talk to faraway spacecraft."],
  ["EVA", "Extravehicular activity: a spacewalk or moonwalk outside the spacecraft or base."],
  ["Habitat", "A home built to keep people safe in a harsh place, like Mars."],
  ["Kp index", "A number from 0 to 9 that shows how disturbed Earth's magnetic field is."],
  ["Microgravity", "The floating feeling astronauts have in orbit."],
  ["MOXIE", "A NASA experiment on Perseverance that made oxygen from Mars air."],
  ["Orbiter", "A spacecraft that circles a planet, like Mars Reconnaissance Orbiter."],
  ["Radiation", "Energy moving through space as waves or tiny particles."],
  ["Regolith", "The loose dust, soil and broken rock covering a planet's surface."],
  ["Rover", "A robot vehicle that explores the surface of another world."],
  ["Sol", "One Martian day: about 24 hours and 40 minutes."],
  ["Solar flare", "A sudden, bright burst of energy from the Sun."],
  ["Solar panel", "A device that turns sunlight into electricity."],
];

function done() { try { return JSON.parse(store.get("mars_lessons_done") || "[]"); } catch { return []; } }

export function renderAcademy() {
  const d = done();
  $("#academy-content").innerHTML = `
    <p class="label-note">Learn real space science, then test yourself! Correct answers count toward your mission goal “Learn real science”.</p>
    <div class="lesson-grid">${LESSONS.map((l) => `<button class="lesson-card ${d.includes(l.id) ? "done" : ""}" data-lesson="${l.id}">
      <span class="l-icon">${l.icon}</span><span class="l-title">${esc(l.title)}</span>
      <span class="muted">${d.includes(l.id) ? "✅ Quiz passed" : "Lesson + quiz"}</span></button>`).join("")}</div>
    <h3 style="margin-top:2rem">📖 Glossary</h3>
    <dl class="glossary">${GLOSSARY.map(([t, def]) => `<div><dt>${esc(t)}</dt><dd>${esc(def)}</dd></div>`).join("")}</dl>`;
  $$("[data-lesson]").forEach((b) => b.onclick = () => openLesson(b.dataset.lesson));
}

function openLesson(id) {
  const l = LESSONS.find((x) => x.id === id);
  const mode = G.view ? G.view.state.mode : "junior";
  const text = mode === "explorer" ? l.simple : `${l.simple}</p><p>${l.advanced}`;
  $("#academy-content").innerHTML = `<button class="btn btn-ghost btn-sm" id="back-lessons">← All lessons</button>
    <div class="lesson-view" style="margin-top:1rem">
      <div class="panel"><h2>${l.icon} ${esc(l.title)}</h2><p style="font-size:1.1rem">${text}</p>
        <div class="lesson-illus">${ILLUS[l.id]}</div></div>
      <div class="panel"><h3>🧠 Mini quiz</h3><p style="font-size:1.1rem"><strong>${esc(l.quiz.q)}</strong></p>
        <div class="quiz-opts">${l.quiz.options.map((o, i) => `<button class="quiz-opt" data-opt="${i}">${"ABC"[i]}. ${esc(o)}</button>`).join("")}</div>
        <div id="quiz-feedback" aria-live="polite"></div></div>
    </div>`;
  $("#back-lessons").onclick = renderAcademy;
  $$("[data-opt]").forEach((b) => b.onclick = () => answer(l, Number(b.dataset.opt)));
}

async function answer(l, i) {
  const correct = i === l.quiz.a;
  $$("[data-opt]").forEach((b) => {
    b.disabled = true;
    const n = Number(b.dataset.opt);
    if (n === l.quiz.a) b.classList.add("right");
    else if (n === i) b.classList.add("wrong");
  });
  $("#quiz-feedback").innerHTML = `<div class="feedback ${correct ? "ok" : "no"}">${correct ? "🎉 Correct!" : "Not quite — good try!"} ${esc(l.quiz.why)}</div>
    <div class="btn-row"><button class="btn btn-ghost" id="retry">Try again</button><button class="btn btn-primary" id="next-lesson">Next lesson →</button></div>`;
  $("#retry").onclick = () => openLesson(l.id);
  $("#next-lesson").onclick = () => { const k = LESSONS.findIndex((x) => x.id === l.id); openLesson(LESSONS[(k + 1) % LESSONS.length].id); };
  if (correct) {
    const d = done();
    if (!d.includes(l.id)) { d.push(l.id); store.set("mars_lessons_done", JSON.stringify(d)); }
  }
  if (G.view) {
    try { setView(await api.quiz(G.view.mission_id, l.id, correct)); if (correct) toast("🎓 Learning goal progress saved!"); }
    catch (e) { toast(e.message); }
  }
}
