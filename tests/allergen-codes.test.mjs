import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {runInNewContext} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('all 14 API codes resolve, sulphites use one localized icon across aliases', () => {
  const source = readFileSync(new URL('../webshop-allergens.jsx', import.meta.url), 'utf8');
  const window = {WSI18n: {t: key => key === 'allergen.sulphites' ? 'Siarczyny' : key}};
  runInNewContext(transformSync(source, {loader:'jsx'}).code, {window, React});
  const codes = ['celery','cereals_gluten','crustaceans','eggs','fish','lupin','milk','molluscs',
    'mustard','nuts','peanuts','sesame_seeds','soybeans','sulphur_dioxide_sulphites'];
  assert.deepEqual(new Set(codes.map(window.resolveAllergen)), new Set(window.ALLERGENS_LIST.map(a => a.id)));
  const code = 'sulphur_dioxide_sulphites';
  assert.equal(window.resolveAllergen(code), 'sulphites');
  assert.equal(window.labelAllergen(code), 'Siarczyny');
  const html = renderToStaticMarkup(React.createElement(window.AllergensRow, {list:[code, 'so2', 'sulphites']}));
  assert.equal(html.match(/<svg/g)?.length, 1);
  assert.match(html, /Siarczyny/);
  assert.doesNotMatch(html, /sulphur_dioxide_sulphites/);
});
