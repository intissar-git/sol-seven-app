"""
NASA open-data service layer.

Every public function returns the same "envelope" so the frontend can always
show where data came from:

{
  "integration": "donki" | "images",
  "status":      "live" | "cached" | "stale-cache" | "error",
  "source":      human readable NASA source name,
  "source_url":  exact URL that was requested,
  "docs_url":    official documentation,
  "retrieved_at": when NASA actually answered (UTC ISO) or null,
  "items":       normalised list of results (empty on error),
  "error":       message when status is "error" or "stale-cache",
}

Rules we follow (see README "Scientific accuracy"):
* We never fabricate items. On failure we return an error, or a clearly
  labelled stale cache of a previous REAL answer.
* API keys stay on the server. Neither DONKI nor the image library needs a key.
* Requests use timeouts; non-JSON or HTTP errors are caught and reported.

Verified endpoints (November 2026):
  DONKI   https://ccmc.gsfc.nasa.gov/DONKI-API/get/{CME|FLR|SEP|GST|IPS|notifications}
          params startDate/endDate (YYYY-MM-DD). Migrated 2026-09-30, no key.
  Images  https://images-api.nasa.gov/search?q=...&media_type=image&page_size=N
"""
import html
import logging
import re
from datetime import date, timedelta
from urllib.parse import urlencode, quote

import requests

from config import Config
from database import db
from services import cache_service as cache

log = logging.getLogger(__name__)

session = requests.Session()
session.headers.update({
    "User-Agent": "SolSeven/1.0 (NASA Space Apps 2026 student project)",
    "Accept": "application/json",
})

DOCS = {
    "donki": "https://ccmc.gsfc.nasa.gov/news/major-updates/",
    "images": "https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf",
}
SOURCES = {
    "donki": "NASA CCMC DONKI (Space Weather Database Of Notifications, Knowledge, Information)",
    "images": "NASA Image and Video Library",
}

DONKI_TYPES = {
    "CME": "Coronal Mass Ejection",
    "FLR": "Solar Flare",
    "SEP": "Solar Energetic Particle event",
    "GST": "Geomagnetic Storm",
    "IPS": "Interplanetary Shock",
    "notifications": "Space Weather Notification",
}


class NasaError(Exception):
    pass


# ---------------------------------------------------------------------------
# Low-level helpers
# ---------------------------------------------------------------------------
def _get_json(url, params=None):
    """GET a URL and return parsed JSON, raising NasaError with a clear message."""
    try:
        resp = session.get(url, params=params, timeout=Config.HTTP_TIMEOUT, allow_redirects=False)
    except requests.Timeout:
        raise NasaError(f"Timed out after {Config.HTTP_TIMEOUT:.0f}s")
    except requests.RequestException as exc:
        raise NasaError(f"Network error: {exc.__class__.__name__}")
    if 300 <= resp.status_code < 400:
        # e.g. the retired api.nasa.gov/DONKI answers 301 to an HTML news page
        raise NasaError(f"HTTP {resp.status_code} redirect to {resp.headers.get('Location', '?')} "
                        "(endpoint may have moved)")
    if resp.status_code == 429:
        raise NasaError("HTTP 429: NASA rate limit reached, try again later")
    if resp.status_code >= 400:
        raise NasaError(f"HTTP {resp.status_code} from NASA")
    if not resp.content or not resp.content.strip():
        return []  # DONKI answers an empty body when there are no events
    try:
        return resp.json()
    except ValueError:
        raise NasaError("Response was not valid JSON")


def _record_status(integration, ok, message=""):
    db["api_status"].replace_one(
        {"_id": integration},
        {"_id": integration, "ok": ok, "message": message, "at": cache.iso(cache.utcnow())},
        upsert=True,
    )


def _envelope(integration, status, source_url, items=None, retrieved_at=None, error=None, **extra):
    env = {
        "integration": integration,
        "status": status,
        "source": SOURCES[integration],
        "source_url": source_url,
        "docs_url": DOCS[integration],
        "retrieved_at": retrieved_at,
        "items": items or [],
        "error": error,
    }
    env.update(extra)
    return env


