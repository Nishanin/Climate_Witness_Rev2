"""
Regression tests for CLIMORA ML Ground Flood Inference Server
Tests health probe, Content-Length bounds, malformed inputs,
client abort/disconnect handling, and subsequent server recovery.
"""

import os
import sys
import json
import time
import socket
import struct
import tempfile
import unittest
import subprocess
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import io
from PIL import Image

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent.parent
INFERENCE_PY = WORKSPACE_ROOT / "ml_service" / "inference.py"
PYTHON_EXE = WORKSPACE_ROOT / "ml_service" / ".venv" / "Scripts" / "python.exe"
if not PYTHON_EXE.exists():
    PYTHON_EXE = Path(sys.executable)


def get_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class TestInferenceServer(unittest.TestCase):
    server_process = None
    server_port = None
    server_url = None
    test_image_bytes = None
    test_image_file = None

    @classmethod
    def setUpClass(cls):
        cls.server_port = get_free_port()
        cls.server_url = f"http://127.0.0.1:{cls.server_port}"

        # Generate a test JPEG image
        img = Image.new('RGB', (224, 224), color=(73, 109, 137))
        buf = io.BytesIO()
        img.save(buf, format='JPEG')
        cls.test_image_bytes = buf.getvalue()

        # Save to a temporary file for path-based testing
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.test_image_file = Path(cls.temp_dir.name) / "test_sample.jpg"
        with open(cls.test_image_file, "wb") as f:
            f.write(cls.test_image_bytes)

        # Launch server process with unbuffered output
        cmd = [
            str(PYTHON_EXE),
            "-u",
            str(INFERENCE_PY),
            "--server",
            "--port", str(cls.server_port)
        ]
        cls.server_process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            cwd=str(WORKSPACE_ROOT)
        )

        # Poll /health until server is up
        deadline = time.time() + 20.0
        started = False
        last_err = None
        while time.time() < deadline:
            if cls.server_process.poll() is not None:
                _, stderr = cls.server_process.communicate()
                raise RuntimeError(f"Server exited prematurely with code {cls.server_process.returncode}:\n{stderr.decode('utf-8', errors='ignore')}")
            try:
                with urlopen(f"{cls.server_url}/health", timeout=1.0) as resp:
                    if resp.status == 200:
                        started = True
                        break
            except Exception as e:
                last_err = e
                time.sleep(0.3)

        if not started:
            cls.server_process.terminate()
            raise TimeoutError(f"Server failed to start on port {cls.server_port} within 20s. Last error: {last_err}")

    @classmethod
    def tearDownClass(cls):
        if cls.server_process and cls.server_process.poll() is None:
            cls.server_process.terminate()
            try:
                cls.server_process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                cls.server_process.kill()
        if hasattr(cls, 'temp_dir'):
            cls.temp_dir.cleanup()

    def test_01_health_endpoint(self):
        """GET /health must return 200 OK with model and device metadata."""
        req = Request(f"{self.server_url}/health")
        with urlopen(req, timeout=3.0) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertEqual(data.get("status"), "healthy")
            self.assertEqual(data.get("model"), "mobilenet_v3_large_augmented")
            self.assertEqual(data.get("version"), "2.0.0")
            self.assertIn("device", data)

    def test_02_content_length_missing_returns_411(self):
        """Request without Content-Length must return 411 Length Required."""
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.connect(('127.0.0.1', self.server_port))
            # Send HTTP POST without Content-Length
            raw_req = b"POST /classify HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n\r\n{}"
            s.sendall(raw_req)
            resp = s.recv(1024).decode('utf-8', errors='ignore')
            self.assertIn("411", resp)

    def test_03_content_length_zero_returns_400(self):
        """Request with Content-Length 0 must return 400 Bad Request."""
        req = Request(f"{self.server_url}/classify", data=b"", headers={"Content-Type": "application/json"})
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=3.0)
        self.assertEqual(ctx.exception.code, 400)

    def test_04_content_length_exceeding_15mb_returns_413(self):
        """Request header indicating > 15MB must return 413 Payload Too Large."""
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.connect(('127.0.0.1', self.server_port))
            # Declare 20MB payload
            raw_req = b"POST /classify HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: image/jpeg\r\nContent-Length: 20971520\r\n\r\n"
            s.sendall(raw_req)
            resp = s.recv(1024).decode('utf-8', errors='ignore')
            self.assertIn("413", resp)

    def test_05_malformed_json_returns_400(self):
        """POST with malformed JSON body must return 400 Bad Request."""
        req = Request(
            f"{self.server_url}/classify",
            data=b"{not_valid_json: 123",
            headers={"Content-Type": "application/json"}
        )
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=3.0)
        self.assertEqual(ctx.exception.code, 400)

    def test_06_nonexistent_image_path_returns_400(self):
        """POST JSON referencing missing file must return 400."""
        req = Request(
            f"{self.server_url}/classify",
            data=json.dumps({"image_path": "D:/nonexistent/missing_image_12345.jpg"}).encode('utf-8'),
            headers={"Content-Type": "application/json"}
        )
        with self.assertRaises(HTTPError) as ctx:
            urlopen(req, timeout=3.0)
        self.assertEqual(ctx.exception.code, 400)

    def test_07_valid_binary_image_classification(self):
        """POST binary image/jpeg returns 200 with calibrated predictions."""
        req = Request(
            f"{self.server_url}/classify",
            data=self.test_image_bytes,
            headers={"Content-Type": "image/jpeg"}
        )
        with urlopen(req, timeout=5.0) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertIn("predicted_class", data)
            self.assertIn(data["predicted_class"], ("flooded", "non_flooded"))
            self.assertIn("decision", data)
            self.assertIn("probabilities", data)
            self.assertIn("entropy", data)
            self.assertIn("latency_ms", data)
            self.assertGreaterEqual(data["latency_ms"], 0)

    def test_08_valid_json_path_classification(self):
        """POST JSON with image_path returns 200 with classification results."""
        req = Request(
            f"{self.server_url}/classify",
            data=json.dumps({"image_path": str(self.test_image_file)}).encode('utf-8'),
            headers={"Content-Type": "application/json"}
        )
        with urlopen(req, timeout=5.0) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertIn("predicted_class", data)
            self.assertIn("probabilities", data)

    def test_09_client_disconnect_during_body_stream(self):
        """Simulate client abort while sending body. Server must NOT crash."""
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.connect(('127.0.0.1', self.server_port))
            # Declare 100KB body, send only 50 bytes, then RST socket
            header = b"POST /classify HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: image/jpeg\r\nContent-Length: 102400\r\n\r\n"
            s.sendall(header + b"x" * 50)
            # Enable SO_LINGER with 0 timeout to send immediate TCP RST
            s.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('ii', 1, 0))
            s.close()

        # Allow event loop a moment to handle socket close
        time.sleep(0.3)
        self.assertIsNone(self.server_process.poll(), "Server process crashed on client body disconnect!")

    def test_10_client_disconnect_before_response_read(self):
        """Simulate client abort right after sending full request, before reading response."""
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.connect(('127.0.0.1', self.server_port))
            body = self.test_image_bytes
            header = f"POST /classify HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: image/jpeg\r\nContent-Length: {len(body)}\r\n\r\n".encode('ascii')
            s.sendall(header + body)
            # Hard reset socket without reading response — forces ConnectionAbortedError/ConnectionResetError on server write
            s.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack('ii', 1, 0))
            s.close()

        time.sleep(0.4)
        self.assertIsNone(self.server_process.poll(), "Server process crashed on response write disconnect!")

    def test_11_server_recovery_and_subsequent_request(self):
        """After disconnect simulations, verify server remains fully operational."""
        # 1. Health check passes
        req_health = Request(f"{self.server_url}/health")
        with urlopen(req_health, timeout=3.0) as resp:
            self.assertEqual(resp.status, 200)

        # 2. Subsequent classification passes with 200 OK
        req_classify = Request(
            f"{self.server_url}/classify",
            data=self.test_image_bytes,
            headers={"Content-Type": "image/jpeg"}
        )
        with urlopen(req_classify, timeout=5.0) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertIn("predicted_class", data)


if __name__ == "__main__":
    unittest.main(verbosity=2)
