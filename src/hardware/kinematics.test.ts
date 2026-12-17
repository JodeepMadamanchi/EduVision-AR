import test from 'node:test';
import assert from 'node:assert/strict';
import { HARDWARE_MODELS, getModelSpec } from './catalog';
import {
  stepExplodeProgress,
  computeExplodedPosition,
  isClickGesture,
  resolvePartMetadata,
} from './kinematics';

test('stepExplodeProgress moves smoothly toward target and snaps at epsilon', () => {
  const step1 = stepExplodeProgress(0, 1, 0.016, 10);
  assert.ok(step1 > 0 && step1 < 0.3, `Expected gradual step, got ${step1}`);

  const settled = stepExplodeProgress(0.9995, 1, 0.016, 10);
  assert.equal(settled, 1);

  const assembled = stepExplodeProgress(0.0005, 0, 0.016, 10);
  assert.equal(assembled, 0);
});

test('computeExplodedPosition interpolates linearly along logical assembly axis', () => {
  assert.deepEqual(computeExplodedPosition([1, 2, -1], [0, 0, 2], 0), [1, 2, -1]);
  assert.deepEqual(computeExplodedPosition([1, 2, -1], [0, 0, 2], 0.5), [1, 2, 0]);
  assert.deepEqual(computeExplodedPosition([1, 2, -1], [0, 0, 2], 1), [1, 2, 1]);
});

test('isClickGesture accepts micro-jitter and rejects orbit drags', () => {
  assert.equal(isClickGesture(100, 100, 102, 103), true);
  assert.equal(isClickGesture(100, 100, 105, 100), true);
  assert.equal(isClickGesture(100, 100, 106, 100), false);
  assert.equal(isClickGesture(200, 200, 240, 215), false);
});

test('catalog contains all 17 models with original 4 hardware models intact', () => {
  assert.equal(HARDWARE_MODELS.length, 17);
  const labels = HARDWARE_MODELS.map((m) => m.label);
  assert.deepEqual(labels.slice(0, 4), [
    'DDR4 RAM',
    'ESP32 DevKit V1',
    'Raspberry Pi 4',
    'Arduino Uno R3',
  ]);
  assert.deepEqual(labels.slice(4), [
    'IC Engine',
    'SI Engine',
    'Human Heart',
    'Human Brain',
    'BFS',
    'DFS',
    'Neural Networks',
    'Transformers',
    'LLM',
    'Milling Machine',
    'Drilling Machine',
    'Lathe Machine',
    'Taper Turning',
  ]);

  assert.equal(resolvePartMetadata('arduino', 'arduino_atmega328p')?.name, 'ATmega328P DIP Microcontroller');
  assert.equal(resolvePartMetadata('heart', 'heart_bicuspid')?.name, 'Bicuspid (Mitral) Valve');
  assert.equal(resolvePartMetadata('brain', 'brain_corpus_callosum')?.name, 'Corpus Callosum');
  assert.equal(resolvePartMetadata('taper_turning', 'taper_compound_rest')?.name, 'Swiveled Compound Rest (Angle α Scale)');
  assert.equal(resolvePartMetadata('ddr4', 'nonexistent'), null);
  assert.equal(getModelSpec('rpi4').id, 'rpi4');
});
