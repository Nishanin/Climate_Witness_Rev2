import React from 'react';
import {
  CheckCircle,
  AlertTriangle,
  XCircle,
  Info,
  Clock,
  FlaskConical,
  HelpCircle,
  ShieldAlert
} from 'lucide-react';

export type StatusVariant =
  | 'ready'
  | 'healthy'
  | 'unhealthy'
  | 'loading'
  | 'synthetic'
  | 'provisional'
  | 'supported'
  | 'uncertain'
  | 'insufficient_evidence'
  | 'error'
  | 'neutral';

interface StatusBadgeProps {
  variant: StatusVariant;
  label?: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ variant, label, className = '' }) => {
  let icon = <Info size={13} aria-hidden="true" />;
  let defaultLabel = 'Info';
  let badgeClass = 'badge-neutral';

  switch (variant) {
    case 'ready':
    case 'healthy':
      icon = <CheckCircle size={13} aria-hidden="true" />;
      defaultLabel = variant === 'ready' ? 'Ready' : 'Healthy';
      badgeClass = 'badge-success';
      break;

    case 'unhealthy':
    case 'error':
      icon = <XCircle size={13} aria-hidden="true" />;
      defaultLabel = variant === 'unhealthy' ? 'Unhealthy' : 'Error';
      badgeClass = 'badge-error';
      break;

    case 'loading':
      icon = <Clock size={13} className="spin" aria-hidden="true" />;
      defaultLabel = 'Loading...';
      badgeClass = 'badge-info';
      break;

    case 'synthetic':
      icon = <FlaskConical size={13} aria-hidden="true" />;
      defaultLabel = 'Synthetic / Illustrative';
      badgeClass = 'badge-warning';
      break;

    case 'provisional':
      icon = <ShieldAlert size={13} aria-hidden="true" />;
      defaultLabel = 'Provisional Core';
      badgeClass = 'badge-provisional';
      break;

    case 'supported':
      icon = <CheckCircle size={13} aria-hidden="true" />;
      defaultLabel = 'Supported';
      badgeClass = 'badge-success';
      break;

    case 'uncertain':
      icon = <AlertTriangle size={13} aria-hidden="true" />;
      defaultLabel = 'Uncertain';
      badgeClass = 'badge-warning';
      break;

    case 'insufficient_evidence':
      icon = <HelpCircle size={13} aria-hidden="true" />;
      defaultLabel = 'Insufficient Evidence';
      badgeClass = 'badge-neutral';
      break;

    case 'neutral':
    default:
      icon = <Info size={13} aria-hidden="true" />;
      defaultLabel = label || 'Notice';
      badgeClass = 'badge-neutral';
      break;
  }

  const text = label || defaultLabel;

  return (
    <span className={`badge ${badgeClass} ${className}`} role="status">
      {icon}
      <span>{text}</span>
    </span>
  );
};

export default StatusBadge;
