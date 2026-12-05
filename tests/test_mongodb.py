"""MongoDB connection tests. The real-server test is skipped when MongoDB is not running."""
import pytest

from config import Config
from database import Database


def test_falls_back_to_memory_when_mongo_unreachable():
    d = Database().connect(uri="mongodb://127.0.0.1:1/", name="nope")
    assert d.mode == "memory-fallback" and d.error
    d["missions"].insert_one({"_id": "m1", "state": {"sol": 1}})
    assert d["missions"].find_one({"_id": "m1"})["state"]["sol"] == 1
    d["missions"].replace_one({"_id": "m1"}, {"_id": "m1", "state": {"sol": 2}})
    assert d["missions"].find_one({"_id": "m1"})["state"]["sol"] == 2
    assert d["missions"].count_documents({}) == 1


@pytest.mark.mongo
def test_real_mongodb_roundtrip():
    d = Database().connect(uri=Config.MONGO_URI, name=Config.DATABASE_NAME + "_test")
    if d.mode != "mongodb":
        pytest.skip(f"MongoDB not running at {Config.MONGO_URI} ({d.error})")
    col = d["game_states_test"]
    col.delete_many({})
    col.replace_one({"_id": "t1"}, {"_id": "t1", "value": 42, "nested": {"Speed (km/s)": 800}}, upsert=True)
    assert col.find_one({"_id": "t1"})["value"] == 42
    assert d.ping()
    d._db.client.drop_database(Config.DATABASE_NAME + "_test")
