"""
Game engine for SOL SEVEN.

Everything here is a SIMULATION for learning. Numbers are simplified game
values (0-100 "levels"), not real engineering figures.

The engine is pure: functions take a state dict and return/modify it, with no
database or network access, so it is easy to test (see tests/test_game_engine.py)
and easy to replay for the Mission Twin.

--------------------------------------------------------------------------
SIMULATION RULES (applied at the end of every sol, see `end_sol`)
--------------------------------------------------------------------------
Let c = the mode's consumption factor (Explorer 0.7, Junior 1.0, Commander 1.15).

ENERGY     + 16 x solar_factor        (solar panels; dust storms lower solar_factor)
           - 20 x c                   (heaters, life support, computers)
OXYGEN     - 10 x c                   (4 crew members breathing)
           + 8 if energy >= 15, else +2  (oxygen generator needs electricity)
WATER      - 8 x c                    (drinking, cooking, washing)
           + 5 if energy >= 10        (water recycler recovers used water)
FOOD       - 7 x c                    (crew meals)
           + 4 if water >= 25 and energy >= 15  (greenhouse needs water and light)
PROTECTION - 2                        (dust and tiny meteorites wear the habitat)
           - maintenance_debt         (postponed repairs make it worse)

All levels are clamped to 0..100.
CRITICAL  : level <= 20 triggers an alert.
FAILURE   : oxygen, water or food at 0 ends the mission (crew returns to the lander).
ENERGY 0  : generators stop (the "if energy >= ..." bonuses above are lost),
            heaters run in emergency mode: protection -6 and oxygen -4 extra.
PROTECTION below 40 makes risky choices during space-weather events 50% worse.

These rules intentionally make every resource depend on another one
(energy -> oxygen/water -> food) so children learn that systems are linked.
"""
import copy
import random

RESOURCES = ["energy", "oxygen", "water", "food", "protection"]
START_LEVELS = {"energy": 75, "oxygen": 80, "water": 75, "food": 75, "protection": 80}
CRITICAL = 20
TOTAL_SOLS = 7

MODES = {
    "explorer": {"label": "Explorer (7-9)", "consumption": 0.7, "choices": 2, "research_goal": 2},
    "junior": {"label": "Junior Engineer (10-11)", "consumption": 1.0, "choices": 3, "research_goal": 2},
    "commander": {"label": "Mission Commander (12)", "consumption": 1.15, "choices": 3, "research_goal": 2},
}

RESOURCE_INFO = {
    "energy": "Electricity from solar panels powers heaters, computers and the machines that make oxygen and clean water.",
    "oxygen": "People need oxygen to breathe. Mars air is about 95% carbon dioxide, so the base must make its own oxygen.",
    "water": "Water is for drinking, growing food and can even be split to make oxygen. Recycling saves almost every drop.",
    "food": "Food comes from supplies brought from Earth and from a small greenhouse inside the habitat.",
    "protection": "The habitat walls protect the crew from cold, dust and space radiation. Repairs keep them strong.",
}

