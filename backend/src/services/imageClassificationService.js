import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class ImageClassificationService {
  constructor(options = {}) {
    this.httpEndpoint = options.httpEndpoint || process.env.ML_INFERENCE_URL || 'http://127.0.0.1:5001/classify';
    this.pythonBinary = options.pythonBinary || path.resolve(process.cwd(), 'ml_service/.venv/Scripts/python.exe');
    this.inferenceScript = options.inferenceScript || path.resolve(process.cwd(), 'ml_service/inference.py');
    this.timeoutMs = options.timeoutMs || 10000;
  }

  /**
   * Attempts classification via lightweight HTTP inference endpoint first,
   * falling back to CLI subprocess execution if HTTP server is offline.
   *
   * @param {string} imagePath Absolute file path to the stored sanitized image
   * @param {object} [options]
   * @returns {Promise<object>} Standardized classification result
   */
  async classifyImage(imagePath, options = {}) {
    // 1. Try fast HTTP endpoint
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000); // 2s timeout for local HTTP probe

      const response = await fetch(this.httpEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_path: imagePath }),
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        return {
          status: 'completed',
          predicted_class: data.predicted_class,
          confidence: data.confidence,
          probabilities: data.probabilities,
          decision: data.decision,
          entropy: data.entropy,
          model_name: data.model_name || 'mobilenet_v3_large_augmented',
          model_version: data.model_version || '2.0.0',
          latency_ms: data.latency_ms || 0
        };
      }
    } catch {
      // HTTP server offline or unroutable, fall through to CLI or fallback
    }

    // 2. Try CLI subprocess invocation if python binary exists
    try {
      const { stdout } = await execFileAsync(
        this.pythonBinary,
        [this.inferenceScript, '--image', imagePath],
        { timeout: this.timeoutMs }
      );

      const parsed = JSON.parse(stdout.trim());
      if (parsed.status === 'completed') {
        return {
          status: 'completed',
          predicted_class: parsed.predicted_class,
          confidence: parsed.confidence,
          probabilities: parsed.probabilities,
          decision: parsed.decision,
          entropy: parsed.entropy,
          model_name: parsed.model_name || 'mobilenet_v3_large_augmented',
          model_version: parsed.model_version || '2.0.0',
          latency_ms: parsed.latency_ms || 0
        };
      }
    } catch (cliErr) {
      // Subprocess failed or timed out
    }

    // 3. Graceful fallback: return queued status without crashing observation upload
    return {
      status: 'queued',
      predicted_class: null,
      confidence: null,
      probabilities: {},
      decision: null,
      entropy: null,
      model_name: 'mobilenet_v3_large_augmented',
      model_version: '2.0.0',
      latency_ms: null,
      message: 'Image classification queued for asynchronous processing'
    };
  }
}

export const imageClassificationService = new ImageClassificationService();
export default imageClassificationService;

