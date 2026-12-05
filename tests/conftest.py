import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app import create_app  # noqa: E402
from database import db  # noqa: E402


@pytest.fixture()
def app():
    """Flask app on the in-memory database so tests never touch real data."""
    application = create_app(force_memory_db=True)
    application.config.update(TESTING=True)
    yield application


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture(autouse=True)
def fresh_memory_db():
    db.connect(force_memory=True)
    yield


class FakeResponse:
    """Stand-in for requests.Response, used ONLY inside unit tests."""

    def __init__(self, status=200, json_data=None, text=None, headers=None):
        import json
        self.status_code = status
        self.headers = headers or {}
        if text is None:
            text = json.dumps(json_data) if json_data is not None else ""
        self.content = text.encode()
        self._text = text

    def json(self):
        import json
        return json.loads(self._text)


@pytest.fixture()
def fake_http(monkeypatch):
    """Route session.get calls to a dict of {url_substring: FakeResponse|Exception}."""
    from services import nasa_service
    routes = {}
    calls = []

    def fake_get(url, params=None, timeout=None, allow_redirects=True):
        calls.append((url, params, timeout))
        for key, resp in routes.items():
            if key in url:
                if isinstance(resp, Exception):
                    raise resp
                return resp
        raise AssertionError(f"Unexpected URL in test: {url}")

    monkeypatch.setattr(nasa_service.session, "get", fake_get)
    fake_get.routes = routes
    fake_get.calls = calls
    return fake_get


LIVE = os.getenv("RUN_LIVE_NASA") == "1"
