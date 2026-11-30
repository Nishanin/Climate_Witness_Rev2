import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const PERMITTED_CLASSIFICATION_STATUSES = new Set([
  'queued',
  'processing',
  'completed',
  'needs_review',
  'failed',
  'cancel_requested'
]);

const PREDICTED_CLASS_MAP = Object.freeze({
  flooded: 'flood',
  non_flooded: 'no_flood',
  flood: 'flood',
  water_accumulation: 'water_accumulation',
  no_flood: 'no_flood',
  uncertain: 'uncertain'
});

const DECISION_MAP = Object.freeze({
  flood_detected: 'accepted',
  no_flood_detected: 'accepted',
  uncertain: 'needs_review',
  accepted: 'accepted',
  needs_review: 'needs_review'
});

/**
 * Validates and normalizes raw ML inference output into the permitted
 * PostgreSQL `image_classifications` domain without altering inference contracts.
 * Throws explicitly on unexpected status, predicted_class, or decision values.
 *
 * @param {object} raw
 * @returns {object}
 */
export function normalizeClassificationResult(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Classification result must be an object');
  }

  const status = raw.status ?? 'queued';
  if (!PERMITTED_CLASSIFICATION_STATUSES.has(status)) {
    throw new Error(`Unexpected classification status: ${String(status)}`);
  }

  const requiresPrediction = status === 'completed' || status === 'needs_review';
  let predictedClass = null;
  let decision = null;

  if (raw.predicted_class !== null && raw.predicted_class !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(PREDICTED_CLASS_MAP, raw.predicted_class)) {
      throw new Error(`Unexpected classification predicted_class: ${String(raw.predicted_class)}`);
    }
    predictedClass = PREDICTED_CLASS_MAP[raw.predicted_class];
  } else if (requiresPrediction) {
    throw new Error(`Classification status "${status}" requires a valid predicted_class`);
  }

  if (raw.decision !== null && raw.decision !== undefined) {
    if (!Object.prototype.hasOwnProperty.call(DECISION_MAP, raw.decision)) {
      throw new Error(`Unexpected classification decision: ${String(raw.decision)}`);
    }
    decision = DECISION_MAP[raw.decision];
  } else if (requiresPrediction) {
    throw new Error(`Classification status "${status}" requires a valid decision`);
  }

  return {
    status,
    predicted_class: predictedClass,
    confidence: raw.confidence ?? null,
    probabilities: raw.probabilities && typeof raw.probabilities === 'object' ? raw.probabilities : {},
    decision,
    entropy: raw.entropy !== undefined ? raw.entropy : null,
    model_name: raw.model_name || 'mobilenet_v3_large_augmented',
    model_version: raw.model_version || '2.0.0',
    latency_ms: raw.latency_ms !== undefined ? raw.latency_ms : null,
    error_message: typeof raw.error_message === 'string' ? raw.error_message.slice(0, 500) : null
  };
}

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
        return normalizeClassificationResult({
          status: 'completed',
          predicted_class: data.predicted_class,
          confidence: data.confidence,
          probabilities: data.probabilities,
          decision: data.decision,
          entropy: data.entropy,
          model_name: data.model_name || 'mobilenet_v3_large_augmented',
          model_version: data.model_version || '2.0.0',
          latency_ms: data.latency_ms || 0
        });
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
        return normalizeClassificationResult({
          status: 'completed',
          predicted_class: parsed.predicted_class,
          confidence: parsed.confidence,
          probabilities: parsed.probabilities,
          decision: parsed.decision,
          entropy: parsed.entropy,
          model_name: parsed.model_name || 'mobilenet_v3_large_augmented',
          model_version: parsed.model_version || '2.0.0',
          latency_ms: parsed.latency_ms || 0
        });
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

