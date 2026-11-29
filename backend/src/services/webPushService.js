import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const webPush = require('web-push');
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { pushSubscriptionRepository as defaultRepo } from '../repositories/pushSubscriptionRepository.js';

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const MAX_PAYLOAD_BYTES = 3072;
const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback']);

/**
 * Checks whether an IPv4 or IPv6 literal is non-public (loopback, private, link-local, CGNAT, multicast, etc.).
 *
 * @param {string} ip
 * @returns {boolean}
 */
export function isPublicIpAddress(ip) {
  const clean = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = net.isIP(clean);
  if (version === 0) return false;

  if (version === 6) {
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIPv4(mapped)) return isPublicIpAddress(mapped);
    }
    if (clean === '::' || clean === '::1') return false;
    const firstHextet = parseInt(clean.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return false; // fc00::/7 Unique Local
    if ((firstHextet & 0xffc0) === 0xfe80) return false; // fe80::/10 Link-Local
    if ((firstHextet & 0xff00) === 0xff00) return false; // ff00::/8 Multicast
    return true;
  }

  const parts = clean.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0) return false; // 0.0.0.0/8
  if (a === 10) return false; // 10.0.0.0/8
  if (a === 127) return false; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return false; // 169.254.0.0/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12
  if (a === 192 && b === 168) return false; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
  if (a >= 224) return false; // Multicast & reserved
  return true;
}

/**
 * Validates that a push endpoint URL is strictly HTTPS and targets a public destination.
 *
 * @param {string} rawEndpoint
 * @returns {URL}
 */
export function assertSafePushEndpoint(rawEndpoint) {
  if (typeof rawEndpoint !== 'string' || rawEndpoint.length < 12 || rawEndpoint.length > 2048) {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint must be a valid HTTPS URL', 400);
  }

  let parsed;
  try {
    parsed = new URL(rawEndpoint);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint is not a valid URL', 400);
  }

  if (parsed.protocol !== 'https:') {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint must use HTTPS', 400);
  }
  if (parsed.username || parsed.password) {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint must not contain credentials', 400);
  }
  if (parsed.port && parsed.port !== '443') {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint port is not permitted', 400);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localdomain')
  ) {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint host is not permitted', 400);
  }

  if (net.isIP(hostname) !== 0 && !isPublicIpAddress(hostname)) {
    throw new AppError('VALIDATION_ERROR', 'Push subscription endpoint IP address is not permitted', 400);
  }

  return parsed;
}

/**
 * Validates a browser PushSubscription JSON payload and extracts normalized fields.
 *
 * @param {object} body
 */
export function validatePushSubscriptionPayload(body) {
  if (!body || typeof body !== 'object') {
    throw new AppError('VALIDATION_ERROR', 'Subscription payload is required', 400);
  }

  const parsedUrl = assertSafePushEndpoint(body.endpoint);
  const keys = body.keys;
  if (!keys || typeof keys !== 'object') {
    throw new AppError('VALIDATION_ERROR', 'Subscription keys (p256dh, auth) are required', 400);
  }

  const p256dh = typeof keys.p256dh === 'string' ? keys.p256dh.trim() : '';
  const auth = typeof keys.auth === 'string' ? keys.auth.trim() : '';

  if (!BASE64URL_RE.test(p256dh)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid p256dh key encoding', 400);
  }
  const p256dhLen = Buffer.from(p256dh, 'base64url').length;
  if (p256dhLen < 64 || p256dhLen > 66) {
    throw new AppError('VALIDATION_ERROR', 'Invalid p256dh key length', 400);
  }

  if (!BASE64URL_RE.test(auth)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid auth secret encoding', 400);
  }
  const authLen = Buffer.from(auth, 'base64url').length;
  if (authLen < 16 || authLen > 32) {
    throw new AppError('VALIDATION_ERROR', 'Invalid auth secret length', 400);
  }

  const normalizedEndpoint = parsedUrl.toString();
  const endpointSha256 = crypto.createHash('sha256').update(normalizedEndpoint).digest('hex');

  return {
    endpoint: normalizedEndpoint,
    endpointSha256,
    p256dh,
    auth
  };
}

