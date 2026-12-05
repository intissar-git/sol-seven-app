"""Resource calculations, mission progression and decision consequences."""
import pytest

from services import game_engine as e


def test_new_state_defaults():
    s = e.new_state("junior", seed=42)
    assert s["sol"] == 1 and s["phase"] == "event"
    assert s["resources"] == e.START_LEVELS
    assert len(s["plan"]) == 7 and len(set(s["plan"])) == 7
    assert "solar_activity" in s["plan"][2:4]
    assert s["plan"].index("discovery") in (1, 4)


def test_invalid_mode():
    with pytest.raises(ValueError):
        e.new_state("pilot")


def test_plan_is_deterministic():
    assert e.event_plan(7) == e.event_plan(7)


def test_explorer_gets_two_choices_others_three():
    assert len(e.current_event(e.new_state("explorer", 1))["choices"]) == 2
    assert len(e.current_event(e.new_state("commander", 1))["choices"]) == 3


def test_every_choice_has_a_trade_off():
    """No option is free: each choice costs a resource now or causes a later problem."""
    for ev_id, ev in e.EVENTS.items():
        for c in ev["choices"]:
            costs = [v for v in c.get("delta", {}).values() if v < 0]
            later = [k for k in c.get("modifiers", {}) if k != "solar_bonus"]
            assert costs or later, f"{ev_id}/{c['id']} has no downside"


def _state_with_event(event_id, mode="junior"):
    s = e.new_state(mode, 1)
    s["plan"][0] = event_id
    return s


def test_decision_applies_delta_and_moves_to_action():
    s = _state_with_event("food_delay")
    out = e.decide(s, "lights")
    assert s["resources"]["energy"] == 65 and s["resources"]["food"] == 89
    assert out["change"] == {"energy": -10, "food": 14}
    assert s["phase"] == "action"
    with pytest.raises(ValueError):
        e.decide(s, "lights")


def test_invalid_choice_rejected():
    s = _state_with_event("food_delay")
    with pytest.raises(ValueError):
        e.decide(s, "teleport")


def test_risky_choice_worse_with_low_protection():
    s = _state_with_event("solar_activity")
    s["resources"]["protection"] = 30
    out = e.decide(s, "continue")
    assert out["risk_scaled"] is True
    assert s["resources"]["protection"] == 30 - round(15 * 1.5)
    assert s["research"] == 1


def test_solar_panels_increase_future_energy():
    a, b = _state_with_event("energy_shortage"), _state_with_event("energy_shortage")
    e.decide(a, "panels")
    e.decide(b, "save")
    assert e.daily_projection(a)["energy"] > e.daily_projection(b)["energy"]


def test_daily_rules():
    s = e.new_state("junior", 1)
    e.decide(s, e.current_event(s)["choices"][0]["id"])
    before = dict(s["resources"])
    proj = e.daily_projection(s)
    assert proj["oxygen"] == -10 + 8 and proj["water"] == -8 + 5 and proj["protection"] == -2
    e.end_sol(s)
    for k in e.RESOURCES:
        assert s["resources"][k] == max(0, min(100, before[k] + proj[k]))
    assert s["sol"] == 2 and s["phase"] == "event"
    assert s["history"][-1]["sol"] == 1


def test_no_energy_stops_generators():
    s = e.new_state("junior", 1)
    s["phase"] = "action"
    s["resources"]["energy"] = 0
    p = e.daily_projection(s)
    assert p["oxygen"] == -10 + 2 - 4
    assert p["water"] == -8
    assert p["protection"] == -8


def test_dust_halves_solar():
    s = e.new_state("junior", 1)
    clean = e.daily_projection(s)["energy"]
    s["modifiers"]["dust_sols"] = 1
    assert e.daily_projection(s)["energy"] == clean - 8


def test_end_sol_requires_decision():
    s = e.new_state("junior", 1)
    with pytest.raises(ValueError):
        e.end_sol(s)


def test_full_mission_progression_and_completion():
    s = e.new_state("junior", 3)
    for sol in range(1, 8):
        assert s["sol"] == sol
        e.decide(s, e.current_event(s)["choices"][1]["id"])
        e.end_sol(s)
    assert s["phase"] == "complete"
    assert s["result"]["survived"] is True
    assert len(s["history"]) == 8 and len(s["decisions"]) == 7
    with pytest.raises(ValueError):
        e.end_sol(s)


def test_failure_when_oxygen_runs_out():
    s = e.new_state("junior", 1)
    s["resources"]["oxygen"] = 3
    s["plan"][0] = "rover_malfunction"
    e.decide(s, "eva_fix")
    assert s["phase"] == "complete"
    assert s["result"]["survived"] is False
    assert "Oxygen" in s["result"]["reason"]


def test_rover_trip_rules():
    s = e.new_state("junior", 1)
    found = e.rover_trip(s, "dunes")
    assert s["resources"]["energy"] == 75 - 6
    assert s["research"] == 1 and found["new"]
    with pytest.raises(ValueError):
        e.rover_trip(s, "delta")  # one trip per sol
    s["rover"]["trip_today"] = False
    e.rover_trip(s, "dunes")
    assert s["research"] == 1  # same place, no new research


def test_rover_blocked_when_parked_or_low_energy():
    s = e.new_state("junior", 1)
    s["modifiers"]["rover_disabled_sols"] = 1
    with pytest.raises(ValueError):
        e.rover_trip(s, "dunes")
    s["modifiers"]["rover_disabled_sols"] = 0
    s["resources"]["energy"] = 8
    with pytest.raises(ValueError):
        e.rover_trip(s, "dunes")
    with pytest.raises(ValueError):
        e.rover_trip(s, "atlantis")


def test_software_fix_makes_trips_cost_more():
    s = _state_with_event("rover_malfunction")
    e.decide(s, "software")
    assert e.rover_cost(s, "dunes") == 6 + 3


def test_objectives_and_quiz():
    s = e.new_state("junior", 1)
    assert not next(o for o in e.objectives(s) if o["id"] == "learn")["done"]
    e.record_quiz(s, True)
    assert next(o for o in e.objectives(s) if o["id"] == "learn")["done"]


@pytest.mark.parametrize("policy", list(e.STRATEGIES))
def test_twin_simulation_is_deterministic(policy):
    a, b = e.simulate(11, "junior", policy), e.simulate(11, "junior", policy)
    assert a["history"] == b["history"]
    assert a["phase"] == "complete"


def test_compare_explains_differences():
    s = e.new_state("junior", 5)
    while s["phase"] != "complete":
        e.decide(s, e.current_event(s)["choices"][-1]["id"])
        if s["phase"] != "complete":
            e.end_sol(s)
    c = e.compare(s, "cautious")
    assert c["player"]["history"][0] == c["twin"]["history"][0]
    assert c["reasons"]
    assert "not a NASA mission plan" in c["disclaimer"]


def test_balance_explorer_and_junior_always_survivable():
    for mode in ("explorer", "junior"):
        for seed in range(50):
            assert e.simulate(seed, mode, "cautious")["result"]["survived"]
