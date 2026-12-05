"""Flask route tests: game flow, validation, NASA routes and static frontend."""
import re
from pathlib import Path

import requests

from conftest import FakeResponse, ROOT


def offline(fake_http):
    """Make every NASA request fail, as if there is no internet."""
    for key in ("DONKI", "images-api"):
        fake_http.routes[key] = requests.ConnectionError()


def test_health(client):
    r = client.get("/api/health").get_json()
    assert r["status"] == "ok" and r["database"] == "memory-fallback"


def test_meta(client):
    m = client.get("/api/game/meta").get_json()
    assert set(m["modes"]) == {"explorer", "junior", "commander"} and len(m["destinations"]) == 6


def test_new_game_validation(client):
    assert client.post("/api/game/new", json={"mode": "pilot"}).status_code == 400
    assert client.post("/api/game/new", json={"mode": "junior", "seed": "x"}).status_code == 400
    assert client.get("/api/game/does-not-exist").status_code == 404


def test_full_game_flow(client, fake_http):
    offline(fake_http)
    r = client.post("/api/game/new", json={"mode": "junior", "seed": 3})
    assert r.status_code == 201
    v = r.get_json()
    mid = v["mission_id"]
    assert v["state"]["sol"] == 1 and v["event"]["choices"]

    assert client.post(f"/api/game/{mid}/end-sol").status_code == 409  # must decide first
    assert client.post(f"/api/game/{mid}/decide", json={}).status_code == 400
    assert client.post(f"/api/game/{mid}/decide", json={"choice": "nope"}).status_code == 409
    assert client.get(f"/api/game/{mid}/report").status_code == 409
    assert client.get(f"/api/game/{mid}/twin").status_code == 409

    rover_done = False
    for sol in range(1, 8):
        v = client.get(f"/api/game/{mid}").get_json()  # save & resume: state comes from DB
        assert v["state"]["sol"] == sol
        if v["event"].get("space_weather"):
            rd = v["event"]["real_data"]
            assert rd["available"] is False and "simulated" in rd["note"].lower()  # honest when offline
        choice = v["event"]["choices"][0]["id"]
        d = client.post(f"/api/game/{mid}/decide", json={"choice": choice})
        assert d.status_code == 200 and d.get_json()["outcome"]["choice"] == choice
        if not rover_done and not v["state"]["modifiers"]["rover_disabled_sols"]:
            rv = client.post(f"/api/game/{mid}/rover", json={"destination": "dunes"})
            if rv.status_code == 200:
                rover_done = True
                assert client.post(f"/api/game/{mid}/rover", json={"destination": "delta"}).status_code == 409
        e = client.post(f"/api/game/{mid}/end-sol")
        assert e.status_code == 200
    assert e.get_json()["state"]["phase"] == "complete"

    rep = client.get(f"/api/game/{mid}/report").get_json()
    assert len(rep["history"]) == 8 and len(rep["decisions"]) == 7 and rep["lessons"]
    for strat in ("cautious", "explorer", "balanced"):
        t = client.get(f"/api/game/{mid}/twin?strategy={strat}").get_json()
        assert t["player"]["history"] and t["twin"]["history"] and t["reasons"]
    assert client.get(f"/api/game/{mid}/twin?strategy=x").status_code == 400

    rp = client.post(f"/api/game/{mid}/replay")
    assert rp.status_code == 201
    assert rp.get_json()["state"]["plan"] == v["state"]["plan"]


def test_space_weather_event_uses_real_cached_donki(client, fake_http):
    from conftest import FakeResponse as FR
    flr = [{"flrID": "F1", "beginTime": "2026-11-12T01:00Z", "classType": "X1.2", "link": "https://ccmc.gsfc.nasa.gov/x"}]
    fake_http.routes["/FLR"] = FR(json_data=flr)
    v = client.post("/api/game/new", json={"mode": "commander", "seed": 3}).get_json()
    mid = v["mission_id"]
    while not (v["event"] or {}).get("space_weather"):
        client.post(f"/api/game/{mid}/decide", json={"choice": v["event"]["choices"][1]["id"]})
        v = client.post(f"/api/game/{mid}/end-sol").get_json()
    rd = v["event"]["real_data"]
    assert rd["available"] and rd["measurements"]["Flare class"] == "X1.2"
    assert "NOT a measurement at a Mars habitat" in rd["note"]


