import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { loadRuntimeConfig, reportStatus, type RuntimeConfig } from './runtime-config';

export type YtMeta = {
  title: string;
  webpage_url?: string;
  duration?: number;
  thumbnail?: string;
  /** Ev relay’den gelen doğrudan CDN URL — sunucuda yt-dlp gerekmez */
  stream_url?: string;
};

export type CookiesInfo = {
  path: string | null;
  loaded: boolean;
  source: 'b64' | 'file' | null;
  /** Netscape satır sayısı (yorum hariç) */
  lineCount: number;
  /** LOGIN_INFO / PSID var mı — değer yazılmaz */
  hasLoginHints: boolean;
};

/** Başarılı çıkan player_client ('' = yt-dlp varsayılan client'ları) */
let workingExtractorArgs: string | null = null;
let workingImpersonate = false;
let workingSkipCookies = false;

/**
 * Çözülmüş parça önbelleği: meta + yt-dlp info JSON (veya relay stream URL).
 * Çalma sırasında yt-dlp `--load-info-json` ile aynı bilgiyi kullanır → ikinci kez
 * YouTube çıkarımı (JS challenge, PO token, client denemeleri) yapılmaz.
 * YouTube format URL'leri ~6 saat geçerli; 3 saatte tazele.
 */
export type Resolved = {
  meta: YtMeta;
  at: number;
  infoPath?: string;
  streamUrl?: string;
  opts?: RunOpts;
};
const INFO_TTL_MS = 3 * 60 * 60 * 1000;
const RESOLVED_MAX = 40;
const resolved = new Map<string, Resolved>();
const inflight = new Map<string, Promise<YtMeta>>();

function infoDir(): string {
  const dir = join(tmpdir(), 'dracord', 'info');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function dropResolved(key: string, keepPath?: string) {
  const r = resolved.get(key);
  if (r?.infoPath && r.infoPath !== keepPath) {
    try {
      unlinkSync(r.infoPath);
    } catch {
      /* ignore */
    }
  }
  resolved.delete(key);
}

export function rememberResolved(key: string, r: Resolved) {
  // aynı kaynak = aynı dosya adı: yeni yazılan info JSON'u silme
  dropResolved(key, r.infoPath);
  resolved.set(key, r);
  while (resolved.size > RESOLVED_MAX) {
    const oldest = resolved.keys().next().value as string;
    dropResolved(oldest);
  }
}

export function freshResolved(key: string): Resolved | null {
  const r = resolved.get(key);
  if (!r) return null;
  if (Date.now() - r.at > INFO_TTL_MS || (r.infoPath && !existsSync(r.infoPath))) {
    dropResolved(key);
    return null;
  }
  return r;
}

/** Önbellekteki çözümü at (ör. süresi dolmuş format URL'si 403 verdi) */
export function invalidateResolved(rawSource: string) {
  dropResolved(normalizeYoutubeSource(rawSource));
}

/**
 * YTDLP_EXTRACTOR_ARGS: boşlukla ayrılmış bir veya daha fazla --extractor-args değeri.
 * player_client içeren = zorlanan client; diğerleri (ör. bgutil PO token sağlayıcısı)
 * HER denemeye eklenir — eskiden yalnızca ilk denemede kullanılıyordu.
 */
export function splitExtractorEnv(raw: string | undefined): { forced: string | null; extra: string[] } {
  const parts = (raw ?? '').trim().split(/\s+/).filter(Boolean);
  let forced: string | null = null;
  const extra: string[] = [];
  for (const p of parts) {
    if (/player_client=/.test(p)) forced ??= p;
    else extra.push(p);
  }
  return { forced, extra };
}
let cookiesResolved: CookiesInfo | null = null;
/** Yönetim panelinden gelen ayar (varsa .env'yi ezer) */
let runtime: RuntimeConfig = { proxy: null, cookies: null, updatedAt: null };
let runtimeCookiesStamp: string | null = null;

async function applyRuntimeConfig(): Promise<void> {
  const next = await loadRuntimeConfig();
  const cookiesChanged = next.cookies !== runtime.cookies || next.updatedAt !== runtimeCookiesStamp;
  runtime = next;
  if (cookiesChanged) {
    runtimeCookiesStamp = next.updatedAt;
    cookiesResolved = null; // yeniden çözülsün
    workingExtractorArgs = null;
  }
}

/** Panelden yapıştırılan cookie: Netscape metni ya da base64 */
function decodeCookies(raw: string): string {
  const t = raw.trim();
  if (t.includes('\t') || t.startsWith('#')) return t;
  try {
    const d = Buffer.from(t.replace(/\s+/g, ''), 'base64').toString('utf8');
    if (d.includes('\t')) return d;
  } catch {
    /* metin olarak dene */
  }
  return t;
}

/**
 * YouTube bağlantısını tek videoya indir: karışık liste (RD…, "Mix") ve liste parametreleri
 * yt-dlp'de "This playlist type is unviewable" verir; shorts/youtu.be da düz izleme adresine çevrilir.
 */
export function normalizeYoutubeSource(source: string): string {
  const raw = source.trim();
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const watch = (id: string) => `https://www.youtube.com/watch?v=${id}`;
  const isId = (id: string | null | undefined): id is string => !!id && /^[A-Za-z0-9_-]{11}$/.test(id);
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1).split('/')[0];
    return isId(id) ? watch(id) : raw;
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return raw;
  const v = u.searchParams.get('v');
  if (isId(v)) return watch(v);
  const m = u.pathname.match(/^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})/);
  if (m) return watch(m[1]!);
  const list = u.searchParams.get('list') ?? '';
  // Mix: RD<videoId>, RDAMVM<videoId>, RDMM<videoId> … → listenin tohum videosu
  if (/^RD/.test(list)) {
    const tail = list.slice(-11);
    if (isId(tail) && list.length > 11) return watch(tail);
  }
  return raw;
}