/**
 * Builds a sanitized, size-bounded push notification payload without PII or observation secrets.
 *
 * @param {object} alert
 * @returns {string} JSON string <= MAX_PAYLOAD_BYTES
 */
export function buildSafePushPayload(alert) {
  const safePath = typeof alert?.url === 'string' && alert.url.startsWith('/') && !alert.url.startsWith('//')
    ? alert.url
    : '/alerts';

  const payloadObj = {
    title: String(alert?.title || 'CLIMORA Advisory').slice(0, 120),
    body: String(alert?.body || 'Environmental advisory active for Pune Municipal Area.').slice(0, 400),
    severity: ['low', 'moderate', 'high', 'info'].includes(alert?.severity) ? alert.severity : 'info',
    alertKey: String(alert?.alertKey || 'climora-advisory').slice(0, 128),
    url: safePath,
    timestamp: alert?.timestamp || new Date().toISOString()
  };

  const serialized = JSON.stringify(payloadObj);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
    throw new AppError('VALIDATION_ERROR', 'Push notification payload exceeds maximum size limit', 400);
  }
  return serialized;
}

export class WebPushService {
  constructor(deps = {}) {
    this._repo = deps.repository || defaultRepo;
    this._webPush = deps.webPush || webPush;
    this._dnsLookup = deps.dnsLookup || ((hostname) => dns.lookup(hostname, { all: true }));
    this._env = deps.env || env;
  }

  isConfigured() {
    const pub = String(this._env.VAPID_PUBLIC_KEY || '').trim();
    const priv = String(this._env.VAPID_PRIVATE_KEY || '').trim();
    const subj = String(this._env.VAPID_SUBJECT || '').trim();
    return Boolean(
      this._env.WEB_PUSH_ENABLED &&
      pub &&
      priv &&
      subj &&
      BASE64URL_RE.test(pub) &&
      BASE64URL_RE.test(priv) &&
      Buffer.from(pub, 'base64url').length === 65 &&
      Buffer.from(priv, 'base64url').length === 32 &&
      (subj.startsWith('mailto:') || subj.startsWith('https://'))
    );
  }

  getPublicVapidKey() {
    if (!this.isConfigured()) {
      return { enabled: false, publicKey: null };
    }
    return {
      enabled: true,
      publicKey: String(this._env.VAPID_PUBLIC_KEY).trim()
    };
  }

  async resolveAndVerifyPublicAddress(endpointUrl) {
    const parsed = assertSafePushEndpoint(endpointUrl);
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (net.isIP(hostname) !== 0) {
      if (!isPublicIpAddress(hostname)) {
        throw new AppError('VALIDATION_ERROR', 'Push endpoint IP is not permitted', 400);
      }
      return;
    }

    let records;
    try {
      records = await this._dnsLookup(hostname);
    } catch {
      throw new AppError('BAD_GATEWAY', 'Push endpoint host could not be resolved', 502);
    }

    if (!Array.isArray(records) || records.length === 0) {
      throw new AppError('BAD_GATEWAY', 'Push endpoint host resolved to no addresses', 502);
    }

    for (const rec of records) {
      if (!isPublicIpAddress(rec.address)) {
        throw new AppError('FORBIDDEN', 'Push endpoint resolved to a non-public IP address', 403);
      }
    }
  }

  async subscribe({ reporterRef, subscription, userAgent = null }) {
    if (!reporterRef) {
      throw new AppError('UNAUTHORIZED', 'Valid reporter session is required', 401);
    }
    const validated = validatePushSubscriptionPayload(subscription);
    await this.resolveAndVerifyPublicAddress(validated.endpoint);

    const result = await this._repo.upsertSubscription({
      reporterRef,
      endpoint: validated.endpoint,
      endpointSha256: validated.endpointSha256,
      p256dh: validated.p256dh,
      auth: validated.auth,
      userAgent: userAgent ? String(userAgent).slice(0, 255) : null
    });

    if (!result || result.conflict || !result.subscription) {
      throw new AppError(
        'FORBIDDEN',
        'Push subscription endpoint cannot be registered to this session',
        403
      );
    }

    const record = result.subscription;
    return {
      subscribed: true,
      isActive: Boolean(record.is_active),
      updatedAt: record.updated_at
    };
  }

