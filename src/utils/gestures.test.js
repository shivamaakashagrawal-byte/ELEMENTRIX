import test from 'node:test';
import assert from 'node:assert/strict';
import { dist, measure, stabilize, isPinching, defaultCal } from './gestures.js';

test('dist measures 3D landmark distance', () => {
  assert.equal(dist({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 }), 5);
});

test('measure returns finite palm and finger metrics', () => {
  const points = Array.from({ length: 21 }, (_, i) => ({
    x: Math.sin(i) * 0.2 + (i % 5) * 0.03,
    y: Math.cos(i) * 0.2 + Math.floor(i / 5) * 0.04,
    z: 0,
  }));
  const result = measure(points);
  assert.ok(Number.isFinite(result.palm) && result.palm > 0);
  assert.equal(result.angles.length, 4);
  assert.ok(result.angles.every(Number.isFinite));
  assert.ok(Number.isFinite(result.spread));
});

test('stabilize waits before selecting and changing an element', () => {
  const state = { active: null, candidate: null, since: 0 };
  stabilize(state, 'fire', 1000);
  assert.equal(state.active, null);
  stabilize(state, 'fire', 1259);
  assert.equal(state.active, null);
  stabilize(state, 'fire', 1260);
  assert.equal(state.active, 'fire');

  stabilize(state, 'water', 1300);
  stabilize(state, 'water', 1679);
  assert.equal(state.active, 'fire');
  stabilize(state, 'water', 1680);
  assert.equal(state.active, 'water');
});

test('isPinching uses a tighter threshold to begin and a wider one to hold', () => {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  points[9] = { x: 0, y: 1, z: 0 };
  points[5] = { x: 0, y: 0.1, z: 0 };
  points[8] = { x: 0.8, y: 0.8, z: 0 };
  points[4] = { x: 0.82, y: 0.8, z: 0 };
  assert.equal(isPinching(points, false), true);
  points[4] = { x: 0.8, y: 0.8 + 0.48, z: 0 };
  assert.equal(isPinching(points, true), true);
  assert.equal(isPinching(points, false), false);
});

test('default calibration has bounded, positive thresholds', () => {
  assert.ok(defaultCal.angle > 90 && defaultCal.angle < 180);
  assert.ok(defaultCal.spread > 0 && defaultCal.spread < 1);
});