/** Cookie varken oturumu kullanan client’lar (android_* cookie’yi yok sayıp bot duvarına düşer) */
const COOKIE_CLIENTS = [
  'youtube:player_client=tv',
  'youtube:player_client=tv_embedded',
  'youtube:player_client=web_embedded',
  'youtube:player_client=web_safari',
  'youtube:player_client=mweb',
  'youtube:player_client=web',
];

/** Cookie’siz denenecek client’lar */
const ANON_CLIENTS = [
  'youtube:player_client=android_vr,android',
  'youtube:player_client=android',
  'youtube:player_client=ios',
];

export function ytdlpBin() {
  return process.env.YTDLP_PATH || 'yt-dlp';
}

export function ffmpegBin() {
  return process.env.FFMPEG_PATH || 'ffmpeg';
}

function inspectCookiesText(text: string): { lineCount: number; hasLoginHints: boolean } {
  const data = text.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    return t.length > 0 && !t.startsWith('#') && t.includes('\t');
  });
  const blob = data.join('\n');
  const hasLoginHints =
    /\bLOGIN_INFO\b/.test(blob) ||
    /\b__Secure-1PSID\b/.test(blob) ||
    /\b__Secure-3PSID\b/.test(blob) ||
    /\bSID\b/.test(blob);
  return { lineCount: data.length, hasLoginHints };
}

function writeCookiesTemp(raw: string): string {
  const dir = join(tmpdir(), 'dracord');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, 'youtube-cookies.txt');
  writeFileSync(path, raw, { mode: 0o600 });
  return path;
}

/**
 * Cookie önceliği:
 * 1) YTDLP_COOKIES_B64 (sunucu .env — mount’taki eski stub’ı ezer)
 * 2) YTDLP_COOKIES_FILE
 */
