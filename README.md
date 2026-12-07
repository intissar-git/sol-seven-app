# 🚀 SOL SEVEN
### *Think. Decide. Survive.* — NASA Space Apps Challenge 2026 · Junior Astronaut Mission Trainer

An educational browser game for children aged **7–12**. The player commands the first **simulated** human outpost on Mars for seven Martian sols: managing energy, oxygen, water, food and protection, exploring with a rover, and learning real space science from **real NASA open data**.

> ⚠️ This is a student project, **not an official NASA product**. No human base exists on Mars. All gameplay numbers are simulated. NASA data shown in the game is real and always labelled with its source, retrieval time and live/cached/archived status.

---

## 1. Features

| Area | What it does |
|---|---|
| **Command Center** | 5 resource bars with usage text, critical alerts and ❓ explanations. Each sol brings an event card with 2–3 choices, and every choice has a trade-off. Includes a goals panel, sol progress and alerts. |
| **7-sol mission** | The order of events is fixed by a seed. A space-weather alert always comes on sol 3 or 4, and a science discovery on sol 2 or 5. You can lose: oxygen, water or food at 0 ends the mission. |
| **Simulation rules** | Documented at the top of `backend/services/game_engine.py`. Resources depend on each other: energy makes oxygen and recycled water, and water plus light grows food. |
| **3D rover exploration** | A 3D Mars world built with Three.js: a crater with a delta, a giant volcano, a winding canyon, a polar ice plateau, dunes and a layered mountain. Each is a game location inspired by a real Mars place (Jezero, Olympus Mons, Valles Marineris…). Drag to look around and zoom, then tap a glowing beacon or pick from the list. The six-wheeled rover drives around the base, follows the terrain with a chase camera, drills a sample and drives back. Each trip costs energy and you get one per sol. A 2D map is used automatically if the device has no WebGL. |
| **Mars Photos** | Real photos from the NASA Image and Video Library, explained in kid-friendly words. There are 8 picture topics (Mars ground, rovers, helicopter, volcano, canyon, ice…) plus a search box that keeps searches about Mars. Tap a photo to see it big. The page says plainly where the photos came from and whether they are fresh or saved earlier. |
| **Real data in gameplay** | The solar-activity event shows the latest real DONKI flare or CME. It is labelled clearly: the event was observed near the Sun or Earth, it is not a Mars measurement, and its effects in the game are simulated. |
| **Mission Twin** | Replays the same seed with an automatic strategy (cautious / explorer / balanced). Shows charts, a side-by-side table, and explanations of *why* the results differ for each sol. You can replay the mission with the same events. |
| **Earth Connection** | Messages with a simulated light-time delay, chosen from the real 3–22 minute range and clearly labelled as simplified. Messages queue during communication blackouts and get replies from simulated Mission Control. |
| **Astronaut Academy** | 9 lessons with illustrations, simple and advanced texts, quizzes with instant feedback, and a glossary. Correct answers count toward a mission objective. |
| **Age modes** | **Explorer (7–9):** big buttons, 2 choices, arrows instead of numbers, easier consumption. **Junior (10–11):** 3 choices with numbers. **Commander (12):** daily forecast panel, tighter supplies, scientific text and full DONKI measurements. |
| **Mission report** | Result, stars, resource history chart and table, decisions with explanations, discoveries, objectives and lessons learned. |
| **Save / resume** | The full state is stored in MongoDB and the mission id in `localStorage`. Players are anonymous: no name or account is ever requested. |

---

## 2. Architecture

```
Browser (HTML/CSS/vanilla JS modules)
   │  fetch() — REST JSON, same origin
   ▼
Flask (backend/app.py) ── routes/game_routes.py ── services/game_engine.py  (pure simulation)
                       └─ routes/nasa_routes.py ── services/nasa_service.py ──► NASA APIs
                                                   services/cache_service.py ──► MongoDB nasa_cache
                       └─ database.py ──► MongoDB (PyMongo)  [in-memory fallback if Mongo is down]
```

- The browser **never calls NASA directly** and never sees an API key.
- Flask serves the frontend too, so there is nothing to configure for CORS.
- The 3D rover world uses **Three.js**, a plain JavaScript graphics library (not a framework like React or Vue), so the frontend is still vanilla JS. Charts use **Chart.js**. Both are bundled locally.

