import assert from 'node:assert/strict';
import { it } from 'node:test';
import { SHARE_DUCK_GAIN, SHARE_DUCK_HOLD_MS, shareDuckGain, watchShareDucking } from './share-ducking';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeRoom() {
  let cb: (() => void) | null = null;
  const people = new Map(['ali', 'bot'].map((id) => [id, { identity: id, isSpeaking: false }]));
  return {
    room: {
      remoteParticipants: people,
      localParticipant: { isSpeaking: false },
      on: (_: string, f: () => void) => (cb = f),
      off: () => (cb = null),
    },
    say: (id: string, on: boolean) => {
      people.get(id)!.isSpeaking = on;
      cb?.();
    },
  };
}

it('lowers the stream while someone talks and brings it back after a pause', async () => {
  const { room, say } = fakeRoom();
  let applied = 0;
  const stop = watchShareDucking(room, () => applied++, (id) => id === 'bot');
  say('bot', true);
  await wait(100);
  assert.equal(shareDuckGain(), 1, 'the music bot is not a speaker');
  say('ali', true);
  await wait(400);
  assert.equal(shareDuckGain(), SHARE_DUCK_GAIN);
  say('ali', false);
  await wait(SHARE_DUCK_HOLD_MS / 2);
  assert.equal(shareDuckGain(), SHARE_DUCK_GAIN, 'holds between words');
  await wait(SHARE_DUCK_HOLD_MS / 2 + 500);
  assert.equal(shareDuckGain(), 1);
  assert.ok(applied > 0);
  say('ali', true);
  await wait(100);
  stop();
  assert.equal(shareDuckGain(), 1, 'leaving resets the level');
});
