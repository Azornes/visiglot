import React from 'react';
import {
  Mic,
  Layers,
  ShieldCheck,
  Languages,
  Camera,
  Puzzle,
} from 'lucide-react';

interface EngineIconProps {
  id?: string;
  name?: string;
  category?: 'ocr' | 'translator' | 'speech' | string;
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
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="currentColor">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759c.241.139.39.397.39.675v6.735l-2.022-1.168a.078.078 0 0 1-.035-.054v-5.583a4.484 4.484 0 0 1-.273-.435h-.001v-.001zm-1.63-8.843a4.47 4.47 0 0 1 2.34-1.977v5.688a.787.787 0 0 0 .393.681l4.779 2.758-2.02 1.168a.075.075 0 0 1-.065.006l-4.838-2.793A4.503 4.503 0 0 1 1.97 9.461zm15.938 2.607L13.13 9.31a.792.792 0 0 0-.785 0L7.566 12.068 5.546 10.9a.075.075 0 0 1-.038-.052V5.265a4.504 4.504 0 0 1 7.37-3.453l-.142.08-4.778 2.758a.795.795 0 0 0-.393.681v6.737l2.02-1.168a.073.073 0 0 1 .065-.006l4.838 2.793a4.497 4.497 0 0 1 1.42 1.48v-.001zm2.39-1.567l-.142-.085-4.779-2.755a.79.79 0 0 0-.392-.681V.41l2.022 1.168a.075.075 0 0 1 .035.054v5.583a4.496 4.496 0 0 1 3.256 3.486v.001zm1.732 5.038a4.474 4.474 0 0 1-2.34 1.977v-5.688a.788.788 0 0 0-.392-.681l-4.78-2.758 2.02-1.169a.075.075 0 0 1 .065-.005l4.838 2.793a4.503 4.503 0 0 1 .589 5.532z"
      fill="#10A37F"
    />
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
    <path
      d="M13.5 3L6 14h5.5l-1 7 7.5-11h-5.5l1-7z"
      fill="#FFFFFF"
      stroke="#FFFFFF"
      strokeWidth="1"
      strokeLinejoin="round"
    />
  </svg>
);

export const ChromeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <circle cx="12" cy="12" r="10" fill="#EA4335" />
    <path
      d="M12 2C8.6 2 5.6 3.7 3.8 6.4L7.5 12.8C8 10 10.4 8 13.3 8H21.5C19.3 4.4 15.9 2 12 2Z"
      fill="#EA4335"
    />
    <path
      d="M21.5 8H13.3C14.7 9 15.7 10.5 15.9 12.3L12 19.1V22C16.8 22 20.8 18.7 21.8 14.3C22 13.6 22 12.8 22 12C22 10.6 21.8 9.3 21.5 8Z"
      fill="#FBBC05"
    />
    <path
      d="M12 22C7.3 22 3.4 18.5 2.4 14C2.1 13.4 2 12.7 2 12C2 9.9 2.7 7.9 3.8 6.4L8.5 14.6C9.6 16.5 11.6 17.7 13.8 17.7L12 22Z"
      fill="#34A853"
    />
    <circle cx="12" cy="12" r="4.2" fill="#FFFFFF" />
    <circle cx="12" cy="12" r="3.2" fill="#4285F4" />
  </svg>
);

