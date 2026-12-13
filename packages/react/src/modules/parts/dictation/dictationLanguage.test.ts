import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dictationLanguage } from './dictationLanguage.ts';

test('takes the region of the visitor\'s own language', () => {
  assert.equal(dictationLanguage('ar', ['fr-FR', 'ar-MA', 'en']), 'ar-MA');
  assert.equal(dictationLanguage('he', ['he-IL', 'en-US']), 'he-IL');
});

test('falls to the language\'s most spoken region without one', () => {
  assert.equal(dictationLanguage('fr', ['en-US', 'fr']), 'fr-FR');
  assert.equal(dictationLanguage('zh', []), 'zh-CN');
});

test('dictation keeps the region the site names and finds one for a bare language', () => {
  assert.equal(dictationLanguage('de-DE', ['de-AT']), 'de-DE');
  assert.equal(dictationLanguage('fr-CA', ['fr-FR']), 'fr-CA');
  assert.equal(dictationLanguage('es', ['en-US', 'es-MX']), 'es-MX');
  assert.equal(dictationLanguage('ja', ['en-US']), 'ja');
});
