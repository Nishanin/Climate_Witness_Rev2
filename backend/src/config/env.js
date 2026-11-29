import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const customEnvPath = process.env.DOTENV_CONFIG_PATH || process.env.ENV_FILE;
const backendDemoLocalPath = path.resolve(__dirname, '../../.env.demo.local');
const backendDemoPath = path.resolve(__dirname, '../../.env.demo');
const backendLocalPath = path.resolve(__dirname, '../../.env.local');
const backendEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');

if (customEnvPath && fs.existsSync(customEnvPath)) {
  dotenv.config({ path: path.resolve(customEnvPath) });
} else if (fs.existsSync(backendDemoLocalPath)) {
  dotenv.config({ path: backendDemoLocalPath });
} else if (fs.existsSync(backendDemoPath)) {
  dotenv.config({ path: backendDemoPath });
} else if (fs.existsSync(backendLocalPath)) {
  dotenv.config({ path: backendLocalPath });
} else if (fs.existsSync(backendEnvPath)) {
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
  TRUST_PROXY: z.string().default('loopback'),

  // PostgreSQL Connection Settings (DATABASE_URL preferred in production; PG* for local dev)
  DATABASE_URL: z.string().optional().default(''),
  PGHOST: z.string().min(1).default('127.0.0.1'),
  PGPORT: z.coerce.number().int().min(1).max(65535).default(5433),
  PGDATABASE: z.string().min(1).default('climate_witness_dev'),
  PGUSER: z.string().min(1).default('cw_app'),
  PGPASSWORD: z.string().default(''),
  PGSSLMODE: z.enum(['', 'disable', 'require', 'verify-ca', 'verify-full']).optional().default(''),
  PG_SSL_CA: z.string().optional().default(''),
  PGMAX_CONNECTIONS: z.coerce.number().int().min(1).max(100).default(10),
  PGIDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
  PGCONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),

  // Cryptographic & Provenance Secret
  HMAC_SECRET: z.string().min(16, {
    message: 'HMAC_SECRET must be at least 16 characters for token derivation'
  }).default('development_fallback_secret_32_characters_minimum!'),

  // Anonymous Reporter Session & Cookie Settings
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).default(720),
  COOKIE_SECURE: z.coerce.boolean().default(false),
  TRUSTED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3001'),

  // Image Uploads & Storage
  IMAGE_UPLOADS_ENABLED: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0', ''])])
    .transform((v) => v === true || v === 'true' || v === '1')
    .optional(),
  IMAGE_UPLOAD_DIR: z.string().default('uploads'),
  STORAGE_VOLUME_SECRET: z.string().min(16).optional(),
  STORAGE_VOLUME_UUID: z.string().min(1).optional(),
  STORAGE_VOLUME_MOUNT_POINT: z.string().min(1).optional(),
  STORAGE_GC_ENABLED: z.coerce.boolean().default(false),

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
  NUGEN_MAX_TOKENS: z.coerce.number().int().min(50).max(4096).default(500),

  // Web Push (VAPID) Configuration
  WEB_PUSH_ENABLED: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0', ''])])
    .transform((v) => v === true || v === 'true' || v === '1')
    .default(false),
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().optional().default(''),
  ALERT_EVALUATION_INTERVAL_MS: z.coerce.number().int().min(10000).default(300000),
  ALERT_DEFAULT_LAT: z.coerce.number().min(-90).max(90).default(18.5204),
  ALERT_DEFAULT_LON: z.coerce.number().min(-180).max(180).default(73.8567)
});

const PEM_CERT_RE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/;

function safeDecodeUriComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new Error('[Configuration Error] DATABASE_URL contains invalid percent-encoding.');
  }
}

function normalizeHost(rawHost) {
  return String(rawHost || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '');
}

/**
 * Returns true if the host is a localhost name, IPv4 loopback/unspecified,
 * IPv6 loopback/unspecified, or IPv4-mapped IPv6 loopback/unspecified address.
 *
 * @param {string} rawHost
 * @returns {boolean}
 */
export function isLocalOrLoopbackHost(rawHost) {
  const host = normalizeHost(rawHost);
  if (!host) return false;

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true;
  }

  if (net.isIPv4(host)) {
    const firstOctet = Number(host.split('.')[0]);
    return firstOctet === 127 || firstOctet === 0;
  }

  if (net.isIPv6(host)) {
    let canon = host;
    try {
      canon = new URL(`http://[${host}]`).hostname.slice(1, -1).toLowerCase();
    } catch {
      return false;
    }

    if (canon === '::1' || canon === '::') {
      return true;
    }

    if (canon.startsWith('::ffff:')) {
      const rest = canon.slice('::ffff:'.length);
      if (net.isIPv4(rest)) {
        const firstOctet = Number(rest.split('.')[0]);
        return firstOctet === 127 || firstOctet === 0;
      }
      const firstGroupHex = rest.split(':')[0];
      const firstGroup = parseInt(firstGroupHex, 16);
      if (!Number.isNaN(firstGroup)) {
        const highByte = (firstGroup >> 8) & 0xff;
        return highByte === 127 || highByte === 0;
      }
    }
  }

  return false;
}

