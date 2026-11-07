import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import {
  buildNugenInterpretationPrompt,
  sanitizeCitizenInput,
  ALLOWED_REPORTED_CONDITIONS
} from '../../src/services/nugen/nugenPromptBuilder.js';
import {
  validateNugenResponse,
  extractJsonFromModelOutput,
  createFallbackInterpretation
} from '../../src/services/nugen/nugenResponseValidator.js';
import { NugenInferenceService, nugenInferenceService } from '../../src/services/nugen/nugenInferenceService.js';

describe('Nugen Prompt Builder Unit Tests (nugenPromptBuilder.js)', () => {
  it('strictly defines allowed reported conditions', () => {
    assert.deepEqual(ALLOWED_REPORTED_CONDITIONS, [
      'flood',
      'water_accumulation',
      'no_flood',
      'uncertain',
      'not_applicable'
    ]);
  });

  it('sanitizes control characters and trims citizen input', () => {
    const raw = '  \u0000Water rising near\u0007 bridge  \r\n';
    const clean = sanitizeCitizenInput(raw);
    assert.equal(clean, 'Water rising near bridge');
  });

  it('enforces maximum character length on raw input', () => {
    const longText = 'A'.repeat(2500);
    const clean = sanitizeCitizenInput(longText, 2000);
    assert.equal(clean.length, 2000);
  });

  it('builds system instructions enforcing mandatory domain and safety constraints', () => {
    const prompt = buildNugenInterpretationPrompt('Water accumulation on main road');
    assert.equal(prompt.messages.length, 2);
    assert.equal(prompt.messages[0].role, 'system');
    assert.equal(prompt.messages[1].role, 'user');

    const sys = prompt.systemInstruction;
    assert.match(sys, /NOT a flood prediction/);
    assert.match(sys, /NEVER declare a flood confirmed/);
    assert.match(sys, /NEVER calculate, assign, or invent flood probabilities/);
    assert.match(sys, /NEVER declare an area safe or unsafe/);
    assert.match(sys, /water_accumulation/);
  });
});

describe('Nugen Response Validator Unit Tests (nugenResponseValidator.js)', () => {
  it('extracts JSON from raw string with markdown code fences', () => {
    const raw = '```json\n{"summary": "Test", "reported_condition": "water_accumulation"}\n```';
    const extracted = extractJsonFromModelOutput(raw);
    assert.equal(extracted, '{"summary": "Test", "reported_condition": "water_accumulation"}');
  });

  it('validates correct structured interpretation JSON', () => {
    const sample = JSON.stringify({
      summary: 'Water accumulation observed outside building entrance.',
      reported_condition: 'water_accumulation',
      reported_impact: 'Vehicles experiencing minor delay.',
      reported_time: 'After 30 minutes of rain',
      missing_information: ['Exact water depth', 'Drainage status'],
      requires_human_review: false
    });

    const result = validateNugenResponse(sample);
    assert.equal(result.success, true);
    assert.equal(result.data.reported_condition, 'water_accumulation');
    assert.equal(result.data.requires_human_review, false);
  });

  it('rejects unknown reported condition categories', () => {
    const sample = JSON.stringify({
      summary: 'Catastrophic tsunami',
      reported_condition: 'massive_tsunami_disaster',
      reported_impact: null,
      reported_time: null,
      missing_information: [],
      requires_human_review: true
    });

    const result = validateNugenResponse(sample);
    assert.equal(result.success, false);
    assert.match(result.error, /Invalid reported_condition/);
  });

  it('strips HTML and script tags from text fields', () => {
    const sample = JSON.stringify({
      summary: 'Street flood <script>alert("hack")</script>',
      reported_condition: 'flood',
      reported_impact: '<b>Damage to cars</b>',
      reported_time: null,
      missing_information: ['<style>bad</style>Missing depth'],
      requires_human_review: true
    });

    const result = validateNugenResponse(sample);
    assert.equal(result.success, true);
    assert.equal(result.data.summary, 'Street flood alert("hack")');
    assert.equal(result.data.reported_impact, 'Damage to cars');
    assert.equal(result.data.missing_information[0], 'badMissing depth');
  });

  it('produces safe fallback interpretation structure', () => {
    const fallback = createFallbackInterpretation('Raw text description', 'API failure');
    assert.equal(fallback.reported_condition, 'uncertain');
    assert.equal(fallback.requires_human_review, true);
    assert.equal(fallback.missing_information.includes('API failure'), true);
  });
});

