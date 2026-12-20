import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sanitizeSpatial, spatialGain, type VoiceSpatialPayload } from '@dracord/types';

/**
 * D3 — Mahalle (mobil): `@dracord/ui` `useSpatialVoice` ile aynı protokol ve kazanç eğrisi.
 * Konumlar yalnız aynı kanaldakilere gider, saklanmaz. Mahalle'yi açmamış kişiler tam sesle duyulur.
 * Kazançlar VoiceSession üzerinden LiveKit izlerine uygulanır (react-native-webrtc `_setVolume`).
 */

export type SpatialClient = {
  sendVoiceSpatial(p: VoiceSpatialPayload): void;
  onVoiceSpatial(h: (p: VoiceSpatialPayload) => void): () => void;
};

export type Pos = { x: number; y: number };
type Seen = Pos & { at: number };

/** harita en-boy oranı (web ile aynı) */
export const MAHALLE_ASPECT = 16 / 10;
const KEY = 'dracord:mahalle';
const HEARTBEAT_MS = 4000;
const STALE_MS = 15_000;
const SEND_EVERY_MS = 120;

function spawn(): Pos {
  const a = Math.random() * Math.PI * 2;
  const r = 0.06 + Math.random() * 0.08;
  return { x: 0.5 + Math.cos(a) * r, y: 0.55 + Math.sin(a) * r * 0.8 };
}

export type SpatialVoice = {
  enabled: boolean;
  setEnabled: (on: boolean) => void;
  me: Pos;
  moveTo: (p: Pos) => void;
  positions: Map<string, Pos>;
  gains: Map<string, number>;
};

export function useSpatialVoice(
  client: SpatialClient | null | undefined,
  ctx: { guildId: string; channelId: string } | null,
  meId: string | null | undefined,
  participantIds: string[],
  applyGains: (gains: Map<string, number> | null) => void,
): SpatialVoice {
  const [enabled, setEnabledState] = useState(false);
  const [me, setMe] = useState<Pos>(spawn);
  const meRef = useRef(me);
  meRef.current = me;
  const [seen, setSeen] = useState<Map<string, Seen>>(new Map());
  const lastSent = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctxKey = ctx ? `${ctx.guildId}:${ctx.channelId}` : null;
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  useEffect(() => {
    void AsyncStorage.getItem(KEY)
      .then((v) => setEnabledState(v === '1'))
      .catch(() => undefined);
  }, []);

  const send = useCallback(
    (p: Pos | null) => {
      const c = ctxRef.current;
      if (!client || !c) return;
      client.sendVoiceSpatial({ guildId: c.guildId, channelId: c.channelId, x: p?.x ?? null, y: p?.y ?? null });
      lastSent.current = Date.now();
    },
    [client],
  );

  const setEnabled = useCallback(
    (on: boolean) => {
      setEnabledState(on);
      void AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => undefined);
      if (!on) send(null);
    },
    [send],
  );

  // gelen konumlar
  useEffect(() => {
    if (!client || !ctxKey) return;
    setSeen(new Map());
    return client.onVoiceSpatial((raw) => {
      const p = sanitizeSpatial(raw);
      const uid = (raw as VoiceSpatialPayload)?.userId;
      if (!p || !uid || uid === meId || `${p.guildId}:${p.channelId}` !== ctxKey) return;
      setSeen((prev) => {
        const next = new Map(prev);
        if (p.x === null || p.y === null) next.delete(uid);
        else next.set(uid, { x: p.x, y: p.y, at: Date.now() });
        return next;
      });
    });
  }, [client, ctxKey, meId]);

  // açılışta + nabız; bayatları temizle
  useEffect(() => {
    if (!enabled || !ctxKey) return;
    send(meRef.current);
    const id = setInterval(() => {
      send(meRef.current);
      const now = Date.now();
      setSeen((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [k, v] of prev) if (now - v.at > STALE_MS) (next.delete(k), (changed = true));
        return changed ? next : prev;
      });
    }, HEARTBEAT_MS);
    return () => clearInterval(id);
  }, [enabled, ctxKey, send]);

  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
    },
    [],
  );

  const moveTo = useCallback(
    (p: Pos) => {
      const c = { x: Math.min(0.98, Math.max(0.02, p.x)), y: Math.min(0.97, Math.max(0.03, p.y)) };
      setMe(c);
      meRef.current = c;
      if (!enabled) return;
      const wait = SEND_EVERY_MS - (Date.now() - lastSent.current);
      if (wait <= 0) send(c);
      else if (!pending.current) {
        pending.current = setTimeout(() => {
          pending.current = null;
          send(meRef.current);
        }, wait);
      }
    },
    [enabled, send],
  );

  const ids = participantIds.join(',');
  const positions = useMemo(() => {
    const present = new Set(ids.split(','));
    const m = new Map<string, Pos>();
    for (const [k, v] of seen) if (present.has(k)) m.set(k, { x: v.x, y: v.y });
    return m;
  }, [seen, ids]);

  const gains = useMemo(() => {
    const m = new Map<string, number>();
    for (const [k, p] of positions) m.set(k, spatialGain({ x: me.x, y: me.y / MAHALLE_ASPECT }, { x: p.x, y: p.y / MAHALLE_ASPECT }));
    return m;
  }, [positions, me]);

  const applyRef = useRef(applyGains);
  applyRef.current = applyGains;
  useEffect(() => {
    applyRef.current(enabled && ctxKey ? gains : null);
  }, [enabled, ctxKey, gains]);
  useEffect(() => () => applyRef.current(null), []);

  return { enabled, setEnabled, me, moveTo, positions, gains };
}
