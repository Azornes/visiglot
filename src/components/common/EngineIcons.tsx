import React from 'react';
import {
  Mic,
  Volume2,
  Layers,
  ShieldCheck,
  Languages,
  Camera,
  Puzzle,
  Wrench,
  Crosshair,
} from 'lucide-react';

interface EngineIconProps {
  id?: string;
  name?: string;
  category?: 'ocr' | 'translator' | 'speech' | 'tts' | string;
  size?: number;
  className?: string;
}

export const GoogleIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <path
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
      fill="#4285F4"
    />
    <path
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.27 21.36 7.35 24 12 24z"
      fill="#34A853"
    />
    <path
      d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.16 0 9.94 0 12s.45 3.84 1.25 5.42l4.03-3.15z"
      fill="#FBBC05"
    />
    <path
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.35 0 3.27 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
      fill="#EA4335"
    />
  </svg>
);

export const DeepLIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0F2B46" />
    <path
      d="M7 6h5.2c4.1 0 6.8 2.5 6.8 6s-2.7 6-6.8 6H7V6zm3.3 2.6v6.8h1.8c2.4 0 3.8-1.4 3.8-3.4s-1.4-3.4-3.8-3.4h-1.8z"
      fill="#0070F3"
    />
    <path
      d="M14.5 12l2.8-2.8h-2.1l-1.8 1.8v2l1.8 1.8h2.1L14.5 12z"
      fill="#FFFFFF"
    />
  </svg>
);

export const OpenAIIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#10A37F" />
    <g transform="translate(2.4, 2.4) scale(0.8)">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759c.241.139.39.397.39.675v6.735l-2.022-1.168a.078.078 0 0 1-.035-.054v-5.583a4.484 4.484 0 0 1-.273-.435h-.001v-.001zm-1.63-8.843a4.47 4.47 0 0 1 2.34-1.977v5.688a.787.787 0 0 0 .393.681l4.779 2.758-2.02 1.168a.075.075 0 0 1-.065.006l-4.838-2.793A4.503 4.503 0 0 1 1.97 9.461zm15.938 2.607L13.13 9.31a.792.792 0 0 0-.785 0L7.566 12.068 5.546 10.9a.075.075 0 0 1-.038-.052V5.265a4.504 4.504 0 0 1 7.37-3.453l-.142.08-4.778 2.758a.795.795 0 0 0-.393.681v6.737l2.02-1.168a.073.073 0 0 1 .065-.006l4.838 2.793a4.497 4.497 0 0 1 1.42 1.48v-.001zm2.39-1.567l-.142-.085-4.779-2.755a.79.79 0 0 0-.392-.681V.41l2.022 1.168a.075.075 0 0 1 .035.054v5.583a4.496 4.496 0 0 1 3.256 3.486v.001zm1.732 5.038a4.474 4.474 0 0 1-2.34 1.977v-5.688a.788.788 0 0 0-.392-.681l-4.78-2.758 2.02-1.169a.075.075 0 0 1 .065-.005l4.838 2.793a4.503 4.503 0 0 1 .589 5.532z"
        fill="#FFFFFF"
      />
    </g>
  </svg>
);

export const GrokIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#111111" stroke="#333333" strokeWidth="0.8" />
    <path
      d="M5.5 18.5L13.8 5.5H18.5L10.2 18.5H5.5Z"
      fill="#FFFFFF"
    />
    <path
      d="M14.2 13.5L18.5 18.5H15.2L12.5 15.2L14.2 13.5Z"
      fill="#FFFFFF"
    />
  </svg>
);

export const GeminiIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <defs>
      <linearGradient id="geminiGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#4E82EE" />
        <stop offset="50%" stopColor="#9B72CB" />
        <stop offset="100%" stopColor="#D96570" />
      </linearGradient>
    </defs>
    <path
      d="M12 2C12 7.52 7.52 12 2 12C7.52 12 12 16.48 12 22C12 16.48 16.48 12 22 12C16.48 12 12 7.52 12 2Z"
      fill="url(#geminiGrad)"
    />
  </svg>
);

export const GroqIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#F55036" />
    <g transform="translate(2.4, 2.4) scale(0.8)">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12.036 2c-3.853-.035-7 3-7.036 6.781-.035 3.782 3.055 6.872 6.908 6.907h2.42v-2.566h-2.292c-2.407.028-4.38-1.866-4.408-4.23-.029-2.362 1.901-4.298 4.308-4.326h.1c2.407 0 4.358 1.915 4.365 4.278v6.305c0 2.342-1.944 4.25-4.323 4.279a4.375 4.375 0 01-3.033-1.252l-1.851 1.818A7 7 0 0012.029 22h.092c3.803-.056 6.858-3.083 6.879-6.816v-6.5C18.907 4.963 15.817 2 12.036 2z"
        fill="#FFFFFF"
      />
    </g>
  </svg>
);