/**
 * Resolves and validates PG_SSL_CA (inline PEM or file path).
 * Fails closed on missing, empty, or malformed CA certificates.
 *
 * @param {string | undefined} rawCa
 * @returns {string | undefined}
 */
export function resolveSslCa(rawCa) {
  const trimmed = String(rawCa || '').trim();
  if (!trimmed) return undefined;

  if (trimmed.includes('-----BEGIN') || trimmed.includes('BEGIN CERTIFICATE')) {
    const normalized = trimmed.replace(/\\n/g, '\n').trim();
    if (!PEM_CERT_RE.test(normalized)) {
      throw new Error('[Configuration Error] PG_SSL_CA inline certificate is malformed; expected a valid PEM certificate block.');
    }
    const body = normalized
      .replace(/-----BEGIN CERTIFICATE-----/g, '')
      .replace(/-----END CERTIFICATE-----/g, '')
      .replace(/\s+/g, '');
    if (!body) {
      throw new Error('[Configuration Error] PG_SSL_CA inline certificate body is empty.');
    }
    return normalized;
  }

  if (!fs.existsSync(trimmed)) {
    throw new Error('[Configuration Error] PG_SSL_CA file path does not exist.');
  }
  const stat = fs.statSync(trimmed);
  if (!stat.isFile()) {
    throw new Error('[Configuration Error] PG_SSL_CA path must point to a readable file.');
  }
  const contents = fs.readFileSync(trimmed, 'utf8').trim();
  if (!contents) {
    throw new Error('[Configuration Error] PG_SSL_CA file is empty.');
  }
  if (!PEM_CERT_RE.test(contents)) {
    throw new Error('[Configuration Error] PG_SSL_CA file does not contain a valid PEM certificate.');
  }
  return contents;
}

/**
 * Parses and validates a PostgreSQL connection URL without leaking credentials.
 *
 * @param {string} rawUrl
 * @returns {{ host: string, port: number, database: string, user: string, password: string, sslMode: string }}
 */
export function parseDatabaseUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('[Configuration Error] DATABASE_URL is not a valid PostgreSQL connection URL.');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('[Configuration Error] DATABASE_URL must use postgres:// or postgresql:// protocol.');
  }

  const host = normalizeHost(parsed.hostname);
  const dbName = safeDecodeUriComponent(parsed.pathname.replace(/^\/+/, ''));
  const user = safeDecodeUriComponent(parsed.username || '');
  const password = safeDecodeUriComponent(parsed.password || '');

  if (!host || !dbName) {
    throw new Error('[Configuration Error] DATABASE_URL must include a hostname and database name.');
  }

  if (parsed.port) {
    const portNum = Number(parsed.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new Error('[Configuration Error] DATABASE_URL contains an invalid port.');
    }
  }

  const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  if (sslMode === 'no-verify') {
    throw new Error('[Configuration Error] DATABASE_URL must not disable TLS certificate verification (sslmode=no-verify is prohibited).');
  }

  return {
    host,
    port: parsed.port ? Number(parsed.port) : 5432,
    database: dbName,
    user,
    password,
    sslMode
  };
}

function parseAndValidateDatabaseUrl(rawUrl, isProduction) {
  const info = parseDatabaseUrl(rawUrl);

  if (isProduction) {
    if (!info.user || !info.password) {
      throw new Error('[Configuration Error] Production startup aborted: DATABASE_URL must include a non-empty username and password.');
    }
    if (isLocalOrLoopbackHost(info.host)) {
      throw new Error('[Configuration Error] Production startup aborted: DATABASE_URL must point to a remote database host, not localhost/loopback.');
    }
    if (info.sslMode && info.sslMode !== 'require' && info.sslMode !== 'verify-ca' && info.sslMode !== 'verify-full') {
      throw new Error('[Configuration Error] Production startup aborted: DATABASE_URL sslmode must enforce TLS verification.');
    }
  }
}

