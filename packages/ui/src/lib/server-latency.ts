/**
 * Ses panelindeki "sunucu ping"i. Eskiden her 4 sn'de /health'e 2 HTTP isteği atılıyordu:
 * seste olan her kullanıcı saatte ~1.800 API isteği demekti (Cloudflare'de günlük
 * on binlerce istek). Artık zaten açık olan soket üzerinden ölçülür; soket yoksa tek
 * bir HTTP isteğine düşer. Sekme gizliyken hiç ölçülmez.
 */
export const SERVER_LATENCY_INTERVAL_MS = 10_000;

type Pinger = { pingServer?: (timeoutMs?: number) => Promise<number | null> };

export async function measureServerLatency(
  client: Pinger,
  apiBase: string,
  fetchImpl: typeof fetch = fetch,
): Promise<number | null> {
  const viaSocket = client.pingServer ? await client.pingServer(4000).catch(() => null) : null;
  if (viaSocket != null) return viaSocket;
  if (!apiBase) return null;
  const clock = typeof performance !== 'undefined' ? performance : Date;
  const t0 = clock.now();
  try {
    await fetchImpl(`${apiBase.replace(/\/$/, '')}/health`, { method: 'GET', cache: 'no-store' });
    return Math.max(1, Math.round(clock.now() - t0));
  } catch {
    return null;
  }
}

/** Sekme görünür mü (gizliyken arka plan yoklamalarını atla) */
export function pageVisible(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}
