"""
CLIMORA ML Service — Ground-Level Flood Classifier Inference Engine
Supports CLI execution, programmatic API, and lightweight HTTP server mode.
Uses MobileNetV3-Large trained on augmented dataset (model_v2_best.pth).
"""

import os
import sys
import json
import time
import math
import argparse
from pathlib import Path
from typing import Dict, Any, Union, Optional
from PIL import Image

import torch
import torch.nn as nn
from torchvision import transforms

_DEFAULT_WORKSPACE_ROOT = Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = Path(os.environ.get("CLIMORA_WORKSPACE_ROOT", str(_DEFAULT_WORKSPACE_ROOT))).resolve()
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from ml_service.training.ground_level_classifier.config import TrainingConfig
from ml_service.training.ground_level_classifier.model import GroundLevelFloodClassifier, load_checkpoint

MODEL_DIR = WORKSPACE_ROOT / "ml_service" / "experiments" / "ground_level_classifier" / "experiment_v2_augmented"
_ENV_CHECKPOINT = os.environ.get("CLIMORA_ML_CHECKPOINT")
DEFAULT_CHECKPOINT = Path(_ENV_CHECKPOINT).resolve() if _ENV_CHECKPOINT else (MODEL_DIR / "model_v2_best.pth")
FALLBACK_CHECKPOINT = WORKSPACE_ROOT / "ml_service" / "experiments" / "ground_level_classifier" / "baseline_v1" / "best_model.pth"

_MODEL_INSTANCE: Optional[nn.Module] = None
_DEVICE: Optional[torch.device] = None
_TRANSFORM = transforms.Compose([
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])

def get_device() -> torch.device:
    global _DEVICE
    if _DEVICE is None:
        _DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    return _DEVICE

def get_model(checkpoint_path: Optional[Path] = None) -> nn.Module:
    global _MODEL_INSTANCE
    if _MODEL_INSTANCE is not None and checkpoint_path is None:
        return _MODEL_INSTANCE

    ckpt = checkpoint_path or (DEFAULT_CHECKPOINT if DEFAULT_CHECKPOINT.exists() else FALLBACK_CHECKPOINT)
    if not ckpt.exists():
        raise FileNotFoundError(f"Model checkpoint not found: {ckpt}")

    dev = get_device()
    config = TrainingConfig()
    model, _ = load_checkpoint(ckpt, config, device=str(dev))
    model.eval()
    if checkpoint_path is None:
        _MODEL_INSTANCE = model
    return model

def calculate_entropy(p0: float, p1: float) -> float:
    eps = 1e-12
    p0 = max(eps, min(1.0 - eps, p0))
    p1 = max(eps, min(1.0 - eps, p1))
    h = - (p0 * math.log2(p0) + p1 * math.log2(p1))
    return round(float(h), 4)

def classify_image(
    image_input: Union[str, Path, Image.Image, bytes],
    confidence_threshold: float = 0.65,
    checkpoint_path: Optional[Path] = None
) -> Dict[str, Any]:
    """
    Classifies a ground-level image for flood presence.

    Returns:
        JSON-serializable dictionary with predictions, probabilities,
        decision category, Shannon entropy, and latency.
    """
    t0 = time.perf_counter()

    # Load PIL Image
    if isinstance(image_input, (str, Path)):
        img = Image.open(image_input).convert('RGB')
    elif isinstance(image_input, bytes):
        import io
        img = Image.open(io.BytesIO(image_input)).convert('RGB')
    elif isinstance(image_input, Image.Image):
        img = image_input.convert('RGB')
    else:
        raise ValueError(f"Unsupported image input type: {type(image_input)}")

    model = get_model(checkpoint_path)
    device = get_device()

    tensor = _TRANSFORM(img).unsqueeze(0).to(device)

    with torch.no_grad():
        logits = model(tensor)
        probs = torch.softmax(logits, dim=1)[0].cpu().numpy()

    p_non_flooded = float(probs[0])
    p_flooded = float(probs[1])

    # Determine class and decision
    if p_flooded >= p_non_flooded:
        predicted_class = "flooded"
        confidence = p_flooded
    else:
        predicted_class = "non_flooded"
        confidence = p_non_flooded

    # Decision calibrated by confidence threshold
    if confidence < confidence_threshold:
        decision = "uncertain"
    elif predicted_class == "flooded":
        decision = "flood_detected"
    else:
        decision = "no_flood_detected"

    entropy = calculate_entropy(p_non_flooded, p_flooded)
    latency_ms = int(round((time.perf_counter() - t0) * 1000))

    return {
        "status": "completed",
        "predicted_class": predicted_class,
        "confidence": round(confidence, 4),
        "probabilities": {
            "non_flooded": round(p_non_flooded, 4),
            "flooded": round(p_flooded, 4)
        },
        "decision": decision,
        "entropy": entropy,
        "confidence_threshold": confidence_threshold,
        "model_name": "mobilenet_v3_large_augmented",
        "model_version": "2.0.0",
        "device": str(device),
        "latency_ms": latency_ms,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    }