export const DeepSeekIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#1D75F0" />
    <path
      d="M17.8 8.6c-1.4-.7-3.4-.9-5.3-.6-3.8.6-6.5 3.3-6.5 6.2 0 1.6.8 2.7 2.2 3.1 3 .9 7.4-.2 9.5-2.5.9-1 1.2-2.3 1.2-3.4-.1-1.3-.5-2.2-1.1-2.8zm-1.9 2.5a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8z"
      fill="#FFFFFF"
    />
    <path
      d="M5.5 15.5c-1.2-.6-1.8-1.5-1.5-2.3.3-.7 1.3-.9 2.5-.5.2.7.5 1.4 1 2-.7.6-1.5 1-2 .8z"
      fill="#FFFFFF"
      opacity="0.9"
    />
  </svg>
);

export const OpenRouterIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#6366F1" />
    <circle cx="7" cy="9" r="2.2" fill="#FFFFFF" />
    <circle cx="17" cy="9" r="2.2" fill="#FFFFFF" />
    <circle cx="12" cy="16" r="2.2" fill="#FFFFFF" />
    <path
      d="M8.8 9.8L10.8 14.5M15.2 9.8L13.2 14.5M9.2 9h5.6"
      stroke="#FFFFFF"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const LmStudioIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#6C35DE" />
    <rect x="5.5" y="6" width="13" height="10" rx="2.5" stroke="#FFFFFF" strokeWidth="1.6" fill="none" />
    <circle cx="9.5" cy="11" r="1.3" fill="#FFFFFF" />
    <circle cx="14.5" cy="11" r="1.3" fill="#FFFFFF" />
    <path d="M12 3.5v2.5M9 19h6" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const ClaudeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#D97757" />
    <path
      d="M12 5.5l1.5 4.3 4.5.3-3.5 2.8 1.2 4.4-3.7-2.6-3.7 2.6 1.2-4.4-3.5-2.8 4.5-.3L12 5.5z"
      fill="#FFFFFF"
    />
  </svg>
);

export const ChromeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="-10 -10 276 276" className={className}>
    <defs>
      <linearGradient id="chromeGradA" x1="145" x2="34" y1="253" y2="61" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#1e8e3e" />
        <stop offset="1" stopColor="#34a853" />
      </linearGradient>
      <linearGradient id="chromeGradB" x1="111" x2="222" y1="254" y2="62" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#fcc934" />
        <stop offset="1" stopColor="#fbbc04" />
      </linearGradient>
      <linearGradient id="chromeGradC" x1="17" x2="239" y1="80" y2="80" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#d93025" />
        <stop offset="1" stopColor="#ea4335" />
      </linearGradient>
    </defs>
    <circle cx="128" cy="128" r="64" fill="#FFFFFF" />
    <path fill="url(#chromeGradA)" d="M96 183.4A63.7 63.7 0 0 1 72.6 160L17.2 64A128 128 0 0 0 128 256l55.4-96A64 64 0 0 1 96 183.4Z" />
    <path fill="url(#chromeGradB)" d="M192 128a63.7 63.7 0 0 1-8.6 32L128 256A128 128 0 0 0 238.9 64h-111a64 64 0 0 1 64 64Z" />
    <circle cx="128" cy="128" r="52" fill="#1a73e8" />
    <path fill="url(#chromeGradC)" d="M96 72.6a63.7 63.7 0 0 1 32-8.6h110.8a128 128 0 0 0-221.7 0l55.5 96A64 64 0 0 1 96 72.6Z" />
  </svg>
);