# ---------------------------------------------------------------------------
# EVENTS. Each choice has: delta (immediate resource change), optional
# research points, optional modifier changes, and a "why" lesson.
# No choice is always best: each one costs something.
# ---------------------------------------------------------------------------
EVENTS = {
    "energy_shortage": {
        "title": "Power is running low",
        "icon": "⚡",
        "category": "energy",
        "simple": "Our base needs more energy. What should we do?",
        "advanced": "Battery reserves are dropping faster than the panels can recharge them. "
                    "Choose between a long-term investment and a short-term saving.",
        "choices": [
            {"id": "panels", "label": "Install extra solar panels",
             "simple": "Build more panels. Hard work now, more power later!",
             "delta": {"energy": -5, "oxygen": -4}, "modifiers": {"solar_bonus": 0.25},
             "why": "Building takes a spacewalk (uses suit oxygen) but every future sol produces more electricity."},
            {"id": "save", "label": "Turn off non-essential systems",
             "simple": "Switch off extra lights and machines to save power.",
             "delta": {"energy": 12, "food": -4},
             "why": "Saving power works right away, but dimmer greenhouse lights mean plants grow less food."},
            {"id": "scout", "label": "Send the rover to find a sunnier spot",
             "simple": "The rover looks for a place with more sunshine.",
             "delta": {"energy": -6}, "research": 1, "modifiers": {"solar_bonus": 0.1},
             "why": "Exploring costs rover power but teaches us about the terrain and finds a better panel site."},
        ],
    },
    "dust_storm": {
        "title": "Dust storm approaching",
        "icon": "🌪️",
        "category": "energy",
        "simple": "A big dust storm is coming! Dust blocks sunlight from our solar panels.",
        "advanced": "Orbital weather imagery (simulated) shows a regional dust storm. Dust in the air "
                    "reduces sunlight reaching the panels for about two sols.",
        "choices": [
            {"id": "clean", "label": "Clean the panels after the storm",
             "simple": "Go outside and wipe the dust off the panels.",
             "delta": {"oxygen": -5}, "modifiers": {"dust_sols": 1},
             "why": "A cleaning spacewalk uses oxygen, but the panels recover faster (only 1 dusty sol)."},
            {"id": "wait", "label": "Stay inside and save power",
             "simple": "Wait inside until the storm is over.",
             "delta": {"energy": 6}, "modifiers": {"dust_sols": 2},
             "why": "Nobody goes outside, but dusty panels make less power for two sols."},
            {"id": "cover", "label": "Fold the panels and protect them",
             "simple": "Fold the panels away like an umbrella.",
             "delta": {"energy": -4, "protection": 6}, "modifiers": {"dust_sols": 1},
             "why": "Folding uses power and stops charging, but the panels and habitat take less damage."},
        ],
    },
    "water_conservation": {
        "title": "Water recycler warning",
        "icon": "💧",
        "category": "water",
        "simple": "The water recycler is getting tired. How do we keep enough water?",
        "advanced": "Recovery efficiency of the water recycling system is dropping. On a real space "
                    "station, most water is recycled, so losing efficiency matters.",
        "choices": [
            {"id": "ration", "label": "Use less water for a while",
             "simple": "Shorter washes and careful drinking.",
             "delta": {"water": 12, "food": -3},
             "why": "Saving water is free, but the greenhouse also gets less water."},
            {"id": "ice", "label": "Send the rover to collect ice",
             "simple": "The rover digs up frozen water from the ground.",
             "delta": {"energy": -10, "water": 20}, "research": 1,
             "why": "Mars has water ice under the surface in some places. Digging needs lots of energy."},
            {"id": "repair", "label": "Repair the recycler",
             "simple": "Fix the machine so it cleans water better.",
             "delta": {"energy": -6, "water": 8, "protection": 2},
             "why": "Repairs cost energy but fix the cause of the problem."},
        ],
    },
    "rover_malfunction": {
        "title": "Rover wheel problem",
        "icon": "🛞",
        "category": "rover",
        "simple": "Our rover has a damaged wheel! How do we fix it?",
        "advanced": "Rover telemetry (simulated) reports high motor current on one wheel. "
                    "Real rovers have had wheel damage from sharp rocks.",
        "choices": [
            {"id": "eva_fix", "label": "Repair it with a spacewalk",
             "simple": "Astronauts go outside and fix the wheel.",
             "delta": {"oxygen": -5, "energy": -3},
             "why": "Fast and complete, but spacewalks use oxygen and power."},
            {"id": "software", "label": "Send a software fix",
             "simple": "Teach the rover to drive more gently.",
             "delta": {"energy": -4}, "modifiers": {"rover_extra_cost": 3},
             "why": "No spacewalk needed, but careful driving makes every future trip cost more energy."},
            {"id": "park", "label": "Park the rover for now",
             "simple": "Let the rover rest for two sols.",
             "delta": {}, "modifiers": {"rover_disabled_sols": 2},
             "why": "Costs nothing today, but we cannot explore for two sols."},
        ],
    },
    "habitat_maintenance": {
        "title": "Habitat wall needs repair",
        "icon": "🛠️",
        "category": "protection",
        "simple": "A habitat wall has a crack. How do we keep the crew safe?",
        "advanced": "A pressure check finds a small weakness in one habitat panel. "
                    "Habitat walls protect against low pressure, cold and some radiation.",
        "choices": [
            {"id": "patch", "label": "Patch the wall now",
             "simple": "Fix the crack right away.",
             "delta": {"protection": 15, "energy": -5, "oxygen": -3},
             "why": "Fixing early is safer, and uses some energy and oxygen."},
            {"id": "postpone", "label": "Do it later",
             "simple": "Wait and fix it another day.",
             "delta": {}, "modifiers": {"maintenance_debt": 4},
             "why": "Saves resources today, but the habitat wears out faster every sol until repaired."},
            {"id": "regolith", "label": "Cover the habitat with Mars soil",
             "simple": "Pile up red soil (regolith) around the walls like a shield.",
             "delta": {"protection": 22, "energy": -10, "food": -3},
             "why": "Thick soil is a great shield. Scientists study this idea, but digging is hard work."},
        ],
    },
    "solar_activity": {
        "title": "Solar activity alert",
        "icon": "☀️",
        "category": "space_weather",
        "simple": "The Sun is very active! Space weather can bring radiation. What do we do?",
        "advanced": "Space-weather forecasters track flares and coronal mass ejections from the Sun. "
                    "Mars has no global magnetic field and a thin atmosphere, so explorers must plan for radiation.",
        "space_weather": True,
        "choices": [
            {"id": "shelter", "label": "Move the crew to the shelter",
             "simple": "Everyone goes to the safest room.",
             "delta": {"energy": -6, "protection": 4},
             "why": "Staying behind extra shielding is safest. Running the shelter uses power and work stops."},
            {"id": "postpone_eva", "label": "Postpone the spacewalk",
             "simple": "Do the outdoor work another day.",
             "delta": {"energy": -2, "food": -3},
             "why": "Indoors is safer than outside. The schedule slips, so the crew works extra later."},
            {"id": "continue", "label": "Keep working outside",
             "simple": "Finish the outdoor science job now.",
             "delta": {"protection": -15}, "research": 1, "risk": True,
             "why": "We finish the science, but the crew is less protected. With weak walls the effect is worse."},
        ],
    },
    "food_delay": {
        "title": "Greenhouse growing slowly",
        "icon": "🥬",
        "category": "food",
        "simple": "The greenhouse plants are growing too slowly. How do we get enough food?",
        "advanced": "Lettuce and other crops have been grown on the International Space Station. "
                    "Plants need light, water and the right temperature.",
        "choices": [
            {"id": "lights", "label": "Turn on stronger grow lights",
             "simple": "More light helps plants grow.",
             "delta": {"energy": -10, "food": 14},
             "why": "Plants turn light into food, but lights use a lot of electricity."},
            {"id": "rations", "label": "Use stored food carefully",
             "simple": "Eat from our packed supplies, a little at a time.",
             "delta": {"food": 6, "water": -2},
             "why": "Careful planning stretches supplies, but dried space food needs water added before eating."},
            {"id": "hydroponics", "label": "Try a water-based garden experiment",
             "simple": "Grow plants in water instead of soil!",
             "delta": {"water": -8, "food": 10}, "research": 1,
             "why": "Hydroponics grows plants without soil. It is a real experiment but uses water."},
        ],
    },
    "comm_interruption": {
        "title": "Message link to Earth lost",
        "icon": "📡",
        "category": "communication",
        "simple": "We cannot send messages to Earth! What should we try?",
        "advanced": "Communication with Earth can be blocked when the Sun is between the planets "
                    "(solar conjunction) or when equipment fails. Orbiters can relay messages.",
        "choices": [
            {"id": "relay", "label": "Use an orbiter as a relay",
             "simple": "Bounce the message off a spacecraft flying around Mars.",
             "delta": {"energy": -4},
             "why": "Real Mars rovers send most of their data through orbiters. It costs a little power."},
            {"id": "wait", "label": "Wait for the link to return",
             "simple": "Be patient and try again later.",
             "delta": {}, "modifiers": {"comm_blackout_sols": 2},
             "why": "Free, but Earth cannot help us for two sols."},
            {"id": "antenna", "label": "Fix the antenna outside",
             "simple": "Go outside and point the antenna again.",
             "delta": {"oxygen": -4, "protection": 2},
             "why": "Fixes the link now. A spacewalk always uses oxygen."},
        ],
    },
    "discovery": {
        "title": "Strange rocks spotted!",
        "icon": "🪨",
        "category": "science",
        "simple": "The cameras saw interesting layered rocks. Let's investigate!",
        "advanced": "Layered rocks can record ancient water. Rovers like Perseverance collect rock "
                    "samples so scientists can study them.",
        "choices": [
            {"id": "rover", "label": "Send the rover",
             "simple": "The rover drives over and takes a sample.",
             "delta": {"energy": -8}, "research": 1,
             "why": "Rovers do science safely, but driving and drilling use energy."},
            {"id": "eva", "label": "Send astronauts on a field trip",
             "simple": "Astronauts walk there and look closely.",
             "delta": {"oxygen": -6, "food": -3}, "research": 2,
             "why": "Humans notice more and work faster, but need oxygen and energy (food) to do it."},
            {"id": "photo", "label": "Just take pictures from here",
             "simple": "Zoom in with the camera.",
             "delta": {"energy": -1},
             "why": "Cheap and safe, but pictures alone cannot tell us everything."},
        ],
    },
    "oxygen_filter": {
        "title": "Oxygen generator filter is dirty",
        "icon": "🫧",
        "category": "oxygen",
        "simple": "The machine that makes oxygen needs help!",
        "advanced": "NASA's MOXIE experiment on Perseverance showed oxygen can be made from Mars's "
                    "carbon dioxide air. Our (simulated) generator needs maintenance.",
        "choices": [
            {"id": "replace", "label": "Replace the filter",
             "simple": "Put in a clean filter.",
             "delta": {"energy": -4, "water": -3, "oxygen": 12},
             "why": "Maintenance fixes the problem and uses a few supplies."},
            {"id": "boost", "label": "Run the generator harder",
             "simple": "Turn the machine up to full power.",
             "delta": {"energy": -12, "oxygen": 15},
             "why": "Lots of oxygen quickly, but it uses a lot of electricity."},
            {"id": "rest", "label": "Ask the crew to rest and breathe calmly",
             "simple": "Resting people use less oxygen.",
             "delta": {"oxygen": 5, "food": -2},
             "why": "Resting saves oxygen, but less work gets done."},
        ],
    },
}

