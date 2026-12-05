"""
REAL connectivity tests against NASA. Skipped by default (they need internet).

Run them with:
    Windows PowerShell:  $env:RUN_LIVE_NASA="1"; python -m pytest tests/test_nasa_live.py -v
    macOS / Linux:       RUN_LIVE_NASA=1 python -m pytest tests/test_nasa_live.py -v
"""
import pytest

from conftest import LIVE
from services import nasa_service as nasa

pytestmark = [pytest.mark.live, pytest.mark.skipif(not LIVE, reason="set RUN_LIVE_NASA=1 to call real NASA APIs")]


@pytest.mark.parametrize("event_type", ["CME", "FLR", "SEP", "GST", "IPS", "notifications"])
def test_donki_live(event_type):
    env = nasa.get_space_weather(event_type, 30, force_refresh=True)
    assert env["status"] == "live", env["error"]
    assert isinstance(env["items"], list)


def test_images_live():
    env = nasa.search_images("mars rover", 5, force_refresh=True)
    assert env["status"] == "live", env["error"]
    assert env["items"] and env["items"][0]["image"].startswith("https://")
