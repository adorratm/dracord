'use client';

import { measureServerLatency, pageVisible, SERVER_LATENCY_INTERVAL_MS } from '@dracord/ui/server-latency';
import type { VoiceParticipant } from '@dracord/ui';
import { SHARE_AUDIO_CAPTURE, watchShareDucking, isLeftShareAudio, isScreenShareAudioFailure, listenLevel, setRemoteSourceVolume, voiceElementVolume, voiceLevel, setShareViewLeft } from '@dracord/ui/screen-share';
import {
  gameVoiceLevel,
  onGameFrameChange,
  reportVoiceActivity,
  RnnoiseTrackProcessor,
  applyCameraBackground,
  useCameraBackground,
  type CameraTrackLike,
  type TrackProcessorsModule,
  isRnnoiseSupported,
  loadNoiseEngine,
  usePushToTalk,
  useVoiceInputSettings,
  resolveShareCodec,
} from '@dracord/ui';
import { SocketEvents, connectVoiceWithFallback, voiceUrlCandidates } from '@dracord/sdk';
import { DRACORD_BOT_USER_ID, type VoiceTakeoverPayload } from '@dracord/types';
import {
  LocalTrack,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
  VideoQuality,
  type AudioCaptureOptions,
  type LocalAudioTrack,
  type LocalParticipant,
  type LocalTrackPublication,
  type RemoteParticipant,
  type RemoteTrackPublication,
  type TrackPublishOptions,
  type VideoPreset,
} from 'livekit-client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/components/AuthProvider';
import { MicGainProcessor } from '@/lib/mic-gain-processor';
import { playUiTone } from '@/lib/sounds';
import {
  clearActiveVoice,
  readActiveVoice,
  saveActiveVoice,
} from '@/lib/voice-session-storage';
import {
  createTabId,
  openVoiceTabChannel,
  postVoiceTabMessage,
  type VoiceTabMessage,
} from '@/lib/voice-tab-sync';
import {
  NSFW_RESHARE_COOLDOWN_MS,
  NSFW_SAMPLE_INTERVAL_MS,
  nsfwBlockMessage,
  startNsfwTrackMonitor,
  type NsfwMonitorHandle,
} from '@/lib/nsfw-screen-guard';
import {
  audioBitrateToMaxBitrate,
  loadVoiceAudioSettings,
  micVolumeToPresenceDb,
  normalizeBitrateKbps,
  normalizeScreenShareFps,
  normalizeScreenShareResolution,
  normalizeScreenShareViewQuality,
  saveVoiceAudioSettings,
  screenShareCaptureResolution,
  SCREEN_SHARE_VIEW_QUALITY_SPECS,
  softVolumeCurve,
  type ScreenShareFps,
  type ScreenShareResolutionId,
  type ScreenShareViewQualityId,
  type VoiceAudioSettings,
  type VoiceBitrateKbps,
} from '@/lib/voice-settings';
import {
  loadParticipantVolumes,
  loadScreenShareVolumes,
  saveParticipantVolumes,
  saveScreenShareVolumes,
} from '@/lib/participant-volumes';

type LocalVideoTrackLike = { setDegradationPreference?: (p: RTCDegradationPreference) => Promise<void> | void };
export interface ActiveScreenShare {
  identity: string;
  displayName: string;
  isLocal: boolean;
}

interface VoiceSessionValue {
  /** Etkin LiveKit odası (uzak kontrol veri kanalı vb.) */
  room: Room | null;
  /** A8 — push-to-talk mode is on / the key is held right now */
  pushToTalk: boolean;
  pttHeld: boolean;
  voiceChannelId: string | null;
  voiceGuildId: string | null;
  connected: boolean;
  /** Bu sekme LiveKit lideri mi (çoklu sekmede / cihazda yalnızca biri true) */
  isVoiceLeader: boolean;
  /** Ses başka sekme veya cihazda; bu istemci dinlemiyor */
  voiceOnOtherTab: boolean;
  /** voiceOnOtherTab iken aktif platform: web | desktop | mobile */
  voiceElsewherePlatform: string | null;
  /** LiveKit’i bu sekme/cihaza geri al (presence kalır) */
  reclaimVoice: () => Promise<void>;
  /** WebRTC RTT (ping), ms */
  latencyMs: number | null;
  /** API/sunucu HTTP RTT, ms */
  serverLatencyMs: number | null;
  muted: boolean;
  deafened: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  activeScreenShare: ActiveScreenShare | null;
  /** Odadaki tüm aktif ekran paylaşımları */
  availableScreenShares: ActiveScreenShare[];
  /** İzleyici ekran görünümü duraklatıldı (publish devam eder) */
  screenShareViewPaused: boolean;
  focusScreenShare: (identity: string) => void;
  /** İzlemeyi durdur (paylaşımı kapatmaz) */
  pauseScreenShareView: () => void;
  /** İzlemeye devam et */
  resumeScreenShareView: () => void;
  setScreenVideoElement: (el: HTMLVideoElement | null) => void;
  /** Odaktaki ekran paylaşımının WebRTC istatistikleri (istatistik katmanı) */
  getScreenShareStats: () => Promise<RTCStatsReport | undefined>;
  setCameraVideoElement: (identity: string, el: HTMLVideoElement | null) => void;
  participants: VoiceParticipant[];
  participantVolumes: Record<string, number>;
  /** Ekran paylaşımı (sistem) sesi — mikrofondan bağımsız, 0–100 */
  screenShareVolumes: Record<string, number>;
  error: string | null;
  /** Tarayıcı autoplay engeli — kullanıcı jesti ile unlockAudio çağır */
  audioPlaybackBlocked: boolean;
  unlockAudio: () => Promise<void>;
  noiseCancellation: boolean;
  noiseNote: string | null;
  audioSettings: VoiceAudioSettings;
  audioInputDevices: MediaDeviceInfo[];
  audioOutputDevices: MediaDeviceInfo[];
  videoInputDevices: MediaDeviceInfo[];
  refreshAudioDevices: (requestPermissions?: boolean) => Promise<void>;
  setInputDevice: (deviceId: string) => Promise<void>;
  setOutputDevice: (deviceId: string) => Promise<void>;
  setVideoDevice: (deviceId: string) => Promise<void>;
  setMicVolume: (volume: number) => void;
  setOutputVolume: (volume: number) => void;
  setAudioBitrate: (kbps: VoiceBitrateKbps) => Promise<void>;
  /** Ekran paylaşımı çözünürlüğü (kişisel; paylaşımdayken yeniden başlatır) */
  setScreenShareResolution: (id: ScreenShareResolutionId) => Promise<void>;
  setScreenShareFps: (fps: ScreenShareFps) => Promise<void>;
  /** İzleyici yayın kalitesi (kişisel; anında uygulanır) */
  setScreenShareViewQuality: (id: ScreenShareViewQualityId) => void;
  /** Uzak kontrol aktifken izlenen yayını en yüksek kaliteye zorla (ayarı değiştirmez) */
  setRemoteControlQualityBoost: (on: boolean) => void;
  /** Paylaşan: kontrol edilirken metin netliği önceliği */
  setRemoteControlSharerDetail: (on: boolean) => void;
  /** Uygunsuz içerik engeli (ekran/kamera + izleme); varsayılan açık */
  setNsfwContentFilter: (enabled: boolean) => void;
  setParticipantVolume: (identity: string, volume: number) => void;
  getParticipantVolume: (identity: string) => number;
  /** Yerel mute toggle — sadece bu istemci; volume 0 / önceki seviye */
  toggleLocalMuteParticipant: (identity: string) => void;
  isLocalMutedParticipant: (identity: string) => boolean;
  setScreenShareVolume: (identity: string, volume: number) => void;
  getScreenShareVolume: (identity: string) => number;
  join: (
    channelId: string,
    guildId: string,
    opts?: { password?: string },
  ) => Promise<void>;
  /** iOS: tıklama jesti içinde mikrofon izni al (join öncesi / API await öncesi) */
  prepareMicrophone: () => Promise<void>;
  leave: () => string | null;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => Promise<void>;
  /** Mutlak mute — AFK giriş/çıkış için (toggle yarışı yok) */
  setMute: (muted: boolean) => Promise<void>;
  /** Mutlak deafen — açılınca mic de açılır, kapanınca mic de kapanır */
  setDeafen: (deafened: boolean) => Promise<void>;
  /** AFK kanalı: zorla mute+deafen, toggle’lar yok sayılır, kimse duyulmaz */
  setAfkSilence: (enabled: boolean) => void;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  toggleNoiseCancellation: () => Promise<void>;
}

const VoiceSessionContext = createContext<VoiceSessionValue | null>(null);

function metaFromParticipant(p: { metadata?: string }): {
  avatarUrl: string | null;
  isBot: boolean;
} {
  if (!p.metadata) return { avatarUrl: null, isBot: false };
  try {
    const parsed = JSON.parse(p.metadata) as {
      avatarUrl?: string | null;
      isBot?: boolean;
    };
    return {
      avatarUrl: parsed.avatarUrl ?? null,
      isBot: Boolean(parsed.isBot),
    };
  } catch {
    return { avatarUrl: null, isBot: false };
  }
}

function participantFromRemote(p: RemoteParticipant): VoiceParticipant {
  const audioPub = p.getTrackPublication(Track.Source.Microphone);
  const cameraPub = p.getTrackPublication(Track.Source.Camera);
  const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
  const meta = metaFromParticipant(p);
  // Yayın yokken muted varsayma — aksi halde Track flicker’da herkes “mute”e yapışır
  const muted = audioPub ? Boolean(audioPub.isMuted) : false;
  return {
    id: p.identity,
    displayName: p.name || p.identity,
    avatarUrl: meta.avatarUrl,
    muted,
    speaking: !muted && p.isSpeaking,
    camera: Boolean(cameraPub?.track && !cameraPub.isMuted),
    video: Boolean(screenPub?.track),
    isBot: meta.isBot || p.identity === 'system-dracord-bot',
  };
}

function participantFromLocal(p: LocalParticipant, muted: boolean): VoiceParticipant {
  const cameraPub = p.getTrackPublication(Track.Source.Camera);
  const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
  const meta = metaFromParticipant(p);
  return {
    id: p.identity,
    displayName: p.name || p.identity,
    avatarUrl: meta.avatarUrl,
    muted,
    speaking: p.isSpeaking,
    camera: Boolean(cameraPub?.track && !cameraPub.isMuted),
    video: Boolean(screenPub?.track),
    isBot: meta.isBot,
  };
}

function getMicTrack(room: Room): LocalAudioTrack | undefined {
  const pub = room.localParticipant.getTrackPublication(Track.Source.Microphone);
  const track = pub?.track;
  return track && track.kind === 'audio' ? (track as LocalAudioTrack) : undefined;
}

function voiceAudioCaptureOptions(settings: VoiceAudioSettings): AudioCaptureOptions {
  return {
    echoCancellation: true,
    noiseSuppression: true,
    // Masaüstü ve mobille aynı: kapalıyken web'den konuşan ~20 dB kısık duyuluyordu.
    // Ani yükselmeleri MicGainProcessor'daki limiter tutar.
    autoGainControl: true,
    // sampleRate sabitleme bazı mobil tarayıcılarda constraint hatası verir
    deviceId: settings.inputDeviceId || undefined,
  };
}

function voiceAudioPublishOptions(kbps: number): TrackPublishOptions {
  return {
    audioPreset: { maxBitrate: audioBitrateToMaxBitrate(kbps) },
    dtx: false,
  };
}

/** Publisher PeerConnection üzerinden anlık RTT (ms) — medya yolu öncelikli. */
async function readPublisherRttMs(room: Room): Promise<number | null> {
  const samples: number[] = [];
  const push = (ms: number | undefined) => {
    if (ms != null && Number.isFinite(ms) && ms >= 0 && ms < 5000) {
      samples.push(ms);
    }
  };
  try {
    for (const pub of room.localParticipant.trackPublications.values()) {
      const track = pub.track;
      if (!(track instanceof LocalTrack) || !track.sender) continue;
      const report = await track.sender.getStats();
      report.forEach((stat) => {
        // Medya RTT (daha doğru) — önce bunu tercih et
        if (stat.type === 'remote-inbound-rtp') {
          const rtt = (stat as { roundTripTime?: number }).roundTripTime;
          if (typeof rtt === 'number') push(rtt * 1000);
        }
        if (stat.type === 'candidate-pair') {
          const pair = stat as RTCIceCandidatePairStats & {
            selected?: boolean;
            state?: string;
          };
          const active =
            pair.state === 'succeeded' && (pair.nominated || pair.selected);
          if (active && typeof pair.currentRoundTripTime === 'number') {
            push(pair.currentRoundTripTime * 1000);
          }
        }
      });
    }
    // PC düzeyinde de dene (track sender yoksa)
    if (samples.length === 0) {
      const engine = (
        room as unknown as {
          engine?: {
            pcManager?: {
              publisher?: { getStats?: () => Promise<RTCStatsReport> };
            };
          };
        }
      ).engine;
      const pcStats = await engine?.pcManager?.publisher?.getStats?.();
      pcStats?.forEach((stat) => {
        if (stat.type === 'remote-inbound-rtp') {
          const rtt = (stat as { roundTripTime?: number }).roundTripTime;
          if (typeof rtt === 'number') push(rtt * 1000);
        }
        if (stat.type === 'candidate-pair') {
          const pair = stat as RTCIceCandidatePairStats & {
            selected?: boolean;
            state?: string;
          };
          if (
            pair.state === 'succeeded' &&
            (pair.nominated || pair.selected) &&
            typeof pair.currentRoundTripTime === 'number'
          ) {
            push(pair.currentRoundTripTime * 1000);
          }
        }
      });
    }
  } catch {
    // ignore
  }
  if (!samples.length) return null;
  // En düşük geçerli örnek (ICE STUN spike’larını ele)
  return Math.max(1, Math.round(Math.min(...samples)));
}

function applyDeafen(room: Room, deafened: boolean) {
  room.remoteParticipants.forEach((p) => {
    p.audioTrackPublications.forEach((pub) => {
      try {
        pub.setEnabled(!deafened && !isLeftShareAudio(room, pub));
      } catch {
        // ignore
      }
    });
  });
}

/**
 * Uzak ses için tek HTMLAudioElement tut.
 * track.attach() her çağrıda YENİ element üretir → birikince faz kayması / robotik ses.
 */