# ---------------------------------------------------------------------------
# ROVER DESTINATIONS: game locations inspired by REAL Mars places.
# Locations and trips are fictional; the facts are real science.
# ---------------------------------------------------------------------------
DESTINATIONS = [
    {"id": "delta", "name": "Old River Delta", "inspired_by": "Jezero Crater",
     "x": 22, "y": 58, "energy_cost": 8, "sample": "Layered mudstone",
     "fact": "NASA's Perseverance rover explores Jezero Crater, which held a lake billions of years ago. "
             "A river built a delta there, like river deltas on Earth.",
     "image_query": "Jezero Crater delta"},
    {"id": "volcano", "name": "Giant Volcano View", "inspired_by": "Olympus Mons",
     "x": 78, "y": 22, "energy_cost": 14, "sample": "Basalt (volcanic rock)",
     "fact": "Olympus Mons on Mars is the largest volcano in the solar system, about two and a half times "
             "as tall as Mount Everest.",
     "image_query": "Olympus Mons"},
    {"id": "canyon", "name": "Great Canyon Edge", "inspired_by": "Valles Marineris",
     "x": 55, "y": 75, "energy_cost": 12, "sample": "Canyon wall dust",
     "fact": "Valles Marineris is a system of canyons about 4,000 km long. It would stretch across most of "
             "the United States.",
     "image_query": "Valles Marineris"},
    {"id": "ice", "name": "Frosty Pole Patch", "inspired_by": "Martian polar ice caps",
     "x": 50, "y": 10, "energy_cost": 16, "sample": "Ice-rich soil",
     "fact": "Mars has polar ice caps made of water ice and frozen carbon dioxide (dry ice).",
     "image_query": "Mars polar ice cap"},
    {"id": "dunes", "name": "Rusty Dune Field", "inspired_by": "Martian sand dunes",
     "x": 35, "y": 30, "energy_cost": 6, "sample": "Red dust",
     "fact": "Mars looks red because its dust and rocks contain iron oxide, the same stuff as rust.",
     "image_query": "Mars sand dunes"},
    {"id": "mountain", "name": "Layered Mountain", "inspired_by": "Mount Sharp in Gale Crater",
     "x": 85, "y": 62, "energy_cost": 10, "sample": "Clay-bearing rock",
     "fact": "NASA's Curiosity rover has been climbing Mount Sharp in Gale Crater since 2014, reading "
             "its rock layers like pages in a history book.",
     "image_query": "Curiosity Mount Sharp"},
]
DEST_BY_ID = {d["id"]: d for d in DESTINATIONS}