export const EdgeIcon: React.FC<{ size?: number; className?: string }> = ({ size = 16, className = '' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
    <defs>
      <linearGradient id="edgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#0078D7" />
        <stop offset="100%" stopColor="#00C7FD" />
      </linearGradient>
    </defs>
    <path
      d="M21.4 15.9C20.6 19.5 16.9 22 12.4 22 6.7 22 2 17.3 2 11.6 2 6.5 5.8 2.2 10.8 2c-.4.8-.6 1.7-.6 2.6 0 3.3 2.7 6 6 6 1.2 0 2.3-.4 3.2-1 .4 1.2.6 2.5.6 3.9 0 .8-.1 1.6-.3 2.4h1.7z"
      fill="url(#edgeGrad)"
    />
    <path
      d="M12.4 22c4.5 0 8.2-2.5 9-6.1h-4.6c-.6 1.3-1.9 2.2-3.4 2.2-2.2 0-3.9-1.8-3.9-3.9 0-.4.1-.8.2-1.2L7 11.5C6.4 12.8 6 14.3 6 15.8c0 3.4 2.9 6.2 6.4 6.2z"
      fill="#0078D7"
    />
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

  // 1. Google products (Vision, Translate, Cloud)
  if (norm.includes('google') || norm === 'chrome_web_speech' || norm === 'chromewebspeech') {
    if (norm.includes('chrome')) return <ChromeIcon size={size} className={className} />;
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

  // 7. Whisper / Audio STT
  if (norm.includes('whisper')) {
    return <WhisperIcon size={size} className={className} />;
  }

  // 8. Baidu (OCR & Translator)
  if (norm.includes('baidu')) {
    return <BaiduIcon size={size} className={className} />;
  }

  // 9. Bing / Copilot / Microsoft Edge
  if (norm.includes('bing') || norm.includes('copilot')) {
    return <BingIcon size={size} className={className} />;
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
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
        <rect width="24" height="24" rx="5" fill="#2962FF" />
        <path d="M6 7h6a4 4 0 0 1 0 8H6V7zm3 2.5v3h3a1.5 1.5 0 0 0 0-3H9z" fill="#FFFFFF" />
        <path d="M14 11h4a3 3 0 0 1 0 6h-4v-6zm2.5 2v2h1.5a1 1 0 0 0 0-2h-1.5z" fill="#00E5FF" />
      </svg>
    );
  }

  // PP-DocLayout-S
  if (norm.includes('doclayout') || norm.includes('layout')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
        <rect width="24" height="24" rx="5" fill="#10B981" />
        <rect x="5" y="5" width="14" height="3" rx="1" fill="#FFFFFF" />
        <rect x="5" y="10" width="8" height="9" rx="1" fill="#FFFFFF" />
        <rect x="15" y="10" width="4" height="9" rx="1" fill="#A7F3D0" />
      </svg>
    );
  }

  // Whistle STT / Cactus
  if (norm.includes('whistle') || norm.includes('cactus')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
        <rect width="24" height="24" rx="5" fill="#059669" />
        <path d="M12 5v14M8 8v8M16 8v8M4 11v2M20 11v2" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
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

  // Piper / Pocket TTS
  if (norm.includes('piper') || norm.includes('pocket')) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} fill="none">
        <rect width="24" height="24" rx="5" fill="#EC4899" />
        <path d="M6 10v4h3l4 4V6l-4 4H6zm11-2a5 5 0 0 1 0 8" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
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

  // 32. Ollama / LM Studio / Local LLM
  if (
    norm.includes('ollama') ||
    norm.includes('lmstudio') ||
    norm.includes('custom_llm') ||
    norm.includes('customllm')
  ) {
    return <OllamaIcon size={size} className={className} />;
  }

  // Category based fallback if specified
  if (category === 'ocr') {
    return <Camera size={size} className={`text-sky-400 ${className}`} />;
  }
  if (category === 'speech') {
    return <Mic size={size} className={`text-purple-400 ${className}`} />;
  }
  if (category === 'translator') {
    return <Languages size={size} className={`text-emerald-400 ${className}`} />;
  }

  // C-ABI Native DLL Plugins fallback
  if (norm.startsWith('plugin:') || norm.includes('.dll') || norm.includes('abi_stable') || norm.includes('native')) {
    return <DllChipIcon size={size} className={className} />;
  }

  // Dynamic JS QuickJS plugins fallback
  if (norm.startsWith('dynamic:') || norm.includes('quickjs') || norm.includes('scraper')) {
    return <QuickJsIcon size={size} className={className} />;
  }

  // Multi Pool
  if (norm === 'multi' || norm.includes('pool') || norm.includes('fallback')) {
    return <Layers size={size} className={`text-purple-400 ${className}`} />;
  }

  // Web Speech API
  if (norm.includes('webspeech') || norm.includes('web_speech') || norm.includes('speech')) {
    return <Mic size={size} className={`text-blue-400 ${className}`} />;
  }

  // Disabled
  if (norm === 'disabled') {
    return <ShieldCheck size={size} className={`text-zinc-500 ${className}`} />;
  }

  // General default fallback
  return <Puzzle size={size} className={`text-amber-400 ${className}`} />;
};