def _cached_call(integration, key, url, params, normaliser, force_refresh=False, **extra):
    """Shared logic: fresh cache -> live request -> stale cache -> error."""
    source_url = f"{url}?{urlencode(params)}" if params else url
    entry = cache.get(key)
    ttl = Config.CACHE_TTL[integration]
    if entry and not force_refresh and cache.age_seconds(entry) < ttl:
        return _envelope(integration, "cached", entry["source_url"], entry["data"],
                         entry["fetched_at"], **extra)
    try:
        raw = _get_json(url, params)
        items = normaliser(raw)
    except NasaError as exc:
        _record_status(integration, False, str(exc))
        if entry:
            return _envelope(integration, "stale-cache", entry["source_url"], entry["data"],
                             entry["fetched_at"], error=f"NASA unavailable now ({exc}); "
                             "showing the last real answer we saved.", **extra)
        return _envelope(integration, "error", source_url, error=str(exc), **extra)
    except (KeyError, TypeError, AttributeError) as exc:
        _record_status(integration, False, f"Unexpected response format: {exc}")
        return _envelope(integration, "error", source_url,
                         error=f"Unexpected response format from NASA ({exc.__class__.__name__})", **extra)
    saved = cache.put(key, items, source_url)
    _record_status(integration, True, f"{len(items)} items")
    return _envelope(integration, "live", source_url, items, saved["fetched_at"], **extra)


def strip_html(text):
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", " ", str(text))
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def _first(value):
    if isinstance(value, list):
        return value[0] if value else None
    return value


# ---------------------------------------------------------------------------
# A. DONKI space weather
# ---------------------------------------------------------------------------
def _normalise_donki(event_type, raw):
    if not isinstance(raw, list):
        raise TypeError("DONKI did not return a list")
    out = []
    for ev in raw:
        if not isinstance(ev, dict):
            continue
        item = {
            "type": event_type,
            "type_label": DONKI_TYPES[event_type],
            "id": ev.get("activityID") or ev.get("flrID") or ev.get("sepID")
                  or ev.get("gstID") or ev.get("messageID"),
            "date": ev.get("startTime") or ev.get("beginTime") or ev.get("eventTime")
                    or ev.get("messageIssueTime"),
            "link": ev.get("link") or ev.get("messageURL"),
            "description": "",
            "measurements": {},
            "analysis": None,
        }
        m = item["measurements"]
        if event_type == "CME":
            item["description"] = strip_html(ev.get("note"))
            if ev.get("sourceLocation"):
                m["Source location on the Sun"] = ev["sourceLocation"]
            analyses = ev.get("cmeAnalyses") or []
            best = next((a for a in analyses if a.get("isMostAccurate")), analyses[0] if analyses else None)
            if best:
                if best.get("speed") is not None:
                    m["Speed (km/s)"] = best["speed"]
                if best.get("type"):
                    m["CME type (S/C/O/R/ER)"] = best["type"]
                if best.get("halfAngle") is not None:
                    m["Half angle (deg)"] = best["halfAngle"]
                item["analysis"] = best.get("note") or "CME analysis available"
        elif event_type == "FLR":
            m["Flare class"] = ev.get("classType")
            m["Peak time"] = ev.get("peakTime")
            m["End time"] = ev.get("endTime")
            if ev.get("sourceLocation"):
                m["Source location on the Sun"] = ev["sourceLocation"]
            if ev.get("activeRegionNum"):
                m["Active region"] = ev["activeRegionNum"]
            item["description"] = strip_html(ev.get("note")) or f"Solar flare of class {ev.get('classType')}."
        elif event_type == "GST":
            kps = [k.get("kpIndex") for k in ev.get("allKpIndex") or [] if k.get("kpIndex") is not None]
            if kps:
                m["Max Kp index (Earth)"] = max(kps)
            item["description"] = "Geomagnetic storm observed at Earth (Kp index measures Earth's magnetic disturbance)."
        elif event_type == "SEP":
            inst = [i.get("displayName") for i in ev.get("instruments") or [] if i.get("displayName")]
            if inst:
                m["Detected by"] = ", ".join(inst[:3])
            item["description"] = strip_html(ev.get("note")) or "Solar energetic particles detected by spacecraft instruments."
        elif event_type == "IPS":
            m["Location"] = ev.get("location")
            m["Catalog"] = ev.get("catalog")
            item["description"] = "Interplanetary shock detected in the solar wind."
        elif event_type == "notifications":
            item["description"] = strip_html(ev.get("messageBody"))[:600]
            m["Message type"] = ev.get("messageType")
        item["measurements"] = {k: v for k, v in m.items() if v not in (None, "")}
        out.append(item)
    out.sort(key=lambda i: i.get("date") or "", reverse=True)
    return out