function ensureSingleRemoteAudioElement(track: Track, identity: string) {
  const audioEls = track.attachedElements.filter(
    (el): el is HTMLAudioElement => el instanceof HTMLAudioElement,
  );
  // Fazladan elementleri kaldır (üst üste çalma = robotik / metalik)
  for (const extra of audioEls.slice(1)) {
    try {
      track.detach(extra);
    } catch {
      // ignore
    }
  }
  let el = audioEls[0];
  if (!el) {
    el = track.attach() as HTMLAudioElement;
  }
  el.setAttribute('data-lk-remote-audio', identity);
  el.autoplay = true;
  if (el.paused) {
    void el.play().catch(() => undefined);
  }
}

/** Deafen kapalıyken uzak ses aboneliklerini yeniden aç (hayalet sessizlik) */
function ensureRemoteAudioReceiving(room: Room, deafened: boolean) {
  if (deafened) {
    applyDeafen(room, true);
    return;
  }
  room.remoteParticipants.forEach((p) => {
    p.audioTrackPublications.forEach((pub) => {
      if (isLeftShareAudio(room, pub)) return;
      try {
        if (!pub.isEnabled) pub.setEnabled(true);
      } catch {
        // ignore
      }
      const track = pub.track;
      if (!track || track.kind !== Track.Kind.Audio) return;
      try {
        ensureSingleRemoteAudioElement(track, p.identity);
      } catch {
        // ignore
      }
    });
  });
}



/**
 * LiveKit adaptiveStream, istenen boyuttan küçük görünen elemana göre kaliteyi düşürür.
 * Manuel kalitede gizli bir "floor" video ile gözlemi hedef çözünürlüğe çekeriz.
 */
let screenShareQualityFloorEl: HTMLVideoElement | null = null;
let screenShareQualityFloorTrack: Track | null = null;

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

function clearScreenShareQualityFloor() {
  const el = screenShareQualityFloorEl;
  const prev = screenShareQualityFloorTrack;
  if (el && prev) {
    try {
      prev.detach(el);
    } catch {
      // ignore
    }
  }
  screenShareQualityFloorTrack = null;
  if (el) {
    el.style.width = '0px';
    el.style.height = '0px';
  }
}

function bindScreenShareQualityFloor(track: Track, width: number, height: number) {
  if (typeof document === 'undefined') return;
  try {
    const floor = ensureScreenShareQualityFloor();
    if (screenShareQualityFloorTrack && screenShareQualityFloorTrack !== track) {
      try {
        screenShareQualityFloorTrack.detach(floor);
      } catch {
        // ignore
      }
    }
    floor.style.width = `${width}px`;
    floor.style.height = `${height}px`;
    track.attach(floor);
    screenShareQualityFloorTrack = track;
    void floor.play().catch(() => undefined);
  } catch {
    // ignore
  }
}

function applyRemoteScreenShareViewQuality(
  pub: RemoteTrackPublication,
  qualityId: ScreenShareViewQualityId,
  opts?: { focused?: boolean },
) {
  const spec = SCREEN_SHARE_VIEW_QUALITY_SPECS[qualityId];
  const track = pub.track ?? null;
  const focused = opts?.focused !== false;

  if (qualityId === 'auto') {
    if (focused) clearScreenShareQualityFloor();
    // setVideoQuality, requestedVideoDimensions'ı temizler → adaptiveStream devralır
    try {
      pub.setVideoQuality(VideoQuality.HIGH);
    } catch {
      // ignore
    }
    return;
  }

  const width = spec.width ?? 7680;
  const height = spec.height ?? 4320;

  // Yerel paylaşımda gizli ikinci video yeşil/ghost artefaktına yol açabiliyor
  if (focused && track && !(track as { isLocal?: boolean }).isLocal) {
    bindScreenShareQualityFloor(track, width, height);
  }

  try {
    pub.setVideoDimensions({ width, height });
  } catch {
    // ignore
  }
}

/** Ana katmana ek simulcast katmanları (en fazla 2; düşük → yüksek) */
function screenShareSimulcastLayersForHeight(height: number): VideoPreset[] {
  if (height >= 2160) return [VideoPresets.h720, VideoPresets.h1080];
  if (height >= 1440) return [VideoPresets.h720, VideoPresets.h1080];
  if (height >= 1080) return [VideoPresets.h360, VideoPresets.h720];
  if (height >= 720) return [VideoPresets.h360];
  return [VideoPresets.h180];
}

/** Mikrofon ve yayın sesini ayrı uygula (participant.setVolume hepsini birleştirir). */
function applyOutputVolume(
  room: Room,
  outputVolume: number,
  personalVolumes?: Map<string, number>,
  screenShareVolumes?: Map<string, number>,
) {
  room.remoteParticipants.forEach((p) => {
    const micPct = personalVolumes?.get(p.identity) ?? 100;
    const sharePct = screenShareVolumes?.get(p.identity) ?? 100;
    applyVoiceVolume(p, outputVolume, micPct);
    setRemoteSourceVolume(
      p,
      Track.Source.ScreenShareAudio,
      listenLevel(outputVolume, sharePct),
    );
  });
}

/** Web'de konuşan seviyesi; müzik botu eski (paylı) seviyesinde kalır */
function applyVoiceVolume(p: RemoteParticipant, outputVolume: number, pct: number) {
  const level =
    p.identity === DRACORD_BOT_USER_ID
      ? listenLevel(outputVolume, Math.min(100, pct))
      : voiceElementVolume(voiceLevel(outputVolume, pct, p.identity));
  const track = p.getTrackPublication(Track.Source.Microphone)?.track as
    | { setVolume?: (v: number) => void }
    | undefined;
  track?.setVolume?.(level);
}

function clampVol(v: number) {
  if (Number.isNaN(v)) return 1;
  return Math.min(2, Math.max(0, v));
}

function screenShareErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === 'NotAllowedError' ||
    /permission denied|notallowed|denied by user/i.test(msg)
  ) {
    return 'Ekran paylaşımı iptal edildi veya tarayıcı izin vermedi. Tekrar tıkla; açılan pencerede bir sekme/pencere seçip “Paylaş”a bas.';
  }
  if (name === 'NotFoundError' || /not found/i.test(msg)) {
    return 'Paylaşılacak ekran veya pencere bulunamadı.';
  }
  if (/could not start audio source|audio source|getDisplayMedia.*audio/i.test(msg)) {
    return 'Sistem sesi alınamadı; paylaşım sessiz video ile devam edebilir. Tekrar dene veya tarayıcıda “sekme sesini paylaş”ı işaretle.';
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Ekran paylaşımı yalnızca güvenli bağlamda (localhost veya HTTPS) çalışır.';
  }
  return msg || 'Ekran paylaşımı başarısız';
}


function isIOSWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  // iPhone/iPad/iPod + iPadOS desktop UA
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/** join() içindeki izin denemesi bu süre geçerli sayılır (ms) */
const MIC_READY_TTL_MS = 30_000;

function micPermissionErrorMessage(err: unknown): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: string }).name)
      : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    if (isIOSWebKit()) {
      return 'Mikrofon açılamadı, dinleyici olarak bağlandın. İzin zaten açıksa tarayıcıyı tamamen kapatıp yeniden aç (Safari bazen izni görmüyor). Değilse Ayarlar → Uygulamalar → Safari (veya Chrome) → Mikrofon’dan izin ver, sonra mikrofon düğmesine dokun.';
    }
    return 'Mikrofon izni kapalı, dinleyici olarak bağlandın. Tarayıcı ayarlarından Dracord için mikrofonu aç, sonra mikrofon düğmesine bas.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Mikrofon bulunamadı. Bir mikrofon bağla ve tekrar dene.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Mikrofon başka bir uygulama tarafından kullanılıyor olabilir.';
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Mikrofon yalnızca HTTPS (veya localhost) üzerinde çalışır.';
  }
  return err instanceof Error ? err.message : 'Mikrofon izni alınamadı';
}

/**
 * Mikrofon izni — iOS WebKit’te mutlaka kullanıcı jesti (click/touch) içinde çağrılmalı.
 * Navigasyon / await arkasından çağrılırsa izin penceresi anında kapanır.
 */
async function ensureMicrophonePermission(): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Bu tarayıcı mikrofon erişimini desteklemiyor');
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    throw Object.assign(new Error('Güvenli bağlam gerekli'), { name: 'NotAllowedError' });
  }

  // iOS’ta Permissions API mikrofon için güvenilir değil; doğrudan getUserMedia
  if (!isIOSWebKit()) {
    try {
      const status = await navigator.permissions?.query?.({
        name: 'microphone' as PermissionName,
      });
      if (status?.state === 'denied') {
        throw Object.assign(new Error('Mikrofon izni reddedildi'), {
          name: 'NotAllowedError',
        });
      }
      if (status?.state === 'granted') return;
    } catch (err) {
      if (
        err &&
        typeof err === 'object' &&
        'name' in err &&
        (err as { name: string }).name === 'NotAllowedError'
      ) {
        throw err;
      }
    }
  }

  // Basit constraint — iOS’ta karmaşık audio constraints prompt’u bozabiliyor
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: false,
  });
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function cameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === 'NotAllowedError' ||
    /permission denied|notallowed|denied by user/i.test(msg)
  ) {
    return 'Kamera izni reddedildi. Tarayıcı ayarlarından kamera erişimine izin ver.';
  }
  if (name === 'NotFoundError' || /not found|requested device not found/i.test(msg)) {
    return 'Kamera bulunamadı. Bağlı bir webcam olduğundan emin ol.';
  }
  if (name === 'NotReadableError' || /could not start|in use/i.test(msg)) {
    return 'Kamera başka bir uygulama tarafından kullanılıyor olabilir.';
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Kamera yalnızca güvenli bağlamda (localhost veya HTTPS) çalışır.';
  }
  return msg || 'Kamera açılamadı';
}

