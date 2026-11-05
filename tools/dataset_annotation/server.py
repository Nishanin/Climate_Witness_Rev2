import os
import sys
import json
import mimetypes
from datetime import datetime
from pathlib import Path
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

# Import annotation manager from local directory
current_dir = Path(__file__).resolve().parent
sys.path.insert(0, str(current_dir))
from annotation_manager import AnnotationManager, VALID_LABELS, VALID_STATUSES, VALID_CONFIDENCES

class AnnotationRequestHandler(BaseHTTPRequestHandler):
    manager = None
    repo_root = None
    web_dir = None

    def log_message(self, format, *args):
        # Clean custom logging or silent to avoid cluttering stdout
        sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")

    def send_json_response(self, data, status_code=200):
        body = json.dumps(data, indent=2).encode('utf-8')
        self.send_response(status_code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, message, status_code=400):
        self.send_json_response({"error": message, "status": status_code}, status_code=status_code)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        # 1. API Endpoints
        if path == '/api/progress':
            summary = self.manager.get_progress_summary()
            self.send_json_response(summary)
            return

        elif path == '/api/samples':
            filter_status = query.get('status', [None])[0]
            filter_label = query.get('label', [None])[0]
            samples = self.manager.get_all_samples(filter_status=filter_status, filter_label=filter_label)
            progress = self.manager.get_progress_summary()
            self.send_json_response({
                "samples": samples,
                "progress": progress
            })
            return

        elif path.startswith('/api/sample/'):
            sid = path[len('/api/sample/'):].strip()
            sample = self.manager.get_sample(sid)
            if sample is None:
                self.send_error_json(f"Sample '{sid}' not found", 404)
            else:
                self.send_json_response(sample)
            return

        # 2. Serve Image files from datasets/processed/flood_area_segmentation/images
        elif path.startswith('/api/image/'):
            fname = path[len('/api/image/'):].strip()
            # Prevent path traversal
            if '..' in fname or '/' in fname or '\\' in fname:
                self.send_error_json("Invalid filename", 400)
                return
            img_path = self.manager.images_dir / fname
            if not img_path.exists():
                self.send_error_json("Image not found", 404)
                return
            self._serve_file(img_path, 'image/jpeg')
            return

        # 3. Serve Mask files from datasets/processed/flood_area_segmentation/masks
        elif path.startswith('/api/mask/'):
            fname = path[len('/api/mask/'):].strip()
            if '..' in fname or '/' in fname or '\\' in fname:
                self.send_error_json("Invalid filename", 400)
                return
            mask_path = self.manager.masks_dir / fname
            if not mask_path.exists():
                self.send_error_json("Mask not found", 404)
                return
            self._serve_file(mask_path, 'image/png')
            return

        # 4. Static frontend files
        else:
            rel_path = path.lstrip('/')
            if not rel_path or rel_path == '':
                rel_path = 'index.html'

            file_path = (self.web_dir / rel_path).resolve()
            # Ensure path is within web_dir
            if not str(file_path).startswith(str(self.web_dir.resolve())):
                self.send_error_json("Access denied", 403)
                return

            if not file_path.exists() or file_path.is_dir():
                self.send_error_json("File not found", 404)
                return

            mime_type, _ = mimetypes.guess_type(str(file_path))
            if not mime_type:
                mime_type = 'application/octet-stream'
            self._serve_file(file_path, mime_type)
            return

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        content_length = int(self.headers.get('Content-Length', 0))
        post_data = self.rfile.read(content_length)

        try:
            body = json.loads(post_data.decode('utf-8')) if post_data else {}
        except Exception as e:
            self.send_error_json(f"Malformed JSON body: {e}", 400)
            return

        if path == '/api/annotate':
            sid = body.get('image_id')
            label = body.get('semantic_label')
            reviewer = body.get('reviewer_id')
            confidence = body.get('confidence')
            status = body.get('annotation_status', 'reviewed')
            notes = body.get('reviewer_notes', '')

            if not sid:
                self.send_error_json("image_id is required", 400)
                return

            if status in {"reviewed", "requires_second_review"}:
                if not label or label not in VALID_LABELS:
                    self.send_error_json(f"Valid semantic_label is required. Allowed: {sorted(list(VALID_LABELS))}", 400)
                    return

                if not confidence or confidence not in VALID_CONFIDENCES:
                    self.send_error_json(f"Explicit confidence is required for {status}. Allowed: {sorted(list(VALID_CONFIDENCES))}", 400)
                    return

                if not reviewer or not str(reviewer).strip():
                    self.send_error_json("reviewer_id is required", 400)
                    return

            try:
                updated_rec = self.manager.save_annotation(
                    sample_id=sid,
                    label=label,
                    reviewer_id=reviewer,
                    confidence=confidence,
                    status=status,
                    notes=notes
                )
                self.send_json_response({
                    "success": True,
                    "record": updated_rec,
                    "progress": self.manager.get_progress_summary()
                })
            except Exception as e:
                self.send_error_json(str(e), 400)
            return

        elif path == '/api/clear':
            sid = body.get('image_id')
            reviewer = body.get('reviewer_id')
            if not sid:
                self.send_error_json("image_id is required", 400)
                return
            try:
                cleared_rec = self.manager.clear_annotation(sid, reviewer_id=reviewer)
                self.send_json_response({
                    "success": True,
                    "record": cleared_rec,
                    "progress": self.manager.get_progress_summary()
                })
            except Exception as e:
                self.send_error_json(str(e), 400)
            return

        elif path == '/api/backup':
            try:
                bp = self.manager.create_backup()
                self.send_json_response({
                    "success": True,
                    "backup_path": str(bp.name),
                    "timestamp": datetime.now().isoformat()
                })
            except Exception as e:
                self.send_error_json(str(e), 500)
            return

        else:
            self.send_error_json("Not Found", 404)

    def _serve_file(self, filepath, mime_type):
        try:
            with open(filepath, 'rb') as f:
                data = f.read()
            self.send_response(200)
            self.send_header('Content-Type', mime_type)
            self.send_header('Content-Length', str(len(data)))
            # Caching strategy: long cache for images/masks (immutable), no-cache for HTML/JS
            if 'image/' in mime_type:
                self.send_header('Cache-Control', 'public, max-age=86400')
            else:
                self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            self.send_error_json(f"Error reading file: {e}", 500)

def run_server(host="127.0.0.1", port=8080):
    repo_root = Path(__file__).resolve().parents[2]
    web_dir = Path(__file__).resolve().parent / "web"
    manager = AnnotationManager(repo_root=repo_root)

    AnnotationRequestHandler.manager = manager
    AnnotationRequestHandler.repo_root = repo_root
    AnnotationRequestHandler.web_dir = web_dir

    server_address = (host, port)
    try:
        httpd = ThreadingHTTPServer(server_address, AnnotationRequestHandler)
    except OSError:
        # Fallback to alternate port if 8080 is in use
        port = 8085
        server_address = (host, port)
        httpd = ThreadingHTTPServer(server_address, AnnotationRequestHandler)

    print("=" * 70)
    print("CLIMORA Local Human Annotation Tool")
    print("=" * 70)
    print(f"Server running at: http://{host}:{port}/")
    print(f"Dataset root:     {manager.images_dir.parent}")
    print(f"Annotations file: {manager.json_path}")
    print(f"Total samples:    {len(manager.records)}")
    print("Press Ctrl+C to stop the server.")
    print("=" * 70)

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server...")
        httpd.server_close()
        print("Server stopped.")

if __name__ == '__main__':
    port = 8080
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            pass
    run_server(port=port)