def get_space_weather(event_type="CME", days=30, force_refresh=False):
    if event_type not in DONKI_TYPES:
        raise ValueError(f"Unknown DONKI type {event_type}")
    days = max(1, min(int(days), 60))
    end = date.today()
    start = end - timedelta(days=days)
    params = {"startDate": start.isoformat(), "endDate": end.isoformat()}
    url = f"{Config.DONKI_BASE_URL.rstrip('/')}/{event_type}"
    key = f"donki:{event_type}:{start.isoformat()}:{end.isoformat()}"
    return _cached_call("donki", key, url, params, lambda raw: _normalise_donki(event_type, raw),
                        force_refresh, event_type=event_type, window={"start": params["startDate"],
                                                                      "end": params["endDate"]},
                        web_url=Config.DONKI_WEB_URL)


def get_space_weather_overview(days=30):
    """Fetch the main DONKI types; returns one envelope per type."""
    return {t: get_space_weather(t, days) for t in ("CME", "FLR", "SEP", "GST", "IPS")}


# ---------------------------------------------------------------------------
# B. NASA Image and Video Library
# ---------------------------------------------------------------------------
def _normalise_images(raw):
    items = raw["collection"]["items"]
    out = []
    for it in items:
        data = (it.get("data") or [{}])[0]
        links = it.get("links") or []
        if data.get("media_type") != "image":
            continue
        by_name = {}
        for l in links:
            href = l.get("href") or ""
            if l.get("render") == "image" and href:
                for size in ("thumb", "small", "medium", "large", "orig"):
                    if f"~{size}." in href:
                        by_name[size] = href
                if l.get("rel") == "preview":
                    by_name.setdefault("thumb", href)
        preview = by_name.get("medium") or by_name.get("small") or by_name.get("thumb")
        if not preview:
            continue
        nasa_id = data.get("nasa_id")
        out.append({
            "nasa_id": nasa_id,
            "title": data.get("title") or "Untitled",
            "description": strip_html(data.get("description"))[:700],
            "date": data.get("date_created"),
            "center": data.get("center"),
            "photographer": data.get("photographer") or data.get("secondary_creator"),
            "keywords": (data.get("keywords") or [])[:8],
            "thumb": by_name.get("thumb") or preview,
            "image": preview,
            "large": by_name.get("large") or by_name.get("orig") or preview,
            "page": f"https://images.nasa.gov/details/{quote(nasa_id)}" if nasa_id else None,
        })
    return out


def search_images(q="mars", page_size=12, force_refresh=False):
    q = (q or "mars").strip()[:80]
    page_size = max(1, min(int(page_size), 50))
    params = {"q": q, "media_type": "image", "page_size": page_size}
    url = f"{Config.IMAGES_API_URL}/search"
    return _cached_call("images", f"images:{q.lower()}:{page_size}", url, params,
                        _normalise_images, force_refresh, query=q)


# ---------------------------------------------------------------------------
# Status panel
# ---------------------------------------------------------------------------
PROBES = {
    "donki": lambda: get_space_weather("FLR", 7, force_refresh=True),
    "images": lambda: search_images("mars rover", 3, force_refresh=True),
}


def integration_status(probe=False):
    """
    connected       last REAL request succeeded
    cached          last request failed but a real cached answer exists
    unavailable     last request failed and nothing cached
    not-tested      no request made yet in this database
    """
    result = {}
    for name in PROBES:
        if probe:
            PROBES[name]()
        st = db["api_status"].find_one({"_id": name})
        has_cache = any(d["_id"].startswith(name + ":") for d in db["nasa_cache"].find({}))
        if not st:
            state = "not-tested"
        elif st["ok"]:
            state = "connected"
        elif has_cache:
            state = "cached"
        else:
            state = "unavailable"
        result[name] = {
            "state": state,
            "source": SOURCES[name],
            "docs_url": DOCS[name],
            "last_checked": st["at"] if st else None,
            "message": st["message"] if st else "No request made yet",
            "needs_key": False,
        }
    result["_key"] = {
        "configured": bool(Config.NASA_API_KEY) and Config.NASA_API_KEY != "YOUR_NASA_API_KEY",
        "note": "Neither integration currently requires an api.nasa.gov key "
                "(DONKI dropped the key requirement in its Sept 2026 migration).",
    }
    return result
