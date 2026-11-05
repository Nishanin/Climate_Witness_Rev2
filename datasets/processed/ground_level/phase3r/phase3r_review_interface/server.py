"""
CLIMORA Phase 3R — Web Review Server
Serves the independent human review interface with blind review masking and post-decision reveals.
"""

import os
import sys
import json
from pathlib import Path
from http.server import HTTPServer, SimpleHTTPRequestHandler
from socketserver import ThreadingMixIn
from typing import Any

INTERFACE_DIR = Path(__file__).resolve().parent
if str(INTERFACE_DIR) not in sys.path:
    sys.path.insert(0, str(INTERFACE_DIR))

from review_manager import Phase3RReviewManager

WEB_DIR = INTERFACE_DIR / "web"


class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    """Handles requests in separate threads."""
    daemon_threads = True


class Phase3RRequestHandler(SimpleHTTPRequestHandler):
    """Handles static web files and REST API endpoints for Phase 3R."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    @property
    def manager(self) -> Phase3RReviewManager:
        return self.server.manager

    def do_GET(self):
        url_path = self.path.split("?")[0]

        if url_path == "/" or url_path == "/index.html":
            self.serve_file(WEB_DIR / "index.html", "text/html")
        elif url_path == "/style.css":
            self.serve_file(WEB_DIR / "style.css", "text/css")
        elif url_path == "/app.js":
            self.serve_file(WEB_DIR / "app.js", "application/javascript")
        elif url_path == "/api/progress":
            self.send_json(self.manager.update_progress())
        elif url_path == "/api/records":
            # Mask AI labels for any unreviewed records to maintain strict blind protocol
            masked_records = [self.manager.get_record_for_ui(r["queue_id"]) for r in self.manager.records]
            self.send_json({"records": masked_records})
        elif url_path.startswith("/api/record/"):
            qid = url_path.replace("/api/record/", "")
            rec = self.manager.get_record_for_ui(qid)
            if rec:
                self.send_json(rec)
            else:
                self.send_error(404, f"Record not found: {qid}")
        elif url_path.startswith("/api/image/"):
            qid = url_path.replace("/api/image/", "")
            img_data = self.manager.get_image_bytes(qid)
            if img_data:
                b, mime = img_data
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("Content-Length", str(len(b)))
                self.send_header("Cache-Control", "public, max-age=3600")
                self.end_headers()
                self.wfile.write(b)
            else:
                self.send_error(404, f"Image not found for queue_id: {qid}")
        else:
            super().do_GET()

    def do_POST(self):
        url_path = self.path.split("?")[0]
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length > 0 else b"{}"

        try:
            data = json.loads(body.decode("utf-8"))
        except Exception:
            self.send_error(400, "Invalid JSON body")
            return

        if url_path == "/api/review":
            try:
                rec = self.manager.submit_review(
                    queue_id=data.get("queue_id", ""),
                    human_verified_label=data.get("human_verified_label", ""),
                    human_confidence=data.get("human_confidence", "medium"),
                    human_reviewer_id=data.get("human_reviewer_id", ""),
                    human_reviewer_notes=data.get("human_reviewer_notes", "")
                )
                self.send_json({"status": "success", "record": rec})
            except ValueError as ve:
                self.send_error(400, str(ve))
            except Exception as e:
                self.send_error(500, f"Server error: {e}")
        elif url_path == "/api/reset":
            try:
                rec = self.manager.reset_review(queue_id=data.get("queue_id", ""))
                self.send_json({"status": "success", "record": rec})
            except ValueError as ve:
                self.send_error(400, str(ve))
        else:
            self.send_error(404, "Endpoint not found")

    def serve_file(self, filepath: Path, content_type: str):
        if not filepath.exists():
            self.send_error(404, "File not found")
            return
        data = filepath.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, obj: Any, code: int = 200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def run_server(port: int = 8086, host: str = "127.0.0.1"):
    mgr = Phase3RReviewManager()
    server = ThreadedHTTPServer((host, port), Phase3RRequestHandler)
    server.manager = mgr
    print("=" * 64)
    print("  CLIMORA Phase 3R Independent Human Review Server Running")
    print(f"  URL: http://{host}:{port}/")
    print("  Blind Review Mode Enabled (AI labels masked until submission)")
    print("  Press Ctrl+C to stop.")
    print("=" * 64)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Phase 3R server...")
        server.shutdown()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8086
    run_server(port=port)