export const EdgeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 27600 27600" className={className}>
    <defs>
      <linearGradient id="edgeGradA" gradientUnits="userSpaceOnUse" />
      <linearGradient id="edgeGradB" x1="6870" x2="24704" y1="18705" y2="18705">
        <stop offset="0" stopColor="#0c59a4" />
        <stop offset="1" stopColor="#114a8b" />
      </linearGradient>
      <linearGradient id="edgeGradC" x1="16272" x2="5133" y1="10968" y2="23102">
        <stop offset="0" stopColor="#1b9de2" />
        <stop offset=".16" stopColor="#1595df" />
        <stop offset=".67" stopColor="#0680d7" />
        <stop offset="1" stopColor="#0078d4" />
      </linearGradient>
      <radialGradient id="edgeGradD" cx="16720" cy="18747" r="9538">
        <stop offset=".72" stopOpacity="0" />
        <stop offset=".95" stopOpacity=".53" />
        <stop offset="1" stopOpacity="1" />
      </radialGradient>
      <radialGradient id="edgeGradE" cx="7130" cy="19866" r="14324" gradientTransform="matrix(.14843 -.98892 .79688 .1196 -8759 25542)">
        <stop offset=".76" stopOpacity="0" />
        <stop offset=".95" stopOpacity=".5" />
        <stop offset="1" stopOpacity="1" />
      </radialGradient>
      <radialGradient id="edgeGradF" cx="2523" cy="4680" r="20243" gradientTransform="matrix(-.03715 .99931 -2.12836 -.07913 13579 3530)">
        <stop offset="0" stopColor="#35c1f1" />
        <stop offset=".11" stopColor="#34c1ed" />
        <stop offset=".23" stopColor="#2fc2df" />
        <stop offset=".31" stopColor="#2bc3d2" />
        <stop offset=".67" stopColor="#36c752" />
      </radialGradient>
      <radialGradient id="edgeGradG" cx="24247" cy="7758" r="9734" gradientTransform="matrix(.28109 .95968 -.78353 .22949 24510 -16292)">
        <stop offset="0" stopColor="#66eb6e" />
        <stop offset="1" stopColor="#66eb6e" stopOpacity="0" />
      </radialGradient>
    </defs>
    <path
      d="M24105 20053a9345 9345 0 01-1053 472 10202 10202 0 01-3590 646c-4732 0-8855-3255-8855-7432 0-1175 680-2193 1643-2729-4280 180-5380 4640-5380 7253 0 7387 6810 8137 8276 8137 791 0 1984-230 2704-456l130-44a12834 12834 0 006660-5282c220-350-168-757-535-565z"
      fill="url(#edgeGradB)"
    />
    <path
      d="M24105 20053a9345 9345 0 01-1053 472 10202 10202 0 01-3590 646c-4732 0-8855-3255-8855-7432 0-1175 680-2193 1643-2729-4280 180-5380 4640-5380 7253 0 7387 6810 8137 8276 8137 791 0 1984-230 2704-456l130-44a12834 12834 0 006660-5282c220-350-168-757-535-565z"
      fill="url(#edgeGradD)"
      opacity=".35"
    />
    <path
      d="M11571 25141a7913 7913 0 01-2273-2137 8145 8145 0 01-1514-4740 8093 8093 0 013093-6395 8082 8082 0 011373-859c312-148 846-414 1554-404a3236 3236 0 012569 1297 3184 3184 0 01636 1866c0-21 2446-7960-8005-7960-4390 0-8004 4166-8004 7820 0 2319 538 4170 1212 5604a12833 12833 0 007684 6757 12795 12795 0 003908 610c1414 0 2774-233 4045-656a7575 7575 0 01-6278-803z"
      fill="url(#edgeGradC)"
    />
    <path
      d="M11571 25141a7913 7913 0 01-2273-2137 8145 8145 0 01-1514-4740 8093 8093 0 013093-6395 8082 8082 0 011373-859c312-148 846-414 1554-404a3236 3236 0 012569 1297 3184 3184 0 01636 1866c0-21 2446-7960-8005-7960-4390 0-8004 4166-8004 7820 0 2319 538 4170 1212 5604a12833 12833 0 007684 6757 12795 12795 0 003908 610c1414 0 2774-233 4045-656a7575 7575 0 01-6278-803z"
      fill="url(#edgeGradE)"
      opacity=".4"
    />
    <path
      d="M16231 15886c-80 105-330 250-330 566 0 260 170 512 472 723 1438 1003 4149 868 4156 868a5954 5954 0 003027-839 6147 6147 0 001133-850 6180 6180 0 001910-4437c26-2242-796-3732-1133-4392-2120-4141-6694-6525-11668-6525-7011 0-12703 5635-12798 12620 47-3654 3679-6605 7996-6605 350 0 2346 34 4200 1007 1634 858 2490 1894 3086 2921 618 1067 728 2415 728 2952s-271 1333-780 1990z"
      fill="url(#edgeGradF)"
    />
    <path
      d="M16231 15886c-80 105-330 250-330 566 0 260 170 512 472 723 1438 1003 4149 868 4156 868a5954 5954 0 003027-839 6147 6147 0 001133-850 6180 6180 0 001910-4437c26-2242-796-3732-1133-4392-2120-4141-6694-6525-11668-6525-7011 0-12703 5635-12798 12620 47-3654 3679-6605 7996-6605 350 0 2346 34 4200 1007 1634 858 2490 1894 3086 2921 618 1067 728 2415 728 2952s-271 1333-780 1990z"
      fill="url(#edgeGradG)"
    />
  </svg>
);

export const WebView2Icon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0078D4" fillOpacity="0.12" stroke="#0078D4" strokeWidth="1.2" />
    <rect x="3" y="3" width="18" height="4.5" rx="1" fill="#0078D4" fillOpacity="0.3" />
    <circle cx="5.5" cy="5.25" r="0.9" fill="#0078D4" />
    <circle cx="8" cy="5.25" r="0.9" fill="#0078D4" />
    <circle cx="10.5" cy="5.25" r="0.9" fill="#0078D4" />
    <g transform="translate(4, 8.5) scale(0.66)">
      <path
        d="M21.4 15.9C20.6 19.5 16.9 22 12.4 22 6.7 22 2 17.3 2 11.6 2 6.5 5.8 2.2 10.8 2c-.4.8-.6 1.7-.6 2.6 0 3.3 2.7 6 6 6 1.2 0 2.3-.4 3.2-1 .4 1.2.6 2.5.6 3.9 0 .8-.1 1.6-.3 2.4h1.7z"
        fill="#0078D4"
      />
      <path
        d="M12.4 22c4.5 0 8.2-2.5 9-6.1h-4.6c-.6 1.3-1.9 2.2-3.4 2.2-2.2 0-3.9-1.8-3.9-3.9 0-.4.1-.8.2-1.2L7 11.5C6.4 12.8 6 14.3 6 15.8c0 3.4 2.9 6.2 6.4 6.2z"
        fill="#00C7FD"
      />
    </g>
  </svg>
);

