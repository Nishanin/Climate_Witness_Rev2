import React from 'react';

interface CardProps {
  id?: string;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const Card: React.FC<CardProps> = ({
  id,
  title,
  subtitle,
  headerAction,
  children,
  className = ''
}) => {
  return (
    <section id={id} className={`card ${className}`}>
      {(title || headerAction) && (
        <div className="card-header">
          <div className="card-title-group">
            {title && <h2 className="card-title">{title}</h2>}
            {subtitle && <p className="card-subtitle">{subtitle}</p>}
          </div>
          {headerAction && <div>{headerAction}</div>}
        </div>
      )}
      {children}
    </section>
  );
};

export default Card;
