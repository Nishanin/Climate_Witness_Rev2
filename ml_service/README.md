# CLIMORA — Machine Learning Ground-Level Flood Classifier Service

**Service:** Computer Vision Inference Engine  
**Architecture:** MobileNetV3-Large (Augmented Transfer Learning)  
**Primary Checkpoint:** `ml_service/experiments/ground_level_classifier/experiment_v2_augmented/model_v2_best.pth`  
**Checkpoint SHA-256:** `CD7244E0FBF877E732F07EC3EBB99581E099668041C9431A1666B4F7456C784D`  
**Baseline V1 Checkpoint:** `ml_service/experiments/ground_level_classifier/baseline_v1/best_model.pth`  

---

## 1. Overview

The CLIMORA ML service provides real-time binary classification of citizen ground-level flood photographs (`flooded` vs. `non_flooded`). It operates in two modes:
1. **Lightweight HTTP Microservice:** Exposes `GET /health` and `POST /classify` on `http://127.0.0.1:5001`.
2. **Subprocess CLI Fallback:** Invoked via `python ml_service/inference.py --image <path>`.

---

## 2. Environment Setup

### Prerequisites
- Python 3.12+ (tested with Python 3.12 / 3.14 on Windows 11)
- NVIDIA GPU with CUDA 12.4+ (falls back to CPU if unavailable)

### Installation
```bash
# 1. Create and activate virtual environment
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1

# 2. Install PyTorch with CUDA 12.4 support
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124

# 3. Install remaining dependencies
pip install -r requirements.txt
```

---

## 3. Usage

### A. Run HTTP Server (Port 5001)
```powershell
python ml_service/inference.py --server --port 5001
```

- **Health Probe:**
  ```powershell
  curl.exe http://127.0.0.1:5001/health
  # Response: {"status": "healthy", "model": "mobilenet_v3_large_augmented", "version": "2.0.0", "device": "cuda"}
  ```

- **Classify by File Path (JSON):**
  ```powershell
  curl.exe -X POST http://127.0.0.1:5001/classify `
    -H "Content-Type: application/json" `
    -d '{"image_path": "D:/Climate_Witness_Rev2/datasets/processed/flood_area_segmentation/images/0.jpg"}'
  ```

- **Classify by Raw Binary Payload:**
  ```powershell
  curl.exe -X POST http://127.0.0.1:5001/classify `
    -H "Content-Type: image/jpeg" `
    --data-binary "@test_image.jpg"
  ```

### B. Run CLI Direct Inference
```powershell
python ml_service/inference.py --image "path/to/photo.jpg" --threshold 0.65
```

---

## 4. Output Contract & Scientific Interpretations

```json
{
  "status": "completed",
  "predicted_class": "non_flooded",
  "confidence": 0.7735,
  "probabilities": {
    "non_flooded": 0.7735,
    "flooded": 0.2265
  },
  "decision": "no_flood_detected",
  "entropy": 0.7719,
  "confidence_threshold": 0.65,
  "model_name": "mobilenet_v3_large_augmented",
  "model_version": "2.0.0",
  "device": "cuda",
  "latency_ms": 27,
  "timestamp": "2026-11-05T08:04:44Z"
}
```

### Critical Statistical Disclosures
1. **Confidence Score:** The softmax output represents **raw model confidence**, not a calibrated Bayesian probability.
2. **Shannon Entropy ($H$):** Measures probability distribution dispersion ($H = -\sum p_i \log_2 p_i \in [0.0, 1.0]$). An entropy close to 1.0 indicates high prediction ambiguity; it is **NOT** a flood likelihood or accuracy metric.
3. **Calibrated Decision:**
   - Confidence $\ge 0.65$ & `flooded` $\rightarrow$ `flood_detected`
   - Confidence $\ge 0.65$ & `non_flooded` $\rightarrow$ `no_flood_detected`
   - Confidence $< 0.65$ $\rightarrow$ `uncertain`
4. **Benchmark Holdout:** Validated transfer accuracy on unseen human-reviewed ground evidence is **74.29%** (52/70 holdout images).

