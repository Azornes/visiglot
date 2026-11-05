import React, { useId } from 'react';
import { Globe } from 'lucide-react';

export interface FlagIconProps {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  variant?: 'circle' | 'squircle' | 'rectangle';
}

/**
 * United States vector flag badge
 */
export const UsFlagIcon: React.FC<FlagIconProps> = ({ size = 18, variant = 'circle', className = '', style }) => {
  const clipId = useId();

  if (variant === 'circle') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: '50%',
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.4)',
          ...style,
        }}
        aria-label="USA Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="10" cy="10" r="10" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="20" fill="#B22234" />
          <path d="M0 3.08h20M0 6.15h20M0 9.23h20M0 12.31h20M0 15.38h20M0 18.46h20" stroke="#FFFFFF" strokeWidth="1.54" />
          <rect width="9.6" height="10.8" fill="#3C3B6E" />
          <circle cx="2.4" cy="2.5" r="0.8" fill="#FFFFFF" />
          <circle cx="5.2" cy="2.5" r="0.8" fill="#FFFFFF" />
          <circle cx="8.0" cy="2.5" r="0.8" fill="#FFFFFF" />
          <circle cx="3.8" cy="5.4" r="0.8" fill="#FFFFFF" />
          <circle cx="6.6" cy="5.4" r="0.8" fill="#FFFFFF" />
          <circle cx="2.4" cy="8.3" r="0.8" fill="#FFFFFF" />
          <circle cx="5.2" cy="8.3" r="0.8" fill="#FFFFFF" />
          <circle cx="8.0" cy="8.3" r="0.8" fill="#FFFFFF" />
        </g>
        <circle cx="10" cy="10" r="9.5" fill="none" stroke="rgba(255, 255, 255, 0.22)" strokeWidth="1" />
      </svg>
    );
  }

  if (variant === 'squircle') {
    const height = Math.round((size * 14) / 18);
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 20 15"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: 4,
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
          ...style,
        }}
        aria-label="USA Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <rect width="20" height="15" rx="3.5" ry="3.5" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="15" fill="#B22234" />
          <path d="M0 2.3h20M0 4.6h20M0 6.9h20M0 9.2h20M0 11.5h20M0 13.8h20" stroke="#FFFFFF" strokeWidth="1.15" />
          <rect width="9" height="8.1" fill="#3C3B6E" />
          <circle cx="2.2" cy="2.0" r="0.7" fill="#FFFFFF" />
          <circle cx="4.8" cy="2.0" r="0.7" fill="#FFFFFF" />
          <circle cx="7.4" cy="2.0" r="0.7" fill="#FFFFFF" />
          <circle cx="3.5" cy="4.1" r="0.7" fill="#FFFFFF" />
          <circle cx="6.1" cy="4.1" r="0.7" fill="#FFFFFF" />
          <circle cx="2.2" cy="6.2" r="0.7" fill="#FFFFFF" />
          <circle cx="4.8" cy="6.2" r="0.7" fill="#FFFFFF" />
          <circle cx="7.4" cy="6.2" r="0.7" fill="#FFFFFF" />
        </g>
        <rect x="0.5" y="0.5" width="19" height="14" rx="3" ry="3" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="1" />
      </svg>
    );
  }

  const height = Math.round((size * 12) / 16);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 16 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ borderRadius: 2, overflow: 'hidden', flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
      aria-label="USA Flag"
    >
      <rect width="16" height="12" fill="#B22234" />
      <path d="M0 1.846h16M0 3.692h16M0 5.538h16M0 7.385h16M0 9.231h16M0 11.077h16" stroke="#FFFFFF" strokeWidth="0.923" />
      <rect width="7.2" height="6.46" fill="#3C3B6E" />
      <circle cx="1.6" cy="1.6" r="0.5" fill="#FFFFFF" />
      <circle cx="3.6" cy="1.6" r="0.5" fill="#FFFFFF" />
      <circle cx="5.6" cy="1.6" r="0.5" fill="#FFFFFF" />
      <circle cx="2.6" cy="3.2" r="0.5" fill="#FFFFFF" />
      <circle cx="4.6" cy="3.2" r="0.5" fill="#FFFFFF" />
      <circle cx="1.6" cy="4.8" r="0.5" fill="#FFFFFF" />
      <circle cx="3.6" cy="4.8" r="0.5" fill="#FFFFFF" />
      <circle cx="5.6" cy="4.8" r="0.5" fill="#FFFFFF" />
    </svg>
  );
};

/**
 * Poland vector flag badge
 */
export const PlFlagIcon: React.FC<FlagIconProps> = ({ size = 18, variant = 'circle', className = '', style }) => {
  const clipId = useId();

  if (variant === 'circle') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: '50%',
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.4)',
          ...style,
        }}
        aria-label="Poland Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="10" cy="10" r="10" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="10" fill="#FFFFFF" />
          <rect y="10" width="20" height="10" fill="#DC143C" />
        </g>
        <circle cx="10" cy="10" r="9.5" fill="none" stroke="rgba(255, 255, 255, 0.25)" strokeWidth="1" />
      </svg>
    );
  }

  if (variant === 'squircle') {
    const height = Math.round((size * 14) / 18);
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 20 15"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: 4,
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
          ...style,
        }}
        aria-label="Poland Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <rect width="20" height="15" rx="3.5" ry="3.5" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="7.5" fill="#FFFFFF" />
          <rect y="7.5" width="20" height="7.5" fill="#DC143C" />
        </g>
        <rect x="0.5" y="0.5" width="19" height="14" rx="3" ry="3" fill="none" stroke="rgba(255, 255, 255, 0.25)" strokeWidth="1" />
      </svg>
    );
  }

  const height = Math.round((size * 12) / 16);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 16 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{
        borderRadius: 2,
        overflow: 'hidden',
        border: '1px solid rgba(255, 255, 255, 0.2)',
        flexShrink: 0,
        display: 'inline-block',
        verticalAlign: 'middle',
        boxSizing: 'border-box',
        ...style,
      }}
      aria-label="Poland Flag"
    >
      <rect width="16" height="6" fill="#FFFFFF" />
      <rect y="6" width="16" height="6" fill="#DC143C" />
    </svg>
  );
};