  async unsubscribe({ reporterRef, endpoint }) {
    if (!reporterRef) {
      throw new AppError('UNAUTHORIZED', 'Valid reporter session is required', 401);
    }
    const parsed = assertSafePushEndpoint(endpoint);
    const endpointSha256 = crypto.createHash('sha256').update(parsed.toString()).digest('hex');

    const res = await this._repo.revokeSubscription({ reporterRef, endpointSha256 });
    if (!res.found) {
      throw new AppError('NOT_FOUND', 'Push subscription not found', 404);
    }
    if (!res.authorized) {
      throw new AppError('FORBIDDEN', 'Not authorized to revoke this push subscription', 403);
    }

    return { subscribed: false, revoked: true };
  }

  async deliverAlertToSubscriptions(alert, { maxAttempts = 3 } = {}) {
    if (!this.isConfigured()) {
      return { enabled: false, sent: 0, failed: 0, expired: 0, skipped: 0 };
    }

    const payloadJson = buildSafePushPayload(alert);
    const vapidDetails = {
      subject: String(this._env.VAPID_SUBJECT).trim(),
      publicKey: String(this._env.VAPID_PUBLIC_KEY).trim(),
      privateKey: String(this._env.VAPID_PRIVATE_KEY).trim()
    };

    const summary = { enabled: true, sent: 0, failed: 0, expired: 0, skipped: 0 };
    const batchSize = 500;
    let afterId = 0;

    while (true) {
      const page = await this._repo.listActiveSubscriptions({ afterId, limit: batchSize });
      const subscriptions = Array.isArray(page) ? page : (page?.items || []);
      if (subscriptions.length === 0) {
        break;
      }

      for (const sub of subscriptions) {
        const claim = await this._repo.claimDeliveryAttempt({
          subscriptionId: sub.id,
          alertKey: alert.alertKey,
          maxAttempts
        });

        if (!claim.claimed) {
          summary.skipped += 1;
          continue;
        }

        try {
          await this.resolveAndVerifyPublicAddress(sub.endpoint);
          const result = await this._webPush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth }
            },
            payloadJson,
            { vapidDetails, TTL: 3600 }
          );

          const statusCode = result?.statusCode || 201;
          await this._repo.markDeliverySuccess(claim.deliveryId, statusCode, sub.id);
          summary.sent += 1;
        } catch (err) {
          const statusCode = Number(err?.statusCode || err?.status || 0) || null;
          const errorCode = err?.code || (statusCode ? `HTTP_${statusCode}` : 'PUSH_SEND_ERROR');

          await this._repo.markDeliveryFailure(
            claim.deliveryId,
            { httpStatus: statusCode, errorCode },
            sub.id
          );

          if (statusCode === 404 || statusCode === 410) {
            await this._repo.markSubscriptionExpired(sub.id, statusCode);
            summary.expired += 1;
          } else {
            summary.failed += 1;
          }
          console.error('[WebPush] Delivery failed', {
            subscriptionId: sub.id,
            alertKey: alert.alertKey,
            statusCode,
            errorCode
          });
        }
      }

      const pageLastId = Number(subscriptions[subscriptions.length - 1].id);
      const nextAfterId = Array.isArray(page)
        ? pageLastId
        : Number(page?.nextAfterId ?? pageLastId);

      if (!Number.isFinite(nextAfterId) || nextAfterId <= afterId) {
        break;
      }
      afterId = nextAfterId;

      if (Array.isArray(page) || page?.hasMore === false || subscriptions.length < batchSize) {
        break;
      }
    }

    return summary;
  }
}

export const webPushService = new WebPushService();
export default webPushService;
