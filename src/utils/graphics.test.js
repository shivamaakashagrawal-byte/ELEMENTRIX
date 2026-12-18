import test from 'node:test';
import assert from 'node:assert/strict';
import { getRenderScale } from './graphics.js';

test('ultra preset targets a 4K-sized buffer on a 1080p viewport', () => {
  assert.equal(getRenderScale(1920, 1080, 'ultra', 1), 2);
});

test('ultra preset respects the 4K height budget on smaller viewports', () => {
  assert.equal(getRenderScale(1365, 768, 'ultra', 1), 2.5);
});

test('high preset uses native pixel ratio with a 1.75 cap', () => {
  assert.equal(getRenderScale(1280, 720, 'high', 2), 1.75);
});

test('balanced and performance presets reduce render cost', () => {
  assert.equal(getRenderScale(1280, 720, 'balanced', 2), 1.25);
  assert.equal(getRenderScale(1280, 720, 'performance', 2), 1);
});

test('invalid viewport and pixel ratio values remain safe', () => {
  assert.equal(getRenderScale(0, 0, 'ultra', 0), 1);
});
