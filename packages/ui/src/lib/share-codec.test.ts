import { afterEach, describe, expect, it, vi } from 'vitest';
import { probeEncode, resolveShareCodec } from './share-codec';

const cap = { width: 1920, height: 1080, frameRate: 60, maxBitrate: 6_000_000 };

function env(hw: Record<string, boolean>) {
  vi.stubGlobal('RTCRtpSender', {
    getCapabilities: () => ({ codecs: ['VP8', 'H264', 'VP9', 'AV1'].map((c) => ({ mimeType: `video/${c}` })) }),
  });
  const encodingInfo = vi.fn(async (cfg: { video: { contentType: string; scalabilityMode?: string } }) => {
    const codec = cfg.video.contentType.split('/')[1]!.split(';')[0]!.toLowerCase();
    return { supported: true, smooth: true, powerEfficient: hw[codec] ?? false };
  });
  vi.stubGlobal('navigator', { mediaCapabilities: { encodingInfo } });
  return encodingInfo;
}

afterEach(() => vi.unstubAllGlobals());

describe('resolveShareCodec', () => {
  it('uses AV1 on the GPU with temporal layers when the encoder supports them', async () => {
    const info = env({ av1: true, h264: true });
    const r = await resolveShareCodec(cap, 'av1');
    expect(r.options).toEqual({ videoCodec: 'av1', backupCodec: true, scalabilityMode: 'L1T3', simulcast: false });
    expect(r.note).toBeUndefined();
    expect(info.mock.calls[0]![0].video.scalabilityMode).toBe('L1T3');
  });

  it('uses single-layer AV1 when only that runs on the GPU (RTX 4070 Super, Chromium 152)', async () => {
    vi.stubGlobal('RTCRtpSender', {
      getCapabilities: () => ({ codecs: ['VP8', 'H264', 'VP9', 'AV1'].map((c) => ({ mimeType: `video/${c}` })) }),
    });
    vi.stubGlobal('navigator', {
      mediaCapabilities: {
        encodingInfo: async (cfg: { video: { contentType: string; scalabilityMode?: string } }) => ({
          supported: true,
          smooth: true,
          powerEfficient: cfg.video.contentType === 'video/AV1' && !cfg.video.scalabilityMode,
        }),
      },
    });
    const r = await resolveShareCodec(cap, 'av1');
    expect(r.used).toBe('av1');
    expect(r.options).toEqual({ videoCodec: 'av1', backupCodec: true, scalabilityMode: 'L1T1', simulcast: false });
    expect(r.note).toBeUndefined();
  });

  it('falls back to hardware H.264 when AV1 would be encoded on the CPU', async () => {
    env({ av1: false, h264: true });
    const r = await resolveShareCodec(cap, 'av1');
    expect(r.used).toBe('h264');
    expect(r.options).toEqual({ videoCodec: 'h264' });
    expect(r.note).toMatch(/AV1/);
  });

  it('falls back from VP9 too (NVIDIA has no VP9 encoder)', async () => {
    env({ vp9: false, h264: true });
    expect((await resolveShareCodec(cap, 'vp9')).used).toBe('h264');
  });

  it('still prefers H.264 when the browser reports no hardware encoder at all', async () => {
    env({});
    const r = await resolveShareCodec(cap, 'av1');
    expect(r.used).toBe('h264');
  });

  it('asks for H.264 with a high level so 1080p60 is not misjudged as unsupported', async () => {
    env({ h264: true });
    const probes = await probeEncode('h264', cap);
    expect(probes.length).toBe(2);
    expect(probes.every((p) => /profile-level-id=(42e034|640034)/.test(p.contentType))).toBe(true);
    expect(probes.some((p) => 'powerEfficient' in p && p.powerEfficient)).toBe(true);
  });

  it('uses VP8 when H.264 cannot be sent at all', async () => {
    env({});
    vi.stubGlobal('RTCRtpSender', { getCapabilities: () => ({ codecs: [{ mimeType: 'video/VP8' }, { mimeType: 'video/AV1' }] }) });
    const r = await resolveShareCodec(cap, 'av1');
    expect(r.used).toBe('auto');
    expect(r.options).toEqual({});
  });

  it('keeps the old behaviour when the browser cannot tell', async () => {
    vi.stubGlobal('RTCRtpSender', { getCapabilities: () => ({ codecs: [{ mimeType: 'video/AV1' }] }) });
    vi.stubGlobal('navigator', {});
    expect((await resolveShareCodec(cap, 'av1')).options).toEqual({ videoCodec: 'av1', backupCodec: true });
  });

  it('leaves automatic and H.264 untouched', async () => {
    env({});
    expect((await resolveShareCodec(cap, 'auto')).options).toEqual({});
    expect((await resolveShareCodec(cap, 'h264')).options).toEqual({ videoCodec: 'h264' });
  });
});

describe('resolution fallback', () => {
  it('shares AV1 at 1440p when the GPU cannot encode the 4K setting', async () => {
    vi.stubGlobal('RTCRtpSender', {
      getCapabilities: () => ({ codecs: ['VP8', 'H264', 'AV1'].map((c) => ({ mimeType: `video/${c}` })) }),
    });
    vi.stubGlobal('navigator', {
      mediaCapabilities: {
        encodingInfo: async (cfg: { video: { contentType: string; height: number; scalabilityMode?: string } }) => ({
          supported: true,
          smooth: true,
          powerEfficient: cfg.video.contentType === 'video/AV1' && !cfg.video.scalabilityMode && cfg.video.height <= 1440,
        }),
      },
    });
    const r = await resolveShareCodec({ width: 3840, height: 2160, frameRate: 30, maxBitrate: 20_000_000 }, 'av1');
    expect(r.used).toBe('av1');
    expect(r.capture).toEqual({ width: 2560, height: 1440, frameRate: 30, maxBitrate: 10_000_000 });
    expect(r.note).toMatch(/2560×1440/);
  });
});
