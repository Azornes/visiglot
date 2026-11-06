import React from 'react';

interface AppLogoProps extends React.SVGProps<SVGSVGElement> {
  size?: number | string;
  className?: string;
}

export const AppLogo: React.FC<AppLogoProps> = ({
  size = 28,
  className = '',
  style,
  ...props
}) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      style={{ display: 'inline-block', flexShrink: 0, ...style }}
      aria-label="Visiglot Logo"
      {...props}
    >
      <g transform="translate(-9.524 -11.905) scale(1.190476)">
        <path
          fill="#D9773A"
          d="M8 51c2-13 7-20 15-24l-2-6c-1-4 1-7 6-9s10-2 12 2l3 8h16l3-8c2-4 7-4 12-2s7 5 6 9l-2 6c8 4 13 11 15 24L80 57H20"
        />
        <path
          fill="#7D4026"
          d="M8 51l12 6 60 0 12-6c2 16-2 31-22 33-13 2-27 2-40-1l-14 8c-3 2-4 0-3-4l3-11c-8-6-9-15-8-25"
        />
        <rect width="63" height="40" x="18.5" y="34" fill="#E8E5DF" rx="20" />
        <path
          fill="#252524"
          d="M37 42.5a7.3 11.4 6 100 23 7.3 11.4 6 100-23m2 4a2.5 3.4 14 11-.1 0M63 42.5a7.3 11.4 6 100 23 7.3 11.4 6 100-23m1.6 4a2.5 3.4 14 11-.1 0"
        />
      </g>
    </svg>
  );
};

export default AppLogo;