export function ensureCookiesFile(): string | null {
  if (cookiesResolved?.path && hasUsableCookiesFile(cookiesResolved.path)) {
    return cookiesResolved.path;
  }

  if (runtime.cookies) {
    const text = decodeCookies(runtime.cookies);
    const info = inspectCookiesText(text);
    if (info.lineCount > 0) {
      const path = writeCookiesTemp(text);
      cookiesResolved = { path, loaded: true, source: 'b64', lineCount: info.lineCount, hasLoginHints: info.hasLoginHints };
      return path;
    }
    console.warn('panel cookie metninde cookie satırı yok — .env değerine dönülüyor');
  }

  const b64 = process.env.YTDLP_COOKIES_B64?.trim();
  if (b64) {
    try {
      const raw = Buffer.from(b64.replace(/\s+/g, ''), 'base64').toString('utf8');
      const info = inspectCookiesText(raw);
      if (info.lineCount === 0) {
        console.warn('YTDLP_COOKIES_B64 decoded but no cookie rows');
      } else {
        const path = writeCookiesTemp(raw);
        process.env.YTDLP_COOKIES_FILE = path;
        cookiesResolved = {
          path,
          loaded: true,
          source: 'b64',
          lineCount: info.lineCount,
          hasLoginHints: info.hasLoginHints,
        };
        return path;
      }
    } catch (e) {
      console.warn('YTDLP_COOKIES_B64 write failed', e);
    }
  }

  const existing = process.env.YTDLP_COOKIES_FILE?.trim();
  if (existing && hasUsableCookiesFile(existing)) {
    try {
      const text = readFileSync(existing, 'utf8');
      const info = inspectCookiesText(text);
      cookiesResolved = {
        path: existing,
        loaded: true,
        source: 'file',
        lineCount: info.lineCount,
        hasLoginHints: info.hasLoginHints,
      };
      return existing;
    } catch {
      return existing;
    }
  }

  cookiesResolved = {
    path: existing || null,
    loaded: false,
    source: null,
    lineCount: 0,
    hasLoginHints: false,
  };
  return null;
}

export function cookiesStatus(): CookiesInfo {
  ensureCookiesFile();
  return (
    cookiesResolved ?? {
      path: null,
      loaded: false,
      source: null,
      lineCount: 0,
      hasLoginHints: false,
    }
  );
}

function hasUsableCookiesFile(path: string): boolean {
  if (!existsSync(path)) return false;
  try {
    const text = readFileSync(path, 'utf8');
    return inspectCookiesText(text).lineCount > 0;
  } catch {
    return false;
  }
}

function isBotOrAuthError(msg: string): boolean {
  return /sign in to confirm|not a bot|cookies|login required|confirm you.re not/i.test(msg);
}

export function summarizeYtdlpError(err: string): string {
  const lines = err
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const errorLine = [...lines].reverse().find((l) => /^ERROR:/i.test(l));
  if (errorLine) {
    return errorLine.replace(/^ERROR:\s*/i, '').slice(0, 180);
  }
  const useful = [...lines]
    .reverse()
    .find(
      (l) =>
        !/^Traceback\b/i.test(l) &&
        !/^File\b/.test(l) &&
        !/^\^/.test(l) &&
        !/^during handling/i.test(l) &&
        !/^The above exception/i.test(l),
    );
  return (useful || err).slice(0, 180);
}

export type RunOpts = {
  extractorArgs: string;
  impersonate?: boolean;
  /** web/mweb için JS challenge */
  needJs?: boolean;
  /** android denemelerinde bozuk cookie’yi atla */
  skipCookies?: boolean;
};

function resolveProxy(): string | null {
  return (
    runtime.proxy ||
    process.env.YTDLP_PROXY?.trim() ||
    process.env.HTTPS_PROXY?.trim() ||
    process.env.HTTP_PROXY?.trim() ||
    null
  );
}

