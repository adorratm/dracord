import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ApiError, absoluteInviteUrl, createErrorReporter, formatApiError } from './index';

describe('formatApiError', () => {
  it('never shows a proxy error page to the user', () => {
    const msg = formatApiError(502, '<!DOCTYPE html><html><title>502: Bad gateway</title></html>');
    assert.match(msg, /ulaşılamıyor/);
    assert.doesNotMatch(msg, /</);
  });
  it('hides html on other statuses too', () => {
    assert.equal(formatApiError(403, '<html>x</html>'), 'Beklenmeyen sunucu yanıtı (HTTP 403)');
  });
  it('keeps the api message', () => {
    assert.equal(formatApiError(404, '{"message":"Aktivite yok"}', { message: 'Aktivite yok' }), 'Aktivite yok');
  });
});

describe('absoluteInviteUrl', () => {
  it('completes the short form of older servers', () => {
    assert.equal(absoluteInviteUrl({ code: 'abc', url: '/invite/abc' }), 'https://dracord.com.tr/invite/abc');
  });
  it('keeps a full address', () => {
    assert.equal(absoluteInviteUrl({ code: 'abc', url: 'https://x.test/invite/abc' }), 'https://x.test/invite/abc');
  });
});

describe('error reporter', () => {
  it('skips server restarts but reports real errors', () => {
    const bodies: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      bodies.push(String(init?.body));
      return new Response('{}');
    }) as typeof fetch;
    try {
      const r = createErrorReporter({ apiUrl: 'http://x', platform: 'web' });
      r.report(new ApiError(503, 'down'));
      r.report(new Error('boom'));
      r.flush();
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(bodies.length, 1);
    assert.equal(JSON.parse(bodies[0]!).length, 1);
    assert.match(bodies[0]!, /boom/);
  });
});
