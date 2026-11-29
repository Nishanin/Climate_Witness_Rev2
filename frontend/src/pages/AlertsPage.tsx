import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  AlertTriangle,
  ShieldCheck,
  MapPin,
  Calendar,
  CheckCircle2,
  RefreshCw,
  Trash2,
  Pencil,
  X,
  Info
} from 'lucide-react';
import { apiClient, isObservationMockActive } from '../api/client';
import { getReporterSessionId } from '../utils/session';
import {
  getPushNotificationState,
  enablePushNotifications,
  disablePushNotifications,
  type PushUiState
} from '../pwa/pushNotifications';

export interface AlertItem {
  id: string;
  title: string;
  location: string;
  timestamp: string;
  description: string;
  severity: 'low' | 'moderate' | 'high' | 'info';
  source: string;
  type: 'weather' | 'community_report';
  observationId?: string;
  canManage?: boolean;
}

export const AlertsPage: React.FC = () => {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [communityReports, setCommunityReports] = useState<any[]>([]);
  const [totalCommunityCount, setTotalCommunityCount] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Session identity for user-owned observation edits/redactions
  const [userSessionId] = useState<string>(() => getReporterSessionId());

  // Session-dismissed weather advisory IDs
  const [dismissedWeatherAlerts, setDismissedWeatherAlerts] = useState<string[]>(() => {
    try {
      const stored = sessionStorage.getItem('climora_dismissed_alerts');
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  // Deletion confirmation modal & status feedback
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    alert: AlertItem | null;
  }>({ isOpen: false, alert: null });
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  // Edit note modal state
  const [editModal, setEditModal] = useState<{
    isOpen: boolean;
    alert: AlertItem | null;
    description: string;
  }>({ isOpen: false, alert: null, description: '' });
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

  const [actionNotice, setActionNotice] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [pushState, setPushState] = useState<PushUiState>('unavailable');
  const [pushBusy, setPushBusy] = useState<boolean>(false);

  const isMock = isObservationMockActive();

  const fetchAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    const alertList: AlertItem[] = [];

    try {
      // 1. Check live weather telemetry from Open-Meteo
      try {
        const weather = await apiClient.getCurrentWeather(18.5204, 73.8567);
        if (weather?.current) {
          const precip = weather.current.precipitation || 0;
          const wind = weather.current.wind_speed_10m || 0;

          if (precip > 5.0 && !dismissedWeatherAlerts.includes('weather-precip-active')) {
            alertList.push({
              id: 'weather-precip-active',
              title: 'Active Rainfall Advisory',
              location: 'Pune Municipal Area',
              timestamp: weather.current.time || new Date().toISOString(),
              description: `Precipitation detected at ${precip} mm/h with winds at ${wind} km/h. Monitor low-lying intersections and river underpasses.`,
              severity: precip > 15 ? 'high' : 'moderate',
              source: 'Open-Meteo Atmospheric Telemetry',
              type: 'weather'
            });
          } else if (wind > 35 && !dismissedWeatherAlerts.includes('weather-wind-active')) {
            alertList.push({
              id: 'weather-wind-active',
              title: 'High Wind Advisory',
              location: 'Pune Municipal Area',
              timestamp: weather.current.time || new Date().toISOString(),
              description: `Elevated wind speeds recorded at ${wind} km/h. Watch for falling branches or dislodged street infrastructure.`,
              severity: 'moderate',
              source: 'Open-Meteo Atmospheric Telemetry',
              type: 'weather'
            });
          }
        }
      } catch (weatherErr) {
        console.warn('Weather telemetry unavailable for alerts:', weatherErr);
      }

      // 2. Check verified community incident reports from backend/database
      try {
        const obsRes = await apiClient.listObservations({ limit: 20 });
        if (obsRes?.meta?.pagination?.total !== undefined) {
          setTotalCommunityCount(obsRes.meta.pagination.total);
        } else if (obsRes?.data) {
          setTotalCommunityCount(obsRes.data.length);
        }
        if (obsRes?.data && obsRes.data.length > 0) {
          const nonEmergency = obsRes.data.filter(
            (obs: any) => obs.reportedSeverity !== 'high' && obs.reportedSeverity !== 'critical'
          );
          setCommunityReports(nonEmergency);
          obsRes.data.forEach((obs: any) => {
            if (obs.reportedSeverity === 'high' || obs.reportedSeverity === 'critical') {
              alertList.push({
                id: `obs-${obs.id}`,
                title: `Reported ${obs.observationType.replace('_', ' ').toUpperCase()}`,
                location: `Pune (${obs.location.latitude.toFixed(3)}°N, ${obs.location.longitude.toFixed(3)}°E)`,
                timestamp: obs.observedAt,
                description: obs.description || 'Community member reported significant roadway waterlogging or hazard.',
                severity: obs.reportedSeverity === 'critical' ? 'high' : 'moderate',
                source: 'Community Witness Report',
                type: 'community_report',
                observationId: obs.id,
                canManage: Boolean(obs.canManage)
              });
            }
          });
        } else {
          setCommunityReports([]);
        }
      } catch (obsErr) {
        console.warn('Observations unavailable for alerts:', obsErr);
      }

      setAlerts(alertList);
    } catch {
      setError('Alert information is temporarily unavailable. Please check official municipal channels for emergency announcements.');
    } finally {
      setLoading(false);
    }
  }, [dismissedWeatherAlerts]);

  useEffect(() => {
    fetchAlerts();
  }, [fetchAlerts]);

  useEffect(() => {
    let active = true;
    getPushNotificationState().then((state) => {
      if (active) setPushState(state);
    }).catch(() => {
      if (active) setPushState('unsupported');
    });
    return () => { active = false; };
  }, []);

  const handleTogglePush = async () => {
    if (pushBusy || pushState === 'unsupported' || pushState === 'denied') return;
    setPushBusy(true);
    setActionNotice(null);
    try {
      if (pushState === 'enabled') {
        const res = await disablePushNotifications();
        setPushState(res.state);
        setActionNotice({ type: 'success', message: 'Browser push alerts disabled.' });
      } else {
        const res = await enablePushNotifications();
        setPushState(res.state);
        if (res.state === 'enabled') {
          setActionNotice({ type: 'success', message: 'Browser push alerts enabled for this device.' });
        } else if (res.message) {
          setActionNotice({ type: 'error', message: res.message });
        }
      }
    } catch (err: any) {
      setPushState('error');
      setActionNotice({
        type: 'error',
        message: err?.message || 'Unable to update push notification settings.'
      });
    } finally {
      setPushBusy(false);
    }
  };


  const handlePromptEdit = (alert: AlertItem) => {
    setActionNotice(null);
    setEditModal({
      isOpen: true,
      alert,
      description: alert.description
    });
  };

  const handleConfirmEdit = async () => {
    const targetAlert = editModal.alert;
    if (!targetAlert || !targetAlert.observationId) return;

    setIsUpdating(true);
    try {
      await apiClient.updateObservation(
        targetAlert.observationId,
        { description: editModal.description.trim() },
        { sessionId: userSessionId }
      );

      // Update state locally
      setAlerts((prev) =>
        prev.map((a) =>
          a.id === targetAlert.id ? { ...a, description: editModal.description.trim() } : a
        )
      );
      setCommunityReports((prev) =>
        prev.map((c: any) =>
          String(c.id) === String(targetAlert.observationId)
            ? { ...c, description: editModal.description.trim() }
            : c
        )
      );

      setActionNotice({
        type: 'success',
        message: `Observation #${targetAlert.observationId} updated successfully.`
      });
      setEditModal({ isOpen: false, alert: null, description: '' });
    } catch (err: any) {
      const isAuthChanged = err?.status === 401 || err?.status === 403;
      setActionNotice({
        type: isAuthChanged ? 'info' : 'error',
        message: isAuthChanged
          ? 'This report can no longer be edited from your current browser session.'
          : err.message || 'Failed to update observation description.'
      });
      if (isAuthChanged) {
        fetchAlerts();
      }
    } finally {
      setIsUpdating(false);
    }
  };

  // Request deletion confirmation
  const handlePromptDelete = (alert: AlertItem) => {
    setActionNotice(null);
    setConfirmModal({ isOpen: true, alert });
  };

  // Perform confirmed deletion / dismissal
  const handleConfirmDelete = async () => {
    const targetAlert = confirmModal.alert;
    if (!targetAlert) return;

    setIsDeleting(true);

    try {
      if (targetAlert.type === 'community_report' && targetAlert.observationId) {
        // Soft delete through backend API (author HMAC session check enforced server-side)
        await apiClient.deleteObservation(targetAlert.observationId, {
          sessionId: userSessionId
        });

        // Remove immediately from UI state
        setAlerts((prev) => prev.filter((a) => a.id !== targetAlert.id));
        setCommunityReports((prev) => prev.filter((c: any) => String(c.id) !== String(targetAlert.observationId)));
        setTotalCommunityCount((prev) => (prev !== null && prev > 0 ? prev - 1 : prev));
        setActionNotice({
          type: 'success',
          message: `Observation #${targetAlert.observationId} successfully redacted. The record has been soft-deleted and removed from the active hazard feed.`
        });
      } else if (targetAlert.type === 'weather') {
        // Dismiss atmospheric weather advisory for session
        const updated = [...dismissedWeatherAlerts, targetAlert.id];
        setDismissedWeatherAlerts(updated);
        try {
          sessionStorage.setItem('climora_dismissed_alerts', JSON.stringify(updated));
        } catch {
          // ignore session storage quota issues
        }
        setAlerts((prev) => prev.filter((a) => a.id !== targetAlert.id));
        setActionNotice({
          type: 'success',
          message: 'Weather advisory dismissed for this session.'
        });
      }

      setConfirmModal({ isOpen: false, alert: null });
    } catch (err: any) {
      const isAuthChanged = err?.status === 401 || err?.status === 403;
      setActionNotice({
        type: isAuthChanged ? 'info' : 'error',
        message: isAuthChanged
          ? 'This report can no longer be redacted from your current browser session.'
          : err.message || 'Deletion request failed. You may not be authorized to delete this record.'
      });
      setConfirmModal({ isOpen: false, alert: null });
      if (isAuthChanged) {
        fetchAlerts();
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const getSeverityStyle = (severity: AlertItem['severity']) => {
    switch (severity) {
      case 'high':
        return {
          border: '1px solid rgba(239, 68, 68, 0.4)',
          bg: 'rgba(239, 68, 68, 0.08)',
          badgeBg: 'rgba(239, 68, 68, 0.2)',
          badgeColor: '#FCA5A5',
          label: 'High Priority'
        };
      case 'moderate':
        return {
          border: '1px solid rgba(245, 158, 11, 0.4)',
          bg: 'rgba(245, 158, 11, 0.08)',
          badgeBg: 'rgba(245, 158, 11, 0.2)',
          badgeColor: '#FCD34D',
          label: 'Advisory'
        };
      default:
        return {
          border: '1px solid rgba(56, 189, 248, 0.4)',
          bg: 'rgba(56, 189, 248, 0.08)',
          badgeBg: 'rgba(56, 189, 248, 0.2)',
          badgeColor: '#7DD3FC',
          label: 'Information'
        };
    }
  };

  const getCommunityObservationsHeader = () => {
    if (loading && communityReports.length === 0) return '(retrieving reports...)';
    if (error && communityReports.length === 0) return '(unavailable)';
    if (communityReports.length === 0 && (totalCommunityCount === 0 || totalCommunityCount === null)) {
      return '(0 on file)';
    }
    if (totalCommunityCount !== null && totalCommunityCount > communityReports.length) {
      return `(${communityReports.length} displayed / ${totalCommunityCount} active total)`;
    }
    const count = totalCommunityCount !== null ? totalCommunityCount : communityReports.length;
    return `(${count} on file)`;
  };

  return (
    <div style={{ maxWidth: '960px', margin: '0 auto', padding: '1.5rem 1rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', fontWeight: 600, color: '#38BDF8', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
            <Bell size={14} />
            <span>Civic Environmental Awareness</span>
            {isMock && (
              <span
                style={{
                  marginLeft: '0.5rem',
                  fontSize: '0.65rem',
                  padding: '2px 6px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(245, 158, 11, 0.15)',
                  color: '#FCD34D',
                  border: '1px solid rgba(245, 158, 11, 0.3)',
                  fontWeight: 700
                }}
              >
                Demonstration Fixture Mode
              </span>
            )}
          </div>
          <h2 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'var(--color-text-primary, #F8FAFC)', margin: 0 }}>
            Alerts & Community Updates
          </h2>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary, #94A3B8)', marginTop: '0.25rem', margin: 0 }}>
            Verified environmental advisories and community reports for the Pune Municipal Corporation area
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {/* Explicit Web Push Subscription Control (hidden/non-actionable when server push is disabled) */}
          {pushState === 'unavailable' ? (
            <span
              role="status"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.45rem 0.85rem',
                borderRadius: '6px',
                backgroundColor: 'rgba(148, 163, 184, 0.1)',
                border: '1px solid var(--color-border, rgba(255, 255, 255, 0.1))',
                color: 'var(--color-text-secondary, #94A3B8)',
                fontSize: '0.8rem'
              }}
            >
              <Bell size={13} />
              <span>Browser Push Unavailable</span>
            </span>
          ) : (
            <button
              onClick={handleTogglePush}
              disabled={pushBusy || pushState === 'unsupported' || pushState === 'denied'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.45rem 0.85rem',
                borderRadius: '6px',
                backgroundColor: pushState === 'enabled' ? 'rgba(16, 185, 129, 0.16)' : 'var(--color-surface-elevated, #1E293B)',
                border: pushState === 'enabled' ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid var(--color-border, rgba(255, 255, 255, 0.1))',
                color: pushState === 'enabled' ? '#6EE7B7' : 'var(--color-text-primary, #F8FAFC)',
                fontSize: '0.8rem',
                cursor: pushBusy || pushState === 'unsupported' || pushState === 'denied' ? 'not-allowed' : 'pointer',
                opacity: pushState === 'unsupported' || pushState === 'denied' ? 0.65 : 1
              }}
              aria-label="Toggle push notifications"
            >
              <Bell size={13} />
              <span>
                {pushState === 'unsupported'
                  ? 'Push Unsupported'
                  : pushState === 'denied'
                    ? 'Push Blocked'
                    : pushState === 'enabled'
                      ? 'Push Alerts On'
                      : pushState === 'error'
                        ? 'Retry Push Alerts'
                        : 'Enable Push Alerts'}
              </span>
            </button>
          )}

          {/* Refresh Button */}
          <button
            onClick={fetchAlerts}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.45rem 0.85rem',
              borderRadius: '6px',
              backgroundColor: 'var(--color-surface-elevated, #1E293B)',
              border: '1px solid var(--color-border, rgba(255, 255, 255, 0.1))',
              color: 'var(--color-text-primary, #F8FAFC)',
              fontSize: '0.8rem',
              cursor: loading ? 'not-allowed' : 'pointer'
            }}
            aria-label="Refresh alerts"
          >
            <RefreshCw size={13} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Action Notification Banner */}
      {actionNotice && (
        <div
          role="status"
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '8px',
            backgroundColor:
              actionNotice.type === 'success'
                ? 'rgba(16, 185, 129, 0.12)'
                : actionNotice.type === 'info'
                  ? 'rgba(56, 189, 248, 0.1)'
                  : 'rgba(239, 68, 68, 0.12)',
            border:
              actionNotice.type === 'success'
                ? '1px solid rgba(16, 185, 129, 0.4)'
                : actionNotice.type === 'info'
                  ? '1px solid rgba(56, 189, 248, 0.35)'
                  : '1px solid rgba(239, 68, 68, 0.4)',
            color:
              actionNotice.type === 'success'
                ? '#34D399'
                : actionNotice.type === 'info'
                  ? '#7DD3FC'
                  : '#F87171',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.825rem'
          }}
        >
          <span>{actionNotice.message}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: '2px' }}
            aria-label="Dismiss message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {pushState === 'unavailable' && (
        <div
          role="note"
          style={{
            padding: '0.625rem 0.875rem',
            borderRadius: '8px',
            backgroundColor: 'rgba(148, 163, 184, 0.08)',
            border: '1px solid var(--color-border, rgba(255, 255, 255, 0.08))',
            color: 'var(--color-text-secondary, #94A3B8)',
            fontSize: '0.8rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}
        >
          <Info size={14} color="#38BDF8" style={{ flexShrink: 0 }} />
          <span>Browser push notifications are currently unavailable in this environment. In-app weather advisories and community alerts remain active.</span>
        </div>
      )}

      {/* Official Advisory Banner */}
      <div
        style={{
          padding: '0.875rem 1rem',
          borderRadius: '8px',
          backgroundColor: 'rgba(6, 182, 212, 0.08)',
          border: '1px solid rgba(6, 182, 212, 0.25)',
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem'
        }}
      >
        <ShieldCheck size={20} color="#06B6D4" style={{ flexShrink: 0 }} />
        <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary, #94A3B8)', lineHeight: 1.45 }}>
          <strong style={{ color: '#F8FAFC' }}>Municipal Notice:</strong> CLIMORA provides neighborhood situational awareness. For binding evacuation orders or life-safety emergencies, follow official directives from the <strong>Pune Municipal Corporation (PMC: 101 / 112)</strong> and the <strong>National Disaster Management Authority (NDMA)</strong>.
        </div>
      </div>

      {/* Alerts Content */}
      {loading ? (
        <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--color-text-muted, #64748B)', fontSize: '0.9rem' }}>
          Checking environmental telemetry and community reports...
        </div>
      ) : error ? (
        <div
          style={{
            padding: '1.5rem',
            borderRadius: '8px',
            backgroundColor: 'var(--color-surface, #1E293B)',
            border: '1px solid var(--color-border, rgba(255, 255, 255, 0.1))',
            textAlign: 'center',
            color: 'var(--color-text-secondary, #94A3B8)'
          }}
        >
          <AlertTriangle size={28} color="#F59E0B" style={{ margin: '0 auto 0.75rem auto', display: 'block' }} />
          <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary, #F8FAFC)', marginBottom: '0.35rem' }}>
            Alert Information Unavailable
          </h3>
          <p style={{ fontSize: '0.825rem', maxWidth: '500px', margin: '0 auto' }}>
            {error}
          </p>
        </div>
      ) : alerts.length === 0 ? (
        <div
          style={{
            padding: '3rem 1.5rem',
            borderRadius: '10px',
            backgroundColor: 'var(--color-surface, #1E293B)',
            border: '1px solid var(--color-border, rgba(255, 255, 255, 0.1))',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '0.75rem'
          }}
        >
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '50%',
              backgroundColor: 'rgba(16, 185, 129, 0.12)',
              color: '#10B981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <CheckCircle2 size={24} />
          </div>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--color-text-primary, #F8FAFC)', margin: 0 }}>
            No Active Alerts for This Area (0)
          </h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary, #94A3B8)', maxWidth: '480px', margin: 0, lineHeight: 1.5 }}>
            Current meteorological conditions and community reports are within normal parameters across Pune Municipal Corporation. Check back during active weather events.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
          {alerts.map((alert) => {
            const style = getSeverityStyle(alert.severity);
            const canManageObservation = alert.type === 'community_report' && Boolean(alert.canManage);
            const canDeleteOrDismiss = alert.type === 'weather' || canManageObservation;

            return (
              <div
                key={alert.id}
                style={{
                  padding: '1.25rem',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-surface, #1E293B)',
                  border: style.border,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.625rem',
                  position: 'relative'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <AlertTriangle size={18} color={alert.severity === 'high' ? '#EF4444' : '#F59E0B'} />
                    <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--color-text-primary, #F8FAFC)', margin: 0 }}>
                      {alert.title}
                    </h3>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: '4px',
                        backgroundColor: style.badgeBg,
                        color: style.badgeColor,
                        textTransform: 'uppercase'
                      }}
                    >
                      {style.label}
                    </span>

                    {/* Actions */}
                    {canManageObservation && (
                        <button
                          type="button"
                          onClick={() => handlePromptEdit(alert)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            padding: '3px 8px',
                            borderRadius: '4px',
                            border: '1px solid rgba(6, 182, 212, 0.4)',
                            backgroundColor: 'rgba(6, 182, 212, 0.1)',
                            color: '#38BDF8',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                          aria-label={`Edit description for ${alert.title}`}
                        >
                          <Pencil size={11} />
                          <span>Edit</span>
                        </button>
                      )}
                      
                    {canDeleteOrDismiss && (
                      <button
                        type="button"
                        onClick={() => handlePromptDelete(alert)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          padding: '3px 8px',
                          borderRadius: '4px',
                          border: '1px solid rgba(239, 68, 68, 0.4)',
                          backgroundColor: 'rgba(239, 68, 68, 0.1)',
                          color: '#FCA5A5',
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                        aria-label={`Delete or dismiss ${alert.title}`}
                      >
                        <Trash2 size={12} />
                        <span>{alert.type === 'community_report' ? 'Delete Report' : 'Dismiss'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <p style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary, #94A3B8)', margin: 0, lineHeight: 1.5 }}>
                  {alert.description}
                </p>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1.25rem',
                    flexWrap: 'wrap',
                    fontSize: '0.75rem',
                    color: 'var(--color-text-muted, #64748B)',
                    paddingTop: '0.5rem',
                    borderTop: '1px solid var(--color-border, rgba(255, 255, 255, 0.08))'
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <MapPin size={12} color="#06B6D4" />
                    <span>{alert.location}</span>
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <Calendar size={12} />
                    <span>{new Date(alert.timestamp).toLocaleString()}</span>
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span>Source: {alert.source}</span>
                  </span>
                  {alert.observationId && (
                    <span style={{ color: 'var(--color-text-muted, #64748B)' }}>
                      ID: <code>{alert.observationId}</code>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      
      {/* Community Incident Reports Section (Discoverable Non-Emergency Ground Observations) */}
      <div style={{ marginTop: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--color-border, rgba(255, 255, 255, 0.1))', paddingBottom: '0.5rem' }}>
          <div>
            <h3 style={{ fontSize: '1.15rem', fontWeight: 600, color: 'var(--color-text-primary, #F8FAFC)', margin: 0 }}>
              Recent Community Observations
            </h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary, #94A3B8)', margin: '2px 0 0 0' }}>
              Verified localized ground observations submitted by citizens across Pune
            </p>
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted, #64748B)' }}>
            {getCommunityObservationsHeader()}
          </span>
        </div>

        {communityReports.length === 0 ? (
          <div style={{ padding: '1.5rem', borderRadius: '8px', backgroundColor: 'var(--color-surface, #1E293B)', border: '1px solid var(--color-border, rgba(255, 255, 255, 0.08))', textAlign: 'center', color: 'var(--color-text-muted, #64748B)', fontSize: '0.85rem' }}>
            No recent community observations on file.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
            {communityReports.map((obs: any) => {
              const isHigh = obs.reportedSeverity === 'high' || obs.reportedSeverity === 'critical';
              const alertEquivalent: AlertItem = {
                id: `obs-${obs.id}`,
                title: `Reported ${obs.observationType.replace('_', ' ').toUpperCase()}`,
                location: `Pune (${obs.location.latitude.toFixed(3)}°N, ${obs.location.longitude.toFixed(3)}°E)`,
                timestamp: obs.observedAt,
                description: obs.description || 'Community observation report.',
                severity: isHigh ? (obs.reportedSeverity === 'critical' ? 'high' : 'moderate') : 'info',
                source: 'Community Witness Report',
                type: 'community_report',
                observationId: obs.id
              };

              return (
                <div
                  key={obs.id}
                  style={{
                    padding: '1rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-surface, #1E293B)',
                    border: '1px solid var(--color-border, rgba(255, 255, 255, 0.08))',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ fontWeight: 600, color: 'var(--color-text-primary, #F8FAFC)', fontSize: '0.85rem', textTransform: 'uppercase' }}>
                        {obs.observationType.replace('_', ' ')}
                      </span>
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          backgroundColor: isHigh ? 'rgba(239, 68, 68, 0.2)' : 'rgba(56, 189, 248, 0.15)',
                          color: isHigh ? '#FCA5A5' : '#7DD3FC',
                          textTransform: 'uppercase'
                        }}
                      >
                        Severity: {obs.reportedSeverity || 'normal'}
                      </span>
                    </div>

                    {obs.canManage && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                          type="button"
                          onClick={() => handlePromptEdit(alertEquivalent)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            padding: '2px 7px',
                            borderRadius: '4px',
                            border: '1px solid rgba(6, 182, 212, 0.4)',
                            backgroundColor: 'rgba(6, 182, 212, 0.1)',
                            color: '#38BDF8',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                          aria-label={`Edit description for observation #${obs.id}`}
                        >
                          <Pencil size={11} />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handlePromptDelete(alertEquivalent)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            padding: '2px 7px',
                            borderRadius: '4px',
                            border: '1px solid rgba(239, 68, 68, 0.4)',
                            backgroundColor: 'rgba(239, 68, 68, 0.1)',
                            color: '#FCA5A5',
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                          aria-label={`Delete observation #${obs.id}`}
                        >
                          <Trash2 size={11} />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <p style={{ fontSize: '0.825rem', color: 'var(--color-text-secondary, #94A3B8)', margin: 0, lineHeight: 1.4 }}>
                    {obs.description || 'Community observation report.'}
                  </p>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.72rem', color: 'var(--color-text-muted, #64748B)', paddingTop: '0.25rem' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                      <MapPin size={11} color="#06B6D4" />
                      <span>{obs.location.latitude.toFixed(3)}°N, {obs.location.longitude.toFixed(3)}°E</span>
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                      <Calendar size={12} />
                      <span>{new Date(obs.observedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                    </span>
                    <span>ID: <code>{obs.id}</code></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Description Modal */}
      {editModal.isOpen && editModal.alert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-edit-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(11, 19, 43, 0.85)',
            backdropFilter: 'blur(4px)',
            zIndex: 3000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
        >
          <div
            style={{
              backgroundColor: '#1E293B',
              borderRadius: '12px',
              border: '1px solid rgba(6, 182, 212, 0.3)',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
              maxWidth: '520px',
              width: '100%',
              padding: '1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#06B6D4' }}>
              <Pencil size={20} />
              <h3 id="confirm-edit-title" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#F8FAFC' }}>
                Update Ground Observation Note
              </h3>
            </div>

            <p style={{ fontSize: '0.825rem', color: '#94A3B8', margin: 0 }}>
              Updating observation <strong>#{editModal.alert.observationId}</strong> ({editModal.alert.title}). The database trigger strictly permits updating description and properties while preserving spatio-temporal audit history.
            </p>

            <textarea
              value={editModal.description}
              onChange={(e) => setEditModal((prev) => ({ ...prev, description: e.target.value }))}
              rows={4}
              maxLength={2000}
              style={{
                width: '100%',
                padding: '0.625rem',
                borderRadius: '6px',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                backgroundColor: '#0F172A',
                color: '#F8FAFC',
                fontSize: '0.8125rem',
                fontFamily: 'inherit',
                resize: 'vertical'
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setEditModal({ isOpen: false, alert: null, description: '' })}
                disabled={isUpdating}
                style={{
                  padding: '0.45rem 1rem',
                  borderRadius: '6px',
                  backgroundColor: 'transparent',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#CBD5E1',
                  fontSize: '0.8rem',
                  cursor: isUpdating ? 'not-allowed' : 'pointer'
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmEdit}
                disabled={isUpdating}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.45rem 1.25rem',
                  borderRadius: '6px',
                  background: 'linear-gradient(135deg, #06B6D4 0%, #0891B2 100%)',
                  border: '1px solid #22D3EE',
                  color: '#FFFFFF',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: isUpdating ? 'not-allowed' : 'pointer'
                }}
              >
                {isUpdating ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmModal.isOpen && confirmModal.alert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-title"
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(11, 19, 43, 0.85)',
            backdropFilter: 'blur(4px)',
            zIndex: 3000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
        >
          <div
            style={{
              backgroundColor: '#1E293B',
              borderRadius: '12px',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)',
              maxWidth: '480px',
              width: '100%',
              padding: '1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#EF4444' }}>
              <AlertTriangle size={22} />
              <h3 id="confirm-delete-title" style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#F8FAFC' }}>
                Confirm {confirmModal.alert.type === 'community_report' ? 'Report Soft-Deletion' : 'Advisory Dismissal'}
              </h3>
            </div>

            <p style={{ fontSize: '0.85rem', color: '#CBD5E1', margin: 0, lineHeight: 1.5 }}>
              {confirmModal.alert.type === 'community_report' ? (
                <>
                  Are you sure you want to delete observation{' '}
                  <strong style={{ color: '#F8FAFC' }}>#{confirmModal.alert.observationId}</strong> (
                  {confirmModal.alert.title})? This will soft-delete (redact) the report in the database, preserving audit integrity while removing it from the public risk map and alerts list.
                </>
              ) : (
                <>
                  Are you sure you want to dismiss the advisory{' '}
                  <strong style={{ color: '#F8FAFC' }}>{confirmModal.alert.title}</strong>? It will remain hidden for this browsing session.
                </>
              )}
            </p>

            <div
              style={{
                padding: '0.625rem 0.75rem',
                backgroundColor: 'rgba(15, 23, 42, 0.6)',
                borderRadius: '6px',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                fontSize: '0.75rem',
                color: '#94A3B8',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem'
              }}
            >
              <Info size={14} color="#06B6D4" style={{ flexShrink: 0 }} />
              <span>
                {confirmModal.alert.type === 'community_report'
                  ? 'Audit preservation policy: Physical record is retained with a redaction timestamp.'
                  : 'Dismissal applies to the current active session.'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setConfirmModal({ isOpen: false, alert: null })}
                disabled={isDeleting}
                style={{
                  padding: '0.45rem 1rem',
                  borderRadius: '6px',
                  backgroundColor: 'transparent',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#CBD5E1',
                  fontSize: '0.8rem',
                  cursor: isDeleting ? 'not-allowed' : 'pointer'
                }}
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.45rem 1rem',
                  borderRadius: '6px',
                  backgroundColor: '#DC2626',
                  border: '1px solid #EF4444',
                  color: '#FFFFFF',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: isDeleting ? 'not-allowed' : 'pointer'
                }}
              >
                {isDeleting ? (
                  <>
                    <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />
                    <span>Processing...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={13} />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Historical Reference Note */}
      <div
        style={{
          padding: '1.25rem',
          borderRadius: '8px',
          backgroundColor: 'var(--color-surface, #1E293B)',
          border: '1px solid var(--color-border, rgba(255, 255, 255, 0.1))',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Calendar size={16} color="#38BDF8" />
          <h4 style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--color-text-primary, #F8FAFC)', margin: 0 }}>
            Historical Extreme Weather Benchmark: July 2024 Monsoon
          </h4>
        </div>
        <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary, #94A3B8)', margin: 0, lineHeight: 1.5 }}>
          CLIMORA archives NASA GPM IMERG satellite precipitation records from the historic 22–26 July 2024 cloudburst over Pune. You can inspect this event on the <strong>Risk Map</strong> to understand spatial rainfall patterns across the 15 municipal wards.
        </p>
      </div>
    </div>
  );
};

export default AlertsPage;