function buildCommonArgs(opts: RunOpts): string[] {
  const args: string[] = ['--no-playlist', '--no-warnings'];

  const proxy = resolveProxy();
  if (proxy) {
    args.push('--proxy', proxy);
  }

  if (opts.needJs) {
    args.push('--js-runtimes', process.env.YTDLP_JS_RUNTIMES?.trim() || 'node');
    args.push(
      '--remote-components',
      process.env.YTDLP_REMOTE_COMPONENTS?.trim() || 'ejs:github',
    );
  } else {
    const jsRuntimes = process.env.YTDLP_JS_RUNTIMES?.trim();
    if (jsRuntimes) args.push('--js-runtimes', jsRuntimes);
    const remoteComponents = process.env.YTDLP_REMOTE_COMPONENTS?.trim();
    if (remoteComponents) args.push('--remote-components', remoteComponents);
  }

  if (opts.impersonate) {
    const browser = process.env.YTDLP_IMPERSONATE_BROWSER?.trim() || 'chrome';
    args.push('--impersonate', browser);
  }

  if (!opts.skipCookies) {
    const cookies = ensureCookiesFile();
    if (cookies && hasUsableCookiesFile(cookies)) {
      args.push('--cookies', cookies);
    }
  }

  if (opts.extractorArgs) {
    args.push('--extractor-args', opts.extractorArgs);
  }
  for (const extra of splitExtractorEnv(process.env.YTDLP_EXTRACTOR_ARGS).extra) {
    args.push('--extractor-args', extra);
  }

  return args;
}

export function clientStrategies(): RunOpts[] {
  const hasCookies = Boolean(ensureCookiesFile() && cookiesStatus().loaded);
  const env = splitExtractorEnv(process.env.YTDLP_EXTRACTOR_ARGS);
  const forcedRaw = env.forced;
  // android_* cookie’yi yok sayıp bot duvarına düşer — cookie varken zorlamayı atla
  const forcedAndroid = forcedRaw ? /player_client=android/.test(forcedRaw) : false;
  const forced =
    forcedRaw && !(hasCookies && forcedAndroid) ? forcedRaw : null;
  if (forcedRaw && hasCookies && forcedAndroid) {
    console.warn(
      `[yt-dlp] YTDLP_EXTRACTOR_ARGS=${forcedRaw} cookie varken atlandı (android cookie kullanmaz)`,
    );
  }

  // Cookie varken tv/web* önce; android sonda veya cookie’siz
  const preferred = hasCookies
    ? [...COOKIE_CLIENTS, ...ANON_CLIENTS]
    : [...ANON_CLIENTS, ...COOKIE_CLIENTS];

  // Ek argüman (PO token) varken önce yt-dlp'nin varsayılan client'ları ('') — eski davranış
  const clients = [
    ...(forced ? [forced] : []),
    ...(env.extra.length ? [''] : []),
    ...preferred,
    ...(workingExtractorArgs !== null ? [workingExtractorArgs] : []),
  ];
  const seen = new Set<string>();
  const unique = clients.filter((c) => {
    if (seen.has(c)) return false;
    seen.add(c);
    return true;
  });

  if (workingExtractorArgs !== null && unique.includes(workingExtractorArgs)) {
    unique.splice(unique.indexOf(workingExtractorArgs), 1);
    unique.unshift(workingExtractorArgs);
  }

  const out: RunOpts[] = [];
  for (const extractorArgs of unique) {
    const needJs = /player_client=(web|mweb|web_safari)\b/.test(extractorArgs);
    const isAndroid = /player_client=android/.test(extractorArgs);

    if (hasCookies) {
      // Cookie client’larda önce cookie ile dene
      if (!isAndroid) {
        out.push({ extractorArgs, needJs });
        out.push({ extractorArgs, needJs, impersonate: true });
      } else {
        // android: cookie’siz (cookie yine de işe yaramaz)
        out.push({ extractorArgs, needJs, skipCookies: true });
        out.push({ extractorArgs, needJs, impersonate: true, skipCookies: true });
      }
    } else {
      out.push({ extractorArgs, needJs, skipCookies: true });
      out.push({ extractorArgs, needJs, impersonate: true, skipCookies: true });
    }
  }
  return out;
}

const YTDLP_TIMEOUT_MS = Number(process.env.YTDLP_TIMEOUT_MS || 90_000);

