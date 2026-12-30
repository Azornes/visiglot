import React, { useState, useEffect } from 'react';
import { QuickTranslatePopup } from '../components/ocr/QuickTranslatePopup';
import { api } from '../api/tauri';
import { logger } from '../services/logger';
import type { AppSettings } from '../types';

export const QuickPopupWindow: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);

  useEffect(() => {
    api.getSettings().then(setSettings).catch((err) => {
      logger.error('QuickPopupWindow', 'Failed to load settings', err);
    });
  }, []);

  if (!settings) {
    return <div className="w-full h-screen bg-transparent" />;
  }

  return <QuickTranslatePopup settings={settings} />;
};