describe('Nugen Inference Service Unit Tests (nugenInferenceService.js)', () => {
  it('throws AppError 400 when description is empty or < 3 chars', async () => {
    const service = new NugenInferenceService({ enabled: true, apiKey: 'test', modelId: 'test' });
    await assert.rejects(
      () => service.interpretObservationText(''),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
    await assert.rejects(
      () => service.interpretObservationText('hi'),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
  });

  it('throws AppError 400 when description exceeds 2000 characters', async () => {
    const service = new NugenInferenceService({ enabled: true, apiKey: 'test', modelId: 'test' });
    const hugeText = 'A'.repeat(2001);
    await assert.rejects(
      () => service.interpretObservationText(hugeText),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
  });

  it('throws AppError 503 NUGEN_DISABLED when service is disabled (fail-closed)', async () => {
    const service = new NugenInferenceService({ enabled: false });
    await assert.rejects(
      () => service.interpretObservationText('Valid observation text'),
      (err) => err.statusCode === 503 && err.code === 'NUGEN_DISABLED'
    );
  });

  it('throws AppError 500 NUGEN_CONFIG_ERROR when API key is missing', async () => {
    const service = new NugenInferenceService({ enabled: true, apiKey: '', modelId: 'model-1' });
    await assert.rejects(
      () => service.interpretObservationText('Valid observation text'),
      (err) => err.statusCode === 500 && err.code === 'NUGEN_CONFIG_ERROR'
    );
  });

  it('throws AppError 500 NUGEN_CONFIG_ERROR when model ID is missing', async () => {
    const service = new NugenInferenceService({ enabled: true, apiKey: 'key-1', modelId: '' });
    await assert.rejects(
      () => service.interpretObservationText('Valid observation text'),
      (err) => err.statusCode === 500 && err.code === 'NUGEN_CONFIG_ERROR'
    );
  });

  it('handles HTTP 401/403 with NUGEN_AUTH_ERROR (502)', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized'
    });

    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'bad-key',
      modelId: 'test-model',
      fetchImpl: mockFetch
    });

    await assert.rejects(
      () => service.interpretObservationText('Water on road'),
      (err) => err.statusCode === 502 && err.code === 'NUGEN_AUTH_ERROR'
    );
  });

  it('handles HTTP 429 with NUGEN_RATE_LIMIT (429)', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 429,
      text: async () => 'Rate limit exceeded'
    });

    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'key',
      modelId: 'test-model',
      fetchImpl: mockFetch
    });

    await assert.rejects(
      () => service.interpretObservationText('Water on road'),
      (err) => err.statusCode === 429 && err.code === 'NUGEN_RATE_LIMIT'
    );
  });

  it('handles HTTP 500 with NUGEN_UPSTREAM_ERROR (502)', async () => {
    const mockFetch = async () => ({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error'
    });

    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'key',
      modelId: 'test-model',
      fetchImpl: mockFetch
    });

    await assert.rejects(
      () => service.interpretObservationText('Water on road'),
      (err) => err.statusCode === 502 && err.code === 'NUGEN_UPSTREAM_ERROR'
    );
  });

  it('handles timeout with NUGEN_TIMEOUT (504)', async () => {
    const mockFetch = async () => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    };

    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'key',
      modelId: 'test-model',
      timeoutMs: 100,
      fetchImpl: mockFetch
    });

    await assert.rejects(
      () => service.interpretObservationText('Water on road'),
      (err) => err.statusCode === 504 && err.code === 'NUGEN_TIMEOUT'
    );
  });

  it('handles model invalid JSON output with NUGEN_RESPONSE_INVALID (502)', async () => {
    const mockFetch = async () => ({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'Not a JSON output at all!' } }]
      })
    });

    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'key',
      modelId: 'test-model',
      fetchImpl: mockFetch
    });

    await assert.rejects(
      () => service.interpretObservationText('Water on road'),
      (err) => err.statusCode === 502 && err.code === 'NUGEN_RESPONSE_INVALID'
    );
  });

  it('successfully invokes mock Nugen inference and normalizes valid response', async () => {
    const mockFetch = async (url, init) => {
      assert.equal(url, 'https://api.nugen.in/api/v3/inference/chat/completions');
      assert.equal(init.method, 'POST');
      assert.equal(init.headers.Authorization, 'Bearer valid-key');

      const body = JSON.parse(init.body);
      assert.equal(body.model, 'climora-aligned-qwen');
      assert.equal(body.stream, false);

      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Water accumulation outside apartment gate.',
                  reported_condition: 'water_accumulation',
                  reported_impact: 'Two-wheelers slipping.',
                  reported_time: 'Last 1 hour',
                  missing_information: ['Depth in inches'],
                  requires_human_review: false
                })
              }
            }
          ]
        })
      };
    };

    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'valid-key',
      modelId: 'climora-aligned-qwen',
      fetchImpl: mockFetch
    });

    const result = await service.interpretObservationText('Water accumulating near our society entrance');
    assert.equal(result.status, 'completed');
    assert.equal(result.modelId, 'climora-aligned-qwen');
    assert.equal(result.interpretation.reported_condition, 'water_accumulation');
    assert.equal(result.interpretation.summary, 'Water accumulation outside apartment gate.');
    assert.equal(typeof result.latencyMs, 'number');
    assert.match(result.disclaimer, /AI-assisted interpretation/);
  });

  it('getStatus() reports operational status without revealing API key', () => {
    const service = new NugenInferenceService({
      enabled: true,
      apiKey: 'super-secret-key-12345',
      modelId: 'aligned-v1'
    });

    const status = service.getStatus();
    assert.equal(status.enabled, true);
    assert.equal(status.modelConfigured, true);
    assert.equal(status.modelId, 'aligned-v1');
    assert.equal(status.apiKey, undefined);
    assert.equal(JSON.stringify(status).includes('super-secret-key'), false);
  });
});

