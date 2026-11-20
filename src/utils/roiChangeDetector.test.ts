import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RoiStabilityTracker,
  computeFrameSignature,
  computeSignatureDelta,
} from './roiChangeDetector.ts';

test('RoiStabilityTracker triggers on initial frame and ignores identical static frames', () => {
  const tracker = new RoiStabilityTracker({
    changeThreshold: 0.04,
    stabilizeMs: 200,
    minTriggerIntervalMs: 300,
  });

  const frameA = computeFrameSignature('AAAA'.repeat(200));
  const r1 = tracker.evaluate(frameA, 1000);
  assert.equal(r1.status, 'initial');
  assert.equal(r1.shouldTriggerOcr, true);

  const r2 = tracker.evaluate(frameA, 1200);
  assert.equal(r2.status, 'unchanged');
  assert.equal(r2.shouldTriggerOcr, false);
  assert.equal(r2.delta, 0);
});

test('RoiStabilityTracker debounces animating frames until stable for stabilizeMs', () => {
  const tracker = new RoiStabilityTracker({
    changeThreshold: 0.04,
    stabilizeMs: 200,
    minTriggerIntervalMs: 300,
  });

  const frameA = computeFrameSignature('A1B2C3D4'.repeat(120));
  const frameB = computeFrameSignature('X9Y8Z7W6'.repeat(120));
  const frameC = computeFrameSignature('M5N6P7Q8'.repeat(120));

  assert.ok(computeSignatureDelta(frameA, frameB) > 0.1);

  assert.equal(tracker.evaluate(frameA, 0).shouldTriggerOcr, true);

  // Frame starts changing -> B
  const rChanging = tracker.evaluate(frameB, 400);
  assert.equal(rChanging.status, 'changing');
  assert.equal(rChanging.shouldTriggerOcr, false);

  // Still animating -> C resets stability timer
  const rStillChanging = tracker.evaluate(frameC, 500);
  assert.equal(rStillChanging.status, 'changing');
  assert.equal(rStillChanging.shouldTriggerOcr, false);

  // Stable for 100ms (< 200ms) -> stabilizing
  const rStabilizing = tracker.evaluate(frameC, 600);
  assert.equal(rStabilizing.status, 'stabilizing');
  assert.equal(rStabilizing.shouldTriggerOcr, false);

  // Stable for 220ms (>= 200ms) -> triggered!
  const rTriggered = tracker.evaluate(frameC, 720);
  assert.equal(rTriggered.status, 'triggered');
  assert.equal(rTriggered.shouldTriggerOcr, true);

  // Subsequent identical frame C -> unchanged
  const rUnchanged = tracker.evaluate(frameC, 900);
  assert.equal(rUnchanged.status, 'unchanged');
  assert.equal(rUnchanged.shouldTriggerOcr, false);
});
