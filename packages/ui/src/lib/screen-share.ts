import { gameVoiceLevel, spatialGainFor } from './game-audio';
import { shareDuckGain } from './share-ducking';

export { watchShareDucking } from './share-ducking';

/**
 * Yayına "sistem sesi" eklenirken bu uygulamanın çaldığı sohbet sesleri karışmasın.
 * Karışırsa herkes kendi sesini yankı olarak duyar ve yankı engelleyici mikrofonları kısar.
 */
export const SHARE_AUDIO_CAPTURE = { restrictOwnAudio: true } as const;
import {
  Track,
  VideoPresets,
  VideoQuality,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type Room,
  type Track as LkTrack,
  type VideoPreset,
} from 'livekit-client';
import {
  SCREEN_SHARE_VIEW_QUALITY_SPECS,
  softVolumeCurve,
  type ScreenShareViewQualityId,
} from './voice-settings';

export type ActiveScreenShare = {
  identity: string;
  displayName: string;
  isLocal: boolean;
};

export function screenShareSimulcastLayersForHeight(height: number): VideoPreset[] {
  // Daha az katman = daha az encode CPU (desktop takılma)
  if (height >= 2160) return [VideoPresets.h1080];
  if (height >= 1440) return [VideoPresets.h720];
  if (height >= 1080) return [VideoPresets.h720];
  if (height >= 720) return [VideoPresets.h360];
  return [VideoPresets.h180];
}

/** Electron IPC hatası önekini at: "Error invoking remote method 'x': Error: asıl mesaj" */
export function stripIpcErrorPrefix(msg: string): string {
  return msg.replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, '');
}

const MAC_SCREEN_PERMISSION_HINT =
  'macOS ekran kaydı izni yok. Sistem Ayarları › Gizlilik ve Güvenlik › Ekran ve Sistem Sesi Kaydı bölümünde Dracord’u aç, sonra Dracord’u tamamen kapatıp yeniden başlat.';

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac/i.test(navigator.platform || navigator.userAgent || '');
}

export function screenShareErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  const msg = stripIpcErrorPrefix(err instanceof Error ? err.message : String(err));
  // macOS: sistem (TCC) reddi — kullanıcı iptal etmedi, izin eksik
  if (/by system|failed to get sources/i.test(msg) || (isMacPlatform() && name === 'NotReadableError')) {
    return isMacPlatform() ? MAC_SCREEN_PERMISSION_HINT : 'Ekran paylaşımı sistem tarafından engellendi.';
  }
  if (
    name === 'NotAllowedError' ||
    /permission denied|notallowed|denied by user/i.test(msg)
  ) {
    return 'Ekran paylaşımı iptal edildi veya izin verilmedi. Tekrar dene; açılan pencerede sekme/pencere seçip Paylaş’a bas.';
  }
  if (name === 'NotFoundError' || /not found/i.test(msg)) {
    return 'Paylaşılacak ekran veya pencere bulunamadı.';
  }
  if (/could not start audio source|audio source|getDisplayMedia.*audio/i.test(msg)) {
    return 'Sistem sesi alınamadı; paylaşım sessiz video ile devam edebilir.';
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Ekran paylaşımı yalnızca güvenli bağlamda çalışır.';
  }
  return msg || 'Ekran paylaşımı başarısız';
}

export function isScreenShareAudioFailure(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /could not start audio source|audio source|NotReadableError|AbortError/i.test(msg);
}

export function setRemoteSourceVolume(
  participant: RemoteParticipant,
  source: Track.Source,
  level: number,
) {
  const pub = participant.getTrackPublication(source);
  const track = pub?.track as unknown as { setVolume?: (v: number) => void } | undefined;
  if (track && typeof track.setVolume === 'function') {
    // Mahalle: mikrofon sesi mesafeye göre kısılır (ekran paylaşım sesi etkilenmez)
    track.setVolume(source === Track.Source.Microphone ? level * spatialGainFor(participant.identity) : level * shareDuckGain());
  }
}

/** İzleyicinin ekran paylaşımını izlemekten çıktığı odalar */
const shareViewLeft = new WeakSet<Room>();