# ---------------------------------------------------------------------------
def _clamp(v):
    return max(0, min(100, round(v)))


def event_plan(seed):
    """Deterministic 7-event plan for a seed. Space weather on sol 3 or 4,
    a discovery on sol 2 or 5, others shuffled."""
    rng = random.Random(seed)
    others = [e for e in EVENTS if e not in ("solar_activity", "discovery")]
    rng.shuffle(others)
    plan = others[:5]
    plan.insert(rng.choice([1, 4]), "discovery")      # sol 2 or 5
    plan.insert(rng.choice([2, 3]), "solar_activity")  # sol 3 or 4
    return plan[:TOTAL_SOLS]


def new_state(mode="junior", seed=None):
    if mode not in MODES:
        raise ValueError(f"Unknown mode {mode}")
    seed = seed if seed is not None else random.randint(1, 10**9)
    state = {
        "mode": mode,
        "seed": seed,
        "sol": 1,
        "phase": "event",              # event -> action -> (next sol) ... -> complete
        "resources": dict(START_LEVELS),
        "modifiers": {"solar_factor": 1.0, "dust_sols": 0, "rover_disabled_sols": 0,
                      "rover_extra_cost": 0, "comm_blackout_sols": 0, "maintenance_debt": 0},
        "plan": event_plan(seed),
        "research": 0,
        "rover": {"location": "base", "trip_today": False, "visited": []},
        "decisions": [],
        "discoveries": [],
        "history": [{"sol": 0, **START_LEVELS}],
        "alerts": [],
        "learning": {"quiz_correct": 0, "quiz_answered": 0},
        "result": None,
    }
    return state