function validateProductionOrigin(rawOrigin, varName) {
  const trimmed = String(rawOrigin || '').trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`[Configuration Error] Production startup aborted: ${varName} contains an invalid origin.`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`[Configuration Error] Production startup aborted: ${varName} must use HTTPS origins only.`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error(`[Configuration Error] Production startup aborted: ${varName} must contain pure origins without paths, queries, fragments, or credentials.`);
  }
  if (isLocalOrLoopbackHost(parsed.hostname)) {
    throw new Error(`[Configuration Error] Production startup aborted: ${varName} must not contain localhost or loopback origins.`);
  }
  if (trimmed !== parsed.origin) {
    throw new Error(`[Configuration Error] Production startup aborted: ${varName} must contain exact origin strings without trailing slashes or paths.`);
  }
}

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

  const isProduction = parsed.data.NODE_ENV === 'production';
  const dbUrl = String(parsed.data.DATABASE_URL || '').trim();
  if (dbUrl) {
    parseAndValidateDatabaseUrl(dbUrl, isProduction);
  }

  if (parsed.data.PG_SSL_CA && String(parsed.data.PG_SSL_CA).trim()) {
    resolveSslCa(parsed.data.PG_SSL_CA);
  }

  if (isProduction) {
    const secret = parsed.data.HMAC_SECRET;
    if (
      !secret ||
      secret === 'development_fallback_secret_32_characters_minimum!' ||
      secret.includes('development_fallback') ||
      secret.length < 32
    ) {
      throw new Error(
        '[Configuration Error] Production startup aborted: HMAC_SECRET must be set to a unique cryptographically strong secret (minimum 32 characters); development fallback secrets are prohibited.'
      );
    }

    if (!dbUrl) {
      const explicitHost = String(merged.PGHOST || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
      const explicitDb = String(merged.PGDATABASE || '').trim();
      const explicitPass = String(merged.PGPASSWORD || '');
      if (!explicitHost || !explicitDb || !explicitPass) {
        throw new Error(
          '[Configuration Error] Production startup aborted: DATABASE_URL (preferred) or explicit remote PGHOST/PGDATABASE/PGPASSWORD must be configured.'
        );
      }
      if (isLocalOrLoopbackHost(explicitHost) || explicitDb === 'climate_witness_dev') {
        throw new Error(
          '[Configuration Error] Production startup aborted: local development database settings (127.0.0.1/localhost/climate_witness_dev) are prohibited.'
        );
      }
    }

    if (parsed.data.PGSSLMODE === 'disable') {
      throw new Error('[Configuration Error] Production startup aborted: PGSSLMODE=disable is prohibited.');
    }

    const rawCorsOrigin = String(merged.CORS_ORIGIN || '').trim();
    if (!rawCorsOrigin) {
      throw new Error('[Configuration Error] Production startup aborted: CORS_ORIGIN must be explicitly configured.');
    }
    validateProductionOrigin(rawCorsOrigin, 'CORS_ORIGIN');

    const rawTrustedOrigins = String(merged.TRUSTED_ORIGINS || '').trim();
    if (!rawTrustedOrigins) {
      throw new Error('[Configuration Error] Production startup aborted: TRUSTED_ORIGINS must be explicitly configured.');
    }
    const trustedList = rawTrustedOrigins.split(',').map((o) => o.trim()).filter(Boolean);
    if (trustedList.length === 0) {
      throw new Error('[Configuration Error] Production startup aborted: TRUSTED_ORIGINS must contain at least one HTTPS origin.');
    }
    for (const origin of trustedList) {
      validateProductionOrigin(origin, 'TRUSTED_ORIGINS');
    }
  }

  if (parsed.data.WEB_PUSH_ENABLED) {
    const pub = parsed.data.VAPID_PUBLIC_KEY.trim();
    const priv = parsed.data.VAPID_PRIVATE_KEY.trim();
    const subj = parsed.data.VAPID_SUBJECT.trim();
    const base64UrlRe = /^[A-Za-z0-9_-]+$/;
    const pubBytes = base64UrlRe.test(pub) ? Buffer.from(pub, 'base64url').length : 0;
    const privBytes = base64UrlRe.test(priv) ? Buffer.from(priv, 'base64url').length : 0;

    if (pubBytes !== 65 || privBytes !== 32) {
      throw new Error(
        '[Configuration Error] Startup aborted: WEB_PUSH_ENABLED=true requires valid URL-safe base64 ECDSA P-256 VAPID_PUBLIC_KEY (65 bytes) and VAPID_PRIVATE_KEY (32 bytes).'
      );
    }
    if (!subj || (!subj.startsWith('mailto:') && !subj.startsWith('https://'))) {
      throw new Error(
        '[Configuration Error] Startup aborted: WEB_PUSH_ENABLED=true requires VAPID_SUBJECT starting with "mailto:" or "https://".'
      );
    }
  }

  if (parsed.data.IMAGE_UPLOADS_ENABLED === undefined) {
    parsed.data.IMAGE_UPLOADS_ENABLED = !isProduction;
  }

  return parsed.data;
}

export const env = validateEnv();
