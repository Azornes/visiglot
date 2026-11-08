import React, { useState, useEffect } from 'react';
import { QuickTranslatePopup } from '../components/ocr/QuickTranslatePopup';
import { api } from '../api/tauri';
import type { AppSettings } from '../types';

export const QuickPopupWindow: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);

  useEffect(() => {
    api.getSettings().then(setSettings).catch(console.error);
  }, []);

  if (!settings) {
    return <div className="w-full h-screen bg-transparent" />;
  }

  return <QuickTranslatePopup settings={settings} />;
};