def run_http_server(host: str = "127.0.0.1", port: int = 5001):
    import sys
    from http.server import HTTPServer, BaseHTTPRequestHandler

    DISCONNECT_EXCEPTIONS = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError)

    class InferenceHandler(BaseHTTPRequestHandler):
        def send_json_response(self, status_code: int, data: dict):
            """Safely serialize and write JSON response, handling client disconnects without double-raising."""
            try:
                body = json.dumps(data).encode("utf-8")
                self.send_response(status_code)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            except DISCONNECT_EXCEPTIONS:
                sys.stderr.write(
                    f"[{time.strftime('%Y-%m-%dT%H:%M:%SZ')}] [INFO] Client disconnected before HTTP {status_code} response transmission could complete ({self.path})\n"
                )

        def do_GET(self):
            if self.path in ("/health", "/healthz"):
                self.send_json_response(200, {
                    "status": "healthy",
                    "model": "mobilenet_v3_large_augmented",
                    "version": "2.0.0",
                    "device": str(get_device())
                })
            else:
                self.send_json_response(404, {"error": "Not Found", "status": "failed"})

        def do_POST(self):
            if self.path == "/classify":
                try:
                    content_length_header = self.headers.get("Content-Length")
                    if content_length_header is None:
                        self.send_json_response(411, {"error": "Content-Length header required", "status": "failed"})
                        return

                    try:
                        content_length = int(content_length_header)
                    except ValueError:
                        self.send_json_response(400, {"error": "Invalid Content-Length header", "status": "failed"})
                        return

                    if content_length <= 0:
                        self.send_json_response(400, {"error": "Request body must not be empty", "status": "failed"})
                        return

                    MAX_PAYLOAD_BYTES = 15 * 1024 * 1024  # 15 MB
                    if content_length > MAX_PAYLOAD_BYTES:
                        self.send_json_response(413, {"error": f"Payload exceeds {MAX_PAYLOAD_BYTES // (1024*1024)}MB maximum limit", "status": "failed"})
                        return

                    content_type = self.headers.get("Content-Type", "")

                    if "application/json" in content_type:
                        try:
                            body_bytes = self.rfile.read(content_length)
                            body = json.loads(body_bytes.decode("utf-8"))
                        except DISCONNECT_EXCEPTIONS:
                            sys.stderr.write(f"[{time.strftime('%Y-%m-%dT%H:%M:%SZ')}] [INFO] Client disconnected while reading JSON request body\n")
                            return
                        except (json.JSONDecodeError, UnicodeDecodeError) as json_err:
                            self.send_json_response(400, {"error": f"Malformed JSON payload: {str(json_err)}", "status": "failed"})
                            return

                        image_path = body.get("image_path")
                        if not image_path or not isinstance(image_path, str) or not os.path.exists(image_path):
                            self.send_json_response(400, {"error": "Invalid or missing image_path", "status": "failed"})
                            return

                        result = classify_image(image_path)
                    else:
                        try:
                            image_bytes = self.rfile.read(content_length)
                        except DISCONNECT_EXCEPTIONS:
                            sys.stderr.write(f"[{time.strftime('%Y-%m-%dT%H:%M:%SZ')}] [INFO] Client disconnected while reading binary image body\n")
                            return

                        if not image_bytes:
                            self.send_json_response(400, {"error": "Zero-byte image payload received", "status": "failed"})
                            return

                        result = classify_image(image_bytes)

                    self.send_json_response(200, result)

                except DISCONNECT_EXCEPTIONS:
                    sys.stderr.write(f"[{time.strftime('%Y-%m-%dT%H:%M:%SZ')}] [INFO] Client disconnected during request processing ({self.path})\n")
                except Exception as e:
                    sys.stderr.write(f"[{time.strftime('%Y-%m-%dT%H:%M:%SZ')}] [ERROR] Inference handler error: {str(e)}\n")
                    self.send_json_response(500, {"error": str(e), "status": "failed"})
            else:
                self.send_json_response(404, {"error": "Not Found", "status": "failed"})

        def log_message(self, format, *args):
            sys.stderr.write(f"[{time.strftime('%Y-%m-%dT%H:%M:%SZ')}] [ML-SERVER] {self.address_string()} - {format % args}\n")

    server = HTTPServer((host, port), InferenceHandler)
    print(f"CLIMORA Inference Server running on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()

def main():
    parser = argparse.ArgumentParser(description="CLIMORA Ground-Level Flood Classifier Inference Engine")
    parser.add_argument("--image", type=str, help="Path to image file to classify")
    parser.add_argument("--threshold", type=float, default=0.65, help="Confidence threshold for decision calibration (default: 0.65)")
    parser.add_argument("--server", action="store_true", help="Launch lightweight HTTP inference server")
    parser.add_argument("--host", type=str, default="127.0.0.1", help="Server host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=5001, help="Server port (default: 5001)")

    args = parser.parse_args()

    if args.server:
        run_http_server(args.host, args.port)
    elif args.image:
        res = classify_image(args.image, confidence_threshold=args.threshold)
        print(json.dumps(res, indent=2))
    else:
        parser.print_help()

if __name__ == "__main__":
    main()