def current_event(state, mode=None):
    """The event for today, trimmed to the mode's number of choices."""
    if state["phase"] == "complete":
        return None
    ev_id = state["plan"][state["sol"] - 1]
    ev = copy.deepcopy(EVENTS[ev_id])
    ev["id"] = ev_id
    ev["choices"] = ev["choices"][: MODES[mode or state["mode"]]["choices"]]
    return ev


def _apply_delta(state, delta, scale=1.0):
    for k, v in delta.items():
        state["resources"][k] = _clamp(state["resources"][k] + v * scale)


def decide(state, choice_id):
    """Apply today's decision. Returns the outcome dict."""
    if state["phase"] != "event":
        raise ValueError("No decision is waiting right now")
    ev = current_event(state)
    choice = next((c for c in ev["choices"] if c["id"] == choice_id), None)
    if not choice:
        raise ValueError(f"Choice {choice_id} is not available")
    before = dict(state["resources"])
    scale = 1.0
    if choice.get("risk") and state["resources"]["protection"] < 40:
        scale = 1.5  # weak walls make a risky choice worse
    _apply_delta(state, choice.get("delta", {}), scale)
    mods = state["modifiers"]
    for k, v in choice.get("modifiers", {}).items():
        if k == "solar_bonus":
            mods["solar_factor"] = round(mods["solar_factor"] + v, 2)
        elif k == "dust_sols":
            mods["dust_sols"] = max(mods["dust_sols"], v)
        else:
            mods[k] = mods.get(k, 0) + v
    if ev["id"] == "habitat_maintenance" and choice_id != "postpone":
        mods["maintenance_debt"] = 0
    state["research"] += choice.get("research", 0)
    change = {k: state["resources"][k] - before[k] for k in RESOURCES if state["resources"][k] != before[k]}
    record = {"sol": state["sol"], "event": ev["id"], "event_title": ev["title"],
              "choice": choice_id, "choice_label": choice["label"], "change": change,
              "research": choice.get("research", 0), "why": choice["why"], "risk_scaled": scale > 1}
    state["decisions"].append(record)
    state["phase"] = "action"
    _check_failure(state)
    return record