export const MicrosoftIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect x="2" y="2" width="9.5" height="9.5" fill="#F25022" rx="1" />
    <rect x="12.5" y="2" width="9.5" height="9.5" fill="#7FBA00" rx="1" />
    <rect x="2" y="12.5" width="9.5" height="9.5" fill="#00A4EF" rx="1" />
    <rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#FFB900" rx="1" />
  </svg>
);

export const WindowsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <path d="M2.5 3.5L10.5 2.4V11.2H2.5V3.5Z" fill="#0078D4" />
    <path d="M11.8 2.2L22 0.8V11.2H11.8V2.2Z" fill="#0078D4" />
    <path d="M2.5 12.8H10.5V21.6L2.5 20.5V12.8Z" fill="#0078D4" />
    <path d="M11.8 12.8H22V23.2L11.8 21.8V12.8Z" fill="#0078D4" />
  </svg>
);

export const WhisperIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#8B5CF6" fillOpacity="0.15" stroke="#8B5CF6" strokeWidth="1.2" />
    <path
      d="M4 12h2v3H4zm3-4h2v11H7zm3-3h2v17h-2zm3 2h2v13h-2zm3 3h2v7h-2zm3 2h2v3h-2z"
      fill="#A855F7"
    />
  </svg>
);

export const BaiduIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <circle cx="5" cy="8" r="2.2" fill="#2932E1" />
    <circle cx="9.5" cy="4.5" r="2.2" fill="#2932E1" />
    <circle cx="15" cy="4.5" r="2.2" fill="#2932E1" />
    <circle cx="19.5" cy="8" r="2.2" fill="#2932E1" />
    <path
      d="M12 9c-3.5 0-6 2.5-6 6.5 0 3.2 2.5 5.5 6 5.5s6-2.3 6-5.5c0-4-2.5-6.5-6-6.5zm-1 9c-1.5 0-2.5-1.2-2.5-2.7 0-1.6 1-2.8 2.5-2.8s2.5 1.2 2.5 2.8c0 1.5-1 2.7-2.5 2.7z"
      fill="#DE0F17"
    />
  </svg>
);

export const DllChipIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect x="4" y="4" width="16" height="16" rx="3" fill="#0284C7" fillOpacity="0.15" stroke="#0284C7" strokeWidth="1.5" />
    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M7 2v2M7 20v2M17 2v2M17 20v2M2 7h2M20 7h2M2 17h2M20 17h2" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M13 8l-3 4.5h2.5L11 16l3.5-5H12l1-3z" fill="#38BDF8" />
  </svg>
);

export const QuickJsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="4" fill="#F7DF1E" />
    <path
      d="M6 16.5c.5.8 1.4 1.3 2.5 1.3 1.5 0 2.5-.9 2.5-2.7V8H9.3v7.1c0 .8-.4 1.2-1.1 1.2-.5 0-.9-.3-1.2-.7l-1 1.1zm8.3.1c.9.5 2 1 3.4 1 2.3 0 3.7-1.2 3.7-3 0-1.7-1.1-2.4-2.7-3.1-.9-.4-1.5-.7-1.5-1.3s.5-1 1.4-1c.8 0 1.5.3 2 .7l.9-1.3c-.7-.5-1.7-.8-2.9-.8-2.2 0-3.5 1.3-3.5 2.9 0 1.7 1.2 2.5 2.8 3.2 1 .4 1.5.7 1.5 1.3 0 .7-.6 1.1-1.6 1.1-1 0-2-.5-2.6-1.1l-.9 1.4z"
      fill="#000000"
    />
  </svg>
);

export const OllamaIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <circle cx="12" cy="12" r="10" fill="#1E293B" stroke="#F97316" strokeWidth="1.5" />
    <circle cx="9" cy="10" r="1.5" fill="#F97316" />
    <circle cx="15" cy="10" r="1.5" fill="#F97316" />
    <path d="M10 15c.6.6 1.3 1 2 1s1.4-.4 2-1" stroke="#F97316" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M8 5l1.5 3M16 5l-1.5 3" stroke="#F97316" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const YandexIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#FC3F1D" />
    <path
      d="M14.5 4.5h-2.3c-2.3 0-3.7 1.5-3.7 3.6 0 1.9 1 3 2.5 4.3l-3.5 7.1h2.5l3.5-7.2h.5v7.2h2.2V4.5h-1.7zm-.3 6.1h-.7c-1.3-.9-1.8-1.7-1.8-2.6 0-1.2.8-1.9 1.9-1.9h.6v4.5z"
      fill="#FFFFFF"
    />
  </svg>
);

export const BingIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <path
      d="M5 3v18l6.5-3.7 5.5 3.2 4-2.4-8-9.6v-2.3L5 3z"
      fill="#008373"
    />
    <path
      d="M13 6.2l-8-3.2v18l6.5-3.7 2.5-3.5V6.2z"
      fill="#00B294"
    />
  </svg>
);

