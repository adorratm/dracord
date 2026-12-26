import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INITIAL_CAMERA_HEALTH, nextCameraHealth, type CameraSample } from './camera-health';

function run(samples: CameraSample[]) {
  let health = INITIAL_CAMERA_HEALTH;
  return samples.map((s) => {
    const r = nextCameraHealth(health, s);
    health = r.health;
    return r.action;
  });
}
const on = (frames: number | null): CameraSample => ({ wanted: true, enabled: true, frames });
const off = (wanted: boolean): CameraSample => ({ wanted, enabled: false, frames: null });

describe('camera health', () => {
  it('leaves a running camera alone', () => {
    assert.deepEqual(run([on(10), on(70), on(130)]), ['none', 'none', 'none']);
  });
  it('restarts a camera that stopped giving frames', () => {
    assert.deepEqual(run([on(10), on(10), on(10)]), ['none', 'none', 'restart']);
  });
  it('ignores one short pause', () => {
    assert.deepEqual(run([on(10), on(10), on(40), on(40)]), ['none', 'none', 'none', 'none']);
  });
  it('turns a wanted camera back on', () => {
    assert.deepEqual(run([off(true), off(true)]), ['none', 'enable']);
  });
  it('never touches a camera the user turned off', () => {
    assert.deepEqual(run([off(false), off(false), off(false)]), ['none', 'none', 'none']);
  });
  it('does not guess when frames cannot be read', () => {
    assert.deepEqual(run([on(null), on(null), on(null)]), ['none', 'none', 'none']);
  });
});
