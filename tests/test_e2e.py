"""
End-to-end browser test: plays a whole mission in a real (headless) browser,
checks navigation, buttons, responsive layout, and that no JavaScript errors occur.

Needs:  pip install playwright   and   python -m playwright install chromium
(or set CHROME_PATH to an installed Chrome). Skipped automatically otherwise.
Screenshots are written to tests/screenshots/.
"""
import os
import socket
import threading
from pathlib import Path

import pytest

pytestmark = pytest.mark.e2e
sync_api = pytest.importorskip("playwright.sync_api")

SHOTS = Path(__file__).parent / "screenshots"


def _free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


@pytest.fixture(scope="module")
def server():
    from werkzeug.serving import make_server
    from app import create_app
    app = create_app(force_memory_db=True)
    port = _free_port()
    srv = make_server("127.0.0.1", port, app, threaded=True)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{port}"
    srv.shutdown()


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        # software WebGL so the 3D rover view also renders on machines without a GPU
        kwargs = {"headless": True, "args": ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]}
        chrome = os.getenv("CHROME_PATH") or ("/usr/bin/google-chrome" if Path("/usr/bin/google-chrome").exists() else None)
        if chrome:
            kwargs["executable_path"] = chrome
        try:
            b = p.chromium.launch(**kwargs)
        except Exception as exc:  # no browser installed
            pytest.skip(f"No browser available: {exc}")
        yield b
        b.close()


def _page(browser, w=1440, h=900):
    ctx = browser.new_context(viewport={"width": w, "height": h})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(m.text))
    return page, errors


def _canvas_has_pixels(page):
    """Read back the WebGL canvas and check it is not a single flat colour."""
    return page.evaluate("""() => {
        const c = document.querySelector('#rover-map canvas');
        const tmp = document.createElement('canvas'); tmp.width = 64; tmp.height = 44;
        const x = tmp.getContext('2d'); x.drawImage(c, 0, 0, 64, 44);
        const d = x.getImageData(0, 0, 64, 44).data; const seen = new Set();
        for (let i = 0; i < d.length; i += 16) seen.add((d[i] >> 4) + ',' + (d[i+1] >> 4) + ',' + (d[i+2] >> 4));
        return seen.size > 8;
    }""")


def shot(page, **kw):
    page.wait_for_timeout(450)  # let the 0.35 s screen fade-in finish
    page.screenshot(**kw)


def test_full_mission_in_browser(server, browser):
    SHOTS.mkdir(exist_ok=True)
    page, errors = _page(browser)
    page.goto(server)
    page.wait_for_selector("#landing-art svg")
    shot(page, path=SHOTS / "01-landing.png")

    page.click("text=Start a new mission")
    shot(page, path=SHOTS / "02-age.png")
    page.click("[data-mode=junior]")
    page.wait_for_selector("#screen-tutorial.active")
    for _ in range(4):
        page.click("#tut-next")
    page.click("#tut-next")
    page.wait_for_selector("#screen-command.active .choice")
    shot(page, path=SHOTS / "03-command.png", full_page=True)

    for sol in range(1, 8):
        page.wait_for_selector("#screen-command.active .choice")
        assert f"Sol {sol} / 7" in page.inner_text("#sol-badge")
        page.locator(".choice").first.click()
        page.wait_for_selector("[data-action=end-sol]")
        if sol == 1:
            shot(page, path=SHOTS / "04-outcome.png")
            page.click("#bottom-nav [data-nav=rover]")
            page.wait_for_selector("#screen-rover.active #rover-info [data-dest=dunes]")
            page.wait_for_selector("#rover-map.is-3d canvas", timeout=15000)   # the 3D world is running
            page.wait_for_timeout(1500)
            assert _canvas_has_pixels(page), "3D canvas is blank"
            shot(page, path=SHOTS / "05a-rover-3d.png")
            page.click("#rover-info [data-dest=dunes]")
            page.click("#btn-send")
            page.wait_for_timeout(2200)
            shot(page, path=SHOTS / "05b-rover-driving.png")
            page.wait_for_selector("text=Discovery!", timeout=30000)
            shot(page, path=SHOTS / "05c-rover-back.png", full_page=True)
            page.click("text=← Command Center")
        page.click("[data-action=end-sol]")
        page.wait_for_selector("#modal:not(.hidden)")
        if sol == 1:
            shot(page, path=SHOTS / "06-night.png")
        page.click("#modal [data-action=close-modal]")

    page.wait_for_selector("text=See mission report")
    page.click("text=See mission report")
    page.wait_for_selector("#report-content .result-hero")
    shot(page, path=SHOTS / "07-report.png", full_page=True)

    page.click("#report-content [data-nav=twin]")
    page.wait_for_selector("#twin-content .compare-table")
    page.click("[data-strat=explorer]")
    page.wait_for_selector("#twin-content .compare-table")
    shot(page, path=SHOTS / "08-twin.png", full_page=True)

    page.click("#bottom-nav [data-nav=academy]")
    page.click("[data-lesson=sol]")
    page.click("[data-opt='1']")
    page.wait_for_selector(".feedback.ok")
    shot(page, path=SHOTS / "09-academy.png", full_page=True)

    page.click("#bottom-nav [data-nav=earth]")
    page.fill("#msg-text", "How can we save energy?")
    page.click("#msg-form button[type=submit]")
    page.wait_for_selector(".msg.out")
    shot(page, path=SHOTS / "10-earth.png")

    page.click("#bottom-nav [data-nav=photos]")
    page.wait_for_selector("#photos-content .meta-bar", timeout=60000)
    assert page.query_selector("#screen-science") is None
    shot(page, path=SHOTS / "11-photos.png", full_page=True)
    page.click("[data-q='olympus mons']")
    page.wait_for_selector("#photos-content .meta-bar", timeout=60000)

    # resume after reload
    page.reload()
    page.wait_for_selector("#btn-resume:not(.hidden)")
    page.click("#btn-resume")
    page.wait_for_selector("#screen-report.active")
    assert not errors, errors


