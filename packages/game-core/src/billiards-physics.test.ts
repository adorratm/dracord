import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BILLIARDS_MAX_STEPS,
  billiardsBeginShot,
  billiardsFromNorm,
  billiardsMoving,
  billiardsStep,
  billiardsToNorm,
  type BilliardBody,
} from './billiards-physics';
import { activityNewerSession } from './activity-sync';

const RACK = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];

function rack(): BilliardBody[] {
  const at = (id: number, x: number, z: number) => ({ id, x, z, vx: 0, vz: 0, sunk: false });
  const out = [at(0, -3, 0)];
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      out.push(at(RACK[k++]!, 2 + row * 0.3514, (i - row / 2) * 0.412));
    }
  }
  return out;
}

function play(bodies: BilliardBody[], shot: { dx: number; dz: number; power: number }, brk: boolean) {
  const trace = billiardsBeginShot(bodies, shot, brk);
  let steps = 0;
  while (steps < BILLIARDS_MAX_STEPS && (steps === 0 || billiardsMoving(bodies))) {
    billiardsStep(bodies, trace);
    steps++;
  }
  return { trace, steps };
}

const viaState = (bodies: BilliardBody[]) =>
  bodies.map((b) => {
    const n = JSON.parse(JSON.stringify(billiardsToNorm(b.x, b.z))) as { x: number; y: number };
    return { ...b, ...billiardsFromNorm(n.x, n.y), vx: 0, vz: 0 };
  });

describe('billiards physics', () => {
  it('shooter and viewer end up identical over a long game', () => {
    let shooter = rack();
    let viewer = viaState(shooter);
    for (let i = 0; i < 60; i++) {
      const a = i * 2.399;
      const shot = { dx: Math.cos(a), dz: Math.sin(a), power: 0.2 + (i % 5) * 0.2 };
      const s = play(shooter, i ? shot : { dx: 1, dz: 0.01, power: 1 }, i === 0);
      const v = play(viewer, i ? shot : { dx: 1, dz: 0.01, power: 1 }, i === 0);
      assert.deepEqual(viewer, shooter, `shot ${i}`);
      assert.deepEqual(v, s);
      const cue = shooter[0]!;
      if (cue.sunk) shooter = [{ ...cue, sunk: false, x: -3, z: 0 }, ...shooter.slice(1)];
      viewer = viaState(shooter);
    }
  });

  it('every shot settles with finite positions on the table', () => {
    const bodies = rack();
    const { steps, trace } = play(bodies, { dx: 1, dz: 0, power: 1 }, true);
    assert.ok(steps < BILLIARDS_MAX_STEPS);
    assert.equal(trace.firstHitId, 1);
    for (const b of bodies) {
      assert.ok(Number.isFinite(b.x) && Number.isFinite(b.z));
      assert.ok(Math.abs(b.x) <= 5.8 && Math.abs(b.z) <= 3.6);
    }
  });

  it('pots a ball rolled straight into a corner', () => {
    const bodies: BilliardBody[] = [
      { id: 0, x: 2, z: 0.4, vx: 0, vz: 0, sunk: false },
      { id: 1, x: 4, z: 1.8, vx: 0, vz: 0, sunk: false },
    ];
    const { trace } = play(bodies, { dx: 2, dz: 1.4, power: 0.3 }, false);
    assert.ok(trace.sunk.includes(1));
  });
});

describe('activityNewerSession', () => {
  const v = (id: string, stateVersion?: number) => ({ id, stateVersion });
  it('drops an older version of the same session', () => {
    const cur = v('a', 7);
    assert.equal(activityNewerSession(cur, v('a', 6)), cur);
  });
  it('takes equal, newer and other sessions', () => {
    for (const next of [v('a', 7), v('a', 8), v('b', 0)]) {
      assert.equal(activityNewerSession(v('a', 7), next), next);
    }
    const first = v('a');
    assert.equal(activityNewerSession(null, first), first);
  });
});
