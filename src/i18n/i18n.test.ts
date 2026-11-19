import test from 'node:test';
import assert from 'node:assert/strict';
import i18n, {
  SUPPORTED_LOCALES,
  DEFAULT_LOCALE,
  changeLanguage,
  getCurrentLocale,
  getCurrentDirection,
  formatNumber,
  formatDate,
  formatRelativeTime,
  parseFlexibleDate,
  formatAge,
  pluralizePolish,
  resolveBcp47,
} from './index.ts';

test('i18n metadata defines all supported locales with BCP 47 and directions', () => {
  const locales = ['en', 'pl', 'de', 'ar'] as const;
  for (const loc of locales) {
    const meta = SUPPORTED_LOCALES[loc];
    assert.ok(meta, `Metadata for ${loc} must exist`);
    assert.equal(meta.code, loc);
    assert.ok(meta.bcp47.length >= 2, `BCP 47 tag must be valid for ${loc}`);
    assert.ok(meta.name.length > 0);
    assert.ok(meta.nativeName.length > 0);
    assert.ok(meta.flag.length > 0);
    if (loc === 'ar') {
      assert.equal(meta.dir, 'rtl');
    } else {
      assert.equal(meta.dir, 'ltr');
    }
  }
});

test('resolveBcp47 returns correct tags', () => {
  assert.equal(resolveBcp47('en'), 'en-US');
  assert.equal(resolveBcp47('pl'), 'pl-PL');
  assert.equal(resolveBcp47('de'), 'de-DE');
  assert.equal(resolveBcp47('ar'), 'ar-SA');
});

test('changeLanguage switches current locale and direction correctly', async () => {
  await changeLanguage('pl');
  assert.equal(getCurrentLocale(), 'pl');
  assert.equal(getCurrentDirection(), 'ltr');
  assert.equal(i18n.t('common.save'), 'Zapisz');

  await changeLanguage('en');
  assert.equal(getCurrentLocale(), 'en');
  assert.equal(getCurrentDirection(), 'ltr');
  assert.equal(i18n.t('common.save'), 'Save');

  await changeLanguage('de');
  assert.equal(getCurrentLocale(), 'de');
  assert.equal(getCurrentDirection(), 'ltr');
  assert.equal(i18n.t('common.save'), 'Speichern');

  await changeLanguage('ar');
  assert.equal(getCurrentLocale(), 'ar');
  assert.equal(getCurrentDirection(), 'rtl');
  assert.equal(i18n.t('common.save'), 'حفظ');

  // Reset back to default
  await changeLanguage(DEFAULT_LOCALE);
});

test('formatNumber formats numbers with locale awareness', () => {
  const num = 1234567.89;
  const enFormatted = formatNumber(num, undefined, 'en');
  assert.ok(enFormatted.includes('1,234,567') || enFormatted.includes('1.234.567'));
});

test('formatDate formats dates with locale awareness', () => {
  const d = new Date('2026-05-15T12:00:00Z');
  const formatted = formatDate(d, { year: 'numeric', month: 'short', day: 'numeric' }, 'en');
  assert.ok(formatted.includes('2026'));
});

test('formatAge formats localized durations', () => {
  assert.equal(formatAge(45, 'en'), '45s');
  assert.equal(formatAge(120, 'en'), '2m');
  assert.equal(formatAge(3600, 'en'), '1h');
  assert.equal(formatAge(3720, 'en'), '1h 2m');
  assert.equal(formatAge(90000, 'en'), '1d 1h');

  // Arabic units
  assert.equal(formatAge(45, 'ar'), '45ث');
  assert.equal(formatAge(120, 'ar'), '2د');
  assert.equal(formatAge(3600, 'ar'), '1س');
});

test('pluralizePolish returns correct grammatical forms for Polish nouns', () => {
  const forms = ['wtyczka', 'wtyczki', 'wtyczek'] as const;
  assert.equal(pluralizePolish(1, ...forms), 'wtyczka');
  assert.equal(pluralizePolish(2, ...forms), 'wtyczki');
  assert.equal(pluralizePolish(3, ...forms), 'wtyczki');
  assert.equal(pluralizePolish(4, ...forms), 'wtyczki');
  assert.equal(pluralizePolish(0, ...forms), 'wtyczek');
  assert.equal(pluralizePolish(5, ...forms), 'wtyczek');
  assert.equal(pluralizePolish(12, ...forms), 'wtyczek');
  assert.equal(pluralizePolish(14, ...forms), 'wtyczek');
  assert.equal(pluralizePolish(21, ...forms), 'wtyczek');
  assert.equal(pluralizePolish(22, ...forms), 'wtyczki');
  assert.equal(pluralizePolish(24, ...forms), 'wtyczki');
  assert.equal(pluralizePolish(25, ...forms), 'wtyczek');
  assert.equal(pluralizePolish(102, ...forms), 'wtyczki');
  assert.equal(pluralizePolish(112, ...forms), 'wtyczek');
});