export const PapagoIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#00C73C" />
    <path
      d="M16.5 8c0 3-2 5.5-5 5.5H8V19H5.5V5h6c2.8 0 5 1.3 5 3zm-2.7.2c0-1.5-1.1-2.2-2.7-2.2H8.2v4.4h2.9c1.6 0 2.7-.7 2.7-2.2z"
      fill="#FFFFFF"
    />
  </svg>
);

export const ReversoIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0088CC" />
    <path
      d="M7 8h8a3 3 0 0 1 3 3v1l-2.5-2.5-1.2 1.2 4.5 4.5 4.5-4.5-1.2-1.2L19.5 12V11A5 5 0 0 0 15 6H7v2zm10 8H9a3 3 0 0 1-3-3v-1l2.5 2.5 1.2-1.2L5.2 9.8.7 14.3l1.2 1.2 2.6-2.5v1a5 5 0 0 0 5 5h7.5v-2z"
      fill="#FFFFFF"
    />
  </svg>
);

export const AlibabaIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#FF6A00" />
    <path
      d="M12 5.5c-3.6 0-6.5 2.9-6.5 6.5s2.9 6.5 6.5 6.5 6.5-2.9 6.5-6.5S15.6 5.5 12 5.5zm1.5 9.8c-.5.3-1.1.4-1.8.4-1.8 0-3-1.1-3-2.9 0-1.8 1.2-2.9 3-2.9.7 0 1.3.2 1.8.4v5zm0-2.3c0-.9-.5-1.5-1.4-1.5-.8 0-1.4.6-1.4 1.5s.6 1.5 1.4 1.5c.9 0 1.4-.6 1.4-1.5z"
      fill="#FFFFFF"
    />
  </svg>
);

export const DuckDuckGoIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <circle cx="12" cy="12" r="10" fill="#DE5833" />
    <circle cx="12" cy="11" r="5" fill="#FFFFFF" />
    <circle cx="13" cy="10" r="1.2" fill="#1E293B" />
    <path d="M15 11l4 1-4 1.5V11z" fill="#F8A51D" />
    <path d="M10 16l2-1 2 1-1-2-1 2z" fill="#4B9B48" />
  </svg>
);

export const CambridgeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#A00000" />
    <path
      d="M6 7h12v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V7z"
      fill="#FFFFFF"
    />
    <path d="M12 7v13M6 13h12" stroke="#A00000" strokeWidth="1.5" />
    <circle cx="9" cy="10" r="1" fill="#FFD700" />
    <circle cx="15" cy="10" r="1" fill="#FFD700" />
    <circle cx="9" cy="16.5" r="1" fill="#FFD700" />
    <circle cx="15" cy="16.5" r="1" fill="#FFD700" />
  </svg>
);

export const YoudaoIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#E53935" />
    <path
      d="M7 6.5h3.5v11H7v-11zm6.5 0h3.5v11h-3.5v-11zM7 11h10v2H7v-2z"
      fill="#FFFFFF"
    />
  </svg>
);

export const TesseractIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#1E3A8A" fillOpacity="0.4" stroke="#3B82F6" strokeWidth="1.2" />
    <path
      d="M12 4l7 4v8l-7 4-7-4V8l7-4z"
      stroke="#60A5FA"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M12 12l7-4M12 12v8M12 12L5 8"
      stroke="#93C5FD"
      strokeWidth="1.2"
    />
    <circle cx="12" cy="12" r="2.2" fill="#60A5FA" />
  </svg>
);

export const RapidOcrIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#831843" fillOpacity="0.4" stroke="#EC4899" strokeWidth="1.2" />
    <path
      d="M13.5 3L6 13h5.5l-2 8 8.5-11h-5.5l1-7z"
      fill="#F472B6"
    />
  </svg>
);

export const Capture2TextIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#064E3B" fillOpacity="0.4" stroke="#10B981" strokeWidth="1.2" />
    <path
      d="M6 9V6h3M15 6h3v3M18 15v3h-3M9 18H6v-3"
      stroke="#34D399"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M9 12h6M12 9v6"
      stroke="#6EE7B7"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const OcrSpaceIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#00A651" />
    <path
      d="M7 5h7l4 4v10H7V5zm2 2v12h8v-8h-3V7H9z"
      fill="#FFFFFF"
    />
    <path d="M10 12h4M10 15h3" stroke="#00A651" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

export const LingueeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#024D99" />
    <path
      d="M8 6h3.2v8.5H16V18H8V6z"
      fill="#FFFFFF"
    />
    <circle cx="15.5" cy="10.5" r="2.8" stroke="#FFCC00" strokeWidth="1.4" fill="none" />
    <path d="M17.5 12.5l2.2 2.2" stroke="#FFCC00" strokeWidth="1.4" strokeLinecap="round" />
  </svg>
);

export const PonsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#008037" />
    <text x="12" y="16" textAnchor="middle" fill="#FFED00" fontWeight="900" fontSize="8" fontFamily="sans-serif" letterSpacing="0.5">
      PONS
    </text>
  </svg>
);

