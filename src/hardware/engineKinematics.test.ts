import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatStrokeBadge,
  getFourStrokeState,
  normalizeCycleAngle,
  solveSliderCrank,
} from './engineKinematics';

test('solveSliderCrank preserves exact rod length and TDC/BDC bounds', () => {
  const r = 0.36;
  const L = 1.08;

  const tdc = solveSliderCrank(0, r, L);
  assert.ok(Math.abs(tdc.crankPinX) < 1e-6);
  assert.ok(Math.abs(tdc.crankPinY - r) < 1e-6);
  assert.ok(Math.abs(tdc.pistonPinY - (r + L)) < 1e-6);

  const mid = solveSliderCrank(90, r, L);
  assert.ok(Math.abs(mid.crankPinX - r) < 1e-6);
  assert.ok(Math.abs(mid.crankPinY) < 1e-6);
  const rodLenAt90 = Math.hypot(mid.crankPinX, mid.pistonPinY - mid.crankPinY);
  assert.ok(Math.abs(rodLenAt90 - L) < 1e-6);

  const bdc = solveSliderCrank(180, r, L);
  assert.ok(Math.abs(bdc.crankPinX) < 1e-6);
  assert.ok(Math.abs(bdc.crankPinY + r) < 1e-6);
  assert.ok(Math.abs(bdc.pistonPinY - (L - r)) < 1e-6);

  // Half-speed camshaft verification: 720 deg crank = 360 deg cam (-2*PI rad)
  const fullCycle = solveSliderCrank(719.999, r, L);
  assert.ok(Math.abs(fullCycle.camAngleRad + Math.PI * 2) < 0.01);
});

test('getFourStrokeState synchronizes valves, spark/spray, and thermal phases across 720 degrees', () => {
  assert.equal(normalizeCycleAngle(-90), 630);
  assert.equal(normalizeCycleAngle(810), 90);

  const intake = getFourStrokeState(90);
  assert.equal(intake.strokeNumber, 1);
  assert.equal(intake.strokeName, 'Intake');
  assert.ok(intake.intakeValveLift > 0.9);
  assert.equal(intake.exhaustValveLift, 0);
  assert.equal(intake.sparkActive, false);

  const compression = getFourStrokeState(270);
  assert.equal(compression.strokeNumber, 2);
  assert.equal(compression.strokeName, 'Compression');
  assert.equal(compression.intakeValveLift, 0);
  assert.equal(compression.exhaustValveLift, 0);
  assert.ok(compression.chamberTemperature > 0.25);

  const power = getFourStrokeState(375);
  assert.equal(power.strokeNumber, 3);
  assert.equal(power.strokeName, 'Power');
  assert.equal(power.sparkActive, true);
  assert.ok(power.injectorSprayProgress > 0.5);
  assert.ok(power.combustionIntensity > 0.7);
  assert.equal(power.intakeValveLift, 0);
  assert.equal(power.exhaustValveLift, 0);

  const exhaust = getFourStrokeState(630);
  assert.equal(exhaust.strokeNumber, 4);
  assert.equal(exhaust.strokeName, 'Exhaust');
  assert.equal(exhaust.intakeValveLift, 0);
  assert.ok(exhaust.exhaustValveLift > 0.9);

  assert.equal(formatStrokeBadge(intake), 'Stroke 1 · Intake · 090°');
});
