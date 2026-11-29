import { env } from '../config/env.js';
import { getPool } from '../config/db.js';
import { weatherService as defaultWeatherService } from './weatherService.js';
import { hazardAssessmentService as defaultHazardService } from './hazard/hazardAssessmentService.js';
import { webPushService as defaultWebPushService } from './webPushService.js';
import { pushSubscriptionRepository as defaultPushRepo } from '../repositories/pushSubscriptionRepository.js';

const DEFAULT_PUNE_LAT = 18.5204;
const DEFAULT_PUNE_LON = 73.8567;
const ADVISORY_LOCK_KEY = 72839104; // Fixed integer lock ID for CLIMORA alert evaluation
const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000; // Run bounded retention cleanup at most once per 24h

export function formatAlertHourBucket(isoTimestamp) {
  const d = isoTimestamp ? new Date(isoTimestamp) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return safe.toISOString().slice(0, 13); // YYYY-MM-DDTHH
}

export class AlertEvaluationService {
  constructor(deps = {}) {
    this._weatherService = deps.weatherService || defaultWeatherService;
    this._hazardService = deps.hazardService || defaultHazardService;
    this._webPushService = deps.webPushService || defaultWebPushService;
    this._pushRepo = deps.pushRepo || defaultPushRepo;
    this._getPool = deps.getPool || getPool;
    this._env = deps.env || env;
    this._timer = null;
    this._lastCleanupAt = 0;
  }

  getEvaluationCoordinates() {
    const rawLat = this._env?.ALERT_DEFAULT_LAT ?? DEFAULT_PUNE_LAT;
    const rawLon = this._env?.ALERT_DEFAULT_LON ?? DEFAULT_PUNE_LON;
    const lat = Number(rawLat);
    const lon = Number(rawLon);
    if (Number.isNaN(lat) || lat < -90 || lat > 90 || Number.isNaN(lon) || lon < -180 || lon > 180) {
      throw new Error('ALERT_DEFAULT_LAT and ALERT_DEFAULT_LON must be valid WGS84 coordinates');
    }
    return { lat, lon };
  }

  /**
   * Evaluates current weather and hazard assessments using the canonical CLIMORA thresholds.
   * Returns sanitized, PII-free alert descriptors with stable alertKeys.
   */
  async evaluateEligibleAlerts() {
    const alerts = [];
    const { lat, lon } = this.getEvaluationCoordinates();

    // 1. Weather telemetry advisories (preserving hourly deduplication & thresholds)
    try {
      const weather = await this._weatherService.getCurrentWeather(lat, lon);
      if (weather?.current) {
        const precip = Number(weather.current.precipitation || 0);
        const wind = Number(weather.current.wind_speed_10m || 0);
        const timestamp = weather.current.time || new Date().toISOString();
        const bucket = formatAlertHourBucket(timestamp);

        if (precip > 5.0) {
          alerts.push({
            alertKey: `weather-precip-${bucket}`,
            title: 'Active Rainfall Advisory',
            body: `Precipitation detected at ${precip} mm/h with winds at ${wind} km/h. Monitor low-lying intersections and river underpasses.`,
            severity: precip > 15 ? 'high' : 'moderate',
            url: '/alerts',
            timestamp
          });
        } else if (wind > 35) {
          alerts.push({
            alertKey: `weather-wind-${bucket}`,
            title: 'High Wind Advisory',
            body: `Elevated wind speeds recorded at ${wind} km/h. Watch for falling branches or dislodged street infrastructure.`,
            severity: 'moderate',
            url: '/alerts',
            timestamp
          });
        }
      }
    } catch (err) {
      console.warn('[AlertEvaluation] Weather telemetry check skipped:', err.message);
    }

    // 2. Active high-severity hazard assessments (aggregated, no observation PII)
    try {
      if (typeof this._hazardService?.getHazardAssessments === 'function') {
        const hazardRes = await this._hazardService.getHazardAssessments({
          studyAreaId: 'PMC_Pune',
          activeOnly: true,
          limit: 500
        });
        const items = Array.isArray(hazardRes?.data) ? hazardRes.data : [];
        const highRiskUnits = items.filter((u) => {
          const level = String(u?.riskLevel || u?.hazardLevel || '').toLowerCase();
          return level === 'high' || level === 'critical';
        });

        if (highRiskUnits.length > 0) {
          const seenUnitKeys = new Set();
          for (const unit of highRiskUnits) {
            const studyArea = String(unit?.studyAreaId || unit?.study_area_id || 'PMC_Pune').replace(/[^a-zA-Z0-9_-]/g, '_');
            const unitId = String(unit?.spatialUnitId || unit?.spatial_unit_id || unit?.cellKey || unit?.id || 'unit').replace(/[^a-zA-Z0-9_-]/g, '_');
            const dedupeKey = `${studyArea}:${unitId}`;
            if (seenUnitKeys.has(dedupeKey)) continue;
            seenUnitKeys.add(dedupeKey);

            const unitTimestamp = unit?.assessedAt || unit?.assessed_at || new Date().toISOString();
            const bucket = formatAlertHourBucket(unitTimestamp);
            const alertKey = `hazard-high-${studyArea}-${unitId}-${bucket}`.slice(0, 128);

            alerts.push({
              alertKey,
              title: 'High Flood Hazard Alert',
              body: `High flood hazard assessed in ${studyArea} (${unitId}). Check the hazard map for affected zones.`,
              severity: 'high',
              url: '/map',
              timestamp: unitTimestamp
            });
          }
        }
      }
    } catch (err) {
      console.warn('[AlertEvaluation] Hazard assessment check skipped:', err.message);
    }

    return alerts;
  }

