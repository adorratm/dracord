const LAST_CHANNEL_KEY = 'dracord.desktop.lastChannel';
const LAST_BY_GUILD_KEY = 'dracord.desktop.lastChannelByGuild';

export function rememberChannel(guildId: string, channelId: string) {
  try {
    localStorage.setItem(LAST_CHANNEL_KEY, JSON.stringify({ guildId, channelId }));
    const raw = localStorage.getItem(LAST_BY_GUILD_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[guildId] = channelId;
    localStorage.setItem(LAST_BY_GUILD_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function readLastChannel(): { guildId: string; channelId: string } | null {
  try {
    const raw = localStorage.getItem(LAST_CHANNEL_KEY);
    return raw ? (JSON.parse(raw) as { guildId: string; channelId: string }) : null;
  } catch {
    return null;
  }
}

export function readGuildLastChannel(guildId: string): string | null {
  try {
    const raw = localStorage.getItem(LAST_BY_GUILD_KEY);
    if (!raw) return null;
    return (JSON.parse(raw) as Record<string, string>)[guildId] ?? null;
  } catch {
    return null;
  }
}

/**
 * Açılışta son ses kanalına geri dönme.
 * Son açılan kanal bir ses kanalıysa uygulama onu açınca otomatik katılıyordu: bilgisayarı
 * sabah açan kullanıcı kendini ses odasında buluyordu. Artık yalnızca seste son görülme
 * yakın zamandaysa (yeniden başlatma, güncelleme, çökme) geri dönülür.
 */
const LAST_VOICE_AT_KEY = 'dracord.desktop.lastVoiceActiveAt';
export const VOICE_RESTORE_WINDOW_MS = 60 * 60 * 1000;

export function noteVoiceActive(now = Date.now()) {
  try {
    localStorage.setItem(LAST_VOICE_AT_KEY, String(now));
  } catch {
    /* ignore */
  }
}

export function canRestoreVoice(now = Date.now()): boolean {
  try {
    const at = Number(localStorage.getItem(LAST_VOICE_AT_KEY));
    return Number.isFinite(at) && at > 0 && now - at <= VOICE_RESTORE_WINDOW_MS;
  } catch {
    return false;
  }
}

export function isVoiceLikeChannel(type: string | null | undefined): boolean {
  return type === 'VOICE' || type === 'GAME' || type === 'WATCH_PARTY';
}