describe('AI Route & Controller Integration Tests (/api/v1/ai)', () => {
  const app = createApp();

  it('GET /api/v1/ai/status returns 200 with service configuration', async () => {
    const res = await request(app).get('/api/v1/ai/status');
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.data.enabled, 'boolean');
    assert.equal(res.body.data.apiKey, undefined);
  });

  it('POST /api/v1/ai/interpret-report rejects non-JSON Content-Type with 400 INVALID_CONTENT_TYPE', async () => {
    const res = await request(app)
      .post('/api/v1/ai/interpret-report')
      .set('Content-Type', 'text/plain')
      .send(JSON.stringify({ description: 'Significant water accumulation on road' }));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_CONTENT_TYPE');
    assert.equal(res.body.error.message, 'Request Content-Type must be application/json');
  });

  it('POST /api/v1/ai/interpret-report rejects missing description with 400', async () => {
    const res = await request(app)
      .post('/api/v1/ai/interpret-report')
      .send({});
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.message.includes('description'));
  });

  it('POST /api/v1/ai/interpret-report rejects description < 3 characters with 400', async () => {
    const res = await request(app)
      .post('/api/v1/ai/interpret-report')
      .send({ description: 'hi' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.message.includes('description'));
  });

  it('POST /api/v1/ai/interpret-report rejects invalid observationId type with 400 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/v1/ai/interpret-report')
      .send({ description: 'Valid water report', observationId: true });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.ok(res.body.error.message.includes('observationId'));
  });

  it('POST /api/v1/ai/interpret-report accepts exact frontend payload with string observationId', async () => {
    const originalEnabled = nugenInferenceService.enabled;
    const originalApiKey = nugenInferenceService.apiKey;
    const originalModelId = nugenInferenceService.modelId;
    const originalFetch = nugenInferenceService.fetchImpl;

    try {
      nugenInferenceService.enabled = true;
      nugenInferenceService.apiKey = 'mock-key';
      nugenInferenceService.modelId = 'mock-aligned-model';
      nugenInferenceService.fetchImpl = async () => ({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Localized ponding reported on Shivaji Road.',
                  reported_condition: 'water_accumulation',
                  reported_impact: 'Buses rerouted',
                  reported_time: '15 minutes ago',
                  missing_information: ['Gutter status'],
                  requires_human_review: false
                })
              }
            }
          ]
        })
      });

      const res = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({
          description: 'Water is accumulating outside society gate.',
          observationId: 'obs-pmc-001'
        });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.status, 'completed');
      assert.equal(res.body.data.interpretation.reported_condition, 'water_accumulation');
    } finally {
      nugenInferenceService.enabled = originalEnabled;
      nugenInferenceService.apiKey = originalApiKey;
      nugenInferenceService.modelId = originalModelId;
      nugenInferenceService.fetchImpl = originalFetch;
    }
  });

  it('POST /api/v1/ai/interpret-report accepts observationId: null and snake_case observation_id', async () => {
    const originalEnabled = nugenInferenceService.enabled;
    const originalApiKey = nugenInferenceService.apiKey;
    const originalModelId = nugenInferenceService.modelId;
    const originalFetch = nugenInferenceService.fetchImpl;

    try {
      nugenInferenceService.enabled = true;
      nugenInferenceService.apiKey = 'mock-key';
      nugenInferenceService.modelId = 'mock-aligned-model';
      nugenInferenceService.fetchImpl = async () => ({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Water accumulation on street.',
                  reported_condition: 'water_accumulation',
                  reported_impact: null,
                  reported_time: null,
                  missing_information: [],
                  requires_human_review: true
                })
              }
            }
          ]
        })
      });

      const resNull = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({
          description: 'Water accumulation on street.',
          observationId: null
        });
      assert.equal(resNull.status, 200);

      const resSnake = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({
          description: 'Water accumulation on street.',
          observation_id: 'obs-123'
        });
      assert.equal(resSnake.status, 200);
    } finally {
      nugenInferenceService.enabled = originalEnabled;
      nugenInferenceService.apiKey = originalApiKey;
      nugenInferenceService.modelId = originalModelId;
      nugenInferenceService.fetchImpl = originalFetch;
    }
  });

  it('POST /api/v1/ai/interpret-report handles upstream Nugen timeout with 504 NUGEN_TIMEOUT', async () => {
    const originalEnabled = nugenInferenceService.enabled;
    const originalApiKey = nugenInferenceService.apiKey;
    const originalModelId = nugenInferenceService.modelId;
    const originalFetch = nugenInferenceService.fetchImpl;

    try {
      nugenInferenceService.enabled = true;
      nugenInferenceService.apiKey = 'mock-key';
      nugenInferenceService.modelId = 'mock-aligned-model';
      nugenInferenceService.fetchImpl = async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      };

      const res = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({ description: 'Significant water accumulation on road' });

      assert.equal(res.status, 504);
      assert.equal(res.body.error.code, 'NUGEN_TIMEOUT');
    } finally {
      nugenInferenceService.enabled = originalEnabled;
      nugenInferenceService.apiKey = originalApiKey;
      nugenInferenceService.modelId = originalModelId;
      nugenInferenceService.fetchImpl = originalFetch;
    }
  });

  it('POST /api/v1/ai/interpret-report handles upstream Nugen HTTP 500 with 502 NUGEN_UPSTREAM_ERROR', async () => {
    const originalEnabled = nugenInferenceService.enabled;
    const originalApiKey = nugenInferenceService.apiKey;
    const originalModelId = nugenInferenceService.modelId;
    const originalFetch = nugenInferenceService.fetchImpl;

    try {
      nugenInferenceService.enabled = true;
      nugenInferenceService.apiKey = 'mock-key';
      nugenInferenceService.modelId = 'mock-aligned-model';
      nugenInferenceService.fetchImpl = async () => ({
        ok: false,
        status: 500,
        text: async () => 'Internal Server Error'
      });

      const res = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({ description: 'Significant water accumulation on road' });

      assert.equal(res.status, 502);
      assert.equal(res.body.error.code, 'NUGEN_UPSTREAM_ERROR');
    } finally {
      nugenInferenceService.enabled = originalEnabled;
      nugenInferenceService.apiKey = originalApiKey;
      nugenInferenceService.modelId = originalModelId;
      nugenInferenceService.fetchImpl = originalFetch;
    }
  });

  it('POST /api/v1/ai/interpret-report returns 503 NUGEN_DISABLED when disabled', async () => {
    const originalEnabled = nugenInferenceService.enabled;
    try {
      nugenInferenceService.enabled = false;
      const res = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({ description: 'Heavy water accumulation along Shivaji Nagar' });
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'NUGEN_DISABLED');
    } finally {
      nugenInferenceService.enabled = originalEnabled;
    }
  });

  it('POST /api/v1/ai/interpret-report returns 200 when service is enabled with mock inference', async () => {
    const originalEnabled = nugenInferenceService.enabled;
    const originalApiKey = nugenInferenceService.apiKey;
    const originalModelId = nugenInferenceService.modelId;
    const originalFetch = nugenInferenceService.fetchImpl;

    try {
      nugenInferenceService.enabled = true;
      nugenInferenceService.apiKey = 'mock-key';
      nugenInferenceService.modelId = 'mock-aligned-model';
      nugenInferenceService.fetchImpl = async () => ({
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Localized ponding reported on Shivaji Road.',
                  reported_condition: 'water_accumulation',
                  reported_impact: 'Buses rerouted',
                  reported_time: '15 minutes ago',
                  missing_information: ['Gutter status'],
                  requires_human_review: false
                })
              }
            }
          ]
        })
      });

      const res = await request(app)
        .post('/api/v1/ai/interpret-report')
        .send({
          description: 'Significant water accumulation on Shivaji Road after heavy downpour.'
        });

      assert.equal(res.status, 200);
      assert.equal(res.body.data.status, 'completed');
      assert.equal(res.body.data.modelId, 'mock-aligned-model');
      assert.equal(res.body.data.interpretation.reported_condition, 'water_accumulation');
      assert.equal(res.body.data.interpretation.reported_impact, 'Buses rerouted');
    } finally {
      nugenInferenceService.enabled = originalEnabled;
      nugenInferenceService.apiKey = originalApiKey;
      nugenInferenceService.modelId = originalModelId;
      nugenInferenceService.fetchImpl = originalFetch;
    }
  });
});
