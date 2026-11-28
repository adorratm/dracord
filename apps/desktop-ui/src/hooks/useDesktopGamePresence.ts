import { useEffect, useRef } from 'react';
import type { ClientSettings } from '@dracord/types';
import { useAuth } from '../auth';

/** Sunucu kaydı 90 sn yaşar; yarısında tazelemek yeter */
const ACTIVITY_REFRESH_MS = 45_000;

/** Opt-in: masaüstü / Steam oyun sürecini tara ve PUT /users/me/activity */
export function useDesktopGamePresence(prefs: ClientSettings | null) {
  const { client, user } = useAuth();
  const lastApp = useRef<string | null>(null);
  const lastPutAt = useRef(0);

  useEffect(() => {
    // Varsayılan açık; yalnızca açıkça kapatıldıysa dur
    if (!user || !prefs || prefs.activity.shareDesktopActivity === false) {
      if (lastApp.current) {
        lastApp.current = null;
        void client.clearUserActivity('desktop').catch(() => undefined);
      }
      return;
    }
    const detectGames = window.dracordDesktop?.detectGames;
    if (!detectGames) return;

    let cancelled = false;
    const tick = async () => {
      try {
        const res = await detectGames();
        if (cancelled || !res.ok) return;
        const game = res.games[0];
        if (!game) {
          if (lastApp.current) {
            lastApp.current = null;
            // Sadece desktop — Spotify presence kalsın / poll yenilesin
            await client.clearUserActivity('desktop').catch(() => undefined);
          }
          return;
        }
        const payload = {
          type: 'playing' as const,
          name: game.name,
          source: 'desktop' as const,
          desktopAppId: game.appId,
          imageUrl: game.imageUrl ?? null,
          url: game.url ?? null,
          details: game.details ?? 'Masaüstü',
          expiresInSec: 90,
        };
        if (lastApp.current === game.appId) {
          // aynı oyun: 90 sn'lik kaydı yalnızca süresi dolmadan tazele (eskiden her 8 sn istek)
          if (Date.now() - lastPutAt.current < ACTIVITY_REFRESH_MS) return;
          lastPutAt.current = Date.now();
          await client.putUserActivity(payload).catch(() => undefined);
          return;
        }
        lastApp.current = game.appId;
        lastPutAt.current = Date.now();
        await client.putUserActivity(payload).catch(() => undefined);
      } catch {
        /* ignore */
      }
    };

    void tick();
    // Steam RunningAppID için 8 sn yeterli
    const id = window.setInterval(() => void tick(), 8_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [client, user, prefs, prefs?.activity.shareDesktopActivity]);
}
