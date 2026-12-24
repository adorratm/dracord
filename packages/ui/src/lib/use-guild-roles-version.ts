import { useEffect, useState } from 'react';
import type { GuildRolesUpdatePayload } from '@dracord/types';

/** Art arda gelen rol değişikliklerini tek yenilemede topla (ms) */
const SETTLE_MS = 250;
/** Başkasını ilgilendiren değişiklikte istekler aynı ana yığılmasın (ms) */
const OTHERS_SPREAD_MS = 2_000;

/**
 * Sunucuda rol / yetki değişince ya da soket yeniden bağlanınca artan sayaç.
 * Yetki ve üye listesini yükleyen effect'lere bağımlılık olarak verilir.
 */
export function useGuildRolesVersion(
  client: {
    onGuildRolesUpdate: (h: (p: GuildRolesUpdatePayload) => void) => () => void;
    onSocketReconnect: (h: () => void) => () => void;
  },
  guildId: string | null | undefined,
  userId: string | undefined,
): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!guildId || !userId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let dueAt = Infinity;
    const bump = (delay: number) => {
      const at = Date.now() + delay;
      if (timer && at >= dueAt) return;
      if (timer) clearTimeout(timer);
      dueAt = at;
      timer = setTimeout(() => {
        timer = null;
        dueAt = Infinity;
        setVersion((v) => v + 1);
      }, delay);
    };
    const offRoles = client.onGuildRolesUpdate((p) => {
      if (p.guildId !== guildId) return;
      const mine = p.userId === userId || p.userId === null;
      bump(mine ? SETTLE_MS : SETTLE_MS + Math.random() * OTHERS_SPREAD_MS);
    });
    // Bağlantı kopukken olan değişiklik kaçmış olabilir
    const offReconnect = client.onSocketReconnect(() => bump(SETTLE_MS + Math.random() * OTHERS_SPREAD_MS));
    return () => {
      offRoles();
      offReconnect();
      if (timer) clearTimeout(timer);
    };
  }, [client, guildId, userId]);
  return version;
}
