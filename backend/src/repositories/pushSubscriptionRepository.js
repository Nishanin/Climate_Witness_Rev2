import { query } from '../config/db.js';

export class PushSubscriptionRepository {
  constructor(deps = {}) {
    this._query = deps.query || query;
  }

  /**
   * Creates or reactivates a push subscription keyed by endpoint SHA-256 fingerprint.
   * Enforces ownership: an existing subscription belonging to another reporter_ref
   * cannot be reassigned or hijacked.
   */
  async upsertSubscription({ reporterRef, endpoint, endpointSha256, p256dh, auth, userAgent = null }) {
    const sql = `
      INSERT INTO push_subscriptions (
        reporter_ref,
        endpoint,
        endpoint_sha256,
        p256dh,
        auth,
        user_agent,
        is_active,
        revoked_at,
        last_error_status,
        last_error_at,
        updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, TRUE, NULL, NULL, NULL, NOW())
      ON CONFLICT (endpoint_sha256)
      DO UPDATE SET
        endpoint = EXCLUDED.endpoint,
        p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        user_agent = EXCLUDED.user_agent,
        is_active = TRUE,
        revoked_at = NULL,
        last_error_status = NULL,
        last_error_at = NULL,
        updated_at = NOW()
      WHERE push_subscriptions.reporter_ref = EXCLUDED.reporter_ref
      RETURNING id, is_active, created_at, updated_at;
    `;
    const res = await this._query(sql, [reporterRef, endpoint, endpointSha256, p256dh, auth, userAgent]);
    if (res.rows.length === 0) {
      return { conflict: true, subscription: null };
    }
    return { conflict: false, subscription: res.rows[0] };
  }

  /**
   * Verifies ownership by reporter_ref before revoking a subscription.
   */
  async revokeSubscription({ reporterRef, endpointSha256 }) {
    const lookupSql = `
      SELECT id, reporter_ref, is_active, revoked_at
      FROM push_subscriptions
      WHERE endpoint_sha256 = $1
      LIMIT 1;
    `;
    const existing = await this._query(lookupSql, [endpointSha256]);
    if (existing.rows.length === 0) {
      return { found: false, authorized: false, revoked: false };
    }

    const row = existing.rows[0];
    if (row.reporter_ref !== reporterRef) {
      return { found: true, authorized: false, revoked: false };
    }

    const updateSql = `
      UPDATE push_subscriptions
      SET is_active = FALSE,
          revoked_at = COALESCE(revoked_at, NOW()),
          updated_at = NOW()
      WHERE id = $1 AND reporter_ref = $2
      RETURNING id, is_active, revoked_at;
    `;
    const updated = await this._query(updateSql, [row.id, reporterRef]);
    return {
      found: true,
      authorized: true,
      revoked: updated.rows.length > 0
    };
  }

