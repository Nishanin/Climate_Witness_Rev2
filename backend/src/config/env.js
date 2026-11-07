import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');

if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
} else if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
} else {
  dotenv.config();
}

/**
 * Climate Witness Backend Environment Schema
 * Strictly validates all runtime environment variables at startup.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1024).max(65535).default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // PostgreSQL Connection Settings (cw_app least-privilege role)
  PGHOST: z.string().min(1).default('127.0.0.1'),
  PGPORT: z.coerce.number().int().min(1).max(65535).default(5433),
  PGDATABASE: z.string().min(1).default('climate_witness_dev'),
  PGUSER: z.string().min(1).default('cw_app'),
  PGPASSWORD: z.string().default(''),
  PGMAX_CONNECTIONS: z.coerce.number().int().min(1).max(100).default(10),
  PGIDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  PGCONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),

  // Cryptographic & Provenance Secret
  HMAC_SECRET: z.string().min(16, {
    message: 'HMAC_SECRET must be at least 16 characters for token derivation'
  }).default('development_fallback_secret_32_characters_minimum!'),

  // Image Uploads & Storage
  IMAGE_UPLOAD_DIR: z.string().default('uploads'),

  // Logging & Ingestion Flags
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  IMERG_INGESTION_ENABLED: z.coerce.boolean().default(false),
  IMERG_FALLBACK_TO_FIXTURES: z.coerce.boolean().default(true),
  NASA_EARTHDATA_USERNAME: z.string().optional().default(''),
  NASA_EARTHDATA_PASSWORD: z.string().optional().default(''),

  // Nugen Intelligence AI Configuration (PCCOE Indradhanu Hackathon 2026)
  NUGEN_API_KEY: z.string().optional().default(''),
  NUGEN_API_URL: z.string().url().default('https://api.nugen.in/api/v3/inference/chat/completions'),
  NUGEN_MODEL_ID: z.string().optional().default(''),
  NUGEN_ENABLED: z.coerce.boolean().default(false),
  NUGEN_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  NUGEN_MAX_TOKENS: z.coerce.number().int().min(50).max(4096).default(500)
});

/**
 * Validates provided configuration against envSchema.
 * Throws a formatted Error without leaking secret values.
 *
 * @param {Record<string, unknown>} [overrides]
 * @returns {z.infer<typeof envSchema>}
 */
export function validateEnv(overrides = {}) {
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(merged);

  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`
    );
    throw new Error(
      `[Configuration Error] Invalid environment variables:\n  - ${issues.join('\n  - ')}`
    );
  }

  return parsed.data;
}

export const env = validateEnv();