  /**
   * Evaluates alerts and delivers notifications to active push subscriptions.
   * No-op when WEB_PUSH_ENABLED=false.
   */
  async evaluateAndNotify() {
    if (!this._webPushService.isConfigured()) {
      return { enabled: false, alertsEvaluated: 0, deliveries: [] };
    }

    const alerts = await this.evaluateEligibleAlerts();
    const deliveries = [];
    for (const alert of alerts) {
      const summary = await this._webPushService.deliverAlertToSubscriptions(alert);
      deliveries.push({ alertKey: alert.alertKey, ...summary });
    }

    return {
      enabled: true,
      alertsEvaluated: alerts.length,
      deliveries
    };
  }

  /**
   * Executes one scheduled cycle guarded by a PostgreSQL session advisory lock
   * so multiple backend instances do not evaluate/send concurrently.
   */
  async runLockedEvaluationCycle() {
    if (!this._webPushService.isConfigured()) {
      return { executed: false, reason: 'web_push_disabled' };
    }

    const pool = this._getPool();
    const client = await pool.connect();
    let lockAcquired = false;

    try {
      const lockRes = await client.query('SELECT pg_try_advisory_lock($1) AS acquired;', [ADVISORY_LOCK_KEY]);
      lockAcquired = Boolean(lockRes.rows[0]?.acquired);
      if (!lockAcquired) {
        return { executed: false, reason: 'advisory_lock_held' };
      }

      const result = await this.evaluateAndNotify();

      const now = Date.now();
      if (
        typeof this._pushRepo?.cleanupExpiredRecords === 'function' &&
        now - this._lastCleanupAt >= CLEANUP_INTERVAL_MS
      ) {
        await this._pushRepo.cleanupExpiredRecords({
          deliveryLogRetentionDays: 30,
          revokedSubscriptionRetentionDays: 90,
          batchSize: 500
        }).catch((cleanupErr) => {
          console.warn('[AlertEvaluation] Retention cleanup failed:', cleanupErr.message);
        });
        this._lastCleanupAt = now;
      }

      return { executed: true, ...result };
    } finally {
      if (lockAcquired) {
        await client.query('SELECT pg_advisory_unlock($1);', [ADVISORY_LOCK_KEY]).catch(() => {});
      }
      client.release();
    }
  }

  startScheduler() {
    if (this._timer || !this._env.WEB_PUSH_ENABLED || !this._webPushService.isConfigured()) {
      return false;
    }

    const intervalMs = this._env.ALERT_EVALUATION_INTERVAL_MS || 300000;
    this._timer = setInterval(() => {
      this.runLockedEvaluationCycle().catch((err) => {
        console.error('[AlertEvaluation] Scheduled cycle failed:', err.message);
      });
    }, intervalMs);
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
    return true;
  }

  stopScheduler() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
}

export const alertEvaluationService = new AlertEvaluationService();
export default alertEvaluationService;