  /**
   * Lists active non-revoked subscriptions using keyset pagination (id > afterId).
   */
  async listActiveSubscriptions({ afterId = 0, limit = 500 } = {}) {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 500), 500);
    const safeAfterId = Number(afterId) || 0;
    const sql = `
      SELECT id, endpoint, endpoint_sha256, p256dh, auth
      FROM push_subscriptions
      WHERE is_active = TRUE
        AND revoked_at IS NULL
        AND id > $1
      ORDER BY id ASC
      LIMIT $2;
    `;
    const res = await this._query(sql, [safeAfterId, safeLimit]);
    const items = res.rows;
    const nextAfterId = items.length > 0 ? Number(items[items.length - 1].id) : safeAfterId;
    const hasMore = items.length === safeLimit;
    return { items, nextAfterId, hasMore };
  }

  /**
   * Deactivates an expired/invalid subscription after HTTP 404 or 410 from push provider.
   */
  async markSubscriptionExpired(subscriptionId, httpStatus) {
    const sql = `
      UPDATE push_subscriptions
      SET is_active = FALSE,
          revoked_at = COALESCE(revoked_at, NOW()),
          last_error_status = $2,
          last_error_at = NOW(),
          updated_at = NOW()
      WHERE id = $1;
    `;
    await this._query(sql, [subscriptionId, httpStatus]);
  }

  /**
   * Atomically claims a delivery attempt for (subscriptionId, alertKey).
   * Prevents duplicate delivery across concurrent evaluators, recovers stale pending
   * rows older than stalePendingMinutes (default 5), and caps retries at maxAttempts.
   */
  async claimDeliveryAttempt({ subscriptionId, alertKey, maxAttempts = 3, stalePendingMinutes = 5 }) {
    const sql = `
      INSERT INTO push_delivery_log (
        subscription_id,
        alert_key,
        status,
        attempt_count,
        last_attempt_at,
        created_at,
        updated_at
      ) VALUES ($1, $2, 'pending', 1, NOW(), NOW(), NOW())
      ON CONFLICT (subscription_id, alert_key)
      DO UPDATE SET
        status = 'pending',
        attempt_count = push_delivery_log.attempt_count + 1,
        last_attempt_at = NOW(),
        updated_at = NOW()
      WHERE push_delivery_log.attempt_count < $3
        AND (
          push_delivery_log.status = 'failed'
          OR (
            push_delivery_log.status = 'pending'
            AND push_delivery_log.last_attempt_at < NOW() - ($4::int * INTERVAL '1 minute')
          )
        )
      RETURNING id, attempt_count, status;
    `;
    const res = await this._query(sql, [subscriptionId, alertKey, maxAttempts, stalePendingMinutes]);
    if (res.rows.length === 0) {
      return { claimed: false, deliveryId: null, attemptCount: 0 };
    }
    return {
      claimed: true,
      deliveryId: res.rows[0].id,
      attemptCount: Number(res.rows[0].attempt_count)
    };
  }

  /**
   * Bounded, idempotent retention cleanup for push-specific tables only.
   * Never deletes active subscriptions.
   */
  async cleanupExpiredRecords({
    deliveryLogRetentionDays = 30,
    revokedSubscriptionRetentionDays = 90,
    batchSize = 500
  } = {}) {
    const delLogsRes = await this._query(
      `DELETE FROM push_delivery_log
       WHERE id IN (
         SELECT id FROM push_delivery_log
         WHERE status IN ('delivered', 'failed')
           AND created_at < NOW() - ($1::int * INTERVAL '1 day')
         ORDER BY id ASC
         LIMIT $2
       );`,
      [deliveryLogRetentionDays, batchSize]
    );

    const delSubsRes = await this._query(
      `DELETE FROM push_subscriptions
       WHERE id IN (
         SELECT id FROM push_subscriptions
         WHERE is_active = FALSE
           AND revoked_at IS NOT NULL
           AND revoked_at < NOW() - ($1::int * INTERVAL '1 day')
         ORDER BY id ASC
         LIMIT $2
       );`,
      [revokedSubscriptionRetentionDays, batchSize]
    );

    return {
      deletedDeliveryLogs: Number(delLogsRes?.rowCount || 0),
      deletedRevokedSubscriptions: Number(delSubsRes?.rowCount || 0)
    };
  }

  async markDeliverySuccess(deliveryId, httpStatus, subscriptionId) {
    await this._query(
      `UPDATE push_delivery_log
       SET status = 'delivered',
           delivered_at = NOW(),
           http_status = $2,
           error_code = NULL,
           updated_at = NOW()
       WHERE id = $1;`,
      [deliveryId, httpStatus]
    );
    if (subscriptionId) {
      await this._query(
        `UPDATE push_subscriptions
         SET last_delivered_at = NOW(),
             last_error_status = NULL,
             last_error_at = NULL,
             updated_at = NOW()
         WHERE id = $1;`,
        [subscriptionId]
      );
    }
  }

  async markDeliveryFailure(deliveryId, { httpStatus = null, errorCode = 'DELIVERY_FAILED' } = {}, subscriptionId = null) {
    await this._query(
      `UPDATE push_delivery_log
       SET status = 'failed',
           http_status = $2,
           error_code = $3,
           updated_at = NOW()
       WHERE id = $1;`,
      [deliveryId, httpStatus, String(errorCode).slice(0, 64)]
    );
    if (subscriptionId) {
      await this._query(
        `UPDATE push_subscriptions
         SET last_error_status = $2,
             last_error_at = NOW(),
             updated_at = NOW()
         WHERE id = $1;`,
        [subscriptionId, httpStatus]
      );
    }
  }
}

export const pushSubscriptionRepository = new PushSubscriptionRepository();
export default pushSubscriptionRepository;