def test_quiz_and_messages(client):
    v = client.post("/api/game/new", json={"mode": "explorer"}).get_json()
    mid = v["mission_id"]
    q = client.post(f"/api/game/{mid}/quiz", json={"lesson": "sol", "correct": True}).get_json()
    assert next(o for o in q["objectives"] if o["id"] == "learn")["done"]
    assert client.post(f"/api/game/{mid}/messages", json={"text": "  "}).status_code == 400
    m = client.post(f"/api/game/{mid}/messages", json={"text": "How do we save energy?"}).get_json()
    msg = m["messages"][0]
    assert msg["status"] == "sent" and 3 <= msg["one_way_minutes"] <= 22
    assert msg["reply_after_seconds"] == msg["one_way_minutes"] * 2 and "energy" in msg["reply"].lower()


def test_messages_queue_during_blackout(client):
    from database import db
    v = client.post("/api/game/new", json={"mode": "junior"}).get_json()
    mid = v["mission_id"]
    doc = db["missions"].find_one({"_id": mid})
    doc["state"]["modifiers"]["comm_blackout_sols"] = 1
    db["missions"].replace_one({"_id": mid}, doc)
    m = client.post(f"/api/game/{mid}/messages", json={"text": "hello"}).get_json()
    assert m["messages"][0]["status"] == "queued"
    client.post(f"/api/game/{mid}/decide", json={"choice": m["event"]["choices"][0]["id"]})
    after = client.post(f"/api/game/{mid}/end-sol").get_json()
    assert after["messages"][0]["status"] == "sent"


def test_nasa_routes_validation(client, fake_http):
    offline(fake_http)
    assert client.get("/api/nasa/space-weather?type=XYZ").status_code == 400
    assert client.get("/api/nasa/space-weather?days=abc").status_code == 400
    assert client.get("/api/nasa/apod").status_code == 404  # removed with the Science section
    assert client.get("/api/nasa/pds/search").status_code == 404
    assert client.get("/api/nasa/images?q=").status_code == 400
    r = client.get("/api/nasa/images?q=mars").get_json()
    assert r["status"] == "error" and r["items"] == [] and r["source_url"].startswith("https://images-api.nasa.gov")
    allw = client.get("/api/nasa/space-weather").get_json()
    assert set(allw) == {"CME", "FLR", "SEP", "GST", "IPS"}
    st = client.get("/api/nasa/status").get_json()
    assert set(k for k in st if not k.startswith("_")) == {"donki", "images"}
    assert all(st[k]["state"] != "connected" for k in ("donki", "images"))


def test_nasa_route_success(client, fake_http):
    from test_nasa_service import IMAGES
    fake_http.routes["images-api"] = FakeResponse(json_data=IMAGES)
    r = client.get("/api/nasa/images?q=mars").get_json()
    assert r["status"] == "live" and r["items"][0]["title"] == "Jezero"

def test_frontend_served(client):
    html = client.get("/").get_data(as_text=True)
    assert "SOL SEVEN" in html and 'src="js/app.js"' in html
    assert "NASA Science" not in html and "screen-science" not in html
    for path in ("css/style.css", "js/app.js", "js/game.js", "js/rover.js", "js/rover3d.js", "js/photos.js", "js/ui.js",
                 "js/academy.js", "js/earth.js", "js/twin.js", "js/api.js",
                 "js/vendor/three.module.min.js", "js/vendor/chart.umd.min.js"):
        assert client.get(f"/{path}").status_code == 200, path
    assert client.get("/api/unknown").status_code == 404


def test_every_frontend_action_has_a_handler():
    """No decorative buttons: every data-action / data-nav used in HTML or JS is handled in app.js."""
    fe = ROOT / "frontend"
    sources = (fe / "index.html").read_text() + "".join(p.read_text() for p in (fe / "js").glob("*.js"))
    app_js = (fe / "js" / "app.js").read_text()
    actions = set(re.findall(r'data-action="([a-z-]+)"', sources))
    navs = set(re.findall(r'data-nav="([a-z-]+)"', sources))
    for a in actions:
        assert re.search(rf'["\']?{re.escape(a)}["\']?\s*:', app_js), f"no handler for data-action={a}"
    for n in navs:
        assert re.search(rf"\b{re.escape(n)}\s*:", app_js), f"no NAV handler for data-nav={n}"


def test_api_paths_used_by_frontend_exist(app):
    api_js = (ROOT / "frontend" / "js" / "api.js").read_text()
    raw = re.findall(r"`(/api/[^`]*)`", api_js) + re.findall(r'"(/api/[^"]*)"', re.sub(r"`[^`]*`", "", api_js))
    # ${id} becomes X; ${cond ? "?a=1" : ""} (optional query string) is dropped
    used = {re.sub(r"\$\{([^}]*)\}", lambda m: "" if "?" in m.group(1) else "X", p).split("?")[0] for p in raw}
    rules = [re.sub(r"<[^>]+>", "X", r.rule) for r in app.url_map.iter_rules()]
    for u in used:
        assert u in rules, f"frontend calls {u} but no Flask route matches"
