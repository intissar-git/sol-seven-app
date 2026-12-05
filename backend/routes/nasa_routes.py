"""REST endpoints for NASA data. The browser only ever talks to these;
it never calls NASA directly and never sees an API key."""
from flask import Blueprint, jsonify, request

from services import nasa_service as nasa

bp = Blueprint("nasa", __name__, url_prefix="/api/nasa")


def _bad(msg, code=400):
    return jsonify({"error": msg}), code


def _flag(name):
    return request.args.get(name, "0") in ("1", "true", "yes")


@bp.get("/space-weather")
def space_weather():
    """?type=CME|FLR|SEP|GST|IPS (or 'all') &days=1..60"""
    event_type = request.args.get("type", "all")
    try:
        days = int(request.args.get("days", 30))
    except ValueError:
        return _bad("days must be a number")
    if event_type == "all":
        return jsonify(nasa.get_space_weather_overview(days))
    if event_type not in nasa.DONKI_TYPES:
        return _bad(f"type must be one of {', '.join(nasa.DONKI_TYPES)} or all")
    return jsonify(nasa.get_space_weather(event_type, days, _flag("refresh")))


@bp.get("/space-weather/alerts")
def space_weather_alerts():
    try:
        days = int(request.args.get("days", 14))
    except ValueError:
        return _bad("days must be a number")
    return jsonify(nasa.get_space_weather("notifications", days, _flag("refresh")))


@bp.get("/images")
def images():
    q = request.args.get("q", "mars").strip()
    if not q:
        return _bad("q is required")
    try:
        size = int(request.args.get("size", 12))
    except ValueError:
        return _bad("size must be a number")
    return jsonify(nasa.search_images(q, size, _flag("refresh")))


@bp.get("/status")
def status():
    """?probe=1 makes a fresh real request to every integration first."""
    return jsonify(nasa.integration_status(probe=_flag("probe")))
