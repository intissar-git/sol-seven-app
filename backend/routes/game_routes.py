"""REST endpoints for the game. The full game state is stored in MongoDB
(`missions` collection) so a mission can be saved and resumed.
Players are anonymous: no account and no personal data are needed."""
import uuid
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from database import db
from services import game_engine as engine
from services import nasa_service as nasa

bp = Blueprint("game", __name__, url_prefix="/api/game")

# Earth-Mars one-way light time ranges from roughly 3 to 22 minutes depending
# on where the two planets are in their orbits. The game uses a simplified,
# seeded value in that range and compresses time (1 simulated minute = 1 real second).
LIGHT_MINUTES_MIN, LIGHT_MINUTES_MAX = 3, 22

MISSION_CONTROL_REPLIES = [
    (("energy", "power", "solar", "panel"), "Mission Control: To save energy, keep the panels clean and switch off what you "
     "don't need. Dust storms block sunlight, and extra panels pay off later!"),
    (("oxygen", "air", "breath"), "Mission Control: Your oxygen generator needs electricity. Watch your "
     "energy level to keep the air fresh."),
    (("water", "ice"), "Mission Control: Recycling water is the best trick. Mars ice is a great backup."),
    (("food", "plant", "greenhouse"), "Mission Control: Plants need water AND light. Balance both!"),
    (("rover", "explore", "rock"), "Mission Control: Great exploring! Each new place gives a research point."),
    (("sun", "radiation", "storm", "flare"), "Mission Control: When the Sun is active, shelter is the safest "
     "choice. Mars has a thin atmosphere and no global magnetic field."),
]
DEFAULT_REPLY = "Mission Control: Message received loud and clear! Keep up the great work, Commander."


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _load(mission_id):
    doc = db["missions"].find_one({"_id": mission_id})
    if not doc:
        return None
    return doc


def _save(doc):
    doc["updated_at"] = now_iso()
    db["missions"].replace_one({"_id": doc["_id"]}, doc, upsert=True)


def _space_weather_context():
    """Most recent REAL DONKI event to inspire the solar-activity scenario.
    Gameplay consequences are always labelled as simulated."""
    for t in ("FLR", "CME"):
        env = nasa.get_space_weather(t, 30)
        if env["items"]:
            ev = env["items"][0]
            return {"available": True, "type": ev["type_label"], "date": ev["date"],
                    "measurements": ev["measurements"], "link": ev["link"],
                    "status": env["status"], "retrieved_at": env["retrieved_at"],
                    "source": env["source"],
                    "note": "This real event was observed by NASA space-weather scientists near the Sun or "
                            "Earth. It is NOT a measurement at a Mars habitat. The effects in this game are simulated."}
    return {"available": False, "note": "Real NASA space-weather data is unavailable right now, so this "
            "scenario uses a fictional solar alert. Effects are simulated."}


def _view(doc):
    s = doc["state"]
    event = engine.current_event(s)
    if event and event.get("space_weather"):
        if "space_weather" not in doc:
            doc["space_weather"] = _space_weather_context()
            _save(doc)
        event["real_data"] = doc["space_weather"]
    return {
        "mission_id": doc["_id"],
        "state": s,
        "event": event,
        "objectives": engine.objectives(s),
        "projection": engine.daily_projection(s) if s["phase"] != "complete" else None,
        "rover_costs": {d["id"]: engine.rover_cost(s, d["id"]) for d in engine.DESTINATIONS},
        "messages": doc.get("messages", []),
        "light_minutes": doc.get("light_minutes"),
    }


def _error(msg, code=400):
    return jsonify({"error": msg}), code


@bp.get("/meta")
def meta():
    return jsonify({
        "modes": engine.MODES, "destinations": engine.DESTINATIONS,
        "strategies": engine.STRATEGIES, "resource_info": engine.RESOURCE_INFO,
        "total_sols": engine.TOTAL_SOLS, "critical": engine.CRITICAL,
        "light_minutes_range": [LIGHT_MINUTES_MIN, LIGHT_MINUTES_MAX],
    })


@bp.post("/new")
def new_game():
    body = request.get_json(silent=True) or {}
    mode = body.get("mode", "junior")
    if mode not in engine.MODES:
        return _error("mode must be explorer, junior or commander")
    seed = body.get("seed")
    if seed is not None and not isinstance(seed, int):
        return _error("seed must be an integer")
    nickname = str(body.get("nickname", "")).strip()[:20]  # optional, never required
    state = engine.new_state(mode, seed)
    player_id = body.get("player_id")
    if not player_id:
        player_id = str(uuid.uuid4())
        db["players"].insert_one({"_id": player_id, "nickname": nickname or None,
                                  "age_mode": mode, "created_at": now_iso()})
    doc = {"_id": str(uuid.uuid4()), "player_id": player_id, "state": state,
           "messages": [], "created_at": now_iso(),
           "light_minutes": LIGHT_MINUTES_MIN + state["seed"] % (LIGHT_MINUTES_MAX - LIGHT_MINUTES_MIN + 1),
           "replay_of": body.get("replay_of")}
    _save(doc)
    return jsonify({**_view(doc), "player_id": player_id}), 201


