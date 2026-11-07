/**
 * CLIMORA — Nugen Intelligence Inference Service
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 *
 * Coordinates non-streaming chat-completion inference with the Nugen API,
 * enforcing timeouts, HTTP status validation, and structured output parsing.
 */

import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { buildNugenInterpretationPrompt } from './nugenPromptBuilder.js';
import { validateNugenResponse } from './nugenResponseValidator.js';

export class NugenInferenceService {
  constructor(options = {}) {
    this.apiKey = options.apiKey !== undefined ? options.apiKey : env.NUGEN_API_KEY;
    let rawUrl = options.apiUrl || env.NUGEN_API_URL || 'https://api.nugen.in/api/v3/inference/chat/completions';
    if (rawUrl.includes('/chat/completions/') && !rawUrl.endsWith('/chat/completions')) {
      rawUrl = rawUrl.replace(/\/chat\/completions\/.*$/, '/chat/completions');
    }
    this.apiUrl = rawUrl;
    let rawModel = options.modelId !== undefined ? options.modelId : env.NUGEN_MODEL_ID;
    if (typeof rawModel === 'string') {
      rawModel = rawModel.replace(/^["']|["']$/g, '');
    }
    this.modelId = rawModel;
    this.enabled = options.enabled !== undefined ? Boolean(options.enabled) : Boolean(env.NUGEN_ENABLED);
    this.timeoutMs = options.timeoutMs || env.NUGEN_TIMEOUT_MS || 30000;
    this.maxTokens = options.maxTokens || env.NUGEN_MAX_TOKENS || 500;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  /**
   * Returns current operational status without exposing secrets.
   */
  getStatus() {
    return {
      enabled: this.enabled,
      modelConfigured: Boolean(this.modelId && this.modelId.trim().length > 0),
      modelId: this.modelId ? this.modelId.trim() : null,
      apiUrl: this.apiUrl,
      timeoutMs: this.timeoutMs,
      maxTokens: this.maxTokens
    };
  }

  /**
   * Interprets citizen observation text into structured environmental evidence.
   *
   * @param {string} description Citizen-submitted observation text
   * @param {object} [options]
   * @returns {Promise<object>} Standardized interpretation payload
   */
  async interpretObservationText(description, options = {}) {
    // 1. Validate input text
    if (!description || typeof description !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'Observation description must be a non-empty string', 400);
    }

    const trimmed = description.trim();
    if (trimmed.length < 3) {
      throw new AppError('VALIDATION_ERROR', 'Observation description must be at least 3 characters', 400);
    }

    if (trimmed.length > 2000) {
      throw new AppError('VALIDATION_ERROR', 'Observation description cannot exceed 2000 characters', 400);
    }

    // 2. Fail-closed if Nugen integration is disabled
    if (!this.enabled) {
      throw new AppError(
        'NUGEN_DISABLED',
        'Nugen AI inference service is currently disabled. Configure NUGEN_ENABLED=true and a valid aligned model ID to activate.',
        503
      );
    }

    // 3. Validate configuration presence
    if (!this.apiKey || !this.apiKey.trim()) {
      throw new AppError(
        'NUGEN_CONFIG_ERROR',
        'NUGEN_API_KEY is not configured in backend environment.',
        500
      );
    }

    if (!this.modelId || !this.modelId.trim()) {
      throw new AppError(
        'NUGEN_CONFIG_ERROR',
        'NUGEN_MODEL_ID is not configured in backend environment. Aligned model ID is required for Hackathon eligibility.',
        500
      );
    }

    // 4. Build sanitized prompt payload
    const promptPayload = buildNugenInterpretationPrompt(trimmed);

    // 5. Execute HTTP request with AbortController timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);
    const startTime = Date.now();

    let response;
    try {
      response = await this.fetchImpl(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey.trim()}`
        },
        body: JSON.stringify({
          model: this.modelId.trim(),
          max_tokens: this.maxTokens,
          temperature: 0.1,
          stream: false,
          messages: promptPayload.messages
        }),
        signal: controller.signal
      });
    } catch (networkErr) {
      clearTimeout(timeoutId);
      if (networkErr.name === 'AbortError') {
        throw new AppError(
          'NUGEN_TIMEOUT',
          `Nugen AI inference timed out after ${this.timeoutMs}ms`,
          504
        );
      }
      throw new AppError(
        'NUGEN_UNAVAILABLE',
        `Nugen AI inference endpoint is unroutable or connection failed: ${networkErr.message}`,
        502
      );
    } finally {
      clearTimeout(timeoutId);
    }

    const latencyMs = Date.now() - startTime;

    // 6. Handle HTTP error status codes from Nugen
    if (!response.ok) {
      let errorBody = '';
      try {
        errorBody = await response.text();
      } catch {
        errorBody = 'Unable to read error response';
      }

      if (response.status === 401 || response.status === 403) {
        throw new AppError(
          'NUGEN_AUTH_ERROR',
          'Upstream Nugen API authentication failed. Verify rotated NUGEN_API_KEY in environment.',
          502
        );
      }

      if (response.status === 429) {
        throw new AppError(
          'NUGEN_RATE_LIMIT',
          'Upstream Nugen API rate limit exceeded. Please retry shortly.',
          429
        );
      }

      throw new AppError(
        'NUGEN_UPSTREAM_ERROR',
        `Upstream Nugen inference error (HTTP ${response.status})`,
        502
      );
    }

    // 7. Parse response envelope
    let responseData;
    try {
      responseData = await response.json();
    } catch (parseErr) {
      throw new AppError(
        'NUGEN_RESPONSE_INVALID',
        `Failed to parse upstream Nugen JSON response: ${parseErr.message}`,
        502
      );
    }

    const rawContent = responseData?.choices?.[0]?.message?.content;
    if (!rawContent || typeof rawContent !== 'string') {
      throw new AppError(
        'NUGEN_RESPONSE_INVALID',
        'Nugen response missing choices[0].message.content string',
        502
      );
    }

    // 8. Validate structured output with Zod
    const validationResult = validateNugenResponse(rawContent);
    if (!validationResult.success) {
      throw new AppError(
        'NUGEN_RESPONSE_INVALID',
        `Nugen model output failed schema validation: ${validationResult.error}`,
        502
      );
    }

    return {
      status: 'completed',
      modelId: this.modelId.trim(),
      interpretation: validationResult.data,
      disclaimer:
        'AI-assisted interpretation of citizen text. Uncalibrated natural language processing; not an official flood confirmation or physical hazard prediction.',
      latencyMs,
      timestamp: new Date().toISOString()
    };
  }
}

export const nugenInferenceService = new NugenInferenceService();
export default nugenInferenceService;