```
sol-seven/
├── backend/
│   ├── app.py              Flask app + static frontend + /api/health
│   ├── config.py           all settings from environment / .env
│   ├── database.py         PyMongo connection + in-memory fallback
│   ├── routes/game_routes.py, nasa_routes.py
│   ├── services/nasa_service.py, game_engine.py, cache_service.py
│   └── requirements.txt
├── frontend/
│   ├── index.html
│   ├── css/style.css
│   └── js/ app.js game.js rover.js rover3d.js photos.js ui.js api.js academy.js earth.js twin.js
│       └── vendor/  three.module.min.js (Three.js r187, MIT), chart.umd.min.js (Chart.js 4.4.1, MIT)
├── tests/                  pytest: engine, routes, NASA parsing, MongoDB, live NASA, browser E2E
├── .vscode/launch.json     F5 to run Flask in VS Code
├── .env.example  .gitignore  pytest.ini  README.md
```

### MongoDB collections
| Collection | Content |
|---|---|
| `players` | anonymous id, chosen age mode, creation date (optional nickname is never asked for in the UI) |
| `missions` | full game state (resources, plan, decisions, history, messages) |
| `decisions` | one log entry per decision |
| `discoveries` | rover discoveries |
| `quiz_results` | Academy answers (lesson id + correct/incorrect) |
| `nasa_cache` | normalised NASA responses + `fetched_at` + exact `source_url` |
| `api_status` | result of the last real request per integration (feeds `/api/nasa/status`) |

---

## 3. NASA APIs used (checked November 2026)