/** İzlemekten çıkınca yayının sesi de sussun; sunucu sesi göndermeyi keser. Yeni gelen izler için tekrar çağrılabilir. */
export function setShareViewLeft(room: Room, left: boolean): void {
  if (left) shareViewLeft.add(room);
  else shareViewLeft.delete(room);
  for (const p of room.remoteParticipants.values()) {
    const pub = p.getTrackPublication(Track.Source.ScreenShareAudio) as RemoteTrackPublication | undefined;
    if (pub && pub.isEnabled === left) pub.setEnabled(!left);
  }
}

/** Bu ses izi, izlenmeyen bir paylaşıma ait olduğu için mi kapalı? (Ses onarımı bunu geri açmamalı) */
export function isLeftShareAudio(room: Room, pub: { source: Track.Source }): boolean {
  return pub.source === Track.Source.ScreenShareAudio && shareViewLeft.has(room);
}

/**
 * Konuşan kişinin seviyesi: 1 = geldiği gibi (kişi %100, genel çıkış %100), 1'in üstü yükseltme.
 * `listenLevel`'daki pay burada yok: o eğri iki kez uygulanınca sohbet %100'de bile ~10 dB kısık çalıyordu.
 */
export function voiceLevel(outputVolume: number, personalPct: number, identity: string): number {
  return Math.max(0, outputVolume) * Math.max(0, personalPct / 100) * spatialGainFor(identity);
}

/** <audio>.volume 1'i geçemez: %100 → 0.7, %200 → 1. Yükseltme düğümü olmayan yerler (web) için. */
export function voiceElementVolume(level: number): number {
  return level <= 1 ? Math.max(0, level) * 0.7 : Math.min(1, 0.7 + (level - 1) * 0.3);
}

export function listenLevel(outputVolume: number, personalPct: number): number {
  // oyun odasında konuşmacılar oyunun altında kalmasın
  return gameVoiceLevel(softVolumeCurve(outputVolume) * softVolumeCurve(personalPct / 100));
}

let screenShareQualityFloorEl: HTMLVideoElement | null = null;
let screenShareQualityFloorTrack: LkTrack | null = null;

function ensureScreenShareQualityFloor(): HTMLVideoElement {
  if (screenShareQualityFloorEl && screenShareQualityFloorEl.isConnected) {
    return screenShareQualityFloorEl;
  }
  const el = document.createElement('video');
  el.setAttribute('aria-hidden', 'true');
  el.muted = true;
  el.playsInline = true;
  el.style.cssText =
    'position:fixed;left:-10000px;top:0;opacity:0;pointer-events:none;z-index:-1;';
  document.body.appendChild(el);
  screenShareQualityFloorEl = el;
  return el;
}

export function clearScreenShareQualityFloor() {
  const el = screenShareQualityFloorEl;
  const prev = screenShareQualityFloorTrack;
  if (el && prev) {
    try {
      prev.detach(el);
    } catch {
      /* ignore */
    }
  }
  screenShareQualityFloorTrack = null;
  if (el) {
    el.style.width = '0px';
    el.style.height = '0px';
  }
}

function bindScreenShareQualityFloor(track: LkTrack, width: number, height: number) {
  try {
    const floor = ensureScreenShareQualityFloor();
    if (screenShareQualityFloorTrack && screenShareQualityFloorTrack !== track) {
      try {
        screenShareQualityFloorTrack.detach(floor);
      } catch {
        /* ignore */
      }
    }
    floor.style.width = `${width}px`;
    floor.style.height = `${height}px`;
    track.attach(floor);
    screenShareQualityFloorTrack = track;
    void floor.play().catch(() => undefined);
  } catch {
    /* ignore */
  }
}

export function applyRemoteScreenShareViewQuality(
  pub: RemoteTrackPublication,
  qualityId: ScreenShareViewQualityId,
  opts?: { focused?: boolean },
) {
  const spec = SCREEN_SHARE_VIEW_QUALITY_SPECS[qualityId];
  const track = pub.track ?? null;
  const focused = opts?.focused !== false;

  if (qualityId === 'auto') {
    if (focused) clearScreenShareQualityFloor();
    // HIGH zorlamayı kaldır — adaptiveStream katman seçsin (CPU/bant)
    try {
      pub.setVideoQuality(VideoQuality.MEDIUM);
    } catch {
      /* ignore */
    }
    return;
  }

  const width = spec.width ?? 7680;
  const height = spec.height ?? 4320;
  if (focused && track) bindScreenShareQualityFloor(track, width, height);
  try {
    pub.setVideoDimensions({ width, height });
  } catch {
    /* ignore */
  }
}