export const MyMemoryIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0D47A1" />
    <circle cx="12" cy="12" r="6" stroke="#64B5F6" strokeWidth="1.5" />
    <path d="M12 6v12M6 12h12M7.5 7.5l9 9M16.5 7.5l-9 9" stroke="#90CAF9" strokeWidth="1" />
  </svg>
);

export const ModernMtIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#18181B" stroke="#3F3F46" strokeWidth="1" />
    <path
      d="M5.5 16.5V7.5l4.5 4.5 4.5-4.5v9"
      stroke="#A855F7"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M18.5 8.5v8M16.5 12.5h4" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const LibreTranslateIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#4F46E5" />
    <path
      d="M5 7h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H8l-3 3V7z"
      fill="#FFFFFF"
    />
    <path d="M8.5 10.5l2 3 2-3" stroke="#4F46E5" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const TransmartIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0052D9" />
    <path
      d="M12 4.5l7 7.5-7 7.5-7-7.5 7-7.5z"
      fill="#FFFFFF"
    />
    <circle cx="12" cy="12" r="2.2" fill="#0052D9" />
  </svg>
);

export const CaiyunIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0284C7" />
    <path
      d="M7 16a3.5 3.5 0 0 1-.5-6.9 4.5 4.5 0 0 1 8.8-1.3A3.5 3.5 0 0 1 17 16H7z"
      fill="#FFFFFF"
    />
    <path d="M8.5 13.5h7" stroke="#38BDF8" strokeWidth="1.2" strokeLinecap="round" />
  </svg>
);

export const SystranIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#E11932" />
    <circle cx="12" cy="12" r="6" stroke="#FFFFFF" strokeWidth="1.5" />
    <path d="M6 12h12M12 6c2 2 3 4 3 6s-1 4-3 6" stroke="#FFFFFF" strokeWidth="1.2" />
  </svg>
);

export const SogouIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#FB6022" />
    <circle cx="12" cy="12" r="5" fill="#FFFFFF" />
    <circle cx="10" cy="11" r="1.2" fill="#FB6022" />
    <circle cx="14" cy="11" r="1.2" fill="#FB6022" />
    <path d="M10.5 14c.8.6 2.2.6 3 0" stroke="#FB6022" strokeWidth="1" strokeLinecap="round" />
  </svg>
);

export const VolcengineIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#1664FF" />
    <path d="M5.5 14l3.5-6 3.5 6M11.5 14l3.5-6 3.5 6" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const WhistleIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#059669" />
    <path d="M12 5v14M8 8v8M16 8v8M4 11v2M20 11v2" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const GoogleVisionIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#4285F4" />
    <path d="M12 7c-4.5 0-8 5-8 5s3.5 5 8 5 8-5 8-5-3.5-5-8-5z" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="12" cy="12" r="2.5" fill="#FBBC05" stroke="#FFFFFF" strokeWidth="1.2" />
  </svg>
);

export const PaddlePaddleIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#2962FF" />
    <path d="M6 7h6a4 4 0 0 1 0 8H6V7zm3 2.5v3h3a1.5 1.5 0 0 0 0-3H9z" fill="#FFFFFF" />
    <path d="M14 11h4a3 3 0 0 1 0 6h-4v-6zm2.5 2v2h1.5a1 1 0 0 0 0-2h-1.5z" fill="#00E5FF" />
  </svg>
);

export const DocLayoutIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#10B981" />
    <rect x="5" y="5" width="14" height="3" rx="1" fill="#FFFFFF" />
    <rect x="5" y="10" width="8" height="9" rx="1" fill="#FFFFFF" />
    <rect x="15" y="10" width="4" height="9" rx="1" fill="#A7F3D0" />
  </svg>
);

export const MirageOcrIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0D9488" />
    <circle cx="12" cy="12" r="5" stroke="#FFFFFF" strokeWidth="1.8" />
    <circle cx="12" cy="12" r="2.2" fill="#2DD4BF" />
    <path d="M4 12h2M18 12h2M12 4v2M12 18v2" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const PiperTtsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#4F46E5" />
    <path d="M14 8v8M17 10v4M20 11v2" stroke="#A5B4FC" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M5 10v4h2.5l3.5 3V7L7.5 10H5z" fill="#FFFFFF" />
  </svg>
);

export const PocketTtsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#E11D48" />
    <path d="M5 12h1.5M8 9v6M11 6v12M14 8v8M17 10v4M20 12h-1" stroke="#FFFFFF" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

export const WebSpeechTtsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#0078D4" />
    <path d="M5 10v4h2.5l3.5 3V7L7.5 10H5z" fill="#FFFFFF" />
    <path d="M15 9.5a3.5 3.5 0 0 1 0 5" stroke="#93C5FD" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M17.5 7.5a6.5 6.5 0 0 1 0 9" stroke="#BFDBFE" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const CustomTtsIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <rect width="24" height="24" rx="5" fill="#EA580C" />
    <path d="M5 10v4h2.5l3.5 3V7L7.5 10H5z" fill="#FFFFFF" />
    <path d="M15 10l2.5 2-2.5 2" stroke="#FED7AA" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="17" cy="8" r="1.2" fill="#FED7AA" />
  </svg>
);