| Integration | Exact endpoint used | Key? | Docs |
|---|---|---|---|
| **DONKI** space weather (CME, FLR, SEP, GST, IPS, notifications) | `https://ccmc.gsfc.nasa.gov/DONKI-API/get/{TYPE}?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` | No | [CCMC announcement](https://ccmc.gsfc.nasa.gov/news/major-updates/) · [DONKI](https://ccmc.gsfc.nasa.gov/DONKI/) |
| **NASA Image and Video Library** | `https://images-api.nasa.gov/search?q=…&media_type=image&page_size=N` | No | [API docs PDF](https://images.nasa.gov/docs/images.nasa.gov_api_docs.pdf) |

**About the 2026 migrations**
- **DONKI** moved on **30 September 2026**. The old `kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/…` and `api.nasa.gov/DONKI/…` addresses now answer with an HTTP 301 redirect to a news page. CCMC says the parameters and JSON format did not change, and the new API needs no key. Our code reports any redirect as an error instead of following it, so a future move will be noticed straight away.

**NASA API key.** Neither integration needs a key today. `NASA_API_KEY` is still read from `.env` on the server, so a team can add api.nasa.gov services later; `/api/nasa/status` shows whether it is configured. To get a key, fill in the short form at <https://api.nasa.gov/> and the key arrives by email. `DEMO_KEY` works for quick tests but has much lower rate limits (about 30 requests per hour and 50 per day per IP address). Replace it with your personal key in `.env`.

**Honesty rules in the code**
- Every response has a `status`, which is one of:
  - `live`: NASA just answered.
  - `cached`: a real answer that is younger than its time-to-live (TTL).
  - `stale-cache`: NASA is down, so the last real answer is shown with a warning.
  - `error`: no data is shown, and nothing is invented.
- `/api/nasa/status` reports **connected** only if the last real request succeeded; `?probe=1` makes fresh requests.
- DONKI events are never presented as radiation doses at Mars.

---

## 4. Setup on Windows with VS Code

### Prerequisites
- **Python 3.10+**: <https://www.python.org/downloads/>. Tick "Add Python to PATH" during installation.
- **MongoDB Community Server** (optional): <https://www.mongodb.com/try/download/community>. Install it "as a Service" if you want local saves to persist. MongoDB Compass is optional.
- **VS Code** with the **Python** extension.

### Quick start with the script
From the project folder, open PowerShell and run:
```powershell
.\run.ps1
```
The script creates `.venv` if needed, installs the dependencies from `backend\requirements.txt`, and starts the game at **<http://localhost:5000>**. Keep the terminal open while playing; press **Ctrl+C** to stop the server. MongoDB is optional; without a reachable MongoDB server, the game uses its in-memory fallback and saves are lost when it restarts.

If PowerShell blocks the script, allow locally created scripts for your Windows account, then run it again:
```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

### Steps (VS Code → Terminal → New Terminal, PowerShell)
```powershell
cd path\to\sol-seven

# 1) virtual environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1
#   If PowerShell blocks scripts, run this once:  Set-ExecutionPolicy -Scope CurrentUser RemoteSigned

# 2) dependencies
pip install -r backend\requirements.txt

# 3) configuration
copy .env.example .env
#   then open .env and set NASA_API_KEY (optional), MONGO_URI, DATABASE_NAME

# 4) make sure MongoDB is running
Get-Service MongoDB          # should say "Running"
#   if not:  net start MongoDB   (run the terminal as Administrator)

# 5) start the game
python backend\app.py
```
Open **<http://localhost:5000>** in your browser.

- **F5 in VS Code:** the included `.vscode/launch.json` ("Run SOL SEVEN (Flask)") starts Flask with the debugger.
- **Without MongoDB:** the game still runs on an in-memory store (saves are lost on restart). `GET /api/health` shows `"database": "memory-fallback"`.

macOS/Linux: `python3 -m venv .venv && source .venv/bin/activate`, then the same commands with `/` instead of `\`.

---

## 5. Deployment on Railway

The root [`Dockerfile`](Dockerfile) builds the Flask app, installs `backend/requirements.txt`, and starts it with Gunicorn. Railway detects the Dockerfile and uses `/api/health` as the deployment health check.

1. Push the project to GitHub.
2. In Railway, create a project and choose **Deploy from GitHub repo**, then select this repository.
3. Railway builds and starts the service from the root `Dockerfile`. It supplies the `PORT` environment variable automatically.
4. To keep saves and NASA cache across restarts, add a MongoDB service or use MongoDB Atlas, then set `MONGO_URI` to its connection string and `DATABASE_NAME` to `sol_seven`. For Atlas, allow connections from Railway in the Atlas Network Access settings.
5. Optionally set `NASA_API_KEY`; it is not required by the current NASA integrations.
6. Open the public domain generated in Railway and check `<your-url>/api/health`.

Without a reachable MongoDB, the app uses its in-memory fallback. Saves and NASA cache are lost when the Railway service restarts or scales, so configure MongoDB for persistence.

---

## 6. Testing

```powershell
# All offline tests (engine, routes, NASA parsing & error handling, MongoDB fallback, frontend wiring)
python -m pytest -v

# REAL NASA connectivity tests (needs internet)
$env:RUN_LIVE_NASA="1"; python -m pytest tests\test_nasa_live.py -v; Remove-Item Env:RUN_LIVE_NASA

# Real MongoDB test runs automatically when MongoDB is reachable at MONGO_URI (skipped otherwise)

# Browser end-to-end test (plays a full mission, checks responsive layout, saves screenshots in tests\screenshots)
pip install playwright
python -m playwright install chromium
python -m pytest tests\test_e2e.py -v
```

### Test each NASA integration by hand (with the server running)
| Integration | URL to open |
|---|---|
| Space weather (all types) | <http://localhost:5000/api/nasa/space-weather> |
| One type | <http://localhost:5000/api/nasa/space-weather?type=FLR&days=30> |
| DONKI notifications | <http://localhost:5000/api/nasa/space-weather/alerts> |
| Images | <http://localhost:5000/api/nasa/images?q=perseverance> |
| Status | <http://localhost:5000/api/nasa/status?probe=1> |

Add `&refresh=1` to bypass the cache. Each JSON answer includes `status`, `source_url`, `retrieved_at` and `items`.

### Game API (summary)
`GET /api/game/meta` · `POST /api/game/new {mode}` · `GET /api/game/<id>` · `POST /api/game/<id>/decide {choice}` · `POST /api/game/<id>/rover {destination}` · `POST /api/game/<id>/end-sol` · `POST /api/game/<id>/quiz {lesson, correct}` · `POST /api/game/<id>/messages {text}` · `GET /api/game/<id>/report` · `GET /api/game/<id>/twin?strategy=cautious|explorer|balanced` · `POST /api/game/<id>/replay`

---

## 7. Known limitations
- **Simulation values are educational simplifications.** They are not engineering data, and the Mission Twin strategies are teaching policies, not NASA plans.
- **Light-time delay:** a fixed value per mission inside the real 3–22 minute range. It is not today's actual Earth–Mars distance.
- **Libraries are bundled:** Three.js and Chart.js ship inside `frontend/js/vendor/`, so the 3D world and charts also work offline. Only Google Fonts load from the internet; offline, system fonts are used.
- **3D world:** the terrain and landmarks are simplified, stylised shapes made with math, not real elevation data. On very old devices without WebGL the game falls back to the 2D map.
- **No accounts:** saves are tied to the browser via `localStorage`.

## 8. Scientific accuracy & child safety
- No personal data is collected. Children are never asked for their name, age or email; they only choose an age *mode*.
- Real NASA facts and photos are labelled **Real science** or **Real NASA photo**. Game places are labelled **Game location, inspired by …**. Consequences are labelled **simulated**.
- Text from NASA is escaped before display, and only `http(s)` links are rendered.
