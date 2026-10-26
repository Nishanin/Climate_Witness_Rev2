import React from 'react';
import { Database, AlertCircle, RefreshCw } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  action,
  icon = <Database className="state-icon" aria-hidden="true" />
}) => {
  return (
    <div className="state-container" role="status">
      {icon}
      <h3 className="state-title">{title}</h3>
      <p className="state-description">{description}</p>
      {action && <div style={{ marginTop: '0.5rem' }}>{action}</div>}
    </div>
  );
};

interface ErrorStateProps {
  title?: string;
  message: string;
  requestId?: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Failed to load data',
  message,
  requestId,
  onRetry
}) => {
  return (
    <div className="state-container" role="alert">
      <AlertCircle className="state-icon" style={{ color: 'var(--color-error)' }} aria-hidden="true" />
      <h3 className="state-title" style={{ color: 'var(--color-error)' }}>{title}</h3>
      <p className="state-description">{message}</p>
      {requestId && (
        <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
          Request ID: <code>{requestId}</code>
        </p>
      )}
      {onRetry && (
        <button type="button" className="btn btn-primary" onClick={onRetry} style={{ marginTop: '0.5rem' }}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>Retry Request</span>
        </button>
      )}
    </div>
  );
};

export const LoadingSpinner: React.FC<{ label?: string }> = ({ label = 'Loading data...' }) => {
  return (
    <div className="state-container" role="status" aria-live="polite">
      <RefreshCw className="state-icon spin" style={{ color: 'var(--color-primary-blue)' }} aria-hidden="true" />
      <p className="state-description" style={{ fontWeight: 500 }}>{label}</p>
    </div>
  );
};