export function VoiceSessionProvider({ children }: { children: ReactNode }) {
  const { client, user } = useAuth();
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  const [voiceGuildId, setVoiceGuildId] = useState<string | null>(null);

  const roomRef = useRef<Room | null>(null);
  const deepFilterActiveRef = useRef(false);
  const clarityRef = useRef<{ setPresenceGainDb: (db: number) => void } | null>(null);
  const micGainRef = useRef<MicGainProcessor | null>(null);
  const deafenedRef = useRef(false);
  const afkSilenceRef = useRef(false);
  const knownPeersRef = useRef(new Set<string>());
  const screenTrackRef = useRef<Track | null>(null);
  const screenVideoElRef = useRef<HTMLVideoElement | null>(null);
  /** Kullanıcının seçtiği ekran paylaşımı; '__none__' = bilerek izleme yok */
  const focusedScreenShareIdRef = useRef<string | null>(null);
  const activeScreenShareIdRef = useRef<string | null>(null);
  const screenShareViewPausedRef = useRef(false);
  const preMuteVolumesRef = useRef<Map<string, number>>(new Map());
  const cameraTracksRef = useRef<Map<string, Track>>(new Map());
  const cameraElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const mutedRef = useRef(false);
  /** A8 — voice activity / push-to-talk */
  const [voiceInput] = useVoiceInputSettings();
  const voiceInputRef = useRef(voiceInput);
  voiceInputRef.current = voiceInput;
  const pttHeldRef = useRef(false);
  const [pttHeld, setPttHeld] = useState(false);
  /** push-to-talk gate: always open in voice-activity mode, otherwise only while the key is held */
  const pttGateOpen = useCallback(() => voiceInputRef.current.mode === 'voice' || pttHeldRef.current, []);
  const channelIdRef = useRef<string | null>(null);
  const guildIdRef = useRef<string | null>(null);
  const audioSettingsRef = useRef<VoiceAudioSettings>(loadVoiceAudioSettings());
  const participantVolumesRef = useRef<Map<string, number>>(new Map());
  const screenShareVolumesRef = useRef<Map<string, number>>(new Map());
  const restoringRef = useRef(false);
  /** Mikrofonun jest içinde en son başarıyla açıldığı an */
  const micReadyAtRef = useRef(0);
  const intentionalLeaveRef = useRef(false);
  const rejoinTimerRef = useRef<number | null>(null);
  const rejoinAttemptRef = useRef(0);
  /** Son "tüm guild seslerinden çık" (channelId:null) gönderimimiz — kanal değiştirirken
   *  sunucunun yeni kanaldan da çıkardığı yankıyı "atıldın" sanmamak için. */
  const selfLeaveAllAtRef = useRef(0);
  const emitLeaveAll = (guildId: string) => {
    selfLeaveAllAtRef.current = Date.now();
    client.emitVoiceState({ guildId, channelId: null });
  };
  /** Liderlik başka sekmeye geçerken presence’ı bırakma */
  const transferringLeadershipRef = useRef(false);
  /** getDisplayMedia picker / paylaşım kurulumu sırasında liderlik ve devicechange’i kilitle */
  const screenShareBusyRef = useRef(false);
  /** Bu oturumda en az bir kez LiveKit’e bağlanıldı — reconnect fail’de odayı boşaltma */
  const hadConnectedRef = useRef(false);
  /** Soft fail sonrası tek seferlik oda yeniden kurma */
  const softReconnectPendingRef = useRef(false);
  const [roomEpoch, setRoomEpoch] = useState(0);
  const voicePasswordRef = useRef<string | undefined>(undefined);
  const tabIdRef = useRef(createTabId());
  const voiceBcRef = useRef<BroadcastChannel | null>(null);
  const isLeaderRef = useRef(true);
  const nsfwShareMonitorRef = useRef<NsfwMonitorHandle | null>(null);
  const nsfwCameraMonitorRef = useRef<NsfwMonitorHandle | null>(null);
  const nsfwCooldownUntilRef = useRef(0);
  /** TrustedGuild veya ALLOW_CLIENT_NSFW_OFF — aksi halde filtre kapatılamaz */
  const nsfwClientOffAllowedRef = useRef(false);
  /** Guild safety floor — nsfwjs eşikleri */
  const nsfwThresholdRef = useRef<number | null>(null);

  const [connected, setConnected] = useState(false);
  const [isVoiceLeader, setIsVoiceLeader] = useState(true);
  const [voiceOnOtherTab, setVoiceOnOtherTab] = useState(false);
  const [voiceElsewherePlatform, setVoiceElsewherePlatform] = useState<string | null>(
    null,
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [serverLatencyMs, setServerLatencyMs] = useState<number | null>(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const screenSharingRef = useRef(false);
  screenSharingRef.current = screenSharing;
  const [activeScreenShare, setActiveScreenShare] = useState<ActiveScreenShare | null>(null);
  const [availableScreenShares, setAvailableScreenShares] = useState<ActiveScreenShare[]>([]);
  const [screenShareViewPaused, setScreenShareViewPaused] = useState(false);
  const [participants, setParticipants] = useState<VoiceParticipant[]>([]);
  const [participantVolumes, setParticipantVolumes] = useState<Record<string, number>>({});
  const [screenShareVolumes, setScreenShareVolumes] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false);
  const [noiseCancellation, setNoiseCancellation] = useState(false);
  const [noiseNote, setNoiseNote] = useState<string | null>(null);
  const [audioSettings, setAudioSettings] = useState<VoiceAudioSettings>(() =>
    loadVoiceAudioSettings(),
  );
  const [audioInputDevices, setAudioInputDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoInputDevices, setVideoInputDevices] = useState<MediaDeviceInfo[]>([]);

  mutedRef.current = muted;
  channelIdRef.current = voiceChannelId;
  guildIdRef.current = voiceGuildId;

  useEffect(() => {
    // Ses kanalı yoksa kişisel tercih serbest (DM / ayarlar ekranı)
    if (!voiceGuildId) {
      nsfwClientOffAllowedRef.current = true;
      nsfwThresholdRef.current = null;
      return;
    }
    let cancelled = false;
    void client
      .getGuildSafetyPolicy(voiceGuildId)
      .then((p) => {
        if (cancelled) return;
        nsfwClientOffAllowedRef.current = Boolean(
          p.clientNsfwOffAllowed || p.trusted,
        );
        nsfwThresholdRef.current =
          typeof p.nsfwThreshold === 'number' ? p.nsfwThreshold : null;
        if (!nsfwClientOffAllowedRef.current && !audioSettingsRef.current.nsfwContentFilter) {
          persistAudio({ ...audioSettingsRef.current, nsfwContentFilter: true });
        }
      })
      .catch(() => {
        // Politika okunamazsa güvenli tarafta kal
        nsfwClientOffAllowedRef.current = false;
        nsfwThresholdRef.current = null;
      });
    return () => {
      cancelled = true;
    };
  }, [voiceGuildId, client]);
  isLeaderRef.current = isVoiceLeader;
  audioSettingsRef.current = audioSettings;

  useEffect(() => {
    client.setVoiceClient(client.getVoiceClientId(), 'web');
  }, [client]);

  const yieldLiveKitLeadership = useCallback((platform?: string | null) => {
    // Ekran paylaşımı / picker açıkken liderliği bırakma — oda + presence düşmesin
    if (screenSharingRef.current || screenShareBusyRef.current) {
      return;
    }
    transferringLeadershipRef.current = true;
    setIsVoiceLeader(false);
    setVoiceOnOtherTab(true);
    setVoiceElsewherePlatform(platform ?? 'web');
    window.setTimeout(() => {
      transferringLeadershipRef.current = false;
    }, 2500);
  }, []);

  const claimVoiceLeadership = useCallback((channelId: string, guildId: string) => {
    setIsVoiceLeader(true);
    setVoiceOnOtherTab(false);
    setVoiceElsewherePlatform(null);
    postVoiceTabMessage(voiceBcRef.current, {
      type: 'claim',
      tabId: tabIdRef.current,
      channelId,
      guildId,
      at: Date.now(),
    });
  }, []);

  const reclaimVoice = useCallback(async () => {
    const ch = channelIdRef.current;
    const g = guildIdRef.current;
    if (!ch || !g) return;
    transferringLeadershipRef.current = false;
    claimVoiceLeadership(ch, g);
    try {
      await client.claimVoiceClient(ch);
    } catch {
      /* token/join yine claim eder */
    }
  }, [claimVoiceLeadership, client]);

  /** Çoklu sekme: yalnızca odaklanan sekme LiveKit lideri olur */
  useEffect(() => {
    const bc = openVoiceTabChannel((msg: VoiceTabMessage) => {
      if (msg.type === 'claim') {
        if (msg.tabId === tabIdRef.current) return;
        if (channelIdRef.current && msg.channelId === channelIdRef.current) {
          // Ekran paylaşımı sırasında başka sekme çalmasın — liderliği geri iste
          if (screenSharingRef.current || screenShareBusyRef.current) {
            const g = guildIdRef.current;
            if (g) claimVoiceLeadership(channelIdRef.current, g);
            return;
          }
          yieldLiveKitLeadership('web');
        }
        return;
      }
      if (msg.type === 'leave') {
        if (msg.tabId === tabIdRef.current) return;
        const ch = channelIdRef.current;
        const g = guildIdRef.current;
        const wasLeader = isLeaderRef.current;
        intentionalLeaveRef.current = true;
        clearActiveVoice();
        setVoiceChannelId(null);
        setVoiceGuildId(null);
        setVoiceOnOtherTab(false);
        setVoiceElsewherePlatform(null);
        setIsVoiceLeader(true);
        if (wasLeader && ch) {
          void client.leaveVoiceState(ch).catch(() => undefined);
          if (g) emitLeaveAll(g);
        }
      }
    });
    voiceBcRef.current = bc;
    return () => {
      bc?.close();
      voiceBcRef.current = null;
    };
  }, [client, yieldLiveKitLeadership, claimVoiceLeadership]);

  /** Sekme odağı: yalnızca bu tarayıcıda (başka cihaz aldıysa otomatik çalma) */
  useEffect(() => {
    const onFocus = () => {
      const ch = channelIdRef.current;
      const g = guildIdRef.current;
      if (!ch || !g) return;
      if (document.visibilityState !== 'visible') return;
      // getDisplayMedia picker / paylaşım sırasında focus/visibility claim fırtınası yapmasın
      if (screenShareBusyRef.current || screenSharingRef.current) return;
      if (!isLeaderRef.current && voiceElsewherePlatform && voiceElsewherePlatform !== 'web') {
        return;
      }
      claimVoiceLeadership(ch, g);
      if (!isLeaderRef.current) {
        void client.claimVoiceClient(ch).catch(() => undefined);
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [claimVoiceLeadership, client, voiceElsewherePlatform]);

  useEffect(() => {
    if (!voiceChannelId || !voiceGuildId) return;
    // Gizli/arka plan sekme restore’da lider olmasın — bot + LiveKit çakışmasın
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      setIsVoiceLeader(false);
      setVoiceOnOtherTab(true);
      return;
    }
    claimVoiceLeadership(voiceChannelId, voiceGuildId);
  }, [voiceChannelId, voiceGuildId, claimVoiceLeadership]);

  useEffect(() => {
    const loaded = loadParticipantVolumes();
    participantVolumesRef.current = new Map(Object.entries(loaded));
    setParticipantVolumes(loaded);
    const shareLoaded = loadScreenShareVolumes();
    screenShareVolumesRef.current = new Map(Object.entries(shareLoaded));
    setScreenShareVolumes(shareLoaded);
  }, []);

  const persistAudio = useCallback((next: VoiceAudioSettings) => {
    setAudioSettings(next);
    audioSettingsRef.current = next;
    saveVoiceAudioSettings(next);
  }, []);

  const refreshAudioDevices = useCallback(async (requestPermissions = false) => {
    // requestPermissions=true yalnızca kullanıcı ses ayarlarında yenile dediğinde
    // video için asla burada izin isteme — kamera açılınca istenir
    try {
      const [inputs, outputs, videos] = await Promise.all([
        Room.getLocalDevices('audioinput', requestPermissions),
        Room.getLocalDevices('audiooutput', false),
        Room.getLocalDevices('videoinput', false),
      ]);
      setAudioInputDevices(inputs);
      setAudioOutputDevices(outputs);
      setVideoInputDevices(videos);
    } catch {
      setAudioInputDevices([]);
      setAudioOutputDevices([]);
      setVideoInputDevices([]);
    }
  }, []);

  // Cihaz listesi: yalnızca giriş yapılmışsa ve izin istemeden
  useEffect(() => {
    if (!user) {
      setAudioInputDevices([]);
      setAudioOutputDevices([]);
      setVideoInputDevices([]);
      return;
    }
    void refreshAudioDevices(false);
  }, [user, refreshAudioDevices]);

  const applyMicGainToTrack = useCallback(async (mic: LocalAudioTrack, volume: number) => {
    if (deepFilterActiveRef.current) {
      clarityRef.current?.setPresenceGainDb(micVolumeToPresenceDb(volume));
      return;
    }
    let proc = micGainRef.current;
    if (proc?.needsRecovery()) {
      try {
        await mic.stopProcessor();
      } catch {
        // ignore
      }
      micGainRef.current = null;
      proc = null;
    }
    if (!proc) {
      proc = new MicGainProcessor(volume);
      micGainRef.current = proc;
      await mic.setProcessor(proc);
    } else {
      proc.setGain(volume);
      await proc.resumeContext();
    }
  }, []);

  const applyRoomAudioSettings = useCallback(
    async (room: Room, settings: VoiceAudioSettings) => {
      let next = settings;
      try {
        if (settings.inputDeviceId) {
          const inputs = await Room.getLocalDevices('audioinput', false);
          const stillThere = inputs.some((d) => d.deviceId === settings.inputDeviceId);
          if (stillThere) {
            await room.switchActiveDevice('audioinput', settings.inputDeviceId);
          } else {
            next = { ...next, inputDeviceId: '' };
            persistAudio(next);
          }
        }
      } catch {
        // cihaz yoksa yoksay
      }
      try {
        if (settings.outputDeviceId) {
          const outputs = await Room.getLocalDevices('audiooutput', false);
          const stillThere = outputs.some((d) => d.deviceId === settings.outputDeviceId);
          if (stillThere) {
            await room.switchActiveDevice('audiooutput', settings.outputDeviceId);
          } else {
            next = { ...next, outputDeviceId: '' };
            persistAudio(next);
          }
        }
      } catch {
        // sinkId desteklenmiyorsa yoksay
      }
      applyOutputVolume(
        room,
        next.outputVolume,
        participantVolumesRef.current,
        screenShareVolumesRef.current,
      );
      const mic = getMicTrack(room);
      if (mic) {
        await applyMicGainToTrack(mic, next.micVolume).catch(() => undefined);
      }
    },
    [applyMicGainToTrack, persistAudio],
  );

  const unlockAudio = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      setAudioPlaybackBlocked(!room.canPlaybackAudio);
    } catch {
      setAudioPlaybackBlocked(true);
    }
  }, []);

  const reapplyDevicesAfterChange = useCallback(async () => {
    await refreshAudioDevices(false);
    const room = roomRef.current;
    if (!room) return;
    // Ekran paylaşımı sırasında switchActiveDevice mic/share track’lerini düşürebilir
    if (screenSharingRef.current || screenShareBusyRef.current) return;
    const settings = audioSettingsRef.current;
    try {
      const [inputs, outputs] = await Promise.all([
        Room.getLocalDevices('audioinput', false),
        Room.getLocalDevices('audiooutput', false),
      ]);
      let next = { ...settings };
      if (settings.inputDeviceId && !inputs.some((d) => d.deviceId === settings.inputDeviceId)) {
        next.inputDeviceId = '';
      }
      if (settings.outputDeviceId && !outputs.some((d) => d.deviceId === settings.outputDeviceId)) {
        next.outputDeviceId = '';
      }
      if (next.inputDeviceId !== settings.inputDeviceId || next.outputDeviceId !== settings.outputDeviceId) {
        persistAudio(next);
      }
      await applyRoomAudioSettings(room, next);
    } catch {
      // ignore
    }
  }, [refreshAudioDevices, applyRoomAudioSettings, persistAudio]);

  // Sistem cihazları değişince liste + aktif cihazı yeniden uygula
  useEffect(() => {
    if (!user) return;
    const onChange = () => void reapplyDevicesAfterChange();
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
    };
  }, [user, reapplyDevicesAfterChange]);

  const refreshParticipants = useCallback((room: Room, isMuted: boolean) => {
    const list: VoiceParticipant[] = [];
    if (room.localParticipant) {
      list.push(participantFromLocal(room.localParticipant, isMuted));
    }
    let othersSpeaking = false;
    room.remoteParticipants.forEach((p) => {
      list.push(participantFromRemote(p));
      if (p.isSpeaking) othersSpeaking = true;
      const out = audioSettingsRef.current.outputVolume;
      const micPct = participantVolumesRef.current.get(p.identity) ?? 100;
      const sharePct = screenShareVolumesRef.current.get(p.identity) ?? 100;
      applyVoiceVolume(p, out, micPct);
      setRemoteSourceVolume(p, Track.Source.ScreenShareAudio, listenLevel(out, sharePct));
    });
    reportVoiceActivity(othersSpeaking);
    setParticipants(list);
  }, []);

  // oyun penceresi açılıp kapanınca ses seviyelerini yeniden uygula
  useEffect(
    () =>
      onGameFrameChange(() => {
        const room = roomRef.current;
        if (room) refreshParticipants(room, mutedRef.current);
      }),
    [refreshParticipants],
  );

  const clearScreenShareView = useCallback(() => {
    const el = screenVideoElRef.current;
    const track = screenTrackRef.current;
    if (el && track) {
      try {
        track.detach(el);
      } catch {
        // ignore
      }
    }
    screenTrackRef.current = null;
    activeScreenShareIdRef.current = null;
    setActiveScreenShare(null);
  }, []);

  const clearCameraViews = useCallback(() => {
    for (const [identity, track] of cameraTracksRef.current) {
      const el = cameraElsRef.current.get(identity);
      if (el) {
        try {
          track.detach(el);
        } catch {
          // ignore
        }
      }
    }
    cameraTracksRef.current.clear();
  }, []);

  const attachCameraEl = useCallback((identity: string, track: Track, el: HTMLVideoElement) => {
    track.attach(el);
    el.playsInline = true;
    el.autoplay = true;
    el.muted = true;
    void el.play().catch(() => undefined);
  }, []);

  const syncCameraTracks = useCallback(
    (room: Room) => {
      const next = new Map<string, Track>();
      const localCam = room.localParticipant.getTrackPublication(Track.Source.Camera)?.track;
      if (localCam) next.set(room.localParticipant.identity, localCam);
      for (const p of room.remoteParticipants.values()) {
        const cam = p.getTrackPublication(Track.Source.Camera)?.track;
        if (cam) next.set(p.identity, cam);
      }

      for (const [identity, track] of cameraTracksRef.current) {
        if (!next.has(identity)) {
          const el = cameraElsRef.current.get(identity);
          if (el) {
            try {
              track.detach(el);
            } catch {
              // ignore
            }
          }
        }
      }

      cameraTracksRef.current = next;
      for (const [identity, track] of next) {
        const el = cameraElsRef.current.get(identity);
        if (el) attachCameraEl(identity, track, el);
      }
      setCameraEnabled(Boolean(localCam));
    },
    [attachCameraEl],
  );

  const setCameraVideoElement = useCallback(
    (identity: string, el: HTMLVideoElement | null) => {
      const prev = cameraElsRef.current.get(identity);
      const track = cameraTracksRef.current.get(identity);
      if (prev && track && prev !== el) {
        try {
          track.detach(prev);
        } catch {
          // ignore
        }
      }
      if (!el) {
        cameraElsRef.current.delete(identity);
        return;
      }
      cameraElsRef.current.set(identity, el);
      if (track) attachCameraEl(identity, track, el);
    },
    [attachCameraEl],
  );

  const listScreenShares = useCallback((room: Room): ActiveScreenShare[] => {
    const out: ActiveScreenShare[] = [];
    const localPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    if (localPub?.track) {
      out.push({
        identity: room.localParticipant.identity,
        displayName: room.localParticipant.name || room.localParticipant.identity,
        isLocal: true,
      });
    }
    for (const p of room.remoteParticipants.values()) {
      const pub = p.getTrackPublication(Track.Source.ScreenShare);
      if (pub?.track) {
        out.push({
          identity: p.identity,
          displayName: p.name || p.identity,
          isLocal: false,
        });
      }
    }
    return out;
  }, []);

  const bindScreenShareTrack = useCallback(
    (track: Track | null, identity: string, displayName: string, isLocal: boolean) => {
      const el = screenVideoElRef.current;
      const prev = screenTrackRef.current;

      // Aynı track + aynı kişi → yeniden attach etme (flicker kaynağı)
      if (track && prev === track && activeScreenShareIdRef.current === identity) {
        setActiveScreenShare({ identity, displayName, isLocal });
        return;
      }

      if (prev && el && prev !== track) {
        try {
          prev.detach(el);
        } catch {
          // ignore
        }
      }

      screenTrackRef.current = track;
      if (!track) {
        activeScreenShareIdRef.current = null;
        setActiveScreenShare(null);
        return;
      }

      activeScreenShareIdRef.current = identity;
      setActiveScreenShare({ identity, displayName, isLocal });
      if (el) {
        if (prev !== track) {
          track.attach(el);
        }
        el.playsInline = true;
        el.autoplay = true;
        el.muted = isLocal;
        void el.play().catch(() => undefined);
      }
    },
    [],
  );

  const getScreenShareStats = useCallback(async (): Promise<RTCStatsReport | undefined> => {
    const t = screenTrackRef.current as unknown as { getRTCStatsReport?: () => Promise<RTCStatsReport | undefined> } | null;
    return t?.getRTCStatsReport?.();
  }, []);

  const setScreenVideoElement = useCallback((el: HTMLVideoElement | null) => {
    const prev = screenVideoElRef.current;
    const track = screenTrackRef.current;
    if (prev === el) return;
    if (prev && track) {
      try {
        track.detach(prev);
      } catch {
        // ignore
      }
    }
    screenVideoElRef.current = el;
    if (el && track) {
      track.attach(el);
      el.playsInline = true;
      el.autoplay = true;
      el.muted = activeScreenShareIdRef.current === roomRef.current?.localParticipant.identity;
      void el.play().catch(() => undefined);
    }
  }, []);

  /** Odadaki paylaşımları senkronize et; kullanıcı seçimini koru; gereksiz rebind yapma */
  /** Uzak kontrol: odaklı yayını 'source' kaliteye zorla */
  const remoteControlBoostRef = useRef(false);
  const applyScreenShareView = useCallback(
    (room: Room) => {
      const shares = listScreenShares(room);
      setShareViewLeft(room, screenShareViewPausedRef.current && shares.length > 0);
      setAvailableScreenShares(shares);
      setScreenSharing(shares.some((s) => s.isLocal));

      if (shares.length === 0) {
        focusedScreenShareIdRef.current = null;
        screenShareViewPausedRef.current = false;
        setScreenShareViewPaused(false);
        clearScreenShareView();
        return;
      }

      let focusId = focusedScreenShareIdRef.current;
      if (!focusId || focusId === '__none__' || !shares.some((s) => s.identity === focusId)) {
        const current = activeScreenShareIdRef.current;
        if (current && shares.some((s) => s.identity === current)) {
          focusId = current;
          focusedScreenShareIdRef.current = focusId;
        } else if (screenShareViewPausedRef.current) {
          // Duraklatılmışken odak kaybolduysa paylaşım yeniden gelene kadar boş bırak;
          // aynı yayıncı tekrar açarsa pause sıfırlanır (aşağıda TrackUnsubscribed).
          clearScreenShareView();
          return;
        } else {
          // İlk / yeni paylaşım: otomatik odakla (uzak öncelikli)
          focusId =
            shares.find((s) => !s.isLocal)?.identity ?? shares[0]!.identity;
          focusedScreenShareIdRef.current = focusId;
        }
      }

      if (screenShareViewPausedRef.current) {
        clearScreenShareView();
        return;
      }

      const share = shares.find((s) => s.identity === focusId) ?? shares[0]!;
      const viewQuality = remoteControlBoostRef.current
        ? 'source'
        : normalizeScreenShareViewQuality(audioSettingsRef.current.screenShareViewQuality);
      let track: Track | null = null;
      if (share.isLocal) {
        track = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track ?? null;
      } else {
        const p = room.remoteParticipants.get(share.identity);
        const pub = p?.getTrackPublication(Track.Source.ScreenShare) as
          | RemoteTrackPublication
          | undefined;
        track = pub?.track ?? null;
        if (pub) applyRemoteScreenShareViewQuality(pub, viewQuality, { focused: true });
      }
      // Odakta olmayan uzak paylaşımları düşük kalitede tut (bant genişliği)
      for (const remote of room.remoteParticipants.values()) {
        if (remote.identity === share.identity) continue;
        const other = remote.getTrackPublication(Track.Source.ScreenShare) as
          | RemoteTrackPublication
          | undefined;
        if (other) applyRemoteScreenShareViewQuality(other, '480p', { focused: false });
      }
      bindScreenShareTrack(track, share.identity, share.displayName, share.isLocal);
    },
    [bindScreenShareTrack, clearScreenShareView, listScreenShares],
  );

  const focusScreenShare = useCallback(
    (identity: string) => {
      const room = roomRef.current;
      if (!room) return;
      // Odak değişince pause korunur — kullanıcı devam et demeden video bağlanmaz
      focusedScreenShareIdRef.current = identity;
      applyScreenShareView(room);
    },
    [applyScreenShareView],
  );

  const pauseScreenShareView = useCallback(() => {
    const room = roomRef.current;
    const focus =
      focusedScreenShareIdRef.current && focusedScreenShareIdRef.current !== '__none__'
        ? focusedScreenShareIdRef.current
        : activeScreenShareIdRef.current;
    if (focus) focusedScreenShareIdRef.current = focus;
    screenShareViewPausedRef.current = true;
    setScreenShareViewPaused(true);
    clearScreenShareView();
    if (room) applyScreenShareView(room);
  }, [applyScreenShareView, clearScreenShareView]);

  const resumeScreenShareView = useCallback(() => {
    const room = roomRef.current;
    screenShareViewPausedRef.current = false;
    setScreenShareViewPaused(false);
    if (!room) return;
    const shares = listScreenShares(room);
    if (shares.length === 0) return;
    if (
      !focusedScreenShareIdRef.current ||
      focusedScreenShareIdRef.current === '__none__' ||
      !shares.some((s) => s.identity === focusedScreenShareIdRef.current)
    ) {
      focusedScreenShareIdRef.current =
        shares.find((s) => !s.isLocal)?.identity ?? shares[0]!.identity;
    }
    applyScreenShareView(room);
  }, [applyScreenShareView, listScreenShares]);

  useEffect(() => {
    if (!voiceChannelId || !user?.id) {
      return;
    }
    if (!isVoiceLeader) {
      return;
    }

    const channelId = voiceChannelId;
    const guildId = voiceGuildId;
    let disposed = false;
    let everConnected = false;
    const settings = audioSettingsRef.current;
    const audioPublish = voiceAudioPublishOptions(settings.audioBitrateKbps);
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: voiceAudioCaptureOptions(settings),
      videoCaptureDefaults: {
        deviceId: settings.videoDeviceId || undefined,
        resolution: { width: 1280, height: 720, frameRate: 24 },
      },
      publishDefaults: audioPublish,
      audioOutput: settings.outputDeviceId
        ? { deviceId: settings.outputDeviceId }
        : undefined,
    });
    roomRef.current = room;
    deepFilterActiveRef.current = false;
    clarityRef.current = null;
    micGainRef.current = null;
    knownPeersRef.current = new Set();
    focusedScreenShareIdRef.current = null;
    activeScreenShareIdRef.current = null;
    setMuted(false);
    setDeafened(false);
    deafenedRef.current = false;
    setCameraEnabled(false);
    setAvailableScreenShares([]);
    setError(null);
    setNoiseCancellation(false);
    setNoiseNote(null);

    const syncMedia = () => {
      if (!disposed) {
        ensureRemoteAudioReceiving(room, deafenedRef.current || afkSilenceRef.current);
        applyScreenShareView(room);
        syncCameraTracks(room);
      }
    };
    const syncParticipants = () => {
      if (!disposed) refreshParticipants(room, mutedRef.current);
    };
    const syncAll = () => {
      syncParticipants();
      syncMedia();
    };

    room.on(RoomEvent.Connected, syncAll);
    room.on(RoomEvent.Disconnected, () => {
      if (disposed) return;
      setConnected(false);
      // Uyku / ağ değişimi sonrası LiveKit vazgeçtiyse aynı kanala geri dön (geri çekilmeli)
      if (intentionalLeaveRef.current || channelIdRef.current !== channelId || !isLeaderRef.current) return;
      if (rejoinTimerRef.current) return;
      const delays = [1000, 3000, 6000, 12000, 20000, 30000];
      const d = delays[Math.min(rejoinAttemptRef.current, delays.length - 1)]!;
      rejoinAttemptRef.current += 1;
      const attempt = () => {
        rejoinTimerRef.current = null;
        if (intentionalLeaveRef.current || channelIdRef.current !== channelId) return;
        if (navigator.onLine === false) {
          rejoinTimerRef.current = window.setTimeout(attempt, 2000);
          return;
        }
        setRoomEpoch((n) => n + 1);
      };
      rejoinTimerRef.current = window.setTimeout(attempt, d);
    });
    room.on(RoomEvent.ParticipantConnected, (p) => {
      if (!knownPeersRef.current.has(p.identity)) {
        knownPeersRef.current.add(p.identity);
        playUiTone('peer-join');
      }
      if (deafenedRef.current) applyDeafen(room, true);
      const out = audioSettingsRef.current.outputVolume;
      const micPct = participantVolumesRef.current.get(p.identity) ?? 100;
      const sharePct = screenShareVolumesRef.current.get(p.identity) ?? 100;
      applyVoiceVolume(p, out, micPct);
      setRemoteSourceVolume(p, Track.Source.ScreenShareAudio, listenLevel(out, sharePct));
      syncAll();
    });
    room.on(RoomEvent.ParticipantDisconnected, (p) => {
      if (knownPeersRef.current.has(p.identity)) {
        knownPeersRef.current.delete(p.identity);
        if (!disposed && !intentionalLeaveRef.current) {
          playUiTone('peer-leave');
        }
      }
      syncAll();
    });
    room.on(RoomEvent.TrackMuted, syncAll);
    room.on(RoomEvent.TrackUnmuted, syncAll);
    // Konuşma halkası — ekran track'ini yeniden bağlama (flicker)
    room.on(RoomEvent.ActiveSpeakersChanged, syncParticipants);
    room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      if (deafenedRef.current && publication.kind === 'audio') {
        publication.setEnabled(false);
      }
      if (publication.kind === 'audio' || track.kind === Track.Kind.Audio) {
        publication.setEnabled(!deafenedRef.current);
        const out = audioSettingsRef.current.outputVolume;
        const isShareAudio = publication.source === Track.Source.ScreenShareAudio;
        const personalPct = isShareAudio
          ? (screenShareVolumesRef.current.get(participant.identity) ?? 100)
          : (participantVolumesRef.current.get(participant.identity) ?? 100);
        const level = listenLevel(out, personalPct);
        if (participant instanceof Object && 'identity' in participant) {
          if (isShareAudio) {
            setRemoteSourceVolume(participant as RemoteParticipant, Track.Source.ScreenShareAudio, level);
          } else {
            applyVoiceVolume(participant as RemoteParticipant, out, personalPct);
          }
        }
        try {
          ensureSingleRemoteAudioElement(track, participant.identity);
        } catch {
          // ignore
        }
        void room.startAudio().catch(() => undefined);
      }
      if (publication.source === Track.Source.ScreenShare) {
        const focus = focusedScreenShareIdRef.current;
        const q = remoteControlBoostRef.current
          ? 'source'
          : normalizeScreenShareViewQuality(audioSettingsRef.current.screenShareViewQuality);
        const isFocused =
          !focus || focus === '__none__' || focus === participant.identity;
        applyRemoteScreenShareViewQuality(
          publication as RemoteTrackPublication,
          isFocused ? q : '480p',
          { focused: isFocused },
        );
      }
      syncAll();
    });
    room.on(RoomEvent.TrackUnsubscribed, (track, publication, participant) => {
      if (publication.source === Track.Source.ScreenShare) {
        const identity = participant?.identity;
        // Paylaşım kapanınca bu yayıncı için pause sıfırlanır; başka paylaşım varsa ona geç
        if (identity && focusedScreenShareIdRef.current === identity) {
          screenShareViewPausedRef.current = false;
          setScreenShareViewPaused(false);
          clearScreenShareView();
          focusedScreenShareIdRef.current = null;
        } else if (screenTrackRef.current === track) {
          clearScreenShareView();
        } else {
          try {
            track.detach();
          } catch {
            // ignore
          }
        }
        syncAll();
        return;
      }
      if (publication.source === Track.Source.Camera) {
        syncAll();
        return;
      }
      try {
        track.detach();
      } catch {
        // ignore
      }
      syncAll();
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
      setAudioPlaybackBlocked(!room.canPlaybackAudio);
      if (!room.canPlaybackAudio) {
        void room.startAudio().catch(() => setAudioPlaybackBlocked(true));
      }
    });
    room.on(RoomEvent.LocalTrackPublished, (publication: LocalTrackPublication) => {
      if (publication.source === Track.Source.ScreenShare) {
        setScreenSharing(true);
        void client
          .updateVoiceState(channelId, { screenSharing: true })
          .catch(() => undefined);
      }
      if (publication.source === Track.Source.Camera) setCameraEnabled(true);
      syncAll();
    });
    room.on(RoomEvent.LocalTrackUnpublished, (publication: LocalTrackPublication) => {
      if (publication.source === Track.Source.ScreenShare) {
        setScreenSharing(false);
        void client
          .updateVoiceState(channelId, { screenSharing: false })
          .catch(() => undefined);
      }
      if (publication.source === Track.Source.Camera) setCameraEnabled(false);
      syncAll();
    });

    void (async () => {
      try {
        // join() jest içinde izin aldı; restore gibi jestsiz yollar için güvenlik ağı
        let micError: string | null = null;
        // Az önce jest içinde açıldıysa tekrar aç-kapa yapma: iOS'ta art arda deneme mikrofonu düşürüyor
        if (Date.now() - micReadyAtRef.current > MIC_READY_TTL_MS) {
          try {
            await ensureMicrophonePermission();
          } catch (permErr) {
            micError = micPermissionErrorMessage(permErr);
          }
        }

        const password = voicePasswordRef.current;
        // Presence LiveKit’ten önce — gözlemciler sidebar’da hemen görsün
        try {
          await client.joinVoiceState(channelId, {
            muted: afkSilenceRef.current || mutedRef.current,
            deafened: afkSilenceRef.current || deafenedRef.current,
            password,
          });
          if (guildId) {
            client.connectSocket();
            client.emitVoiceState({
              guildId,
              channelId,
              muted: afkSilenceRef.current || mutedRef.current,
              deafened: afkSilenceRef.current || deafenedRef.current,
            });
          }
        } catch (presenceErr) {
          throw presenceErr instanceof Error
            ? presenceErr
            : new Error('Ses presence kaydı başarısız');
        }
        if (disposed) return;

        const tok = await client.getVoiceToken(channelId, password);
        const urls = voiceUrlCandidates(tok, process.env.NEXT_PUBLIC_LIVEKIT_URL);
        if (urls.length === 0) urls.push('ws://localhost:7880');
        // main address, then the fallback (same server via the API host), twice over
        await connectVoiceWithFallback(
          urls,
          (u) =>
            room.connect(u, tok.token, {
              // ICE/bundle: gecikme ve yeniden bağlanma maliyetini düşürür
              rtcConfig: {
                iceTransportPolicy: 'all',
                bundlePolicy: 'max-bundle',
                rtcpMuxPolicy: 'require',
              },
            }),
          { cancelled: () => disposed },
        );
        if (disposed) {
          room.disconnect();
          return;
        }

        try {
          await room.startAudio();
          setAudioPlaybackBlocked(!room.canPlaybackAudio);
        } catch {
          setAudioPlaybackBlocked(true);
        }
        if (!micError) {
          try {
            await room.localParticipant.setMicrophoneEnabled(
              true,
              voiceAudioCaptureOptions(audioSettingsRef.current),
              voiceAudioPublishOptions(audioSettingsRef.current.audioBitrateKbps),
            );
          } catch (micErr) {
            micError = micPermissionErrorMessage(micErr);
          }
        }
        if (disposed) return;
        if (micError) {
          setError(micError);
          mutedRef.current = true;
          setMuted(true);
          void client.updateVoiceState(channelId, { muted: true }).catch(() => undefined);
        }
        // push-to-talk: the mic is published (first press is instant) but held closed
        if (!afkSilenceRef.current && !pttGateOpen()) {
          await room.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
        }
        // AFK sessizlik kilidi oda yenilenince de geçerli kalsın
        if (afkSilenceRef.current) {
          try {
            await room.localParticipant.setMicrophoneEnabled(false);
          } catch {
            // ignore
          }
          mutedRef.current = true;
          deafenedRef.current = true;
          setMuted(true);
          setDeafened(true);
          ensureRemoteAudioReceiving(room, true);
        }
        try {
          await room.startAudio();
          setAudioPlaybackBlocked(!room.canPlaybackAudio);
        } catch {
          setAudioPlaybackBlocked(true);
        }
        await applyRoomAudioSettings(room, audioSettingsRef.current);
        void refreshAudioDevices(false);

        if (rejoinAttemptRef.current === 0) playUiTone('join');
        rejoinAttemptRef.current = 0;
        everConnected = true;
        hadConnectedRef.current = true;
        setConnected(true);
        refreshParticipants(room, mutedRef.current);
        if (guildId) {
          saveActiveVoice({ guildId, channelId });
        }
      } catch (err) {
        if (!disposed) {
          setError(err instanceof Error ? err.message : 'Ses odasına bağlanılamadı');
          // Reconnect / kısa kopma: presence + kanalı koru (ekran paylaşımı sonrası sık)
          const keepChannel =
            everConnected ||
            hadConnectedRef.current ||
            screenSharingRef.current ||
            screenShareBusyRef.current;
          if (!keepChannel) {
            setVoiceChannelId(null);
            setVoiceGuildId(null);
            if (!restoringRef.current) {
              clearActiveVoice();
            }
          } else if (!softReconnectPendingRef.current && !intentionalLeaveRef.current) {
            softReconnectPendingRef.current = true;
            window.setTimeout(() => {
              softReconnectPendingRef.current = false;
              if (intentionalLeaveRef.current) return;
              if (channelIdRef.current !== channelId) return;
              if (!isLeaderRef.current) return;
              setRoomEpoch((n) => n + 1);
            }, 800);
          }
        }
      }
    })();

    const heartbeat = window.setInterval(() => {
      void client
        .voiceHeartbeat(channelId)
        .then((r) => {
          if (disposed) return;
          if (r && r.ok === false) {
            void client
              .joinVoiceState(channelId, {
                muted: afkSilenceRef.current || mutedRef.current,
                deafened: afkSilenceRef.current || deafenedRef.current,
              })
              .catch(() => undefined);
            return;
          }
          if (r && 'active' in r && r.active === false) {
            // Paylaşım sırasında heartbeat false → liderlik bırakma (odadan düşme)
            if (screenSharingRef.current || screenShareBusyRef.current) return;
            yieldLiveKitLeadership(null);
          }
        })
        .catch(() => undefined);
    }, 30_000);

    // Hayalet sessizlik + robotik ses onarımı (çift audio element / askıda AudioContext)
    const audioHealth = window.setInterval(() => {
      if (disposed || !roomRef.current) return;
      ensureRemoteAudioReceiving(
        room,
        deafenedRef.current || afkSilenceRef.current,
      );
      if (!deafenedRef.current && !afkSilenceRef.current) {
        void room.startAudio().catch(() => undefined);
      }
      // Yayıncı: mic processor bozulduysa yeniden kur (robotik / metalik kalıcı ses)
      if (!deepFilterActiveRef.current && !mutedRef.current && !afkSilenceRef.current) {
        const mic = getMicTrack(room);
        const proc = micGainRef.current;
        if (mic && proc?.needsRecovery()) {
          void applyMicGainToTrack(mic, audioSettingsRef.current.micVolume).catch(
            () => undefined,
          );
        } else if (mic && proc) {
          void proc.resumeContext();
        }
      }
    }, 8_000);

    // Konuşan varken izlenen yayının sesini kıs
    const stopDucking = watchShareDucking(
      room,
      () =>
        applyOutputVolume(
          room,
          audioSettingsRef.current.outputVolume,
          participantVolumesRef.current,
          screenShareVolumesRef.current,
        ),
      (id) => id === DRACORD_BOT_USER_ID,
    );

    /** Yenilemede presence kalsın (TTL 90s); sessionStorage ile hemen rejoin. */
    const onPageHide = () => {
      if (guildId) {
        saveActiveVoice({ guildId, channelId });
      }
    };
    window.addEventListener('pagehide', onPageHide);

    // Sekme geri gelince AudioContext / oynatma kurtar (askıda kalınca bozulma)
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || disposed) return;
      ensureRemoteAudioReceiving(
        room,
        deafenedRef.current || afkSilenceRef.current,
      );
      void room.startAudio().catch(() => undefined);
      void micGainRef.current?.resumeContext();
      const mic = getMicTrack(room);
      if (
        mic &&
        !deepFilterActiveRef.current &&
        micGainRef.current?.needsRecovery()
      ) {
        void applyMicGainToTrack(mic, audioSettingsRef.current.micVolume).catch(
          () => undefined,
        );
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      window.clearInterval(heartbeat);
      window.clearInterval(audioHealth);
      stopDucking();
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      // setState öncesi yakala — render ref’i false yapmadan presence kararını ver
      const keepForScreenShare =
        screenSharingRef.current || screenShareBusyRef.current;
      const transferring = transferringLeadershipRef.current;
      const intentional = intentionalLeaveRef.current;
      deepFilterActiveRef.current = false;
      clarityRef.current = null;
      micGainRef.current = null;
      setNoiseCancellation(false);
      setNoiseNote(null);
      setScreenSharing(false);
      setCameraEnabled(false);
      clearScreenShareView();
      clearCameraViews();
      void (async () => {
        const saved = readActiveVoice();
        // Mobil WebView: pagehide sessionStorage kaydı presence bırakmayı engelliyordu
        const isRnEmbed =
          typeof window !== 'undefined' &&
          Boolean(
            (window as Window & { ReactNativeWebView?: unknown }).ReactNativeWebView,
          );
        const shouldLeavePresence =
          !transferring &&
          !keepForScreenShare &&
          (intentional ||
            isRnEmbed ||
            !saved ||
            saved.channelId !== channelId);
        // Başka kanala geçiş: yalnız eski kanaldan çık. channelId:null sunucuda guild'deki
        // TÜM ses kanallarından çıkarır — yeni girilen kanal da gider ve "çıkarıldın" görünür.
        const switching = !intentional && !!saved && saved.channelId !== channelId;
        try {
          if (shouldLeavePresence) {
            await client.leaveVoiceState(channelId);
            if (guildId && !switching) emitLeaveAll(guildId);
          }
        } catch {
          // ignore
        }
        if (shouldLeavePresence) {
          playUiTone('leave');
        }
        room.disconnect();
      })();
      roomRef.current = null;
      setConnected(false);
      setParticipants([]);
    };
  }, [
    voiceChannelId,
    voiceGuildId,
    isVoiceLeader,
    client,
    user?.id,
    roomEpoch,
    refreshParticipants,
    applyScreenShareView,
    syncCameraTracks,
    clearScreenShareView,
    clearCameraViews,
    applyRoomAudioSettings,
    refreshAudioDevices,
    applyMicGainToTrack,
    yieldLiveKitLeadership,
  ]);

  useEffect(() => {
    if (!connected) {
      setLatencyMs(null);
      return;
    }
    let cancelled = false;
    let ema: number | null = null;
    const tick = async () => {
      const room = roomRef.current;
      if (!room || cancelled) return;
      const ms = await readPublisherRttMs(room);
      if (cancelled || ms == null || !Number.isFinite(ms)) return;
      // Asimetrik EMA: düşüşe hızlı, spike’a yavaş tepki
      if (ema == null) ema = ms;
      else if (ms < ema) ema = ema * 0.45 + ms * 0.55;
      else ema = ema * 0.82 + ms * 0.18;
      setLatencyMs(Math.max(1, Math.round(ema)));
    };
    void tick();
    const id = window.setInterval(() => void tick(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [connected, voiceChannelId]);

  useEffect(() => {
    if (!connected) {
      setServerLatencyMs(null);
      return;
    }
    let cancelled = false;
    let ema: number | null = null;
    const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
    const tick = async () => {
      if (cancelled || !pageVisible()) return;
      const ms = await measureServerLatency(client, base);
      if (cancelled) return;
      if (ms == null) {
        setServerLatencyMs(null);
        return;
      }
      if (ema == null) ema = ms;
      else if (ms < ema) ema = ema * 0.4 + ms * 0.6;
      else ema = ema * 0.85 + ms * 0.15;
      setServerLatencyMs(Math.max(1, Math.round(ema)));
    };
    void tick();
    const id = window.setInterval(() => void tick(), SERVER_LATENCY_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [connected, voiceChannelId]);

  /** Ctrl+F5 / yenileme sonrası aynı ses kanalına dön */
  useEffect(() => {
    if (!user) return;
    if (voiceChannelId) return;
    if (intentionalLeaveRef.current) return;
    const saved = readActiveVoice();
    if (!saved) return;
    intentionalLeaveRef.current = false;
    restoringRef.current = true;
    setVoiceGuildId(saved.guildId);
    setVoiceChannelId(saved.channelId);
    const t = window.setTimeout(() => {
      restoringRef.current = false;
    }, 4000);
    return () => window.clearTimeout(t);
  }, [user, voiceChannelId]);

  const prepareMicrophone = useCallback(async () => {
    setError(null);
    try {
      await ensureMicrophonePermission();
    } catch (permErr) {
      // Mikrofon yoksa da odaya girilir (dinleyici); mikrofon düğmesi yeniden dener
      setError(micPermissionErrorMessage(permErr));
      micReadyAtRef.current = 0;
      return;
    }
    micReadyAtRef.current = Date.now();
  }, []);

  const leaveActivityMembership = useCallback(
    async (guildId: string | null | undefined, channelId: string | null | undefined) => {
      if (!guildId || !channelId || !user?.id) return;
      try {
        const s = await client.getChannelActivity(guildId, channelId);
        if (!s) return;
        if (!s.playerIds.includes(user.id) && !s.spectatorIds.includes(user.id)) return;
        await client.leaveActivity(s.id);
      } catch {
        /* aktivite yok / ağ */
      }
    },
    [client, pttGateOpen, user?.id],
  );

  const join = useCallback(
    async (channelId: string, guildId: string, opts?: { password?: string }) => {
      intentionalLeaveRef.current = false;
      voicePasswordRef.current = opts?.password;
      // iOS WebKit: getUserMedia tıklama zincirinde olmalı; router.push / useEffect sonra prompt kapanır
      await prepareMicrophone();
      const prevChannel = channelIdRef.current;
      const prevGuild = guildIdRef.current;
      if (prevChannel && prevChannel !== channelId) {
        void leaveActivityMembership(prevGuild, prevChannel);
      }
      saveActiveVoice({ guildId, channelId });
      setVoiceChannelId((prev) => {
        if (prev === channelId) return prev;
        return channelId;
      });
      setVoiceGuildId(guildId);
      // Aynı kanalda bile odak sekmesi liderliği alsın (çoklu sekme)
      claimVoiceLeadership(channelId, guildId);
    },
    [claimVoiceLeadership, prepareMicrophone, leaveActivityMembership],
  );

  const stopNsfwMonitors = useCallback(() => {
    nsfwShareMonitorRef.current?.stop();
    nsfwShareMonitorRef.current = null;
    nsfwCameraMonitorRef.current?.stop();
    nsfwCameraMonitorRef.current = null;
  }, []);

  const leave = useCallback(() => {
    const channelId = channelIdRef.current;
    const guildId = guildIdRef.current;
    intentionalLeaveRef.current = true;
    if (rejoinTimerRef.current) {
      window.clearTimeout(rejoinTimerRef.current);
      rejoinTimerRef.current = null;
    }
    rejoinAttemptRef.current = 0;
    transferringLeadershipRef.current = false;
    screenShareBusyRef.current = false;
    hadConnectedRef.current = false;
    softReconnectPendingRef.current = false;
    voicePasswordRef.current = undefined;
    clearActiveVoice();
    stopNsfwMonitors();
    setVoiceChannelId(null);
    setVoiceGuildId(null);
    setConnected(false);
    setVoiceOnOtherTab(false);
    setVoiceElsewherePlatform(null);
    setIsVoiceLeader(true);
    setAudioPlaybackBlocked(false);
    setParticipants([]);
    setError(null);
    setScreenSharing(false);
    screenSharingRef.current = false;
    setCameraEnabled(false);
    setAvailableScreenShares([]);
    focusedScreenShareIdRef.current = null;
    clearScreenShareView();
    clearCameraViews();
    postVoiceTabMessage(voiceBcRef.current, {
      type: 'leave',
      tabId: tabIdRef.current,
      at: Date.now(),
    });
    // Lider olmasa bile presence temizle — aksi halde sol panelde hayalet avatar kalır.
    if (channelId) {
      void leaveActivityMembership(guildId, channelId);
      void (async () => {
        try {
          await client.leaveVoiceState(channelId);
          if (guildId) emitLeaveAll(guildId);
        } catch {
          // ignore
        }
      })();
    }
    return channelId;
  }, [
    client,
    clearScreenShareView,
    clearCameraViews,
    stopNsfwMonitors,
    leaveActivityMembership,
  ]);

  /** Yetkili kick: sunucu VOICE_STATE leave/move yayınladığında oturumu güncelle */
  useEffect(() => {
    if (!user) return;
    const sock = client.connectSocket();
    const onVoice = (payload: {
      channelId: string | null;
      targetChannelId?: string | null;
      guildId?: string;
      user: { id: string };
      action: string;
    }) => {
      if (payload.user.id !== user.id) return;
      if (payload.action === 'move' && payload.targetChannelId && payload.guildId) {
        join(payload.targetChannelId, payload.guildId);
        return;
      }
      if (payload.action !== 'leave') return;
      // channelId null veya mevcut oda — her iki durumda da kopar
      if (
        payload.channelId &&
        channelIdRef.current &&
        payload.channelId !== channelIdRef.current
      ) {
        return;
      }
      if (!channelIdRef.current) return;
      // Kendi "hepsinden çık" isteğimizin yankısı (kanal geçişi) — atılma değil
      if (Date.now() - selfLeaveAllAtRef.current < 4000) return;
      leave();
      setError('Bu odadan çıkarıldın veya girişin engellendi.');
    };
    const onTakeover = (payload: VoiceTakeoverPayload) => {
      if (!channelIdRef.current) return;
      if (payload.clientId === client.getVoiceClientId()) return;
      yieldLiveKitLeadership(payload.platform ?? null);
    };
    sock.on(SocketEvents.VOICE_STATE, onVoice);
    sock.on(SocketEvents.VOICE_TAKEOVER, onTakeover);
    return () => {
      sock.off(SocketEvents.VOICE_STATE, onVoice);
      sock.off(SocketEvents.VOICE_TAKEOVER, onTakeover);
    };
  }, [user, client, leave, join, yieldLiveKitLeadership]);

  const applyParticipantVolume = useCallback((identity: string, volume: number) => {
    const room = roomRef.current;
    if (!room) return;
    const remote = room.remoteParticipants.get(identity);
    if (!remote) return;
    const out = audioSettingsRef.current.outputVolume;
    applyVoiceVolume(remote, out, Math.max(0, Math.min(200, volume)));
  }, []);

  const applyScreenShareAudioVolume = useCallback((identity: string, volume: number) => {
    const room = roomRef.current;
    if (!room) return;
    const remote = room.remoteParticipants.get(identity);
    if (!remote) return;
    const out = audioSettingsRef.current.outputVolume;
    setRemoteSourceVolume(
      remote,
      Track.Source.ScreenShareAudio,
      listenLevel(out, Math.max(0, Math.min(200, volume))),
    );
  }, []);

  const setParticipantVolume = useCallback(
    (identity: string, volume: number) => {
      const v = Math.max(0, Math.min(200, Math.round(volume)));
      if (v > 0) preMuteVolumesRef.current.delete(identity);
      participantVolumesRef.current.set(identity, v);
      setParticipantVolumes((prev) => {
        if (prev[identity] === v) return prev;
        const next = { ...prev, [identity]: v };
        saveParticipantVolumes(next);
        return next;
      });
      applyParticipantVolume(identity, v);
    },
    [applyParticipantVolume],
  );

  const getParticipantVolume = useCallback((identity: string) => {
    return participantVolumesRef.current.get(identity) ?? 100;
  }, []);

  const isLocalMutedParticipant = useCallback((identity: string) => {
    return (participantVolumesRef.current.get(identity) ?? 100) === 0;
  }, []);

  const toggleLocalMuteParticipant = useCallback(
    (identity: string) => {
      const cur = participantVolumesRef.current.get(identity) ?? 100;
      if (cur === 0) {
        const restore = preMuteVolumesRef.current.get(identity) ?? 100;
        preMuteVolumesRef.current.delete(identity);
        setParticipantVolume(identity, restore);
      } else {
        preMuteVolumesRef.current.set(identity, cur);
        setParticipantVolume(identity, 0);
      }
    },
    [setParticipantVolume],
  );

  const setScreenShareVolume = useCallback(
    (identity: string, volume: number) => {
      const v = Math.max(0, Math.min(100, Math.round(volume)));
      screenShareVolumesRef.current.set(identity, v);
      setScreenShareVolumes((prev) => {
        if (prev[identity] === v) return prev;
        const next = { ...prev, [identity]: v };
        saveScreenShareVolumes(next);
        return next;
      });
      applyScreenShareAudioVolume(identity, v);
    },
    [applyScreenShareAudioVolume],
  );

  const getScreenShareVolume = useCallback((identity: string) => {
    return screenShareVolumesRef.current.get(identity) ?? 100;
  }, []);

  const publishVoiceFlags = useCallback(
    async (nextMuted: boolean, nextDeafened: boolean) => {
      const channelId = channelIdRef.current;
      if (!channelId) return;
      try {
        await client.updateVoiceState(channelId, {
          muted: nextMuted,
          deafened: nextDeafened,
        });
        const guildId = guildIdRef.current;
        if (guildId) {
          client.emitVoiceState({
            guildId,
            channelId,
            muted: nextMuted,
            deafened: nextDeafened,
          });
        }
      } catch {
        // ignore
      }
    },
    [client],
  );

  const setMute = useCallback(
    async (next: boolean) => {
      const room = roomRef.current;
      const channelId = channelIdRef.current;
      if (!room || !channelId) return;
      if (afkSilenceRef.current && !next) return;
      if (mutedRef.current === next) return;
      try {
        // Seçenekler: odaya mikrofonsuz girildiyse iz ilk kez burada açılır
        await room.localParticipant.setMicrophoneEnabled(
          !next && pttGateOpen(),
          voiceAudioCaptureOptions(audioSettingsRef.current),
          voiceAudioPublishOptions(audioSettingsRef.current.audioBitrateKbps),
        );
        if (!next) setError(null);
      } catch (micErr) {
        if (!next) {
          // Açılmadı: "açık" gösterme, kullanıcı duyulmadığını bilsin
          setError(micPermissionErrorMessage(micErr));
          return;
        }
      }
      mutedRef.current = next;
      setMuted(next);
      refreshParticipants(room, next);
      await publishVoiceFlags(next, deafenedRef.current);
    },
    [publishVoiceFlags, pttGateOpen, refreshParticipants],
  );

  const setDeafen = useCallback(
    async (next: boolean) => {
      const room = roomRef.current;
      const channelId = channelIdRef.current;
      if (!room || !channelId) return;
      if (afkSilenceRef.current && !next) return;

      const prevMuted = mutedRef.current;
      const deafenChanged = deafenedRef.current !== next;
      deafenedRef.current = next;
      ensureRemoteAudioReceiving(room, next || afkSilenceRef.current);

      // Kulaklık mute ↔ mikrofon birlikte
      let nextMuted = mutedRef.current;
      if (next) {
        if (!mutedRef.current) {
          try {
            await room.localParticipant.setMicrophoneEnabled(false);
          } catch {
            // ignore
          }
          nextMuted = true;
          mutedRef.current = true;
          setMuted(true);
        }
      } else if (!afkSilenceRef.current) {
        if (mutedRef.current) {
          try {
            await room.localParticipant.setMicrophoneEnabled(pttGateOpen());
            nextMuted = false;
            mutedRef.current = false;
            setMuted(false);
          } catch (micErr) {
            setError(micPermissionErrorMessage(micErr));
          }
        }
      }

      if (!deafenChanged && nextMuted === prevMuted) return;

      setDeafened(next);
      refreshParticipants(room, nextMuted);
      await publishVoiceFlags(nextMuted, next);
    },
    [publishVoiceFlags, pttGateOpen, refreshParticipants],
  );

  /** A8 — push-to-talk + mute / deafen hotkeys while this tab has focus */
  const onPttHeldChange = useCallback((held: boolean) => {
    pttHeldRef.current = held;
    setPttHeld(held);
    const room = roomRef.current;
    if (!room || mutedRef.current || afkSilenceRef.current) return;
    void room.localParticipant.setMicrophoneEnabled(pttGateOpen()).catch(() => undefined);
  }, [pttGateOpen]);
  usePushToTalk({
    active: !!voiceChannelId && isVoiceLeader,
    settings: voiceInput,
    onHeldChange: onPttHeldChange,
    onToggleMute: () => void setMute(!mutedRef.current),
    onToggleDeafen: () => void setDeafen(!deafenedRef.current),
  });
  useEffect(() => {
    if (voiceInput.mode === 'voice') {
      pttHeldRef.current = false;
      setPttHeld(false);
    }
    const room = roomRef.current;
    if (!room || mutedRef.current || afkSilenceRef.current) return;
    void room.localParticipant.setMicrophoneEnabled(pttGateOpen()).catch(() => undefined);
  }, [voiceInput.mode, pttGateOpen]);

  const setAfkSilence = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        if (!afkSilenceRef.current) return;
        afkSilenceRef.current = false;
        const room = roomRef.current;
        if (room) ensureRemoteAudioReceiving(room, false);
        void (async () => {
          await setDeafen(false);
          await setMute(false);
        })();
        return;
      }
      afkSilenceRef.current = true;
      void (async () => {
        await setMute(true);
        await setDeafen(true);
      })();
    },
    [setMute, setDeafen],
  );

  const toggleMute = useCallback(async () => {
    if (afkSilenceRef.current) return;
    await setMute(!mutedRef.current);
  }, [setMute]);

  const toggleDeafen = useCallback(async () => {
    if (afkSilenceRef.current) return;
    await setDeafen(!deafenedRef.current);
  }, [setDeafen]);

  // Desktop oyun overlay (Ctrl+Shift+`) mute / deafen / üye listesi / hızlı sohbet
  useEffect(() => {
    type DesktopApi = {
      onOverlayVoiceCommand?: (cb: (p: { kind?: string }) => void) => () => void;
      onOverlayQuickChat?: (cb: (p: { text?: string }) => void) => () => void;
      setGameOverlayState?: (s: {
        members: Array<{ name: string; muted?: boolean; speaking?: boolean }>;
        toast?: string;
      }) => Promise<unknown>;
    };
    const api = (window as unknown as { dracordDesktop?: DesktopApi }).dracordDesktop;
    if (!api) return;
    const unsubVoice = api.onOverlayVoiceCommand?.((payload) => {
      if (payload?.kind === 'mute') void toggleMute();
      if (payload?.kind === 'deafen') void toggleDeafen();
    });
    const unsubChat = api.onOverlayQuickChat?.((payload) => {
      const text = payload?.text?.trim();
      if (text) setError(`Overlay: ${text}`);
    });
    return () => {
      unsubVoice?.();
      unsubChat?.();
    };
  }, [toggleMute, toggleDeafen]);

  useEffect(() => {
    const api = (
      window as unknown as {
        dracordDesktop?: {
          setGameOverlayState?: (s: {
            members: Array<{ name: string; muted?: boolean; speaking?: boolean }>;
          }) => Promise<unknown>;
        };
      }
    ).dracordDesktop;
    if (!api?.setGameOverlayState) return;
    let showMembers = true;
    try {
      const raw = window.localStorage.getItem('dracord.userPreferences.v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { overlay?: { showMembers?: boolean; enabled?: boolean } };
        if (parsed.overlay?.enabled === false) return;
        if (parsed.overlay?.showMembers === false) showMembers = false;
      }
    } catch {
      /* ignore */
    }
    void api.setGameOverlayState({
      members: showMembers
        ? participants.slice(0, 24).map((p) => ({
            name: p.displayName || p.id,
            muted: Boolean(p.muted),
            speaking: Boolean(p.speaking),
          }))
        : [],
    });
  }, [participants]);

  const syncSharePresence = useCallback(
    (sharing: boolean) => {
      const channelId = channelIdRef.current;
      if (!channelId) return;
      void client
        .updateVoiceState(channelId, { screenSharing: sharing })
        .catch(() => undefined);
      const gid = guildIdRef.current;
      if (gid) {
        client.emitVoiceState({
          guildId: gid,
          channelId,
          screenSharing: sharing,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
      }
    },
    [client],
  );

  const stopLocalScreenShare = useCallback(
    async (opts?: { nsfw?: boolean }) => {
      const room = roomRef.current;
      nsfwShareMonitorRef.current?.stop();
      nsfwShareMonitorRef.current = null;
      if (!room) {
        screenSharingRef.current = false;
        setScreenSharing(false);
        return;
      }
      try {
        const pubs = [
          ...room.localParticipant.trackPublications.values(),
        ].filter(
          (p) =>
            p.source === Track.Source.ScreenShare ||
            p.source === Track.Source.ScreenShareAudio,
        );
        for (const pub of pubs) {
          const track = pub.track;
          if (!track) continue;
          try {
            await room.localParticipant.unpublishTrack(track, true);
          } catch {
            // ignore
          }
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        try {
          await room.localParticipant.setScreenShareEnabled(false);
        } catch {
          // ignore
        }
      } catch (err) {
        console.warn('[voice] screen share stop', err);
      }
      screenSharingRef.current = false;
      setScreenSharing(false);
      syncSharePresence(false);
      if (focusedScreenShareIdRef.current === room.localParticipant.identity) {
        focusedScreenShareIdRef.current = null;
      }
      if (opts?.nsfw) {
        nsfwCooldownUntilRef.current = Date.now() + NSFW_RESHARE_COOLDOWN_MS;
        setError(nsfwBlockMessage('screen'));
      }
      try {
        applyScreenShareView(room);
        refreshParticipants(room, mutedRef.current);
      } catch {
        // ignore
      }
    },
    [applyScreenShareView, refreshParticipants, syncSharePresence],
  );

  const startLocalScreenShareNsfwGuard = useCallback(
    (room: Room) => {
      nsfwShareMonitorRef.current?.stop();
      nsfwShareMonitorRef.current = null;
      if (!audioSettingsRef.current.nsfwContentFilter) return;
      nsfwShareMonitorRef.current = startNsfwTrackMonitor({
        intervalMs: NSFW_SAMPLE_INTERVAL_MS,
        nsfwThreshold: nsfwThresholdRef.current,
        getTrack: () => {
          const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
          return pub?.track?.mediaStreamTrack ?? null;
        },
        onBlocked: () => {
          void stopLocalScreenShare({ nsfw: true });
        },
      });
    },
    [stopLocalScreenShare],
  );

  const stopLocalCamera = useCallback(
    async (opts?: { nsfw?: boolean }) => {
      const room = roomRef.current;
      nsfwCameraMonitorRef.current?.stop();
      nsfwCameraMonitorRef.current = null;
      if (!room) {
        setCameraEnabled(false);
        return;
      }
      try {
        await room.localParticipant.setCameraEnabled(false);
      } catch {
        // ignore
      }
      setCameraEnabled(false);
      syncCameraTracks(room);
      refreshParticipants(room, mutedRef.current);
      if (opts?.nsfw) {
        nsfwCooldownUntilRef.current = Date.now() + NSFW_RESHARE_COOLDOWN_MS;
        setError(nsfwBlockMessage('camera'));
      }
    },
    [refreshParticipants, syncCameraTracks],
  );

  const startLocalCameraNsfwGuard = useCallback(
    (room: Room) => {
      nsfwCameraMonitorRef.current?.stop();
      nsfwCameraMonitorRef.current = null;
      if (!audioSettingsRef.current.nsfwContentFilter) return;
      nsfwCameraMonitorRef.current = startNsfwTrackMonitor({
        intervalMs: NSFW_SAMPLE_INTERVAL_MS,
        nsfwThreshold: nsfwThresholdRef.current,
        getTrack: () => {
          const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
          return pub?.track?.mediaStreamTrack ?? null;
        },
        onBlocked: () => {
          void stopLocalCamera({ nsfw: true });
        },
      });
    },
    [stopLocalCamera],
  );

  const toggleScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;

    if (screenSharingRef.current) {
      setError(null);
      screenShareBusyRef.current = true;
      try {
        await stopLocalScreenShare();
      } finally {
        screenShareBusyRef.current = false;
      }
      return;
    }

    if (
      audioSettingsRef.current.nsfwContentFilter &&
      Date.now() < nsfwCooldownUntilRef.current
    ) {
      const sec = Math.ceil((nsfwCooldownUntilRef.current - Date.now()) / 1000);
      setError(
        `Uygunsuz içerik engeli aktif — ekran paylaşımı ${sec} sn sonra tekrar denenebilir.`,
      );
      return;
    }

    setError(null);
    screenShareBusyRef.current = true;

    let shareCap = screenShareCaptureResolution(audioSettingsRef.current);
    const shareCaptureOpts = (withAudio: boolean) =>
      ({
        audio: withAudio ? SHARE_AUDIO_CAPTURE : false,
        resolution: {
          width: shareCap.width,
          height: shareCap.height,
          frameRate: shareCap.frameRate,
        },
        contentHint: 'detail' as const,
      }) as const;

    // AV1/VP9 ekran kartında kodlanamıyorsa işlemciye düşer (6 fps, bulanık) → H.264'e geç
    const codec = await resolveShareCodec(shareCap);
    if (codec.capture) shareCap = codec.capture;
    if (codec.note) setError(codec.note);
    const sharePublishOpts = {
      simulcast: true,
      screenShareEncoding: {
        maxBitrate: shareCap.maxBitrate,
        maxFramerate: shareCap.frameRate,
      },
      screenShareSimulcastLayers: screenShareSimulcastLayersForHeight(shareCap.height),
      ...codec.options,
      degradationPreference: 'maintain-resolution' as const,
    };

    try {
      try {
        await room.localParticipant.setScreenShareEnabled(
          true,
          shareCaptureOpts(true),
          sharePublishOpts,
        );
      } catch (audioErr) {
        // Windows/Chrome’da sistem sesi sık fail eder — video-only ile devam
        if (!isScreenShareAudioFailure(audioErr)) throw audioErr;
        try {
          await room.localParticipant.setScreenShareEnabled(false);
        } catch {
          // ignore
        }
        await room.localParticipant.setScreenShareEnabled(
          true,
          shareCaptureOpts(false),
          sharePublishOpts,
        );
      }
      setScreenSharing(true);
      screenSharingRef.current = true;
      syncSharePresence(true);
      focusedScreenShareIdRef.current = room.localParticipant.identity;
      applyScreenShareView(room);
      refreshParticipants(room, mutedRef.current);
      startLocalScreenShareNsfwGuard(room);
      // Telif heuristiği: yayın track etiketini / displaySurface bilgisini gönder
      const gid = guildIdRef.current;
      const cid = channelIdRef.current;
      if (gid) {
        const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
        const label =
          pub?.track?.mediaStreamTrack?.label?.trim() ||
          (pub?.track as { name?: string } | undefined)?.name ||
          '';
        if (label) {
          void client
            .reportGuildScreenSignal(gid, {
              windowTitle: label,
              channelId: cid ?? undefined,
            })
            .catch(() => undefined);
        }
      }
    } catch (err) {
      setScreenSharing(false);
      screenSharingRef.current = false;
      syncSharePresence(false);
      setError(screenShareErrorMessage(err));
      try {
        await room.localParticipant.setScreenShareEnabled(false);
      } catch {
        // ignore
      }
      // Mic’i yeniden doğrula — paylaşım hatası odayı düşürmesin
      try {
        if (!mutedRef.current && !deafenedRef.current) {
          await room.localParticipant.setMicrophoneEnabled(pttGateOpen());
        }
      } catch {
        // ignore
      }
    } finally {
      screenShareBusyRef.current = false;
    }
  }, [
    client,
    refreshParticipants,
    applyScreenShareView,
    stopLocalScreenShare,
    startLocalScreenShareNsfwGuard,
    syncSharePresence,
  ]);

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    setError(null);
    const next = !cameraEnabled;
    if (!next) {
      await stopLocalCamera();
      void refreshAudioDevices();
      return;
    }
    if (
      audioSettingsRef.current.nsfwContentFilter &&
      Date.now() < nsfwCooldownUntilRef.current
    ) {
      const sec = Math.ceil((nsfwCooldownUntilRef.current - Date.now()) / 1000);
      setError(
        `Uygunsuz içerik engeli aktif — kamera ${sec} sn sonra tekrar açılabilir.`,
      );
      return;
    }
    try {
      const opts = audioSettingsRef.current.videoDeviceId
        ? { deviceId: audioSettingsRef.current.videoDeviceId }
        : undefined;
      await room.localParticipant.setCameraEnabled(true, opts);
      setCameraEnabled(true);
      syncCameraTracks(room);
      refreshParticipants(room, mutedRef.current);
      startLocalCameraNsfwGuard(room);
      void refreshAudioDevices();
    } catch (err) {
      setCameraEnabled(false);
      setError(cameraErrorMessage(err));
      try {
        await room.localParticipant.setCameraEnabled(false);
      } catch {
        // ignore
      }
    }
  }, [
    cameraEnabled,
    refreshParticipants,
    syncCameraTracks,
    refreshAudioDevices,
    stopLocalCamera,
    startLocalCameraNsfwGuard,
  ]);

  /** İzleyici: uzak paylaşımda NSFW → izlemeyi kes (filtre açıksa) */
  useEffect(() => {
    const share = activeScreenShare;
    if (
      !share ||
      share.isLocal ||
      screenShareViewPaused ||
      !audioSettings.nsfwContentFilter
    ) {
      return;
    }

    let stopped = false;
    let hits = 0;
    let timer: number | null = null;
    let inFlight = false;

    const tick = async () => {
      if (stopped || inFlight) return;
      const el = screenVideoElRef.current;
      if (!el || el.readyState < 2) return;
      inFlight = true;
      try {
        const { classifyVideoElement } = await import('@/lib/nsfw-screen-guard');
        const verdict = await classifyVideoElement(el);
        if (stopped) return;
        // Fail-closed: tarama yoksa da izlemeyi durdur
        if (!verdict || verdict.blocked) {
          hits += 1;
          if (hits >= (verdict?.blocked ? 2 : 3)) {
            hits = 0;
            pauseScreenShareView();
            setError(nsfwBlockMessage('view'));
          }
        } else {
          hits = 0;
        }
      } catch {
        hits += 1;
        if (hits >= 3) {
          hits = 0;
          pauseScreenShareView();
          setError(nsfwBlockMessage('view'));
        }
      } finally {
        inFlight = false;
      }
    };

    timer = window.setTimeout(() => {
      void tick();
      timer = window.setInterval(() => void tick(), NSFW_SAMPLE_INTERVAL_MS);
    }, 1000);

    return () => {
      stopped = true;
      if (timer != null) {
        window.clearTimeout(timer);
        window.clearInterval(timer);
      }
    };
  }, [
    activeScreenShare,
    screenShareViewPaused,
    pauseScreenShareView,
    audioSettings.nsfwContentFilter,
  ]);

  const setVideoDevice = useCallback(
    async (deviceId: string) => {
      const next = { ...audioSettingsRef.current, videoDeviceId: deviceId };
      persistAudio(next);
      const room = roomRef.current;
      if (!room) return;
      try {
        if (deviceId) {
          await room.switchActiveDevice('videoinput', deviceId);
        } else {
          const devices = await Room.getLocalDevices('videoinput', false);
          const fallback = devices.find((d) => d.deviceId && d.deviceId !== 'default') ?? devices[0];
          if (fallback?.deviceId) {
            await room.switchActiveDevice('videoinput', fallback.deviceId);
          }
        }
        if (cameraEnabled) {
          syncCameraTracks(room);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Kamera aygıtı değiştirilemedi');
      }
    },
    [persistAudio, cameraEnabled, syncCameraTracks],
  );

  const setInputDevice = useCallback(
    async (deviceId: string) => {
      const next = { ...audioSettingsRef.current, inputDeviceId: deviceId };
      persistAudio(next);
      const room = roomRef.current;
      if (!room) return;
      try {
        if (deviceId) {
          await room.switchActiveDevice('audioinput', deviceId);
        }
        // boş = tarayıcı / sistem varsayılanı — listedeki ilk cihaza zorlama
        const mic = getMicTrack(room);
        if (mic && !deepFilterActiveRef.current) {
          micGainRef.current = null;
          await applyMicGainToTrack(mic, next.micVolume).catch(() => undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Giriş aygıtı değiştirilemedi');
      }
    },
    [persistAudio, applyMicGainToTrack],
  );

  const setOutputDevice = useCallback(
    async (deviceId: string) => {
      const next = { ...audioSettingsRef.current, outputDeviceId: deviceId };
      persistAudio(next);
      const room = roomRef.current;
      if (!room) return;
      try {
        if (deviceId) {
          await room.switchActiveDevice('audiooutput', deviceId);
        }
        // boş = sistem varsayılanı
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Çıkış aygıtı değiştirilemedi');
      }
    },
    [persistAudio],
  );

  const setMicVolume = useCallback(
    (volume: number) => {
      const micVolume = clampVol(volume);
      const next = { ...audioSettingsRef.current, micVolume };
      persistAudio(next);
      const room = roomRef.current;
      const mic = room ? getMicTrack(room) : undefined;
      if (mic) {
        void applyMicGainToTrack(mic, micVolume).catch(() => undefined);
      }
    },
    [persistAudio, applyMicGainToTrack],
  );

  const setOutputVolume = useCallback(
    (volume: number) => {
      const outputVolume = clampVol(volume);
      const next = { ...audioSettingsRef.current, outputVolume };
      persistAudio(next);
      const room = roomRef.current;
      if (room) {
        applyOutputVolume(
          room,
          outputVolume,
          participantVolumesRef.current,
          screenShareVolumesRef.current,
        );
      }
    },
    [persistAudio],
  );

  const applyAudioBitrateToRoom = useCallback(
    async (room: Room, kbps: VoiceBitrateKbps) => {
      const publish = voiceAudioPublishOptions(kbps);
      room.options.publishDefaults = {
        ...room.options.publishDefaults,
        ...publish,
      };
      const mic = getMicTrack(room);
      if (!mic) return;
      const wasMuted = mutedRef.current;
      await room.localParticipant.unpublishTrack(mic, false);
      await room.localParticipant.publishTrack(mic, publish);
      if (wasMuted || !pttGateOpen()) {
        await room.localParticipant.setMicrophoneEnabled(false);
      }
      await applyMicGainToTrack(mic, audioSettingsRef.current.micVolume).catch(() => undefined);
    },
    [applyMicGainToTrack],
  );

  const setAudioBitrate = useCallback(
    async (kbps: VoiceBitrateKbps) => {
      const audioBitrateKbps = normalizeBitrateKbps(kbps);
      const next = { ...audioSettingsRef.current, audioBitrateKbps };
      persistAudio(next);
      const room = roomRef.current;
      if (!room) return;
      try {
        await applyAudioBitrateToRoom(room, audioBitrateKbps);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Ses kalitesi uygulanamadı');
      }
    },
    [persistAudio, applyAudioBitrateToRoom],
  );

  const applyScreenShareQualityChange = useCallback(
    async (patch: Partial<Pick<VoiceAudioSettings, 'screenShareResolution' | 'screenShareFps'>>) => {
      const next = { ...audioSettingsRef.current, ...patch };
      persistAudio(next);
      if (!screenSharingRef.current) return;
      await toggleScreenShare();
      await toggleScreenShare();
    },
    [persistAudio, toggleScreenShare],
  );

  const setScreenShareResolution = useCallback(
    async (id: ScreenShareResolutionId) => {
      await applyScreenShareQualityChange({
        screenShareResolution: normalizeScreenShareResolution(id),
      });
    },
    [applyScreenShareQualityChange],
  );

  const setScreenShareFps = useCallback(
    async (fps: ScreenShareFps) => {
      await applyScreenShareQualityChange({
        screenShareFps: normalizeScreenShareFps(fps),
      });
    },
    [applyScreenShareQualityChange],
  );

  const setScreenShareViewQuality = useCallback(
    (id: ScreenShareViewQualityId) => {
      const screenShareViewQuality = normalizeScreenShareViewQuality(id);
      persistAudio({ ...audioSettingsRef.current, screenShareViewQuality });
      const room = roomRef.current;
      if (!room) return;
      // Odaklı uzak yayına hemen uygula (bind early-return olsa bile)
      const focusId =
        focusedScreenShareIdRef.current && focusedScreenShareIdRef.current !== '__none__'
          ? focusedScreenShareIdRef.current
          : activeScreenShareIdRef.current;
      if (focusId && !screenShareViewPausedRef.current) {
        const p = room.remoteParticipants.get(focusId);
        const pub = p?.getTrackPublication(Track.Source.ScreenShare) as
          | RemoteTrackPublication
          | undefined;
        if (pub) applyRemoteScreenShareViewQuality(pub, screenShareViewQuality, { focused: true });
      }
      applyScreenShareView(room);
    },
    [persistAudio, applyScreenShareView],
  );

  /** Uzak kontrol edilirken paylaşımda metin netliği (contentHint=detail, çözünürlük koru) */
  const sharerDetailPrevRef = useRef<string | null>(null);
  const setRemoteControlSharerDetail = useCallback((on: boolean) => {
    const room = roomRef.current;
    const pub = room?.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    const lt = pub?.track as
      | (LocalVideoTrackLike & { mediaStreamTrack?: MediaStreamTrack })
      | undefined;
    const mst = lt?.mediaStreamTrack;
    if (!mst) return;
    try {
      if (on) {
        if (sharerDetailPrevRef.current === null) sharerDetailPrevRef.current = mst.contentHint || '';
        mst.contentHint = 'detail';
        void lt?.setDegradationPreference?.('maintain-resolution');
      } else if (sharerDetailPrevRef.current !== null) {
        mst.contentHint = sharerDetailPrevRef.current;
        sharerDetailPrevRef.current = null;
      }
    } catch {
      /* ignore */
    }
  }, []);

  const setRemoteControlQualityBoost = useCallback(
    (on: boolean) => {
      if (remoteControlBoostRef.current === on) return;
      remoteControlBoostRef.current = on;
      const room = roomRef.current;
      if (room) applyScreenShareView(room);
    },
    [applyScreenShareView],
  );

  const setNsfwContentFilter = useCallback(
    (enabled: boolean) => {
      // Platform floor: Trusted değilse istemci filtreyi tamamen kapatamaz
      const allowOff = nsfwClientOffAllowedRef.current;
      const nsfwContentFilter = enabled ? true : allowOff ? false : true;
      if (!enabled && !allowOff) {
        setError(
          'İçerik filtresi bu sunucuda kapatılamaz. Sunucu sahibi, platform yöneticisi veya güvenilir sunucu listesindeki sunucularda kapatılabilir.',
        );
      }
      persistAudio({ ...audioSettingsRef.current, nsfwContentFilter });
      const room = roomRef.current;
      if (!nsfwContentFilter) {
        nsfwShareMonitorRef.current?.stop();
        nsfwShareMonitorRef.current = null;
        nsfwCameraMonitorRef.current?.stop();
        nsfwCameraMonitorRef.current = null;
        return;
      }
      if (!room) return;
      if (screenSharingRef.current) startLocalScreenShareNsfwGuard(room);
      if (cameraEnabled) startLocalCameraNsfwGuard(room);
    },
    [persistAudio, startLocalScreenShareNsfwGuard, startLocalCameraNsfwGuard, cameraEnabled],
  );

  const toggleNoiseCancellation = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;

    const mic = getMicTrack(room);
    if (!mic) {
      setNoiseNote('Mikrofon henüz hazır değil; ses kanalına bağlandıktan sonra dene.');
      return;
    }

    const next = !noiseCancellation;
    const micVolume = audioSettingsRef.current.micVolume;

    // A9 — RNNoise: the light engine (chosen in settings) and the fallback for DeepFilterNet
    const startRnnoise = async (): Promise<boolean> => {
      if (!isRnnoiseSupported()) return false;
      try {
        try {
          await mic.stopProcessor();
        } catch {
          // ignore
        }
        micGainRef.current = null;
        await mic.restartTrack({
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
          deviceId: audioSettingsRef.current.inputDeviceId || undefined,
        });
        await mic.setProcessor(new RnnoiseTrackProcessor() as never);
        deepFilterActiveRef.current = true;
        clarityRef.current = null;
        setNoiseCancellation(true);
        return true;
      } catch {
        return false;
      }
    };

    if (next && loadNoiseEngine() === 'rnnoise') {
      if (await startRnnoise()) {
        setNoiseNote('RNNoise etkin (hafif mod) — arka plan gürültüsü azaltılıyor.');
        return;
      }
    }

    if (next) {
      try {
        const { VoiceClarityProcessor, isVoiceClaritySupported } = await import(
          'denoise-voice-clarity'
        );
        if (!isVoiceClaritySupported()) throw new Error('unsupported');

        try {
          await mic.stopProcessor();
        } catch {
          // ignore
        }
        micGainRef.current = null;

        await mic.restartTrack({
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
          deviceId: audioSettingsRef.current.inputDeviceId || undefined,
        });

        const processor = new VoiceClarityProcessor({
          enabled: true,
          presenceGainDb: micVolumeToPresenceDb(micVolume),
          attenuationLimitDb: 30,
        });
        await mic.setProcessor(processor);
        deepFilterActiveRef.current = true;
        clarityRef.current = processor;
        setNoiseCancellation(true);
        setNoiseNote('DeepFilterNet etkin — arka plan gürültüsü azaltılıyor.');
      } catch (err) {
        deepFilterActiveRef.current = false;
        clarityRef.current = null;
        if (await startRnnoise()) {
          setNoiseNote('DeepFilterNet açılamadı; RNNoise (hafif) kullanılıyor.');
          return;
        }
        setNoiseCancellation(false);
        setNoiseNote(
          err instanceof Error && err.message === 'unsupported'
            ? 'Bu tarayıcı DeepFilterNet desteklemiyor; tarayıcı gürültü engelleme kullanılıyor.'
            : 'DeepFilterNet yüklenemedi; tarayıcı gürültü engelleme kullanılıyor.',
        );
        await mic.restartTrack({
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          deviceId: audioSettingsRef.current.inputDeviceId || undefined,
        });
        await applyMicGainToTrack(mic, micVolume).catch(() => undefined);
      }
      return;
    }

    try {
      if (deepFilterActiveRef.current) await mic.stopProcessor();
    } catch {
      // ignore
    }
    deepFilterActiveRef.current = false;
    clarityRef.current = null;
    micGainRef.current = null;
    setNoiseCancellation(false);
    setNoiseNote('Gürültü engelleme kapalı.');
    await mic.restartTrack({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      deviceId: audioSettingsRef.current.inputDeviceId || undefined,
    });
    await applyMicGainToTrack(mic, micVolume).catch(() => undefined);
  }, [noiseCancellation, applyMicGainToTrack]);

  /** A10 — camera background (blur / virtual), applied on this device */
  const [cameraBg] = useCameraBackground();
  useEffect(() => {
    const room = roomRef.current;
    const pub = room?.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = cameraEnabled ? (pub?.track as unknown as CameraTrackLike | undefined) : null;
    void applyCameraBackground(track, cameraBg, () => import('@livekit/track-processors') as unknown as Promise<TrackProcessorsModule>)
      .then((ok) => {
        if (!ok) setError('Bu cihaz kamera arka planını desteklemiyor.');
      })
      .catch(() => setError('Kamera arka planı uygulanamadı.'));
  }, [cameraEnabled, cameraBg]);

  const value = useMemo<VoiceSessionValue>(
    () => ({
      // eslint-disable-next-line react-hooks/exhaustive-deps -- oda bağlantı/katılımcı değişince memo zaten yenilenir
      room: roomRef.current,
      pushToTalk: voiceInput.mode === 'ptt',
      pttHeld,
      voiceChannelId,
      voiceGuildId,
      connected,
      isVoiceLeader,
      voiceOnOtherTab,
      voiceElsewherePlatform,
      reclaimVoice,
      latencyMs,
      serverLatencyMs,
      muted,
      deafened,
      cameraEnabled,
      screenSharing,
      activeScreenShare,
      availableScreenShares,
      screenShareViewPaused,
      focusScreenShare,
      pauseScreenShareView,
      resumeScreenShareView,
      setScreenVideoElement,
      getScreenShareStats,
      setCameraVideoElement,
      participants,
      participantVolumes,
      screenShareVolumes,
      error,
      audioPlaybackBlocked,
      unlockAudio,
      noiseCancellation,
      noiseNote,
      audioSettings,
      audioInputDevices,
      audioOutputDevices,
      videoInputDevices,
      refreshAudioDevices,
      setInputDevice,
      setOutputDevice,
      setVideoDevice,
      setMicVolume,
      setOutputVolume,
      setAudioBitrate,
      setScreenShareResolution,
      setScreenShareFps,
      setScreenShareViewQuality,
      setRemoteControlQualityBoost,
      setRemoteControlSharerDetail,
      setNsfwContentFilter,
      setParticipantVolume,
      getParticipantVolume,
      toggleLocalMuteParticipant,
      isLocalMutedParticipant,
      setScreenShareVolume,
      getScreenShareVolume,
      join,
      prepareMicrophone,
      leave,
      toggleMute,
      toggleDeafen,
      setMute,
      setDeafen,
      setAfkSilence,
      toggleCamera,
      toggleScreenShare,
      toggleNoiseCancellation,
    }),
    [
      voiceChannelId,
      voiceGuildId,
      connected,
      isVoiceLeader,
      pttHeld,
      voiceInput.mode,
      voiceOnOtherTab,
      voiceElsewherePlatform,
      reclaimVoice,
      latencyMs,
      serverLatencyMs,
      muted,
      deafened,
      cameraEnabled,
      screenSharing,
      activeScreenShare,
      availableScreenShares,
      screenShareViewPaused,
      focusScreenShare,
      pauseScreenShareView,
      resumeScreenShareView,
      setScreenVideoElement,
      getScreenShareStats,
      setCameraVideoElement,
      participants,
      participantVolumes,
      screenShareVolumes,
      error,
      audioPlaybackBlocked,
      unlockAudio,
      noiseCancellation,
      noiseNote,
      audioSettings,
      audioInputDevices,
      audioOutputDevices,
      videoInputDevices,
      refreshAudioDevices,
      setInputDevice,
      setOutputDevice,
      setVideoDevice,
      setMicVolume,
      setOutputVolume,
      setAudioBitrate,
      setScreenShareResolution,
      setScreenShareFps,
      setScreenShareViewQuality,
      setRemoteControlQualityBoost,
      setRemoteControlSharerDetail,
      setNsfwContentFilter,
      setParticipantVolume,
      getParticipantVolume,
      toggleLocalMuteParticipant,
      isLocalMutedParticipant,
      setScreenShareVolume,
      getScreenShareVolume,
      join,
      prepareMicrophone,
      leave,
      toggleMute,
      toggleDeafen,
      setMute,
      setDeafen,
      setAfkSilence,
      toggleCamera,
      toggleScreenShare,
      toggleNoiseCancellation,
    ],
  );

  return (
    <VoiceSessionContext.Provider value={value}>{children}</VoiceSessionContext.Provider>
  );
}

export function useVoiceSession(): VoiceSessionValue {
  const ctx = useContext(VoiceSessionContext);
  if (!ctx) {
    throw new Error('useVoiceSession VoiceSessionProvider içinde kullanılmalı');
  }
  return ctx;
}

/** @deprecated use useVoiceSession */
export function useVoiceRoom(channelId: string | undefined, guildId?: string) {
  const voice = useVoiceSession();
  useEffect(() => {
    if (channelId && guildId) {
      voice.join(channelId, guildId);
    }
  }, [channelId, guildId, voice]);
  return voice;
}
