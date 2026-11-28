import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { clientStrategies, normalizeYoutubeSource, splitExtractorEnv } from './ytdlp';

const ORIGINAL = { ...process.env };
afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe('splitExtractorEnv', () => {
  it('treats a PO-token provider arg as extra, not as a forced client', () => {
    assert.deepEqual(splitExtractorEnv('youtubepot-bgutilhttp:base_url=http://bgutil-provider:4416'), {
      forced: null,
      extra: ['youtubepot-bgutilhttp:base_url=http://bgutil-provider:4416'],
    });
  });

  it('separates a forced player_client from extras', () => {
    assert.deepEqual(splitExtractorEnv('youtube:player_client=tv youtubepot-bgutilhttp:base_url=http://x:1'), {
      forced: 'youtube:player_client=tv',
      extra: ['youtubepot-bgutilhttp:base_url=http://x:1'],
    });
  });

  it('handles an empty value', () => {
    assert.deepEqual(splitExtractorEnv(undefined), { forced: null, extra: [] });
  });
});

describe('clientStrategies', () => {
  it('tries yt-dlp default clients first when only a PO-token arg is configured (previous behaviour)', () => {
    process.env.YTDLP_EXTRACTOR_ARGS = 'youtubepot-bgutilhttp:base_url=http://bgutil-provider:4416';
    delete process.env.YTDLP_COOKIES_B64;
    process.env.YTDLP_COOKIES_FILE = '/nonexistent';
    const s = clientStrategies();
    assert.equal(s[0]!.extractorArgs, '');
    // the provider arg itself is never used as a "client"
    assert.ok(!s.some((o) => o.extractorArgs.includes('bgutil')));
  });
});

describe('normalizeYoutubeSource', () => {
  it('reduces a mix link to its seed video', () => {
    assert.equal(
      normalizeYoutubeSource('https://www.youtube.com/watch?list=RDdQw4w9WgXcQ&start_radio=1'),
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
  });
});

describe('resolved info cache', () => {
  it('keeps the freshly written info file when the same song is resolved again', async () => {
    const { mkdtempSync, writeFileSync, existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const { rememberResolved, freshResolved } = await import('./ytdlp');
    const dir = mkdtempSync(join(tmpdir(), 'mb-'));
    const path = join(dir, 'a.json');
    writeFileSync(path, '{}');
    const key = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
    rememberResolved(key, { meta: { title: 'x' }, at: Date.now(), infoPath: path });
    writeFileSync(path, '{"v":2}');
    rememberResolved(key, { meta: { title: 'x' }, at: Date.now(), infoPath: path });
    assert.ok(existsSync(path));
    assert.equal(freshResolved(key)?.infoPath, path);
  });

  it('drops entries past their lifetime', async () => {
    const { rememberResolved, freshResolved } = await import('./ytdlp');
    const key = 'https://www.youtube.com/watch?v=bbbbbbbbbbb';
    rememberResolved(key, { meta: { title: 'y' }, at: Date.now() - 4 * 60 * 60 * 1000, streamUrl: 'http://x' });
    assert.equal(freshResolved(key), null);
  });
});
