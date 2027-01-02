import React from 'react';
import { ChevronDown, Sliders } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { SettingRow } from '../../shared-ui';

export interface DualSubStylingFieldsProps {
  variant: 'settings' | 'modal';
  secondaryOnTop: boolean;
  onChangeSecondaryOnTop: (onTop: boolean) => void;
  secondaryScale: number;
  onChangeSecondaryScale: (scalePercent: number) => void;
  secondaryAlpha: number;
  onChangeSecondaryAlpha: (alphaPercent: number) => void;
  lineCharLimit?: {
    value: number;
    onChange: (limit: number) => void;
    min?: number;
    max?: number;
  };
}

interface RangeSliderSpec {
  id: string;
  label: string;
  description?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  displayValue: string;
  onChange: (val: number) => void;
}

/**
 * Shared Dual-Subtitle position and styling controls rendered either as SettingRow rows
 * (in SubtitlesSettingsTab) or inside a compact export modal card (in DualSubSettingsDialog).
 */
export const DualSubStylingFields: React.FC<DualSubStylingFieldsProps> = ({
  variant,
  secondaryOnTop,
  onChangeSecondaryOnTop,
  secondaryScale,
  onChangeSecondaryScale,
  secondaryAlpha,
  onChangeSecondaryAlpha,
  lineCharLimit,
}) => {
  const { t } = useTranslation();
  const isSettings = variant === 'settings';

  const positionSelect = isSettings ? (
    <div className="relative w-full sm:w-80">
      <select
        value={secondaryOnTop ? 'top' : 'bottom'}
        onChange={(e) => onChangeSecondaryOnTop(e.target.value === 'top')}
        className="form-input text-xs w-full h-[36px] appearance-none !pe-8 cursor-pointer"
      >
        <option value="top">
          {t('settings.secondaryPosTop', { defaultValue: 'Top (original above translation)' })}
        </option>
        <option value="bottom">
          {t('settings.secondaryPosBottom', { defaultValue: 'Bottom (original below translation)' })}
        </option>
      </select>
      <ChevronDown
        size={14}
        className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]"
      />
    </div>
  ) : (
    <select
      value={secondaryOnTop ? 'top' : 'bottom'}
      onChange={(e) => onChangeSecondaryOnTop(e.target.value === 'top')}
      className="sort-select"
      style={{ padding: '4px 24px 4px 10px', fontSize: '11.5px' }}
    >
      <option value="top">
        {t('subtitles.positionTop', { defaultValue: 'Top of screen' })}
      </option>
      <option value="bottom">
        {t('subtitles.positionBottom', { defaultValue: 'Bottom of screen (below translation)' })}
      </option>
    </select>
  );

  const rangeSpecs: RangeSliderSpec[] = [
    {
      id: 'scale',
      label: isSettings
        ? t('settings.secondaryScale', { defaultValue: 'Secondary font size scale' })
        : t('subtitles.secondaryScale', { defaultValue: 'Secondary subtitle size scale:' }),
      description: isSettings
        ? t('settings.secondaryScaleDesc', {
            defaultValue: 'Secondary language font size percentage (40% to 120%)',
          })
        : undefined,
      min: 40,
      max: 120,
      step: isSettings ? 5 : undefined,
      value: secondaryScale,
      displayValue: `${secondaryScale}%`,
      onChange: onChangeSecondaryScale,
    },
    {
      id: 'alpha',
      label: isSettings
        ? t('settings.secondaryAlpha', { defaultValue: 'Secondary text transparency (Alpha)' })
        : t('subtitles.secondaryAlpha', { defaultValue: 'Secondary subtitle transparency (Alpha):' }),
      description: isSettings
        ? t('settings.secondaryAlphaDesc', {
            defaultValue: 'Transparency of original subtitles (0% = opaque, 90% = semi-transparent)',
          })
        : undefined,
      min: 0,
      max: 90,
      step: isSettings ? 5 : undefined,
      value: secondaryAlpha,
      displayValue: `${secondaryAlpha}%`,
      onChange: onChangeSecondaryAlpha,
    },
  ];

  if (lineCharLimit) {
    rangeSpecs.push({
      id: 'lineCharLimit',
      label: t('subtitles.lineCharLimit', { defaultValue: 'Line character limit (word wrap):' }),
      min: lineCharLimit.min ?? 20,
      max: lineCharLimit.max ?? 80,
      value: lineCharLimit.value,
      displayValue: `${lineCharLimit.value} ${t('subtitles.charsUnit', { defaultValue: 'chars' })}`,
      onChange: lineCharLimit.onChange,
    });
  }

  if (isSettings) {
    return (
      <>
        <SettingRow
          label={t('settings.secondaryPosition', {
            defaultValue: 'Secondary subtitle position (original)',
          })}
          description={t('settings.secondaryPositionDesc', {
            defaultValue: 'Where to place the original text relative to the translation',
          })}
          control={positionSelect}
        />
        {rangeSpecs.map((spec) => (
          <SettingRow
            key={spec.id}
            label={spec.label}
            description={spec.description}
            control={
              <div className="flex items-center gap-3 w-full sm:w-80">
                <input
                  type="range"
                  step={spec.step}
                  min={spec.min}
                  max={spec.max}
                  value={spec.value}
                  onChange={(e) => spec.onChange(Number(e.target.value))}
                  className="flex-1 min-w-0 accent-[var(--accent)] cursor-pointer"
                />
                <span className="font-mono text-xs w-12 text-end tabular-nums shrink-0">{spec.displayValue}</span>
              </div>
            }
          />
        ))}
      </>
    );
  }

  return (
    <div className="settings-card" style={{ padding: '14px' }}>
      <div className="flex items-center gap-2 font-semibold text-[var(--fg-heading)] mb-3">
        <Sliders size={15} color="var(--accent)" />
        {t('subtitles.dualStylingTitle', { defaultValue: 'Bilingual subtitle styling settings:' })}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between text-[var(--fg)]">
          <span>
            {t('subtitles.secondaryPosition', { defaultValue: 'Secondary subtitle position (original):' })}
          </span>
          {positionSelect}
        </div>

        {rangeSpecs.map((spec) => (
          <div key={spec.id}>
            <div className="flex justify-between text-[var(--fg-dim)] mb-1">
              <span>{spec.label}</span>
              <span className="font-mono text-[var(--accent)] font-semibold">{spec.displayValue}</span>
            </div>
            <input
              type="range"
              min={spec.min}
              max={spec.max}
              value={spec.value}
              onChange={(e) => spec.onChange(Number(e.target.value))}
              className="w-full accent-[var(--accent)]"
            />
          </div>
        ))}
      </div>
    </div>
  );
};
