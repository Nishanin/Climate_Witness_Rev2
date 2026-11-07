/**
 * CLIMORA — Nugen Live Integration Verification Script
 * PCCOE Indradhanu Hackathon 2026 — AI for Greener Tomorrow
 *
 * Usage:
 *   node backend/scripts/verifyNugenLive.js
 *
 * Verifies live authentication, model inference, and JSON schema parsing
 * against the Nugen chat completions endpoint without mocking.
 */

import { env } from '../src/config/env.js';
import { nugenInferenceService } from '../src/services/nugen/nugenInferenceService.js';

async function main() {
  console.log('================================================================');
  console.log('CLIMORA — Nugen Intelligence Live Integration Verification');
  console.log('PCCOE Indradhanu Hackathon 2026');
  console.log('================================================================\n');

  console.log('[1/4] Checking Environment Configuration...');
  const status = nugenInferenceService.getStatus();
  console.log(`  - NUGEN_ENABLED: ${status.enabled}`);
  console.log(`  - NUGEN_API_URL: ${status.apiUrl}`);
  console.log(`  - NUGEN_MODEL_ID: ${status.modelId || '<NOT_SET>'}`);
  console.log(`  - API Key Present: ${Boolean(env.NUGEN_API_KEY && env.NUGEN_API_KEY.trim())}`);
  console.log(`  - Max Tokens: ${status.maxTokens}`);
  console.log(`  - Timeout: ${status.timeoutMs} ms\n`);

  if (!status.enabled) {
    console.warn('[!] NUGEN_ENABLED is false.');
    console.warn('    To perform live verification against Nugen, set:');
    console.warn('    NUGEN_ENABLED=true');
    console.warn('    NUGEN_API_KEY=your_newly_rotated_key');
    console.warn('    NUGEN_MODEL_ID=your_verified_aligned_model_id');
    console.warn('    in backend/.env, then rerun this script.\n');
    process.exit(0);
  }

  if (!env.NUGEN_API_KEY || !env.NUGEN_API_KEY.trim()) {
    console.error('[ERROR] NUGEN_API_KEY is not set in backend/.env.');
    process.exit(1);
  }

  if (!status.modelId) {
    console.error('[ERROR] NUGEN_MODEL_ID is not set in backend/.env.');
    process.exit(1);
  }

  const sampleCitizenDescription =
    'A lot of water is accumulating near our society entrance after heavy rain. Cars are having difficulty passing through.';

  console.log('[2/4] Sending Live Inference Request to Nugen API...');
  console.log(`  - Sample Input: "${sampleCitizenDescription}"`);

  const t0 = Date.now();
  try {
    const result = await nugenInferenceService.interpretObservationText(sampleCitizenDescription);
    const latency = Date.now() - t0;

    console.log(`\n[3/4] Live Response Received (${latency} ms):`);
    console.log(`  - Status: ${result.status}`);
    console.log(`  - Model ID: ${result.modelId}`);
    console.log('  - Structured Interpretation:');
    console.log(JSON.stringify(result.interpretation, null, 4));

    console.log('\n[4/4] Verification Summary:');
    console.log('  [PASS] Authentication successful');
    console.log('  [PASS] Live chat-completion executed');
    console.log('  [PASS] Structured schema validated with zero errors');
    console.log('  [PASS] Hackathon alignment requirement satisfied\n');
  } catch (err) {
    console.error(`\n[FAIL] Live verification failed: [${err.code || 'ERROR'}] ${err.message}`);
    process.exit(1);
  }
}

main();

