import type { Job } from 'bullmq';
import { Worker } from 'bullmq';
import type { MusicJobPayload } from '@dracord/types';
import { MusicPlayer } from './player';
import { cookiesStatus } from './ytdlp';

const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const QUEUE = 'dracord-music';

async function main() {
  console.log('Dracord music-bot starting…');
  const cookies = cookiesStatus();
  if (cookies.loaded) {
    console.log(
      `YouTube cookies: loaded (${cookies.source} → ${cookies.path}, rows=${cookies.lineCount}, loginHints=${cookies.hasLoginHints})`,
    );
    if (!cookies.hasLoginHints) {
      console.warn(
        'YouTube cookies: LOGIN_INFO/PSID yok — oturum cookie’si eksik. Incognito→youtube.com/robots.txt→export ile yenile.',
      );
    }
  } else {
    console.warn(
      'YouTube cookies: MISSING — datacenter IP bot duvarı aşılmaz. ' +
        'YTDLP_COOKIES_B64 veya YTDLP_COOKIES_FILE ayarla (scripts/encode-youtube-cookies.ps1).',
    );
  }
  if (process.env.YTDLP_IMPERSONATE === '1') {
    console.log('yt-dlp impersonate: enabled');
  }
  const proxy =
    process.env.YTDLP_PROXY?.trim() ||
    process.env.HTTPS_PROXY?.trim() ||
    process.env.HTTP_PROXY?.trim();
  if (proxy) {
    console.log(`yt-dlp proxy: ${proxy.replace(/:[^:@/]+@/, ':****@')}`);
  }
  const relay = process.env.YTDLP_RELAY_URL?.trim();
  if (relay) {
    console.log(`yt-dlp relay: ${relay}`);
    try {
      const secret = process.env.YTDLP_RELAY_SECRET?.trim() || '';
      const headers: Record<string, string> = {};
      if (secret) {
        headers.Authorization = `Bearer ${secret}`;
        headers['X-Relay-Secret'] = secret;
      }
      const ping = await fetch(`${relay.replace(/\/$/, '')}/health`, {
        headers,
        signal: AbortSignal.timeout(8_000),
      });
      if (ping.ok) {
        console.log('yt-dlp relay: health OK');
      } else {
        console.warn(`yt-dlp relay: health HTTP ${ping.status} — tunnel/URL kontrol et`);
      }
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      console.warn(
        `yt-dlp relay: ULASILAMIYOR (${m}) — YouTube çalmaz. PC’de relay+cloudflared aç veya YTDLP_RELAY_URL güncelle.`,
      );
    }
  } else if (!proxy) {
    console.warn(
      'yt-dlp proxy/relay yok — Hetzner’de cookie yetmez. YTDLP_PROXY veya scripts/start-yt-relay.ps1',
    );
  }
  const player = new MusicPlayer();

  /**
   * Aynı ses kanalındaki bağlan/çal/atla/durdur işleri sırayla; farklı kanallar ve
   * duraklat/ses gibi anlık işler birbirini beklemez (eskiden tüm bot tek kuyruktaydı:
   * bir şarkının YouTube çözümü sürerken diğer sunucular ve "duraklat" bekliyordu).
   */
  const chains = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    const prev = chains.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    chains.set(key, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (chains.get(key) === next) chains.delete(key);
      });
    return next;
  };

  const worker = new Worker<MusicJobPayload>(
    QUEUE,
    async (job: Job<MusicJobPayload>) => {
      const p = job.data;
      console.log(`job ${job.name}`, p);
      const key = `${p.guildId}:${p.voiceChannelId}`;
      switch (p.type) {
        case 'ensure_session':
          await serial(key, () => player.ensureSession(p.guildId, p.voiceChannelId, p.textChannelId));
          break;
        case 'play_next':
          await serial(key, () => player.playCurrent(p.guildId, p.voiceChannelId, p.textChannelId));
          break;
        case 'skip':
          await serial(key, () => player.skip(p.guildId, p.voiceChannelId, p.textChannelId));
          break;
        case 'pause':
          player.setPaused(p.guildId, p.voiceChannelId, true);
          break;
        case 'resume':
          player.setPaused(p.guildId, p.voiceChannelId, false);
          break;
        case 'stop':
          await serial(key, () => player.stopSession(p.guildId, p.voiceChannelId));
          break;
        case 'set_volume':
          if (typeof p.volume === 'number') {
            player.setVolume(p.guildId, p.voiceChannelId, p.volume);
          }
          break;
        default:
          console.warn('unknown job', p);
      }
    },
    {
      connection: { url: REDIS_URL },
      // aynı kanal `serial` ile sıralı; farklı kanallar ve anlık işler paralel
      concurrency: 8,
    },
  );

  worker.on('failed', (job, err) => {
    console.error(`job failed ${job?.id}`, err);
  });

  console.log(`Listening on queue ${QUEUE}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