def rover_cost(state, dest_id):
    return DEST_BY_ID[dest_id]["energy_cost"] + state["modifiers"]["rover_extra_cost"]


def rover_trip(state, dest_id):
    """Send the rover, collect a sample, and return to base. One trip per sol."""
    if state["phase"] == "complete":
        raise ValueError("The mission is over")
    if dest_id not in DEST_BY_ID:
        raise ValueError("Unknown destination")
    if state["modifiers"]["rover_disabled_sols"] > 0:
        raise ValueError("The rover is parked for repairs")
    if state["rover"]["trip_today"]:
        raise ValueError("The rover already made a trip this sol. It must recharge!")
    cost = rover_cost(state, dest_id)
    if state["resources"]["energy"] < cost + 5:
        raise ValueError("Not enough energy for this trip (the base must keep a reserve)")
    dest = DEST_BY_ID[dest_id]
    state["resources"]["energy"] = _clamp(state["resources"]["energy"] - cost)
    new_place = dest_id not in state["rover"]["visited"]
    if new_place:
        state["rover"]["visited"].append(dest_id)
        state["research"] += 1
    state["rover"]["trip_today"] = True
    found = {"sol": state["sol"], "destination": dest_id, "name": dest["name"],
             "inspired_by": dest["inspired_by"], "sample": dest["sample"], "fact": dest["fact"],
             "energy_cost": cost, "new": new_place}
    state["discoveries"].append(found)
    _check_failure(state)
    return found


def daily_projection(state):
    """What the end-of-sol rules will do (shown to Mission Commanders)."""
    r, m = state["resources"], state["modifiers"]
    c = MODES[state["mode"]]["consumption"]
    solar = m["solar_factor"] * (0.5 if m["dust_sols"] > 0 else 1.0)
    energy = r["energy"] + 16 * solar - 20 * c
    return {
        "energy": round(16 * solar - 20 * c),
        "oxygen": round(-10 * c + (8 if energy >= 15 else 2) - (4 if energy <= 0 else 0)),
        "water": round(-8 * c + (5 if energy >= 10 else 0)),
        "food": round(-7 * c + (4 if r["water"] >= 25 and energy >= 15 else 0)),
        "protection": -2 - m["maintenance_debt"] - (6 if energy <= 0 else 0),
    }