/**
 * Universal Engine Icon Resolver: Maps any engine ID, provider name, or tag to its matching official brand SVG.
 */
export const EngineIcon: React.FC<EngineIconProps> = ({
  id = '',
  name = '',
  category = '',
  size = 16,
  className = '',
}) => {
  const norm = `${id} ${name}`.toLowerCase().trim();

  // 1. Google Chrome & Chromium Speech
  if (norm.includes('chrome')) {
    return <ChromeIcon size={size} className={className} />;
  }

  // 1a. Google Cloud Vision API
  if ((norm.includes('google_vision') || norm.includes('gvision')) && !norm.includes('free')) {
    return <GoogleVisionIcon size={size} className={className} />;
  }

  // 1b. Google products (Translate, Cloud, Free Proxy)
  if (norm.includes('google')) {
    return <GoogleIcon size={size} className={className} />;
  }

  // 2. Microsoft Windows OCR
  if (norm.includes('windows') || norm.includes('win_ocr') || norm.includes('winocr')) {
    return <WindowsIcon size={size} className={className} />;
  }

  // 3. DeepL
  if (norm.includes('deepl')) {
    return <DeepLIcon size={size} className={className} />;
  }

  // 4. Grok / xAI
  if (norm.includes('grok') || norm.includes('xai')) {
    return <GrokIcon size={size} className={className} />;
  }

  // 5. OpenAI / ChatGPT
  if (norm.includes('openai') || norm.includes('chatgpt') || (norm.includes('gpt') && !norm.includes('papago'))) {
    return <OpenAIIcon size={size} className={className} />;
  }

  // 6. Groq
  if (norm.includes('groq')) {
    return <GroqIcon size={size} className={className} />;
  }

  // 6a. DeepSeek
  if (norm.includes('deepseek')) {
    return <DeepSeekIcon size={size} className={className} />;
  }

  // 6b. OpenRouter
  if (norm.includes('openrouter')) {
    return <OpenRouterIcon size={size} className={className} />;
  }

  // 6c. LM Studio
  if (norm.includes('lm_studio') || norm.includes('lmstudio')) {
    return <LmStudioIcon size={size} className={className} />;
  }

  // 6d. Claude / Anthropic
  if (norm.includes('claude') || norm.includes('anthropic')) {
    return <ClaudeIcon size={size} className={className} />;
  }

  // 7. Whisper / Audio STT
  if (norm.includes('whisper')) {
    return <WhisperIcon size={size} className={className} />;
  }

  // 8. Baidu (OCR & Translator)
  if (norm.includes('baidu')) {
    return <BaiduIcon size={size} className={className} />;
  }

  // 9. Bing / Copilot / Microsoft Edge / WebView2
  if (norm.includes('bing') || norm.includes('copilot')) {
    return <BingIcon size={size} className={className} />;
  }
  if (norm.includes('webview') || norm.includes('webspeech') || norm.includes('web_speech')) {
    if (category === 'tts' || norm.includes('tts')) {
      return <WebSpeechTtsIcon size={size} className={className} />;
    }
    return <WebView2Icon size={size} className={className} />;
  }
  if (norm.includes('edge')) {
    return <EdgeIcon size={size} className={className} />;
  }

  // 10. Gemini
  if (norm.includes('gemini')) {
    return <GeminiIcon size={size} className={className} />;
  }

  // 11. Yandex
  if (norm.includes('yandex')) {
    return <YandexIcon size={size} className={className} />;
  }

  // 12. Papago / Naver
  if (norm.includes('papago') || norm.includes('naver')) {
    return <PapagoIcon size={size} className={className} />;
  }

  // 13. Reverso
  if (norm.includes('reverso')) {
    return <ReversoIcon size={size} className={className} />;
  }

  // 14. DuckDuckGo
  if (norm.includes('duckduckgo') || norm.includes('ddg')) {
    return <DuckDuckGoIcon size={size} className={className} />;
  }

  // 15. Alibaba
  if (norm.includes('alibaba') || norm.includes('ali_trans')) {
    return <AlibabaIcon size={size} className={className} />;
  }

  // 16. Cambridge
  if (norm.includes('cambridge')) {
    return <CambridgeIcon size={size} className={className} />;
  }

  // 17. Youdao / NetEase
  if (norm.includes('youdao') || norm.includes('netease')) {
    return <YoudaoIcon size={size} className={className} />;
  }

  // 18. Tesseract OCR
  if (norm.includes('tesseract')) {
    return <TesseractIcon size={size} className={className} />;
  }

  // 19. RapidOCR
  if (norm.includes('rapid')) {
    return <RapidOcrIcon size={size} className={className} />;
  }

  // PP-OCRv6 / PaddleOCR
  if (norm.includes('pp_ocr') || norm.includes('ppocr') || norm.includes('paddle')) {
    return <PaddlePaddleIcon size={size} className={className} />;
  }

  // PP-DocLayout-S
  if (norm.includes('doclayout') || norm.includes('layout')) {
    return <DocLayoutIcon size={size} className={className} />;
  }

  // Whistle STT / Cactus
  if (norm.includes('whistle') || norm.includes('cactus')) {
    return <WhistleIcon size={size} className={className} />;
  }

  // OPUS-MT
  if (norm.includes('opus') || norm.includes('marian')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
        <rect width="24" height="24" rx="5" fill="#7C3AED" />
        <path d="M7 8h10M7 12h7M7 16h4" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }

  // Mirage OCR (Cactus VLM)
  if (norm.includes('mirage')) {
    return <MirageOcrIcon size={size} className={className} />;
  }

  // Piper TTS
  if (norm.includes('piper')) {
    return <PiperTtsIcon size={size} className={className} />;
  }

  // Pocket TTS / Kyutai Labs
  if (norm.includes('pocket') || norm.includes('kyutai')) {
    return <PocketTtsIcon size={size} className={className} />;
  }

  // Custom HTTP TTS (Kokoro / Ollama)
  if (norm.includes('custom_http') || norm.includes('kokoro')) {
    return <CustomTtsIcon size={size} className={className} />;
  }

  // 20. Capture2Text
  if (norm.includes('capture2text')) {
    return <Capture2TextIcon size={size} className={className} />;
  }

  // 21. OCR.space
  if (norm.includes('ocr_space') || norm.includes('ocrspace')) {
    return <OcrSpaceIcon size={size} className={className} />;
  }

  // 22. Linguee
  if (norm.includes('linguee')) {
    return <LingueeIcon size={size} className={className} />;
  }

  // 23. PONS
  if (norm.includes('pons')) {
    return <PonsIcon size={size} className={className} />;
  }

  // 24. MyMemory
  if (norm.includes('mymemory')) {
    return <MyMemoryIcon size={size} className={className} />;
  }

  // 25. ModernMT
  if (norm.includes('modernmt') || norm.includes('modern_mt')) {
    return <ModernMtIcon size={size} className={className} />;
  }

  // 26. LibreTranslate
  if (norm.includes('libretranslate') || norm.includes('libre_translate')) {
    return <LibreTranslateIcon size={size} className={className} />;
  }

  // 27. Transmart
  if (norm.includes('transmart') || norm.includes('tencent')) {
    return <TransmartIcon size={size} className={className} />;
  }

  // 28. Caiyun
  if (norm.includes('caiyun') || norm.includes('colorfulclouds')) {
    return <CaiyunIcon size={size} className={className} />;
  }

  // 29. Systran
  if (norm.includes('systran')) {
    return <SystranIcon size={size} className={className} />;
  }

  // 30. Sogou
  if (norm.includes('sogou')) {
    return <SogouIcon size={size} className={className} />;
  }

  // 31. Volcengine / ByteDance
  if (norm.includes('volcengine') || norm.includes('bytedance')) {
    return <VolcengineIcon size={size} className={className} />;
  }

  // 32. Ollama / Local LLM
  if (
    norm.includes('ollama') ||
    norm.includes('custom_llm') ||
    norm.includes('customllm')
  ) {
    return <OllamaIcon size={size} className={className} />;
  }

  // Web Speech API / TTS
  if (norm.includes('webspeech') || norm.includes('web_speech') || norm.includes('speech')) {
    if (category === 'tts' || norm.includes('tts')) {
      return <WebSpeechTtsIcon size={size} className={className} />;
    }
    return <Mic size={size} className={`text-blue-400 ${className}`} />;
  }

  // C-ABI Native DLL Plugins fallback
  if (norm.startsWith('plugin:') || norm.includes('.dll') || norm.includes('abi_stable') || norm.includes('native')) {
    return <DllChipIcon size={size} className={className} />;
  }

  // Dynamic JS QuickJS plugins fallback
  if (norm.startsWith('dynamic:') || norm.includes('quickjs') || norm.includes('scraper')) {
    return <QuickJsIcon size={size} className={className} />;
  }

  // Tools / Utilities
  if (norm.includes('captcha')) {
    return <ShieldCheck size={size} className={`text-amber-400 ${className}`} />;
  }
  if (norm.includes('text_hook') || norm.includes('texthook') || norm.includes('hooker')) {
    return <Crosshair size={size} className={`text-emerald-400 ${className}`} />;
  }

  // Multi Pool
  if (norm === 'multi' || norm.includes('pool') || norm.includes('fallback')) {
    return <Layers size={size} className={`text-purple-400 ${className}`} />;
  }

  // Category based fallback if specified
  if (category === 'tools') {
    return <Wrench size={size} className={`text-amber-400 ${className}`} />;
  }
  if (category === 'ocr') {
    return <Camera size={size} className={`text-sky-400 ${className}`} />;
  }
  if (category === 'speech') {
    return <Mic size={size} className={`text-purple-400 ${className}`} />;
  }
  if (category === 'tts') {
    return <Volume2 size={size} className={`text-teal-400 ${className}`} />;
  }
  if (category === 'translator') {
    return <Languages size={size} className={`text-emerald-400 ${className}`} />;
  }

  // Disabled
  if (norm === 'disabled') {
    return <ShieldCheck size={size} className={`text-zinc-500 ${className}`} />;
  }

  // General default fallback
  return <Puzzle size={size} className={`text-amber-400 ${className}`} />;
};