@pytest.mark.parametrize("w,h,name", [(820, 1180, "tablet"), (390, 844, "mobile")])
def test_responsive_layout(server, browser, w, h, name):
    page, errors = _page(browser, w, h)
    page.goto(server)
    page.click("text=Start a new mission")
    page.click("[data-mode=explorer]")
    page.click("text=Skip briefing")
    page.wait_for_selector("#screen-command.active .choice")
    shot(page, path=SHOTS / f"13-command-{name}.png", full_page=True)
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 1, f"horizontal overflow of {overflow}px on {name}"
    assert len(page.query_selector_all(".choice")) == 2  # explorer mode: two choices
    assert not errors, errors


def test_photo_grid_layout(server, browser):
    """Layout check only: the browser's request is answered with a small TEST payload
    (same shape as our /api/nasa/images envelope) because CI may have no internet."""
    import json
    page, errors = _page(browser, 1280, 900)
    dot = "https://images-assets.nasa.gov/image/TEST/TEST~medium.png"
    png = (Path(__file__).parent.parent / "docs" / "screenshots" / "03-command.png").read_bytes()
    page.route("https://images-assets.nasa.gov/**", lambda r: r.fulfill(status=200, content_type="image/png", body=png))
    env = {"integration": "images", "status": "live", "source": "NASA Image and Video Library",
           "source_url": "https://images-api.nasa.gov/search?q=mars", "docs_url": "", "retrieved_at": "2026-11-15T12:00:00Z",
           "error": None, "items": [{"nasa_id": f"TEST{i}", "title": f"Test photo {i}", "description": "Layout test item " * 8,
                                      "date": "2021-02-18T00:00:00Z", "center": "JPL", "thumb": dot, "image": dot, "large": dot,
                                      "page": "https://images.nasa.gov/details/TEST"} for i in range(6)]}
    page.route("**/api/nasa/images*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(env)))
    page.goto(server)
    page.click("text=See real Mars photos")
    page.wait_for_selector(".photo-card img")
    assert len(page.query_selector_all(".photo-card")) == 6
    assert "Fresh from NASA" in page.inner_text("#photos-content")
    page.click("[data-photo='0']")
    page.wait_for_selector("#modal:not(.hidden) .nasa-img.big")
    shot(page, path=SHOTS / "11b-photos-grid.png")
    page.keyboard.press("Escape")
    assert not errors, errors


def test_rover_3d_on_mobile(server, browser):
    page, errors = _page(browser, 390, 844)
    page.goto(server)
    page.click("text=Start a new mission")
    page.click("[data-mode=junior]")
    page.click("text=Skip briefing")
    page.locator(".choice").first.click()
    page.click("#bottom-nav [data-nav=rover]")
    page.wait_for_selector("#rover-map.is-3d canvas", timeout=15000)
    page.wait_for_timeout(1200)
    assert _canvas_has_pixels(page)
    shot(page, path=SHOTS / "14-rover-mobile.png", full_page=True)
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 1
    assert not errors, errors
