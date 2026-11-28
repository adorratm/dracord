import { describe, expect, it, vi } from 'vitest';
import { measureServerLatency } from './server-latency';

describe('measureServerLatency', () => {
  it('uses the socket and makes no HTTP request when the socket answers', async () => {
    const fetchImpl = vi.fn();
    const ms = await measureServerLatency({ pingServer: async () => 42 }, 'https://api.x', fetchImpl as never);
    expect(ms).toBe(42);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('falls back to a single HTTP request when the socket is not connected', async () => {
    const fetchImpl = vi.fn(async () => new Response('ok'));
    const ms = await measureServerLatency({ pingServer: async () => null }, 'https://api.x/', fetchImpl as never);
    expect(ms).toBeGreaterThanOrEqual(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith('https://api.x/health', expect.anything());
  });

  it('returns null when both fail', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('offline');
    });
    expect(await measureServerLatency({}, 'https://api.x', fetchImpl as never)).toBeNull();
  });
});
