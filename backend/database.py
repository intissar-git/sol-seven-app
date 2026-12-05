"""
MongoDB access layer.

The game tries to connect to MongoDB with PyMongo. If MongoDB is not running,
it falls back to a tiny in-memory store so that judges and teammates can still
play the game. The fallback is reported honestly by GET /api/health
("database": "memory-fallback") and nothing is persisted across restarts.

Collections (all documents are small and contain NO personal data):
  players       anonymous player profile: {_id, nickname?, age_mode, created_at}
  missions      one document per mission (full game state lives here)
  decisions     log of every decision taken (mission_id, sol, event, choice)
  discoveries   rover discoveries (mission_id, sol, destination, fact)
  nasa_cache    cached NASA API responses {_id: key, data, fetched_at, source_url}
  quiz_results  Astronaut Academy answers {mission_id?, lesson, correct, at}
  api_status    last real request outcome per NASA integration
"""
import copy
import logging
import threading

from pymongo import MongoClient
from pymongo.errors import PyMongoError

from config import Config

log = logging.getLogger(__name__)

COLLECTIONS = ["players", "missions", "decisions", "discoveries",
               "nasa_cache", "quiz_results", "api_status"]


# ---------------------------------------------------------------------------
# Minimal in-memory fallback implementing the few PyMongo methods we use.
# ---------------------------------------------------------------------------
class _Result:
    def __init__(self, inserted_id=None, matched=0):
        self.inserted_id = inserted_id
        self.matched_count = matched


class MemoryCollection:
    def __init__(self):
        self._docs = {}
        self._lock = threading.Lock()
        self._counter = 0

    @staticmethod
    def _match(doc, query):
        return all(doc.get(k) == v for k, v in (query or {}).items())

    def insert_one(self, doc):
        with self._lock:
            if "_id" not in doc:
                self._counter += 1
                doc["_id"] = f"mem-{self._counter}"
            self._docs[doc["_id"]] = copy.deepcopy(doc)
            return _Result(inserted_id=doc["_id"])

    def find_one(self, query=None):
        with self._lock:
            for d in self._docs.values():
                if self._match(d, query):
                    return copy.deepcopy(d)
        return None

    def find(self, query=None, sort=None, limit=0):
        with self._lock:
            docs = [copy.deepcopy(d) for d in self._docs.values() if self._match(d, query)]
        if sort:
            key, direction = sort[0]
            docs.sort(key=lambda d: d.get(key) or "", reverse=direction < 0)
        return docs[:limit] if limit else docs

    def replace_one(self, query, doc, upsert=False):
        with self._lock:
            for _id, d in self._docs.items():
                if self._match(d, query):
                    new = copy.deepcopy(doc)
                    new["_id"] = _id
                    self._docs[_id] = new
                    return _Result(matched=1)
        if upsert:
            self.insert_one(copy.deepcopy(doc))
        return _Result(matched=0)

    def delete_many(self, query):
        with self._lock:
            for _id in [i for i, d in self._docs.items() if self._match(d, query)]:
                del self._docs[_id]

    def count_documents(self, query):
        return len(self.find(query))


class MemoryDB(dict):
    def __getitem__(self, name):
        if name not in self:
            super().__setitem__(name, MemoryCollection())
        return super().__getitem__(name)


# ---------------------------------------------------------------------------
class Database:
    """Wraps either a real MongoDB database or the in-memory fallback."""

    def __init__(self):
        self.mode = "uninitialised"
        self.error = None
        self._db = None

    def connect(self, uri=None, name=None, force_memory=False):
        uri = uri or Config.MONGO_URI
        name = name or Config.DATABASE_NAME
        if force_memory:
            self._use_memory("forced by configuration")
            return self
        try:
            client = MongoClient(uri, serverSelectionTimeoutMS=Config.MONGO_TIMEOUT_MS)
            client.admin.command("ping")
            self._db = client[name]
            self._db["decisions"].create_index("mission_id")
            self._db["discoveries"].create_index("mission_id")
            self.mode = "mongodb"
            self.error = None
            log.info("Connected to MongoDB at %s (db=%s)", uri, name)
        except PyMongoError as exc:
            self._use_memory(str(exc).split(",")[0])
        return self

    def _use_memory(self, reason):
        self._db = MemoryDB()
        self.mode = "memory-fallback"
        self.error = reason
        log.warning("MongoDB unavailable (%s). Using in-memory fallback.", reason)

    def __getitem__(self, collection):
        if self._db is None:
            self.connect()
        return self._db[collection]

    def ping(self):
        if self.mode != "mongodb":
            return False
        try:
            self._db.client.admin.command("ping")
            return True
        except PyMongoError:
            return False


db = Database()
