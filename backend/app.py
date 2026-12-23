"""
SOL SEVEN - Flask application entry point.

Run from the project root:
    python backend/app.py
Then open http://localhost:5000
"""
import logging
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flask import Flask, jsonify, send_from_directory  # noqa: E402

from config import Config  # noqa: E402
from database import db  # noqa: E402
from routes.game_routes import bp as game_bp  # noqa: E402
from routes.nasa_routes import bp as nasa_bp  # noqa: E402


def create_app(force_memory_db=False):
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    app = Flask(__name__, static_folder=None)
    db.connect(force_memory=force_memory_db)

    app.register_blueprint(nasa_bp)
    app.register_blueprint(game_bp)

    @app.get("/api/health")
    def health():
        return jsonify({
            "status": "ok",
            "database": db.mode,
            "database_detail": db.error or Config.DATABASE_NAME,
            "nasa_key_configured": bool(Config.NASA_API_KEY) and Config.NASA_API_KEY != "YOUR_NASA_API_KEY",
        })

    @app.errorhandler(404)
    def not_found(_):
        return jsonify({"error": "Not found"}), 404

    @app.errorhandler(500)
    def server_error(_):
        return jsonify({"error": "Internal server error"}), 500

    # --- Serve the frontend (same origin, so no CORS setup needed) ---
    @app.get("/")
    def index():
        return send_from_directory(Config.FRONTEND_DIR, "index.html")

    @app.get("/<path:path>")
    def static_files(path):
        if path.startswith("api/"):
            return jsonify({"error": "Not found"}), 404
        return send_from_directory(Config.FRONTEND_DIR, path)

    return app


if __name__ == "__main__":
    create_app().run(host="127.0.0.1", port=Config.PORT, debug=Config.DEBUG)
