import { beforeEach, describe, expect, it, vi } from 'vitest';
import { canRestoreVoice, isVoiceLikeChannel, noteVoiceActive, VOICE_RESTORE_WINDOW_MS } from './lastChannel';

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

describe('voice restore on startup', () => {
  it('does not rejoin when the user was never in voice', () => {
    expect(canRestoreVoice()).toBe(false);
  });

  it('rejoins after a quick restart (update, crash)', () => {
    const now = 1_000_000_000_000;
    noteVoiceActive(now - 5 * 60 * 1000);
    expect(canRestoreVoice(now)).toBe(true);
  });

  it('does not rejoin the next morning', () => {
    const now = 1_000_000_000_000;
    noteVoiceActive(now - 9 * 60 * 60 * 1000);
    expect(canRestoreVoice(now)).toBe(false);
  });

  it('uses a one hour window', () => {
    const now = 1_000_000_000_000;
    noteVoiceActive(now - VOICE_RESTORE_WINDOW_MS - 1);
    expect(canRestoreVoice(now)).toBe(false);
    noteVoiceActive(now - VOICE_RESTORE_WINDOW_MS);
    expect(canRestoreVoice(now)).toBe(true);
  });
});

describe('isVoiceLikeChannel', () => {
  it('treats voice, game and watch-party rooms as joining channels', () => {
    expect(['VOICE', 'GAME', 'WATCH_PARTY'].every(isVoiceLikeChannel)).toBe(true);
    expect(isVoiceLikeChannel('TEXT')).toBe(false);
    expect(isVoiceLikeChannel(undefined)).toBe(false);
  });
});
