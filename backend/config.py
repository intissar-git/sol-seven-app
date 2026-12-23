"""
Central configuration for SOL SEVEN.

All values come from environment variables (loaded from a `.env` file at the
project root if present). Nothing secret is ever hard-coded here.
"""
import os
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")


class Config:
    # --- NASA -----------------------------------------------------------
    # api.nasa.gov key. Since the September 2026 migration, DONKI
    # no longer needs it (see README), but we keep it configurable for any
    # api.nasa.gov service a team may add later. It is NEVER sent to the browser.
    NASA_API_KEY = os.getenv("NASA_API_KEY", "").strip()

    # DONKI moved on 2026-09-30 from kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get
    # (and api.nasa.gov/DONKI, which now answers 301) to this base.
    # Source: https://ccmc.gsfc.nasa.gov/news/major-updates/
    DONKI_BASE_URL = os.getenv("DONKI_BASE_URL", "https://ccmc.gsfc.nasa.gov/DONKI-API/get")
    DONKI_WEB_URL = "https://ccmc.gsfc.nasa.gov/DONKI/"

    # NASA Image and Video Library (no key needed)
    IMAGES_API_URL = os.getenv("IMAGES_API_URL", "https://images-api.nasa.gov")

    HTTP_TIMEOUT = float(os.getenv("HTTP_TIMEOUT", "12"))

    # Cache lifetimes (seconds). Keeps us well under any rate limit.
    CACHE_TTL = {
        "donki": int(os.getenv("CACHE_TTL_DONKI", 3 * 3600)),
        "images": int(os.getenv("CACHE_TTL_IMAGES", 24 * 3600)),
    }

    # --- Database -------------------------------------------------------
    MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/")
    DATABASE_NAME = os.getenv("DATABASE_NAME", "sol_seven")
    MONGO_TIMEOUT_MS = int(os.getenv("MONGO_TIMEOUT_MS", "1500"))

    # --- Flask ----------------------------------------------------------
    FRONTEND_DIR = PROJECT_ROOT / "frontend"
    PORT = int(os.getenv("PORT", "5000"))
    DEBUG = os.getenv("FLASK_DEBUG", "1") == "1"