def end_sol(state):
    """Apply the daily simulation rules (see module docstring) and move on."""
    if state["phase"] == "event":
        raise ValueError("Make today's decision first")
    if state["phase"] == "complete":
        raise ValueError("The mission is over")
    delta = daily_projection(state)
    _apply_delta(state, delta)
    m = state["modifiers"]
    for k in ("dust_sols", "rover_disabled_sols", "comm_blackout_sols"):
        m[k] = max(0, m[k] - 1)
    state["history"].append({"sol": state["sol"], **state["resources"]})
    state["alerts"] = [f"{k.capitalize()} is critically low!" for k in RESOURCES
                       if state["resources"][k] <= CRITICAL]
    _check_failure(state)
    if state["phase"] == "complete":
        return delta
    if state["sol"] >= TOTAL_SOLS:
        _finish(state, survived=True)
    else:
        state["sol"] += 1
        state["phase"] = "event"
        state["rover"]["trip_today"] = False
    return delta


def _check_failure(state):
    dead = [k for k in ("oxygen", "water", "food") if state["resources"][k] <= 0]
    if dead and state["phase"] != "complete":
        if not state["history"] or state["history"][-1]["sol"] != state["sol"]:
            state["history"].append({"sol": state["sol"], **state["resources"]})
        _finish(state, survived=False, reason=f"{dead[0].capitalize()} ran out")


def objectives(state):
    goal = MODES[state["mode"]]["research_goal"]
    finished = state["phase"] == "complete"
    survived = bool(state["result"] and state["result"]["survived"])
    stable = all(state["resources"][k] > CRITICAL for k in RESOURCES)
    return [
        {"id": "survive", "label": "Survive seven Martian sols",
         "done": survived, "progress": f"Sol {min(state['sol'], TOTAL_SOLS)}/{TOTAL_SOLS}"},
        {"id": "stable", "label": "Keep essential systems stable (all above 20)",
         "done": stable and (survived or not finished), "progress": "OK" if stable else "Warning"},
        {"id": "research", "label": f"Complete at least {goal} research missions",
         "done": state["research"] >= goal, "progress": f"{state['research']}/{goal}"},
        {"id": "explore", "label": "Explore Mars with the rover",
         "done": len(state["rover"]["visited"]) >= 1, "progress": f"{len(state['rover']['visited'])} place(s) visited"},
        {"id": "learn", "label": "Learn real science in the Astronaut Academy",
         "done": state["learning"]["quiz_correct"] >= 1,
         "progress": f"{state['learning']['quiz_correct']} correct answers"},
    ]


def _finish(state, survived, reason=None):
    state["phase"] = "complete"
    state["result"] = {"survived": survived, "reason": reason or "Mission complete"}
    done = sum(o["done"] for o in objectives(state))
    state["result"]["objectives_done"] = done
    state["result"]["stars"] = 0 if not survived else (3 if done >= 5 else 2 if done >= 3 else 1)


def record_quiz(state, correct):
    state["learning"]["quiz_answered"] += 1
    if correct:
        state["learning"]["quiz_correct"] += 1
    if state["phase"] == "complete" and state["result"]["survived"]:
        _finish(state, True)


def lessons_learned(state):
    lessons = []
    lows = {k: min(h[k] for h in state["history"]) for k in RESOURCES}
    weakest = min(lows, key=lows.get)
    lessons.append(f"Your lowest resource was {weakest} (it fell to {lows[weakest]}). "
                   f"{RESOURCE_INFO[weakest]}")
    if any(d["event"] == "solar_activity" and d["choice"] == "continue" for d in state["decisions"]):
        lessons.append("You kept working during a solar activity alert. Real mission planners "
                       "weigh science goals against keeping astronauts safe from radiation.")
    if state["modifiers"]["solar_factor"] > 1.0:
        lessons.append("Investing in more solar panels made every later sol easier. Long-term "
                       "thinking matters on Mars!")
    if state["research"] >= 2:
        lessons.append("You completed research missions. Exploring is the reason we go to Mars!")
    lessons.append("Every system is linked: energy makes oxygen and clean water, and water grows food.")
    return lessons


