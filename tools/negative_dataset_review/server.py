"""
CLIMORA Phase 3I — Negative Dataset Review Web Server
Lightweight HTTP server serving the human review interface and REST API.
Streams images directly from Flood10k.zip without unzipping.
"""

import sys
import json
import urllib.parse
from http.server import HTTPServer, SimpleHTTPRequestHandler
from socketserver import ThreadingMixIn
from pathlib import Path
from typing import Optional

TOOL_DIR = Path(__file__).resolve().parent
if str(TOOL_DIR) not in sys.path:
    sys.path.insert(0, str(TOOL_DIR))

from review_manager import NegativeReviewManager, BASE_DIR

WEB_DIR = Path(__file__).resolve().parent / "web"

class ThreadedHTTPServer(ThreadingMixIn, HTTPServer):
    daemon_threads = True

class ReviewRequestHandler(SimpleHTTPRequestHandler):
    """Custom HTTP handler for the review tool web interface and API."""

    manager: Optional[NegativeReviewManager] = None

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB_DIR), **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path.startswith("/api/"):
            self.handle_api_get(path, query)
        else:
            # Static files from WEB_DIR
            if path in ("", "/"):
                self.path = "/index.html"
            super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path.startswith("/api/"):
            self.handle_api_post(path)
        else:
            self.send_error(404, "Endpoint not found")

    def handle_api_get(self, path: str, query: dict):
        mgr = self.manager
        if mgr is None:
            self.send_json_response({"error": "Manager not initialized"}, 500)
            return

        if path == "/api/progress":
            progress = mgr.update_progress()
            self.send_json_response(progress)
            return

        elif path == "/api/samples":
            status = query.get("status", [None])[0] or None
            category = query.get("category", [None])[0] or None
            stream = query.get("stream", [None])[0] or None
            q_str = query.get("query", [None])[0] or None
            limit = int(query.get("limit", [50])[0])
            offset = int(query.get("offset", [0])[0])

            result = mgr.filter_samples(
                status=status,
                category=category,
                stream=stream,
                query=q_str,
                limit=limit,
                offset=offset
            )
            self.send_json_response(result)
            return

        elif path.startswith("/api/sample/"):
            sample_id = path[len("/api/sample/"):]
            sample = mgr.get_sample(sample_id)
            if sample:
                self.send_json_response(sample)
            else:
                self.send_json_response({"error": f"Sample not found: {sample_id}"}, 404)
            return

        elif path.startswith("/api/image/"):
            sample_id = path[len("/api/image/"):]
            image_bytes = mgr.get_image_bytes(sample_id)
            if image_bytes is None:
                self.send_error(404, f"Image not found for sample: {sample_id}")
                return

            sample = mgr.get_sample(sample_id)
            ext = ".jpg"
            if sample and "original_filename" in sample:
                ext = Path(sample["original_filename"]).suffix.lower()

            content_type = "image/jpeg"
            if ext == ".png":
                content_type = "image/png"
            elif ext == ".webp":
                content_type = "image/webp"

            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(image_bytes)))
            self.send_header("Cache-Control", "public, max-age=86400")
            self.end_headers()
            self.wfile.write(image_bytes)
            return

        elif path == "/api/export/csv":
            csv_path = mgr.export_csv()
            if not csv_path.exists():
                self.send_error(500, "Failed to generate CSV export")
                return

            with open(csv_path, "rb") as f:
                data = f.read()

            self.send_response(200)
            self.send_header("Content-Type", "text/csv; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="negative_review_annotations.csv"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        elif path == "/api/export/json":
            if not mgr.annotations_path.exists():
                self.send_error(500, "Annotations file does not exist")
                return

            with open(mgr.annotations_path, "rb") as f:
                data = f.read()

            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Disposition", 'attachment; filename="negative_review_annotations.json"')
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return

        self.send_json_response({"error": "Unknown API endpoint"}, 404)

    def handle_api_post(self, path: str):
        mgr = self.manager
        if mgr is None:
            self.send_json_response({"error": "Manager not initialized"}, 500)
            return

        if path.startswith("/api/review/"):
            sample_id = path[len("/api/review/"):]
            try:
                length = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(length).decode("utf-8")
                payload = json.loads(body)
            except Exception as e:
                self.send_json_response({"error": f"Invalid JSON payload: {e}"}, 400)
                return

            status = payload.get("status", "reviewed")
            category = payload.get("category")
            confidence = payload.get("confidence")
            notes = payload.get("notes", "")
            reviewer_id = payload.get("reviewer_id", "human_reviewer")

            try:
                updated = mgr.update_review(
                    sample_id=sample_id,
                    category=category,
                    confidence=confidence,
                    notes=notes,
                    reviewer_id=reviewer_id,
                    status=status
                )
                self.send_json_response({"status": "ok", "record": updated})
            except KeyError:
                self.send_json_response({"error": f"Sample not found: {sample_id}"}, 404)
            except ValueError as ve:
                self.send_json_response({"error": str(ve)}, 400)
            except Exception as e:
                self.send_json_response({"error": f"Internal error: {e}"}, 500)
            return

        self.send_json_response({"error": "Unknown API endpoint"}, 404)

    def send_json_response(self, data: dict, status: int = 200):
        body = json.dumps(data, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        # Override to keep logs clean
        sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")

def run_server(host: str = "127.0.0.1", port: int = 8088):
    """Starts the review server."""
    mgr = NegativeReviewManager()
    ReviewRequestHandler.manager = mgr

    server_address = (host, port)
    httpd = ThreadedHTTPServer(server_address, ReviewRequestHandler)
    print(f"============================================================")
    print(f"  CLIMORA Flood10K Negative Review Server")
    print(f"  Local Address: http://{host}:{port}/")
    print(f"  Dataset: 4,394 Flood10K normal candidates")
    print(f"  Direct archive streaming from Flood10k.zip active")
    print(f"============================================================")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server gracefully...")
        httpd.server_close()

if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="CLIMORA Negative Dataset Review Web Server")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8088, help="Port (default: 8088)")
    args = parser.parse_args()
    run_server(args.host, args.port)