function runYtdlp(args: string[]): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve) => {
    const child = spawn(ytdlpBin(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
      resolve({ code: 1, out, err: err || `yt-dlp timeout (${YTDLP_TIMEOUT_MS}ms)` });
    }, YTDLP_TIMEOUT_MS);
    child.stdout.on('data', (d: Buffer) => {
      out += d.toString();
    });
    child.stderr.on('data', (d: Buffer) => {
      err += d.toString();
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: 1, out, err: e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

function relayBase(): string | null {
  const u = process.env.YTDLP_RELAY_URL?.trim();
  return u ? u.replace(/\/$/, '') : null;
}

async function fetchMetaViaRelay(source: string): Promise<YtMeta> {
  const base = relayBase();
  if (!base) throw new Error('no relay');
  const secret = process.env.YTDLP_RELAY_SECRET?.trim() || '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (secret) {
    headers.Authorization = `Bearer ${secret}`;
    headers['X-Relay-Secret'] = secret;
  }
  const res = await fetch(`${base}/resolve`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ url: source }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    throw new Error(String(body.error || text || `relay HTTP ${res.status}`).slice(0, 200));
  }

  // Yeni: stream_path (ev proxy). Eski: stream_url (CDN — Hetzner'de kırılır)
  const streamPath = typeof body.stream_path === 'string' ? body.stream_path : null;
  let streamUrl: string | null = null;
  if (streamPath) {
    const q = secret ? `?secret=${encodeURIComponent(secret)}` : '';
    streamUrl = `${base}${streamPath.startsWith('/') ? '' : '/'}${streamPath}${q}`;
  } else if (typeof body.stream_url === 'string') {
    streamUrl = body.stream_url;
  }
  if (!streamUrl) throw new Error('relay stream_path/stream_url yok — ev relay guncelle');

  return {
    title: String(body.title || 'Unknown'),
    webpage_url: typeof body.webpage_url === 'string' ? body.webpage_url : source,
    duration: typeof body.duration === 'number' ? body.duration : undefined,
    thumbnail: typeof body.thumbnail === 'string' ? body.thumbnail : undefined,
    stream_url: streamUrl,
  };
}

function looksLikeYoutube(source: string): boolean {
  return /youtube\.com|youtu\.be|youtubei/i.test(source) || /^[a-zA-Z0-9_-]{11}$/.test(source.trim());
}

/**
 * Metadata — proxy varsa önce yerel+proxy; relay yalnızca proxy yokken.
 * Aynı kaynak için önbellek (3 sa) ve eşzamanlı istek paylaşımı: sıradaki şarkı önceden
 * çözülünce çalmaya geçiş anlık olur.
 */
export function fetchMeta(rawSource: string, opts: { fresh?: boolean } = {}): Promise<YtMeta> {
  const source = normalizeYoutubeSource(rawSource);
  if (!opts.fresh) {
    const hit = freshResolved(source);
    if (hit) return Promise.resolve(hit.meta);
    const running = inflight.get(source);
    if (running) return running;
  }
  const p = fetchMetaUncached(source).finally(() => {
    if (inflight.get(source) === p) inflight.delete(source);
  });
  inflight.set(source, p);
  return p;
}

async function fetchMetaUncached(source: string): Promise<YtMeta> {
  await applyRuntimeConfig();
  try {
    const meta = await fetchMetaInner(source);
    void reportStatus({ ok: true, via: resolveProxy() ? 'proxy' : relayBase() ? 'relay' : 'direct' });
    return meta;
  } catch (e) {
    void reportStatus({ ok: false, error: e instanceof Error ? e.message : String(e), via: resolveProxy() ? 'proxy' : relayBase() ? 'relay' : 'direct' });
    throw e;
  }
}

async function fetchMetaInner(source: string): Promise<YtMeta> {
  ensureCookiesFile();
  const proxy = resolveProxy();
  const relay = relayBase();

  // Proxy varken ölü/eski YTDLP_RELAY_URL 120s bloklamasın
  if (relay && !proxy) {
    try {
      const meta = await fetchMetaViaRelay(source);
      console.log(`[yt-dlp] resolved via relay audio-proxy (${relay})`);
      rememberResolved(source, { meta, at: Date.now(), streamUrl: meta.stream_url });
      return meta;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[yt-dlp] relay fail: ${msg}`);
      if (looksLikeYoutube(source)) {
        throw new Error(
          `Ev relay kapali/ulasilamiyor (${msg.slice(0, 80)}). ` +
            `PC: start-yt-relay.ps1 + cloudflared; veya YTDLP_PROXY kullan ve YTDLP_RELAY_URL satırını sil.`,
        );
      }
    }
  } else if (relay && proxy) {
    console.warn('[yt-dlp] YTDLP_PROXY var — YTDLP_RELAY_URL atlandı (çakışmayı önlemek için)');
  }

  let lastErr = 'yt-dlp failed';
  const strategies = clientStrategies();

  for (const opts of strategies) {
    // -f: info JSON'da seçilecek ses formatı da hazır olsun (--load-info-json için)
    const args = ['-j', '-f', 'bestaudio/best', ...buildCommonArgs(opts), source];
    const started = Date.now();
    const { code, out, err } = await runYtdlp(args);
    if (code === 0 && out.trim()) {
      try {
        const line = out.trim().split('\n')[0]!;
        const j = JSON.parse(line) as YtMeta;
        workingExtractorArgs = opts.extractorArgs;
        workingImpersonate = Boolean(opts.impersonate);
        workingSkipCookies = Boolean(opts.skipCookies);
        const infoPath = join(infoDir(), `${createHash('sha1').update(source).digest('hex')}.json`);
        try {
          writeFileSync(infoPath, line, { mode: 0o600 });
          rememberResolved(source, { meta: j, at: Date.now(), infoPath, opts });
        } catch (e) {
          console.warn('[yt-dlp] info cache write failed', e);
        }
        console.log(
          `[yt-dlp] resolved in ${Date.now() - started}ms (${opts.extractorArgs || 'default'}${opts.impersonate ? '+impersonate' : ''})`,
        );
        return j;
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
        continue;
      }
    }
    lastErr = summarizeYtdlpError(err) || `yt-dlp failed (${code})`;
    console.warn(
      `[yt-dlp] meta fail (${opts.extractorArgs}${opts.impersonate ? '+impersonate' : ''}${opts.needJs ? '+js' : ''}${opts.skipCookies ? '+nocookie' : ''}): ${lastErr}`,
    );
    if (!isBotOrAuthError(lastErr) && !/unable to extract|requested format|nsig|sabr/i.test(lastErr)) {
      break;
    }
  }

  const c = cookiesStatus();
  if (/playlist type is unviewable|playlist does not exist/i.test(lastErr)) {
    throw new Error('Bu YouTube listesi (Mix / otomatik liste) açılamıyor — şarkının kendi bağlantısını kullan.');
  }
  if (!isBotOrAuthError(lastErr)) {
    // Proxy/cookie ile ilgisi olmayan hata: yanıltıcı ipucu ekleme
  } else if (c.loaded && !c.hasLoginHints) {
    lastErr +=
      ' — cookie dosyasında LOGIN_INFO/PSID yok; incognito + robots.txt ile yeniden export et.';
  } else if (c.loaded && !proxy && !relay) {
    lastErr +=
      ' — Hetzner YouTube engelli. Ev relay (scripts/start-yt-relay.ps1) veya YTDLP_PROXY gerekli.';
  } else if (c.loaded && proxy) {
    lastErr += ' — cookie+proxy ile de reddedildi; proxy residential mi / cookie yenile.';
  }

  throw new Error(lastErr);
}

/** PCM çıkışı: 48 kHz mono s16le. Hızlı başlangıç için kısa analiz. */
function ffmpegPcmArgs(input: string[]): string[] {
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-analyzeduration',
    '1000000',
    '-probesize',
    '512k',
    ...input,
    '-f',
    's16le',
    '-acodec',
    'pcm_s16le',
    '-ac',
    '1',
    '-ar',
    '48000',
    'pipe:1',
  ];
}

/**
 * @param rawSource önbellek anahtarı (kuyruğa eklenen bağlantı / arama)
 * @param fallbackSource önbellek yoksa yt-dlp'ye verilecek adres (ör. webpage_url)
 */
export function openPcmStream(rawSource: string, fallbackSource?: string): {
  ffmpeg: ReturnType<typeof spawn>;
  ytdlp: ReturnType<typeof spawn> | null;
  /** önbellekteki çözüm kullanıldı (başarısızsa bir kez taze çözümle tekrar denenir) */
  cached: boolean;
} {
  const source = normalizeYoutubeSource(rawSource);
  ensureCookiesFile();
  const ignorePipeErr = () => undefined;
  const hit = freshResolved(source);

  // Relay stream URL — yt-dlp’siz doğrudan ffmpeg
  if (hit?.streamUrl) {
    const ffmpeg = spawn(
      ffmpegBin(),
      ffmpegPcmArgs(['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-i', hit.streamUrl]),
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    ffmpeg.stdout?.on('error', ignorePipeErr);
    ffmpeg.on('error', ignorePipeErr);
    ffmpeg.stderr?.on('data', () => undefined);
    return { ffmpeg, ytdlp: null, cached: true };
  }

  let ytdlpArgs: string[];
  if (hit?.infoPath && hit.opts) {
    // Meta aşamasının info JSON'u: yeniden çıkarım yok, doğrudan indirme
    ytdlpArgs = ['-f', 'bestaudio/best', '-o', '-', '--quiet', ...buildCommonArgs(hit.opts), '--load-info-json', hit.infoPath];
  } else {
    const hasCookies = cookiesStatus().loaded;
    const extractorArgs =
      workingExtractorArgs ??
      splitExtractorEnv(process.env.YTDLP_EXTRACTOR_ARGS).forced ??
      (hasCookies ? COOKIE_CLIENTS[0]! : ANON_CLIENTS[0]!);
    const opts: RunOpts = {
      extractorArgs,
      impersonate: workingImpersonate || process.env.YTDLP_IMPERSONATE === '1',
      needJs: /player_client=(web|mweb|web_safari)\b/.test(extractorArgs),
      skipCookies: workingSkipCookies,
    };
    const target = fallbackSource ? normalizeYoutubeSource(fallbackSource) : source;
    ytdlpArgs = ['-f', 'bestaudio/best', '-o', '-', '--quiet', ...buildCommonArgs(opts), target];
  }

  const ytdlp = spawn(ytdlpBin(), ytdlpArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
  const ffmpeg = spawn(ffmpegBin(), ffmpegPcmArgs(['-i', 'pipe:0']), { stdio: ['pipe', 'pipe', 'pipe'] });

  ytdlp.stdout!.pipe(ffmpeg.stdin!);
  ytdlp.stdout?.on('error', ignorePipeErr);
  ffmpeg.stdin?.on('error', ignorePipeErr);
  ffmpeg.stdout?.on('error', ignorePipeErr);
  ytdlp.on('error', ignorePipeErr);
  ffmpeg.on('error', ignorePipeErr);
  ytdlp.stderr?.on('data', () => undefined);
  ffmpeg.stderr?.on('data', () => undefined);

  ytdlp.on('close', (code: number | null) => {
    if (code && code !== 0) {
      try {
        ffmpeg.stdin?.end();
      } catch {
        /* ignore */
      }
    }
  });

  return { ffmpeg, ytdlp, cached: Boolean(hit?.infoPath) };
}

export function logProcessLines(proc: ReturnType<typeof spawn>, label: string) {
  if (!proc.stderr) return;
  const rl = createInterface({ input: proc.stderr });
  rl.on('line', (line: string) => {
    if (line.trim()) console.warn(`[${label}] ${line}`);
  });
}