@bp.get("/<mission_id>")
def get_game(mission_id):
    doc = _load(mission_id)
    return jsonify(_view(doc)) if doc else _error("Mission not found", 404)


@bp.post("/<mission_id>/decide")
def decide(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    choice = (request.get_json(silent=True) or {}).get("choice")
    if not choice:
        return _error("choice is required")
    try:
        outcome = engine.decide(doc["state"], choice)
    except ValueError as exc:
        return _error(str(exc), 409)
    db["decisions"].insert_one({"mission_id": mission_id, **outcome, "at": now_iso()})
    _save(doc)
    return jsonify({"outcome": outcome, **_view(doc)})


@bp.post("/<mission_id>/rover")
def rover(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    dest = (request.get_json(silent=True) or {}).get("destination")
    try:
        found = engine.rover_trip(doc["state"], dest)
    except ValueError as exc:
        return _error(str(exc), 409)
    db["discoveries"].insert_one({"mission_id": mission_id, **found, "at": now_iso()})
    _save(doc)
    return jsonify({"discovery": found, **_view(doc)})


@bp.post("/<mission_id>/end-sol")
def end_sol(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    try:
        daily = engine.end_sol(doc["state"])
    except ValueError as exc:
        return _error(str(exc), 409)
    # Messages queued during a blackout are sent once the link is back.
    if doc["state"]["modifiers"]["comm_blackout_sols"] == 0:
        for m in doc.get("messages", []):
            if m["status"] == "queued":
                _schedule_reply(doc, m)
    _save(doc)
    return jsonify({"daily": daily, **_view(doc)})


@bp.post("/<mission_id>/quiz")
def quiz(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    body = request.get_json(silent=True) or {}
    correct = bool(body.get("correct"))
    lesson = str(body.get("lesson", ""))[:40]
    engine.record_quiz(doc["state"], correct)
    db["quiz_results"].insert_one({"mission_id": mission_id, "lesson": lesson,
                                   "correct": correct, "at": now_iso()})
    _save(doc)
    return jsonify(_view(doc))


def _schedule_reply(doc, msg):
    delay = doc["light_minutes"]
    msg.update({"status": "sent", "sent_at": now_iso(), "one_way_minutes": delay,
                "reply_after_seconds": delay * 2})  # round trip, 1 sim-minute = 1 s
    text = msg["text"].lower()
    msg["reply"] = next((r for keys, r in MISSION_CONTROL_REPLIES if any(k in text for k in keys)),
                        DEFAULT_REPLY)


@bp.post("/<mission_id>/messages")
def send_message(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    text = str((request.get_json(silent=True) or {}).get("text", "")).strip()[:280]
    if not text:
        return _error("Message text is required")
    msg = {"id": str(uuid.uuid4())[:8], "text": text, "created_at": now_iso(), "sol": doc["state"]["sol"]}
    if doc["state"]["modifiers"]["comm_blackout_sols"] > 0:
        msg["status"] = "queued"
    else:
        _schedule_reply(doc, msg)
    doc.setdefault("messages", []).append(msg)
    _save(doc)
    return jsonify(_view(doc)), 201


@bp.get("/<mission_id>/report")
def report(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    s = doc["state"]
    if s["phase"] != "complete":
        return _error("The mission report is ready after the mission ends", 409)
    return jsonify({
        "result": s["result"], "mode": s["mode"], "history": s["history"],
        "decisions": s["decisions"], "discoveries": s["discoveries"],
        "objectives": engine.objectives(s), "lessons": engine.lessons_learned(s),
        "research": s["research"],
    })


@bp.get("/<mission_id>/twin")
def twin(mission_id):
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    if doc["state"]["phase"] != "complete":
        return _error("Finish the mission first to compare strategies", 409)
    policy = request.args.get("strategy", "cautious")
    if policy not in engine.STRATEGIES:
        return _error("strategy must be cautious, explorer or balanced")
    return jsonify(engine.compare(doc["state"], policy))


@bp.post("/<mission_id>/replay")
def replay(mission_id):
    """Start the same mission again (same seed = same events) to try a new strategy."""
    doc = _load(mission_id)
    if not doc:
        return _error("Mission not found", 404)
    state = engine.new_state(doc["state"]["mode"], doc["state"]["seed"])
    new_doc = {"_id": str(uuid.uuid4()), "player_id": doc.get("player_id"), "state": state,
               "messages": [], "created_at": now_iso(), "light_minutes": doc["light_minutes"],
               "replay_of": mission_id}
    _save(new_doc)
    return jsonify(_view(new_doc)), 201
