import test from 'node:test';
import assert from 'node:assert/strict';
import i18n, { changeLanguage, ensureAppLocaleLoaded, isAppLocaleLoaded } from './index.ts';

test('English locale is synchronously loaded at startup', () => {
  assert.equal(isAppLocaleLoaded('en'), true);
  assert.equal(i18n.t('engineBadges.readyInstant', { lng: 'en' }), 'READY');
});

test('lazy locale loaders hydrate pl, de, and ar dictionaries and deduplicate concurrent calls', async () => {
  await Promise.all([ensureAppLocaleLoaded('pl'), ensureAppLocaleLoaded('pl')]);
  assert.equal(isAppLocaleLoaded('pl'), true);
  assert.equal(i18n.t('engineBadges.readyInstant', { lng: 'pl' }), 'DZIAŁA OD RAZU');

  await ensureAppLocaleLoaded('de');
  assert.equal(isAppLocaleLoaded('de'), true);
  assert.equal(i18n.t('engineBadges.readyInstant', { lng: 'de' }), 'SOFORT BEREIT');

  await changeLanguage('ar');
  assert.equal(isAppLocaleLoaded('ar'), true);
  assert.equal(i18n.t('engineBadges.readyInstant', { lng: 'ar' }), 'جاهز فوراً');

  await changeLanguage('en');
});