test('parseFlexibleDate parses European DD.MM.YYYY, ISO and timestamps', () => {
  const dmy = parseFlexibleDate('24.03.2024 14:30:00');
  assert.equal(dmy.getFullYear(), 2024);
  assert.equal(dmy.getMonth(), 2); // 0-based March
  assert.equal(dmy.getDate(), 24);
  assert.equal(dmy.getHours(), 14);
  assert.equal(dmy.getMinutes(), 30);

  const iso = parseFlexibleDate('2026-05-15T12:00:00Z');
  assert.equal(iso.getFullYear(), 2026);
});

test('formatRelativeTime formats relative times with locale awareness', () => {
  const base = new Date('2026-05-15T12:00:00Z');

  // Past 5 minutes
  const fiveMinAgo = new Date(base.getTime() - 5 * 60 * 1000);
  assert.equal(formatRelativeTime(fiveMinAgo, 'en', base), '5 minutes ago');
  assert.equal(formatRelativeTime(fiveMinAgo, 'pl', base), '5 minut temu');
  assert.equal(formatRelativeTime(fiveMinAgo, 'de', base), 'vor 5 Minuten');

  // Past 1 day (yesterday)
  const oneDayAgo = new Date(base.getTime() - 24 * 3600 * 1000);
  assert.equal(formatRelativeTime(oneDayAgo, 'en', base), 'yesterday');
  assert.equal(formatRelativeTime(oneDayAgo, 'pl', base), 'wczoraj');
  assert.equal(formatRelativeTime(oneDayAgo, 'de', base), 'gestern');

  // Past 3 days
  const threeDaysAgo = new Date(base.getTime() - 3 * 24 * 3600 * 1000);
  assert.equal(formatRelativeTime(threeDaysAgo, 'en', base), '3 days ago');
  assert.equal(formatRelativeTime(threeDaysAgo, 'pl', base), '3 dni temu');

  // Just now
  const justNow = new Date(base.getTime() - 10 * 1000);
  assert.equal(formatRelativeTime(justNow, 'en', base), 'now');
  assert.equal(formatRelativeTime(justNow, 'pl', base), 'teraz');

  // Invalid date
  assert.equal(formatRelativeTime('invalid-date', 'en', base), '');
});

test('all 4 locale bundles maintain strict key, leaf-type, and placeholder parity', () => {
  const locales = ['en', 'pl', 'de', 'ar'] as const;
  const flatten = (obj: Record<string, unknown>, prefix = ''): Map<string, string> => {
    const out = new Map<string, string>();
    for (const [k, v] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [nk, nv] of flatten(v as Record<string, unknown>, fullKey)) {
          out.set(nk, nv);
        }
      } else {
        assert.equal(typeof v, 'string', `Leaf "${fullKey}" must be a string (not array/object)`);
        assert.ok((v as string).trim().length > 0, `Leaf "${fullKey}" must not be empty`);
        out.set(fullKey, v as string);
      }
    }
    return out;
  };

  const getBundle = (loc: string) =>
    (i18n.getResourceBundle(loc, 'translation') || {}) as Record<string, unknown>;

  const enMap = flatten(getBundle('en'));
  assert.ok(enMap.size > 1000, 'Expected merged English bundle to contain >1000 keys');

  for (const loc of locales) {
    if (loc === 'en') continue;
    const targetMap = flatten(getBundle(loc));
    for (const [k, enVal] of enMap.entries()) {
      assert.ok(targetMap.has(k), `Locale "${loc}" is missing key "${k}"`);
      const enParams = new Set((enVal.match(/\{\{([^}]+)\}\}/g) || []).map((m) => m.slice(2, -2).trim()));
      const locParams = new Set(
        ((targetMap.get(k) || '').match(/\{\{([^}]+)\}\}/g) || []).map((m) => m.slice(2, -2).trim())
      );
      assert.deepEqual(
        Array.from(locParams).sort(),
        Array.from(enParams).sort(),
        `Interpolation placeholder mismatch in "${loc}" for key "${k}"`
      );
    }
    for (const k of targetMap.keys()) {
      assert.ok(enMap.has(k), `Locale "${loc}" has extraneous key "${k}" not present in "en"`);
    }
  }
});

