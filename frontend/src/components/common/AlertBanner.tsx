import React from 'react';
import { AlertTriangle, Info, AlertOctagon, BookOpen } from 'lucide-react';

export type AlertType = 'warning' | 'info' | 'error' | 'disclosure';

interface AlertBannerProps {
  type?: AlertType;
  title?: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  type = 'info',
  title,
  children,
  className = '',
  id
}) => {
  let icon = <Info size={18} aria-hidden="true" />;
  let alertClass = 'alert-info';

  switch (type) {
    case 'warning':
      icon = <AlertTriangle size={18} aria-hidden="true" />;
      alertClass = 'alert-warning';
      break;
    case 'error':
      icon = <AlertOctagon size={18} aria-hidden="true" />;
      alertClass = 'alert-error';
      break;
    case 'disclosure':
      icon = <BookOpen size={18} aria-hidden="true" />;
      alertClass = 'alert-disclosure';
      break;
    case 'info':
    default:
      icon = <Info size={18} aria-hidden="true" />;
      alertClass = 'alert-info';
      break;
  }

  return (
    <div id={id} className={`alert ${alertClass} ${className}`} role="region" aria-label={title || 'Notice'}>
      <div style={{ flexShrink: 0, marginTop: '2px' }}>{icon}</div>
      <div style={{ flex: 1 }}>
        {title && <div style={{ fontWeight: 600, marginBottom: '0.25rem' }}>{title}</div>}
        <div>{children}</div>
      </div>
    </div>
  );
};

export default AlertBanner;