/**
 * Germany vector flag badge
 */
export const DeFlagIcon: React.FC<FlagIconProps> = ({ size = 18, variant = 'circle', className = '', style }) => {
  const clipId = useId();

  if (variant === 'circle') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: '50%',
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.4)',
          ...style,
        }}
        aria-label="Germany Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="10" cy="10" r="10" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="6.67" fill="#18181B" />
          <rect y="6.67" width="20" height="6.67" fill="#DD0000" />
          <rect y="13.34" width="20" height="6.67" fill="#FFCE00" />
        </g>
        <circle cx="10" cy="10" r="9.5" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="1" />
      </svg>
    );
  }

  if (variant === 'squircle') {
    const height = Math.round((size * 14) / 18);
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 20 15"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: 4,
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
          ...style,
        }}
        aria-label="Germany Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <rect width="20" height="15" rx="3.5" ry="3.5" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="5" fill="#18181B" />
          <rect y="5" width="20" height="5" fill="#DD0000" />
          <rect y="10" width="20" height="5" fill="#FFCE00" />
        </g>
        <rect x="0.5" y="0.5" width="19" height="14" rx="3" ry="3" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="1" />
      </svg>
    );
  }

  const height = Math.round((size * 12) / 16);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 16 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ borderRadius: 2, overflow: 'hidden', flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
      aria-label="Germany Flag"
    >
      <rect width="16" height="4" fill="#18181B" />
      <rect y="4" width="16" height="4" fill="#DD0000" />
      <rect y="8" width="16" height="4" fill="#FFCE00" />
    </svg>
  );
};

/**
 * Arabic (Saudi Arabia) vector flag badge
 */
export const ArFlagIcon: React.FC<FlagIconProps> = ({ size = 18, variant = 'circle', className = '', style }) => {
  const clipId = useId();

  if (variant === 'circle') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: '50%',
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.4)',
          ...style,
        }}
        aria-label="Arabic Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="10" cy="10" r="10" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="20" fill="#006C35" />
          <path d="M5 8.5h10M10 5.5v5M5 13.5h10" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" />
        </g>
        <circle cx="10" cy="10" r="9.5" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="1" />
      </svg>
    );
  }

  if (variant === 'squircle') {
    const height = Math.round((size * 14) / 18);
    return (
      <svg
        width={size}
        height={height}
        viewBox="0 0 20 15"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        style={{
          borderRadius: 4,
          overflow: 'hidden',
          flexShrink: 0,
          display: 'inline-block',
          verticalAlign: 'middle',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
          ...style,
        }}
        aria-label="Arabic Flag"
      >
        <defs>
          <clipPath id={clipId}>
            <rect width="20" height="15" rx="3.5" ry="3.5" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect width="20" height="15" fill="#006C35" />
          <path d="M5 6.5h10M10 4v4M5 10.5h10" stroke="#FFFFFF" strokeWidth="1" strokeLinecap="round" />
        </g>
        <rect x="0.5" y="0.5" width="19" height="14" rx="3" ry="3" fill="none" stroke="rgba(255, 255, 255, 0.2)" strokeWidth="1" />
      </svg>
    );
  }

  const height = Math.round((size * 12) / 16);
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 16 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ borderRadius: 2, overflow: 'hidden', flexShrink: 0, display: 'inline-block', verticalAlign: 'middle', ...style }}
      aria-label="Arabic Flag"
    >
      <rect width="16" height="12" fill="#006C35" />
      <path d="M4 5.5h8M8 3.5v3M4 8.5h8" stroke="#FFFFFF" strokeWidth="0.8" strokeLinecap="round" />
    </svg>
  );
};

/**
 * Component that returns matching SVG flag or fallback icon for a given locale code
 */
export const LocaleFlagIcon: React.FC<
  FlagIconProps & { code?: string }
> = ({ code = '', size = 18, variant = 'circle', className, style }) => {
  switch (code.toLowerCase()) {
    case 'en':
      return <UsFlagIcon size={size} variant={variant} className={className} style={style} />;
    case 'pl':
      return <PlFlagIcon size={size} variant={variant} className={className} style={style} />;
    case 'de':
      return <DeFlagIcon size={size} variant={variant} className={className} style={style} />;
    case 'ar':
      return <ArFlagIcon size={size} variant={variant} className={className} style={style} />;
    default:
      return <Globe size={size} className={className} style={style} />;
  }
};

export const getLocaleFlagIcon = (
  code: string,
  size = 18,
  variant: 'circle' | 'squircle' | 'rectangle' = 'circle'
): React.ReactElement => {
  return <LocaleFlagIcon code={code} size={size} variant={variant} />;
};
