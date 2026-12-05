"""
NASA response parsing, error handling and caching.

The payloads below are SMALL TEST FIXTURES shaped like the documented responses
(field names taken from the official docs / real responses). They are used only
to unit-test our parsing; the running game never uses them.
Real connectivity is tested in tests/test_nasa_live.py.
"""
import requests

from services import nasa_service as nasa
from services import cache_service
from conftest import FakeResponse

CME = [{
    "activityID": "2026-11-10T08:24:00-CME-001", "startTime": "2026-11-10T08:24Z",
    "sourceLocation": "N15W30", "note": "<p>Partial halo CME</p>",
    "link": "https://ccmc.gsfc.nasa.gov/DONKI/view/CME/12345/-1",
    "cmeAnalyses": [{"speed": 820.0, "type": "C", "halfAngle": 40.0, "isMostAccurate": True, "note": "Fit"}],
}]
FLR = [
    {"flrID": "2026-11-12T01:00:00-FLR-001", "beginTime": "2026-11-12T01:00Z", "peakTime": "2026-11-12T01:12Z",
     "endTime": "2026-11-12T01:30Z", "classType": "M2.1", "sourceLocation": "S10E20", "activeRegionNum": 14567,
     "link": "https://ccmc.gsfc.nasa.gov/DONKI/view/FLR/1/-1"},
    {"flrID": "2026-11-11T01:00:00-FLR-001", "beginTime": "2026-11-11T01:00Z", "classType": "C3.0"},
]
GST = [{"gstID": "G1", "startTime": "2026-11-09T00:00Z", "allKpIndex": [{"kpIndex": 5.0}, {"kpIndex": 6.33}], "link": "x"}]
IMAGES = {"collection": {"version": "1.1", "items": [
    {"href": "https://images-assets.nasa.gov/image/PIA1/collection.json",
     "data": [{"center": "JPL", "date_created": "2021-03-01T00:00:00Z", "description": "Jezero <b>crater</b>",
               "media_type": "image", "nasa_id": "PIA1", "title": "Jezero", "keywords": ["Mars"]}],
     "links": [{"href": "https://images-assets.nasa.gov/image/PIA1/PIA1~thumb.jpg", "rel": "preview", "render": "image"},
               {"href": "https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg", "rel": "alternate", "render": "image"}]},
    {"data": [{"media_type": "video", "nasa_id": "V1", "title": "video"}], "links": []},
    {"data": [{"media_type": "image", "nasa_id": "NOLINK", "title": "no links"}], "links": []},
]}}


def test_donki_cme_parsing(fake_http):
    fake_http.routes["DONKI-API/get/CME"] = FakeResponse(json_data=CME)
    env = nasa.get_space_weather("CME", 30)
    assert env["status"] == "live" and env["retrieved_at"]
    ev = env["items"][0]
    assert ev["measurements"]["Speed (km/s)"] == 820.0
    assert ev["description"] == "Partial halo CME"
    url, params, timeout = fake_http.calls[0]
    assert url == "https://ccmc.gsfc.nasa.gov/DONKI-API/get/CME"
    assert set(params) == {"startDate", "endDate"} and timeout


def test_donki_flare_sorted_and_gst_kp(fake_http):
    fake_http.routes["/FLR"] = FakeResponse(json_data=FLR)
    fake_http.routes["/GST"] = FakeResponse(json_data=GST)
    flr = nasa.get_space_weather("FLR")["items"]
    assert flr[0]["measurements"]["Flare class"] == "M2.1"
    assert nasa.get_space_weather("GST")["items"][0]["measurements"]["Max Kp index (Earth)"] == 6.33


def test_donki_empty_body_means_no_events(fake_http):
    fake_http.routes["/SEP"] = FakeResponse(text="")
    env = nasa.get_space_weather("SEP")
    assert env["status"] == "live" and env["items"] == []


def test_redirect_reported_as_error(fake_http):
    fake_http.routes["/IPS"] = FakeResponse(status=301, text="", headers={"Location": "https://ccmc.gsfc.nasa.gov/news/"})
    env = nasa.get_space_weather("IPS")
    assert env["status"] == "error" and "301" in env["error"] and env["items"] == []


def test_http_error_timeout_and_bad_json(fake_http):
    fake_http.routes["/CME"] = FakeResponse(status=503, text="down")
    assert "503" in nasa.get_space_weather("CME")["error"]
    fake_http.routes["/FLR"] = requests.Timeout()
    assert "Timed out" in nasa.get_space_weather("FLR")["error"]
    fake_http.routes["/GST"] = FakeResponse(text="<html>not json</html>")
    assert "not valid JSON" in nasa.get_space_weather("GST")["error"]
    fake_http.routes["images-api"] = requests.ConnectionError()
    assert "Network error" in nasa.search_images("mars")["error"]


def test_unexpected_shape_is_error_not_crash(fake_http):
    fake_http.routes["images-api"] = FakeResponse(json_data={"unexpected": True})
    env = nasa.search_images("mars")
    assert env["status"] == "error" and "format" in env["error"]


def test_cache_then_stale_cache(fake_http):
    fake_http.routes["images-api"] = FakeResponse(json_data=IMAGES)
    live = nasa.search_images("jezero", 5)
    assert live["status"] == "live"
    cached = nasa.search_images("jezero", 5)
    assert cached["status"] == "cached" and cached["items"] == live["items"]
    assert len(fake_http.calls) == 1  # no second request to NASA
    fake_http.routes["images-api"] = requests.Timeout()
    stale = nasa.search_images("jezero", 5, force_refresh=True)
    assert stale["status"] == "stale-cache" and stale["items"] == live["items"] and stale["error"]


def test_images_parsing(fake_http):
    fake_http.routes["images-api"] = FakeResponse(json_data=IMAGES)
    items = nasa.search_images("mars")["items"]
    assert len(items) == 1  # video and link-less items dropped
    i = items[0]
    assert i["image"].endswith("~medium.jpg") and i["thumb"].endswith("~thumb.jpg")
    assert i["description"] == "Jezero crater"
    assert i["page"] == "https://images.nasa.gov/details/PIA1"
    assert fake_http.calls[0][1]["media_type"] == "image"


def test_status_connected_only_after_real_success(fake_http):
    st = nasa.integration_status()
    assert all(st[k]["state"] == "not-tested" for k in nasa.PROBES)
    fake_http.routes["images-api"] = requests.Timeout()
    nasa.search_images("mars")
    assert nasa.integration_status()["images"]["state"] == "unavailable"
    fake_http.routes["images-api"] = FakeResponse(json_data=IMAGES)
    nasa.search_images("mars", force_refresh=True)
    assert nasa.integration_status()["images"]["state"] == "connected"
    fake_http.routes["images-api"] = requests.Timeout()
    nasa.search_images("mars", force_refresh=True)
    assert nasa.integration_status()["images"]["state"] == "cached"


def test_no_api_key_in_any_request(fake_http, monkeypatch):
    from config import Config
    monkeypatch.setattr(Config, "NASA_API_KEY", "SECRET123")
    fake_http.routes["DONKI"] = FakeResponse(json_data=[])
    fake_http.routes["images-api"] = FakeResponse(json_data=IMAGES)
    nasa.get_space_weather("CME")
    env = nasa.search_images("mars")
    assert all("SECRET123" not in str(c) for c in fake_http.calls)
    assert "SECRET123" not in str(env)
    cache_service.clear()
