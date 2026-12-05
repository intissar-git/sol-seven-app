"""
Cache for NASA responses, stored in the `nasa_cache` collection.

Every cached entry keeps:
  data        the normalised response we built from the real NASA answer
  fetched_at  ISO time (UTC) when NASA actually answered
  source_url  the exact URL that was requested
The NASA service decides whether an entry is fresh (served as "cached") or
stale (served only when NASA is unreachable, labelled "stale-cache").
"""
from datetime import datetime, timezone

from database import db


def utcnow():
    return datetime.now(timezone.utc)


def iso(dt):
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def parse_iso(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def get(key):
    """Return the cached document (or None)."""
    return db["nasa_cache"].find_one({"_id": key})


def age_seconds(entry):
    return (utcnow() - parse_iso(entry["fetched_at"])).total_seconds()


def put(key, data, source_url):
    doc = {"_id": key, "data": data, "fetched_at": iso(utcnow()), "source_url": source_url}
    db["nasa_cache"].replace_one({"_id": key}, doc, upsert=True)
    return doc


def clear():
    db["nasa_cache"].delete_many({})