# ---------------------------------------------------------------------------
# MISSION TWIN: replay the same mission (same seed = same events) with an
# automatic strategy, then compare. Strategies are simple teaching policies,
# NOT real NASA mission plans.
# ---------------------------------------------------------------------------
STRATEGIES = {
    "cautious": "Safety first: always pick the choice that keeps the lowest resource highest.",
    "explorer": "Science first: pick choices that give research and use the rover often.",
    "balanced": "Balanced: pick the choice that keeps the total of all resources highest.",
}


def _score_choice(state, choice, policy):
    trial = copy.deepcopy(state)
    decide(trial, choice["id"])
    end_preview = {k: trial["resources"][k] for k in RESOURCES}
    if policy == "cautious":
        return (min(end_preview.values()), sum(end_preview.values()))
    if policy == "explorer":
        return (choice.get("research", 0), min(end_preview.values()))
    return (sum(end_preview.values()), min(end_preview.values()))


def simulate(seed, mode, policy):
    if policy not in STRATEGIES:
        raise ValueError("Unknown strategy")
    s = new_state(mode, seed)
    while s["phase"] != "complete":
        ev = current_event(s)
        best = max(ev["choices"], key=lambda c: _score_choice(s, c, policy))
        decide(s, best["id"])
        if s["phase"] == "complete":
            break
        wants_rover = policy == "explorer" or (policy == "balanced" and s["research"] < 2)
        if wants_rover and s["modifiers"]["rover_disabled_sols"] == 0:
            options = [d for d in DESTINATIONS if d["id"] not in s["rover"]["visited"]]
            options.sort(key=lambda d: d["energy_cost"])
            for d in options[:1]:
                if s["resources"]["energy"] >= rover_cost(s, d["id"]) + 25:
                    rover_trip(s, d["id"])
        end_sol(s)
    return s


def _summary(state):
    first, last = state["history"][0], state["history"][-1]
    return {
        "survived": bool(state["result"] and state["result"]["survived"]),
        "final": {k: last[k] for k in RESOURCES},
        "energy_used": sum(max(0, -d["change"].get("energy", 0)) for d in state["decisions"])
                       + sum(x["energy_cost"] for x in state["discoveries"]),
        "water_used": sum(max(0, -d["change"].get("water", 0)) for d in state["decisions"]),
        "min_oxygen": min(h["oxygen"] for h in state["history"]),
        "research": state["research"],
        "discoveries": len(state["discoveries"]),
        "objectives_done": sum(o["done"] for o in objectives(state)),
        "history": state["history"],
        "decisions": [{"sol": d["sol"], "event": d["event_title"], "choice": d["choice_label"]}
                      for d in state["decisions"]],
        "start": {k: first[k] for k in RESOURCES},
    }


def compare(player_state, policy):
    twin = simulate(player_state["seed"], player_state["mode"], policy)
    a, b = _summary(player_state), _summary(twin)
    reasons = []
    for pa, pb in zip(player_state["decisions"], twin["decisions"]):
        if pa["choice"] != pb["choice"]:
            diff = {k: pb["change"].get(k, 0) - pa["change"].get(k, 0) for k in RESOURCES}
            big = max(diff, key=lambda k: abs(diff[k]))
            if diff[big]:
                more = "more" if diff[big] > 0 else "less"
                reasons.append(f"Sol {pa['sol']} ({pa['event_title']}): you chose \"{pa['choice_label']}\", "
                               f"the twin chose \"{pb['choice_label']}\" and kept {abs(diff[big])} {more} {big}.")
    if a["research"] != b["research"]:
        who = "You" if a["research"] > b["research"] else "The twin"
        reasons.append(f"{who} did more research ({max(a['research'], b['research'])} vs "
                       f"{min(a['research'], b['research'])}), which costs energy or oxygen but completes objectives.")
    if not reasons:
        reasons.append("Both strategies made almost the same choices, so the results are similar.")
    return {"player": a, "twin": b, "policy": policy, "policy_description": STRATEGIES[policy],
            "reasons": reasons[:6],
            "disclaimer": "The twin is an automatic teaching strategy inside this game, not a NASA mission plan."}
