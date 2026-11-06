import React from 'react';
import {
  Zap,
  Mic,
  Cpu,
  ScanText,
  Layers,
  ShieldCheck,
  Languages,
} from 'lucide-react';

interface EngineIconProps {
  id?: string;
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

/**
 * Universal Engine Icon Resolver: Maps any engine ID, provider name, or tag to its matching brand SVG.
 */
export const EngineIcon: React.FC<EngineIconProps> = ({ id = '', size = 16, className = '' }) => {
  const norm = id.toLowerCase().trim();

  // Google products
  if (norm.includes('google') || norm === 'chrome_web_speech' || norm === 'chromewebspeech') {
    if (norm.includes('chrome')) return <ChromeIcon size={size} className={className} />;
    return <GoogleIcon size={size} className={className} />;
  }

  // DeepL
  if (norm.includes('deepl')) {
    return <DeepLIcon size={size} className={className} />;
  }

  // Groq
  if (norm.includes('groq')) {
    return <GroqIcon size={size} className={className} />;
  }

  // OpenAI / ChatGPT
  if (norm.includes('openai') || norm.includes('chatgpt') || norm.includes('gpt')) {
    return <OpenAIIcon size={size} className={className} />;
  }

  // Microsoft Edge
  if (norm.includes('edge')) {
    return <EdgeIcon size={size} className={className} />;
  }

  // Windows Media OCR / On-Device
  if (norm.includes('windows')) {
    return <WindowsIcon size={size} className={className} />;
  }

  // Whisper / Speech
  if (norm.includes('whisper')) {
    return <WhisperIcon size={size} className={className} />;
  }

  // Baidu
  if (norm.includes('baidu')) {
    return <BaiduIcon size={size} className={className} />;
  }

  // Ollama / Local LLM / LM Studio
  if (norm.includes('ollama') || norm.includes('lmstudio') || norm.includes('custom_llm') || norm.includes('customllm')) {
    return <OllamaIcon size={size} className={className} />;
  }

  // Yandex
  if (norm.includes('yandex')) {
    return <YandexIcon size={size} className={className} />;
  }

  // Bing
  if (norm.includes('bing')) {
    return <BingIcon size={size} className={className} />;
  }

  // Papago
  if (norm.includes('papago')) {
    return <PapagoIcon size={size} className={className} />;
  }

  // Reverso
  if (norm.includes('reverso')) {
    return <ReversoIcon size={size} className={className} />;
  }

  // C-ABI Native DLL Plugins
  if (norm.startsWith('plugin:') || norm.includes('.dll') || norm.includes('abi_stable') || norm.includes('native')) {
    return <DllChipIcon size={size} className={className} />;
  }

  // Dynamic JS QuickJS plugins
  if (norm.startsWith('dynamic:') || norm.includes('quickjs') || norm.includes('scraper')) {
    return <QuickJsIcon size={size} className={className} />;
  }

  // Tesseract OCR
  if (norm.includes('tesseract')) {
    return <ScanText size={size} className={`text-indigo-400 ${className}`} />;
  }

  // RapidOCR
  if (norm.includes('rapid')) {
    return <Zap size={size} className={`text-pink-400 ${className}`} />;
  }

  // Capture2Text
  if (norm.includes('capture2text')) {
    return <Cpu size={size} className={`text-emerald-400 ${className}`} />;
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
  return <Languages size={size} className={`text-zinc-400 ${className}`} />;
};
