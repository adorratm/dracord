import { measureServerLatency, pageVisible, SERVER_LATENCY_INTERVAL_MS } from '@dracord/ui/server-latency';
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
import {
  LocalAudioTrack,
  LocalTrack,
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { DRACORD_BOT_USER_ID } from '@dracord/types';
import type { VoiceParticipant } from '@dracord/ui';
import {
  RnnoiseTrackProcessor,
  applyCameraBackground,
  useCameraBackground,
  type CameraTrackLike,
  type TrackProcessorsModule,
  isRnnoiseSupported,
  onGameFrameChange,
  reportVoiceActivity,
  shouldTransmit,
  toElectronAccelerator,
  toWindowsVks,
  usePushToTalk,
  useVoiceInputSettings,
  resolveShareCodec,
} from '@dracord/ui';
import { API_URL } from '../config';
import {
  loadVoiceAudioSettings,
  audioBitrateToMaxBitrate,
  normalizeBitrateKbps,
  normalizeScreenShareFps,
  normalizeScreenShareResolution,
  normalizeScreenShareViewQuality,
  saveVoiceAudioSettings,
  screenShareCaptureResolution,
  SCREEN_SHARE_VIEW_QUALITY_SPECS,
  type ScreenShareFps,
  type ScreenShareResolutionId,
  type ScreenShareViewQualityId,
  type VoiceAudioSettings,
  type VoiceBitrateKbps,
} from '@/lib/voice-settings';
import {
  MAX_PARTICIPANT_VOLUME,
  loadScreenShareVolumes,
  saveParticipantVolumes,
  saveScreenShareVolumes,
} from '@/lib/participant-volumes';
import {
  NSFW_RESHARE_COOLDOWN_MS,
  NSFW_SAMPLE_INTERVAL_MS,
  nsfwBlockMessage,
  startNsfwTrackMonitor,
  type NsfwMonitorHandle,
} from '@/lib/nsfw-screen-guard';
import {
  applyRemoteScreenShareViewQuality,
  clearScreenShareQualityFloor,
  isScreenShareAudioFailure,
  listenLevel,
  screenShareErrorMessage,
  screenShareSimulcastLayersForHeight,
  SHARE_AUDIO_CAPTURE,
  voiceLevel,
  isLeftShareAudio,
  setRemoteSourceVolume,
  setShareViewLeft,
  watchShareDucking,
  type ActiveScreenShare,
} from '@dracord/ui/screen-share';
import {
  ScreenSharePicker,
  type DesktopCaptureSource,
  type ScreenShareSelection,
} from '../components/ScreenSharePicker';
import { playUiTone } from '@/lib/sounds';
import { SocketEvents, connectVoiceWithFallback, voiceUrlCandidates } from '@dracord/sdk';
import type { VoiceStatePayload, VoiceTakeoverPayload } from '@dracord/types';
import { useAuth } from '../auth';
import { watchMicSilence } from './mic-silence';
import { createVoiceBoost, type VoiceBoost } from './voice-boost';
import { createReceiveCheck } from './receive-check';
import { loadDesktopParticipantVolumes } from './participant-volume-migration';

/** Gelen sesi denetleme aralığı (ms) */
const REMOTE_AUDIO_CHECK_MS = 8_000;

const NOISE_ON_KEY = 'dracord.noise-cancellation';
const trackCtxSet = new WeakSet<object>();
let sharedAudioCtx: AudioContext | null = null;
function loadNoiseOn(): boolean {
  try {
    return localStorage.getItem(NOISE_ON_KEY) === '1';
  } catch {
    return false;
  }
}
function saveNoiseOn(on: boolean): void {
  try {
    localStorage.setItem(NOISE_ON_KEY, on ? '1' : '0');
  } catch {
    /* private mode */
  }
}

type AudioDevice = { deviceId: string; label: string };

const MIC_FAILED_MSG = 'Mikrofon açılamadı. Ayarlar › Ses bölümünden mikrofonunu kontrol et.';
const MIC_SILENT_MSG =
  'Mikrofonundan hiç ses gelmiyor, seni duymuyorlar. Ayarlar › Ses bölümünden doğru mikrofonu seç.';

const PEER_SILENT_SUFFIX =
  ' kişisinin mikrofonundan ses gelmiyor. Sorun onun tarafında: mikrofon seçimini kontrol etsin.';

const NO_CAMERA_MSG =
  'Kamera bulunamadı. Bağlı bir webcam veya telefon kamerası olduğundan emin ol.';

async function listVideoInputDevices(): Promise<MediaDeviceInfo[]> {
  try {
    const devices = await Room.getLocalDevices('videoinput', false);
    return devices.filter((d) => Boolean(d.deviceId));
  } catch {
    /* fall through */
  }
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'videoinput' && Boolean(d.deviceId));
  } catch {
    return [];
  }
}

function cameraErrorMessage(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    name === 'NotAllowedError' ||
    /permission denied|notallowed|denied by user/i.test(msg)
  ) {
    return 'Kamera izni reddedildi. Sistem ayarlarından kamera erişimine izin ver.';
  }
  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    /not found|requested device not found|no.*device/i.test(msg)
  ) {
    return NO_CAMERA_MSG;
  }
  if (name === 'NotReadableError' || /could not start|in use/i.test(msg)) {
    return 'Kamera başka bir uygulama tarafından kullanılıyor olabilir.';
  }
  return msg || 'Kamera açılamadı';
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
  return Math.max(1, Math.round(Math.min(...samples)));
}

type VoiceSessionApi = {
  /** A8 — push-to-talk mode is on / the key is held right now */
  pushToTalk: boolean;
  pttHeld: boolean;
  voiceChannelId: string | null;
  voiceGuildId: string | null;
  voiceChannelName: string | null;
  connected: boolean;
  /** WebRTC RTT (ping), ms */
  latencyMs: number | null;
  /** API/sunucu HTTP RTT, ms */
  serverLatencyMs: number | null;
  status: string | null;
  muted: boolean;
  deafened: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  noiseCancellation: boolean;
  peers: VoiceParticipant[];
  /** Web MusicPlayerBar uyumu — peers ile aynı */
  participants: VoiceParticipant[];
  screenShares: ActiveScreenShare[];
  activeScreenShare: ActiveScreenShare | null;
  screenShareViewPaused: boolean;
  screenShareVolumes: Record<string, number>;
  participantVolumes: Record<string, number>;
  audioSettings: VoiceAudioSettings;
  audioInputDevices: AudioDevice[];
  audioOutputDevices: AudioDevice[];
  videoDevices: AudioDevice[];
  room: Room | null;
  /** Ses web/mobilde; bu istemci LiveKit dinlemiyor */
  voiceOnOtherClient: boolean;
  voiceElsewherePlatform: string | null;
  reclaimVoice: () => Promise<void>;
  join: (
    guildId: string,
    channel: { id: string; name: string; type?: string },
    opts?: { password?: string },
  ) => Promise<void>;
  leave: () => Promise<string | null>;
  setMuted: (v: boolean) => void;
  setDeafened: (v: boolean) => void;
  /** AFK kanalı: zorla mute+deafen, konuşma göstergesi kapalı, kimse duyulmaz */
  setAfkSilence: (enabled: boolean) => void;
  /** Bağlı ses kanalının tipi (AFK zamanlayıcı için) */
  voiceChannelType: string | null;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  toggleNoiseCancellation: () => void;
  focusScreenShare: (identity: string) => void;
  pauseScreenShareView: () => void;
  resumeScreenShareView: () => void;
  setScreenVideoElement: (el: HTMLVideoElement | null) => void;
  /** Odaktaki ekran paylaşımının WebRTC istatistikleri (istatistik katmanı) */
  getScreenShareStats: () => Promise<RTCStatsReport | undefined>;
  setScreenShareVolume: (identity: string, volume: number) => void;
  setParticipantVolume: (identity: string, volume: number) => void;
  getParticipantVolume: (identity: string) => number;
  isLocalMutedParticipant: (identity: string) => boolean;
  toggleLocalMuteParticipant: (identity: string) => void;
  setMicVolume: (v: number) => void;
  setOutputVolume: (v: number) => void;
  setInputDevice: (deviceId: string) => Promise<void>;
  setOutputDevice: (deviceId: string) => Promise<void>;
  setVideoDevice: (deviceId: string) => Promise<void>;
  setAudioBitrate: (kbps: VoiceBitrateKbps) => void;
  refreshAudioDevices: (force?: boolean) => Promise<void>;
  setScreenShareResolution: (id: ScreenShareResolutionId) => Promise<void>;
  setScreenShareFps: (fps: ScreenShareFps) => Promise<void>;
  setScreenShareViewQuality: (id: ScreenShareViewQualityId) => void;
  /** Uzak kontrol aktifken izlenen yayını en yüksek kaliteye zorla (ayarı değiştirmez) */
  setRemoteControlQualityBoost: (on: boolean) => void;
  /** Paylaşan: kontrol edilirken metin netliği önceliği */
  setRemoteControlSharerDetail: (on: boolean) => void;
  /** Klip kaydı (A3): ekran paylaşımının görüntü + ses izleri */
  getScreenShareStream: (identity: string) => MediaStream | null;
  setNsfwContentFilter: (enabled: boolean) => void;
  attachCamera: (identity: string, el: HTMLVideoElement | null) => void;
};

const Ctx = createContext<VoiceSessionApi | null>(null);

type LocalVideoTrackLike = { setDegradationPreference?: (p: RTCDegradationPreference) => Promise<void> | void };
export function VoiceSessionProvider({ children }: { children: ReactNode }) {
  const { client, user } = useAuth();
  const roomRef = useRef<Room | null>(null);
  const attached = useRef<HTMLMediaElement[]>([]);
  const cameraEls = useRef<Map<string, HTMLVideoElement>>(new Map());
  const cameraTracksRef = useRef<Map<string, Track>>(new Map());
  const joinGen = useRef(0);
  const knownPeersRef = useRef(new Set<string>());
  const intentionalLeaveRef = useRef(false);
  const rejoinTimerRef = useRef<number | null>(null);
  const rejoinAttemptRef = useRef(0);
  const voiceChannelIdRef = useRef<string | null>(null);
  const voiceGuildIdRef = useRef<string | null>(null);
  const screenVideoElRef = useRef<HTMLVideoElement | null>(null);
  const focusedShareIdRef = useRef<string | null>(null);
  /** Bağlı ekran paylaşımı kimliği — gereksiz re-attach önlemek için */
  const activeScreenShareIdRef = useRef<string | null>(null);
  const viewPausedRef = useRef(false);
  const screenSharingRef = useRef(false);
  const audioSettingsRef = useRef(loadVoiceAudioSettings());
  const screenShareVolumesRef = useRef(loadScreenShareVolumes());
  const participantVolumesRef = useRef(loadDesktopParticipantVolumes());
  const preMuteVolumesRef = useRef(new Map<string, number>());
  const nsfwShareMonitorRef = useRef<NsfwMonitorHandle | null>(null);
  const nsfwCooldownUntilRef = useRef(0);
  const boundShareTrackRef = useRef<Track | null>(null);
  const noiseCancellationRef = useRef(loadNoiseOn());
  /** A9 — RNNoise on the published mic (desktop has no DeepFilterNet bundle) */
  const rnnoiseRef = useRef<RnnoiseTrackProcessor | null>(null);
  const stopMicWatchRef = useRef<(() => void) | null>(null);
  const stopDuckingRef = useRef<(() => void) | null>(null);
  /** %100 üstü yükseltme (ses elemanı başına) */
  const boostRef = useRef(new Map<HTMLMediaElement, VoiceBoost>());
  /** Konuşanların ses elemanlarına kişi + genel seviyeyi uygula */
  const applyMicVolumes = useCallback(() => {
    const out = audioSettingsRef.current.outputVolume;
    for (const el of attached.current) {
      const id = el.dataset.peer;
      if (!id || el.dataset.source !== Track.Source.Microphone) continue;
      const level = voiceLevel(out, participantVolumesRef.current[id] ?? 100, id);
      el.volume = Math.min(1, level);
      boostRef.current.get(el)?.setGain(level);
    }
  }, []);
  const afkSilenceRef = useRef(false);
  /** AFK sessizliğinden önceki mikrofon / kulaklık durumu */
  const beforeAfkRef = useRef({ muted: false, deafened: false });
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const voiceChannelTypeRef = useRef<string | null>(null);
  /** A8 — voice activity / push-to-talk */
  const [voiceInput] = useVoiceInputSettings();
  const voiceInputRef = useRef(voiceInput);
  voiceInputRef.current = voiceInput;
  const pttHeldRef = useRef(false);
  const [pttHeld, setPttHeld] = useState(false);
  /** microphone sends only when not muted / AFK and (voice activity, or push-to-talk held) */
  const micShouldSend = useCallback(
    () =>
      !afkSilenceRef.current &&
      shouldTransmit(voiceInputRef.current, { muted: mutedRef.current, pttHeld: pttHeldRef.current }),
    [],
  );
  /** A9 — put RNNoise on / take it off the published microphone */
  const applyNoise = useCallback(async () => {
    const room = roomRef.current;
    const mic = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
    if (!(mic instanceof LocalAudioTrack)) return;
    const deviceId = audioSettingsRef.current.inputDeviceId || undefined;
    try {
      if (noiseCancellationRef.current && isRnnoiseSupported()) {
        if (rnnoiseRef.current) return;
        // the browser's own suppressor would fight RNNoise
        await mic.restartTrack({ echoCancellation: true, noiseSuppression: false, autoGainControl: true, deviceId });
        // LiveKit needs an audio context on the track before it accepts a processor
        if (!trackCtxSet.has(mic)) {
          trackCtxSet.add(mic);
          await mic.setAudioContext((sharedAudioCtx ??= new AudioContext()));
        }
        const p = new RnnoiseTrackProcessor();
        await mic.setProcessor(p as never);
        rnnoiseRef.current = p;
        return;
      }
      if (!rnnoiseRef.current) return;
      rnnoiseRef.current = null;
      await mic.stopProcessor();
      await mic.restartTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId });
    } catch (err) {
      console.warn('[voice] gürültü engelleme', err);
      rnnoiseRef.current = null;
    }
  }, []);

  /**
   * Ayarlarda seçili mikrofon / hoparlörü odaya uygula. Oda her katılışta sistem varsayılanıyla açılır.
   * Seçili cihaz takılı değilse varsayılana düşer; seçim silinmez, cihaz geri gelince ona dönülür.
   */
  const applySavedDevices = useCallback(async (room: Room) => {
    const { inputDeviceId, outputDeviceId } = audioSettingsRef.current;
    const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    for (const [kind, saved] of [
      ['audioinput', inputDeviceId],
      ['audiooutput', outputDeviceId],
    ] as const) {
      const present = Boolean(saved) && devices.some((d) => d.kind === kind && d.deviceId === saved);
      const want = present ? saved : 'default';
      if (!present && (room.getActiveDevice(kind) ?? 'default') === 'default') continue;
      try {
        await room.switchActiveDevice(kind, want);
      } catch (err) {
        console.warn('[voice] ses cihazı uygulanamadı', kind, err);
        if (kind === 'audioinput') setStatus(MIC_FAILED_MSG);
      }
    }
  }, []);

  const applyMic = useCallback(() => {
    const room = roomRef.current;
    if (!room) return;
    void room.localParticipant.setMicrophoneEnabled(micShouldSend()).catch((err) => {
      console.warn('[voice] mikrofon açılamadı', err);
      if (roomRef.current === room) setStatus(MIC_FAILED_MSG);
    });
  }, [micShouldSend]);
  const pickerResolveRef = useRef<((sel: ScreenShareSelection | null) => void) | null>(
    null,
  );

  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  const [voiceGuildId, setVoiceGuildId] = useState<string | null>(null);
  const [voiceChannelName, setVoiceChannelName] = useState<string | null>(null);
  const [voiceChannelType, setVoiceChannelType] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerSources, setPickerSources] = useState<DesktopCaptureSource[]>([]);
  const [connected, setConnected] = useState(false);
  const [voiceOnOtherClient, setVoiceOnOtherClient] = useState(false);
  const [voiceElsewherePlatform, setVoiceElsewherePlatform] = useState<string | null>(
    null,
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [serverLatencyMs, setServerLatencyMs] = useState<number | null>(null);
  const yieldingRef = useRef(false);

  useEffect(() => {
    client.setVoiceClient(client.getVoiceClientId(), 'desktop');
  }, [client]);
  const [status, setStatus] = useState<string | null>(null);
  const [muted, setMutedState] = useState(false);
  const [deafened, setDeafenedState] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [peers, setPeers] = useState<VoiceParticipant[]>([]);
  const [screenShares, setScreenShares] = useState<ActiveScreenShare[]>([]);
  const [activeScreenShare, setActiveScreenShare] = useState<ActiveScreenShare | null>(null);
  const [screenShareViewPaused, setScreenShareViewPaused] = useState(false);
  const [screenShareVolumes, setScreenShareVolumes] = useState(loadScreenShareVolumes);
  const [participantVolumes, setParticipantVolumes] = useState(loadDesktopParticipantVolumes);
  const [audioSettings, setAudioSettings] = useState(loadVoiceAudioSettings);
  const [noiseCancellation, setNoiseCancellation] = useState(loadNoiseOn);
  const [audioInputDevices, setAudioInputDevices] = useState<AudioDevice[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<AudioDevice[]>([]);
  const [videoDevices, setVideoDevices] = useState<AudioDevice[]>([]);

  const userId = user?.id;
  const displayName = user?.displayName;

  voiceChannelIdRef.current = voiceChannelId;
  voiceGuildIdRef.current = voiceGuildId;

  const closeScreenSharePicker = useCallback((selection: ScreenShareSelection | null) => {
    setPickerOpen(false);
    setPickerLoading(false);
    setPickerSources([]);
    const resolve = pickerResolveRef.current;
    pickerResolveRef.current = null;
    resolve?.(selection);
  }, []);

  const pickScreenShareSource = useCallback(async (): Promise<ScreenShareSelection | null> => {
    const desktop = window.dracordDesktop;
    if (!desktop?.getDesktopSources || !desktop.setDisplayMediaSelection) {
      // Tarayıcı / native getDisplayMedia
      return { sourceId: '', systemAudio: true };
    }
    setPickerLoading(true);
    setPickerOpen(true);
    try {
      const sources = await desktop.getDesktopSources();
      setPickerSources(sources);
      setPickerLoading(false);
      return await new Promise<ScreenShareSelection | null>((resolve) => {
        pickerResolveRef.current = resolve;
      });
    } catch (err) {
      setPickerOpen(false);
      setPickerLoading(false);
      setStatus(err instanceof Error ? screenShareErrorMessage(err) : 'Ekran kaynakları alınamadı');
      return null;
    }
  }, []);

  const applyShareAudioVolumes = useCallback((room: Room) => {
    const out = audioSettingsRef.current.outputVolume;
    for (const p of room.remoteParticipants.values()) {
      const sharePct = screenShareVolumesRef.current[p.identity] ?? 100;
      setRemoteSourceVolume(
        p,
        Track.Source.ScreenShareAudio,
        listenLevel(out, sharePct),
      );
    }
  }, []);

  const listScreenShares = useCallback((room: Room): ActiveScreenShare[] => {
    const shares: ActiveScreenShare[] = [];
    const localPub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
    if (localPub?.track) {
      shares.push({
        identity: room.localParticipant.identity,
        displayName: displayName ?? 'Sen',
        isLocal: true,
      });
    }
    for (const p of room.remoteParticipants.values()) {
      const pub = p.getTrackPublication(Track.Source.ScreenShare);
      if (pub?.track) {
        shares.push({
          identity: p.identity,
          displayName: p.name || p.identity,
          isLocal: false,
        });
      }
    }
    return shares;
  }, [displayName]);

  const clearScreenShareView = useCallback(() => {
    const el = screenVideoElRef.current;
    const prev = boundShareTrackRef.current;
    if (el && prev) {
      try {
        prev.detach(el);
      } catch {
        /* ignore */
      }
    }
    boundShareTrackRef.current = null;
    activeScreenShareIdRef.current = null;
    setActiveScreenShare(null);
    clearScreenShareQualityFloor();
  }, []);

  const bindScreenShareTrack = useCallback(
    (track: Track | null, share: ActiveScreenShare) => {
      const el = screenVideoElRef.current;
      const prev = boundShareTrackRef.current;
      // Aynı track + aynı kişi → yeniden attach etme (konuşma event flicker/takılma)
      if (
        track &&
        prev === track &&
        activeScreenShareIdRef.current === share.identity
      ) {
        setActiveScreenShare(share);
        return;
      }
      if (prev && prev !== track && el) {
        try {
          prev.detach(el);
        } catch {
          /* ignore */
        }
      }
      boundShareTrackRef.current = track;
      if (!track) {
        activeScreenShareIdRef.current = null;
        setActiveScreenShare(null);
        return;
      }
      activeScreenShareIdRef.current = share.identity;
      setActiveScreenShare(share);
      if (el && prev !== track) {
        track.attach(el);
        el.playsInline = true;
        el.autoplay = true;
        el.muted = share.isLocal;
        void el.play().catch(() => undefined);
      }
    },
    [],
  );

  /** Uzak kontrol: odaklı yayını 'source' kaliteye zorla */
  const remoteControlBoostRef = useRef(false);
  const applyScreenShareView = useCallback(
    (room: Room) => {
      const shares = listScreenShares(room);
      setShareViewLeft(room, viewPausedRef.current && shares.length > 0);
      setScreenShares(shares);
      const localSharing = shares.some((s) => s.isLocal);
      setScreenSharing(localSharing);
      screenSharingRef.current = localSharing;

      if (shares.length === 0) {
        focusedShareIdRef.current = null;
        viewPausedRef.current = false;
        setScreenShareViewPaused(false);
        clearScreenShareView();
        return;
      }

      let focusId = focusedShareIdRef.current;
      if (!focusId || !shares.some((s) => s.identity === focusId)) {
        if (viewPausedRef.current) {
          clearScreenShareView();
          return;
        }
        focusId = shares.find((s) => !s.isLocal)?.identity ?? shares[0]!.identity;
        focusedShareIdRef.current = focusId;
      }

      if (viewPausedRef.current) {
        clearScreenShareView();
        return;
      }

      const share = shares.find((s) => s.identity === focusId) ?? shares[0]!;
      const viewQuality = remoteControlBoostRef.current
        ? 'source'
        : normalizeScreenShareViewQuality(audioSettingsRef.current.screenShareViewQuality);
      let track: Track | null = null;
      if (share.isLocal) {
        track =
          room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track ?? null;
      } else {
        const p = room.remoteParticipants.get(share.identity);
        const pub = p?.getTrackPublication(Track.Source.ScreenShare) as
          | RemoteTrackPublication
          | undefined;
        track = pub?.track ?? null;
        if (pub) applyRemoteScreenShareViewQuality(pub, viewQuality, { focused: true });
      }
      for (const remote of room.remoteParticipants.values()) {
        if (remote.identity === share.identity) continue;
        const other = remote.getTrackPublication(Track.Source.ScreenShare) as
          | RemoteTrackPublication
          | undefined;
        if (other) applyRemoteScreenShareViewQuality(other, '480p', { focused: false });
      }
      bindScreenShareTrack(track, share);
      applyShareAudioVolumes(room);
    },
    [applyShareAudioVolumes, bindScreenShareTrack, clearScreenShareView, listScreenShares],
  );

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
          const el = cameraEls.current.get(identity);
          if (el) {
            try {
              track.detach(el);
            } catch {
              /* ignore */
            }
            el.srcObject = null;
          }
        }
      }

      cameraTracksRef.current = next;
      for (const [identity, track] of next) {
        const el = cameraEls.current.get(identity);
        if (el) attachCameraEl(identity, track, el);
      }
      setCameraEnabled(Boolean(localCam));
    },
    [attachCameraEl],
  );

  const refresh = useCallback(() => {
    const room = roomRef.current;
    if (!room) {
      setPeers([]);
      setScreenShares([]);
      return;
    }
    syncCameraTracks(room);
    const metaOf = (raw?: string) => {
      if (!raw) return { avatarUrl: null as string | null, isBot: false };
      try {
        const parsed = JSON.parse(raw) as { avatarUrl?: string | null; isBot?: boolean };
        return {
          avatarUrl: parsed.avatarUrl ?? null,
          isBot: Boolean(parsed.isBot),
        };
      } catch {
        return { avatarUrl: null, isBot: false };
      }
    };
    const afk = afkSilenceRef.current;
    const list: VoiceParticipant[] = [];
    const localCamOn = Boolean(
      room.localParticipant.getTrackPublication(Track.Source.Camera)?.track,
    );
    if (displayName && userId) {
      list.push({
        id: userId,
        displayName,
        avatarUrl: user?.avatarUrl,
        speaking: afk ? false : room.localParticipant.isSpeaking,
        muted: afk ? true : mutedRef.current,
        camera: localCamOn,
        video: screenSharingRef.current,
        isBot: false,
      });
    }
    for (const p of room.remoteParticipants.values()) {
      const cams = Array.from(p.trackPublications.values()).some(
        (pub) =>
          pub.kind === Track.Kind.Video &&
          pub.source === Track.Source.Camera &&
          !pub.isMuted &&
          (pub.isSubscribed || pub.track != null),
      );
      const screens = Array.from(p.trackPublications.values()).some(
        (pub) =>
          pub.kind === Track.Kind.Video &&
          pub.source === Track.Source.ScreenShare &&
          pub.isSubscribed,
      );
      const meta = metaOf(p.metadata);
      const isBot =
        meta.isBot ||
        p.identity === DRACORD_BOT_USER_ID ||
        p.identity === 'system-dracord-bot';
      list.push({
        id: p.identity,
        displayName: p.name || p.identity,
        avatarUrl: meta.avatarUrl,
        speaking: afk ? false : p.isSpeaking,
        muted: afk ? true : p.isMicrophoneEnabled === false,
        camera: cams,
        video: screens,
        isBot,
      });
    }
    setPeers(list);
    applyScreenShareView(room);
  }, [applyScreenShareView, displayName, syncCameraTracks, user?.avatarUrl, userId]);

  /** Yalnız peer listesi — ekran track’ine dokunma (ActiveSpeakersChanged) */
  const refreshPeers = useCallback(() => {
    const room = roomRef.current;
    if (!room) {
      setPeers([]);
      return;
    }
    const metaOf = (raw?: string) => {
      if (!raw) return { avatarUrl: null as string | null, isBot: false };
      try {
        const parsed = JSON.parse(raw) as { avatarUrl?: string | null; isBot?: boolean };
        return {
          avatarUrl: parsed.avatarUrl ?? null,
          isBot: Boolean(parsed.isBot),
        };
      } catch {
        return { avatarUrl: null, isBot: false };
      }
    };
    const afk = afkSilenceRef.current;
    const list: VoiceParticipant[] = [];
    if (displayName && userId) {
      list.push({
        id: userId,
        displayName,
        avatarUrl: user?.avatarUrl,
        speaking: afk ? false : room.localParticipant.isSpeaking,
        muted: afk ? true : mutedRef.current,
        camera: cameraEnabled,
        video: screenSharingRef.current,
        isBot: false,
      });
    }
    for (const p of room.remoteParticipants.values()) {
      const cams = Array.from(p.trackPublications.values()).some(
        (pub) =>
          pub.kind === Track.Kind.Video &&
          pub.source === Track.Source.Camera &&
          !pub.isMuted &&
          (pub.isSubscribed || pub.track != null),
      );
      const screens = Array.from(p.trackPublications.values()).some(
        (pub) =>
          pub.kind === Track.Kind.Video &&
          pub.source === Track.Source.ScreenShare &&
          pub.isSubscribed,
      );
      const meta = metaOf(p.metadata);
      const isBot =
        meta.isBot ||
        p.identity === DRACORD_BOT_USER_ID ||
        p.identity === 'system-dracord-bot';
      list.push({
        id: p.identity,
        displayName: p.name || p.identity,
        avatarUrl: meta.avatarUrl,
        speaking: afk ? false : p.isSpeaking,
        muted: afk ? true : p.isMicrophoneEnabled === false,
        camera: cams,
        video: screens,
        isBot,
      });
    }
    reportVoiceActivity(list.some((p) => p.id !== room.localParticipant.identity && p.speaking));
    setPeers(list);
  }, [displayName, user?.avatarUrl, userId]);

  const stopNsfwMonitor = useCallback(() => {
    nsfwShareMonitorRef.current?.stop();
    nsfwShareMonitorRef.current = null;
  }, []);

  const syncSharePresence = useCallback(
    (sharing: boolean) => {
      if (!voiceChannelId) return;
      void client.updateVoiceState(voiceChannelId, { screenSharing: sharing }).catch(() => undefined);
    },
    [client, voiceChannelId],
  );

  const stopLocalScreenShare = useCallback(
    async (opts?: { nsfw?: boolean }) => {
      const room = roomRef.current;
      stopNsfwMonitor();
      if (!room) {
        screenSharingRef.current = false;
        setScreenSharing(false);
        return;
      }
      try {
        const pubs = [...room.localParticipant.trackPublications.values()].filter(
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
            /* ignore */
          }
          try {
            track.stop();
          } catch {
            /* ignore */
          }
        }
        try {
          await room.localParticipant.setScreenShareEnabled(false);
        } catch {
          /* ignore */
        }
      } catch {
        /* ignore */
      }
      screenSharingRef.current = false;
      setScreenSharing(false);
      syncSharePresence(false);
      if (focusedShareIdRef.current === room.localParticipant.identity) {
        focusedShareIdRef.current = null;
      }
      if (opts?.nsfw) {
        nsfwCooldownUntilRef.current = Date.now() + NSFW_RESHARE_COOLDOWN_MS;
        setStatus(nsfwBlockMessage('screen'));
      }
      applyScreenShareView(room);
      refresh();
    },
    [applyScreenShareView, refresh, stopNsfwMonitor, syncSharePresence],
  );

  const startLocalScreenShareNsfwGuard = useCallback(
    (room: Room) => {
      stopNsfwMonitor();
      if (!audioSettingsRef.current.nsfwContentFilter) return;
      nsfwShareMonitorRef.current = startNsfwTrackMonitor({
        // Desktop’ta TF.js encode ile CPU yarışmasın
        intervalMs: Math.max(NSFW_SAMPLE_INTERVAL_MS, 2500),
        getTrack: () => {
          const pub = room.localParticipant.getTrackPublication(Track.Source.ScreenShare);
          return pub?.track?.mediaStreamTrack ?? null;
        },
        onBlocked: () => {
          void stopLocalScreenShare({ nsfw: true });
        },
      });
    },
    [stopLocalScreenShare, stopNsfwMonitor],
  );

  const teardownRoom = useCallback(
    async (
      channelId: string | null,
      guildId?: string | null,
      opts?: { playLeaveTone?: boolean; leavePresence?: boolean },
    ) => {
      const leavePresence = opts?.leavePresence !== false;
      intentionalLeaveRef.current = true;
      stopMicWatchRef.current?.();
      stopMicWatchRef.current = null;
      stopDuckingRef.current?.();
      stopDuckingRef.current = null;
      stopNsfwMonitor();
      clearScreenShareView();
      const room = roomRef.current;
      roomRef.current = null;
      for (const el of attached.current) {
        el.pause();
        el.srcObject = null;
        el.remove();
      }
      attached.current = [];
      for (const boost of boostRef.current.values()) boost.release();
      boostRef.current.clear();
      for (const [identity, track] of cameraTracksRef.current) {
        const el = cameraEls.current.get(identity);
        if (el) {
          try {
            track.detach(el);
          } catch {
            /* ignore */
          }
          el.srcObject = null;
        }
      }
      cameraTracksRef.current.clear();
      cameraEls.current.clear();
      if (room) {
        room.removeAllListeners();
        try {
          await room.disconnect();
        } catch {
          /* ignore */
        }
      }
      if (channelId && leavePresence) {
        try {
          await client.leaveVoiceState(channelId);
        } catch {
          /* ignore */
        }
        const gid = guildId ?? voiceGuildIdRef.current;
        if (gid) {
          try {
            client.emitVoiceState({ guildId: gid, channelId: null });
          } catch {
            /* ignore */
          }
        }
        if (opts?.playLeaveTone) {
          playUiTone('leave');
        }
      }
      knownPeersRef.current.clear();
      intentionalLeaveRef.current = false;
      if (leavePresence) {
        // AFK kanalından çıkış: kulaklık / mikrofon kapalı kalmasın (yeni odada kimse duyulmuyordu)
        if (afkSilenceRef.current) {
          const before = beforeAfkRef.current;
          mutedRef.current = before.muted;
          deafenedRef.current = before.deafened;
          setMutedState(before.muted);
          setDeafenedState(before.deafened);
        }
        afkSilenceRef.current = false;
        voiceChannelTypeRef.current = null;
        setVoiceChannelType(null);
      }
      setConnected(false);
      setCameraEnabled(false);
      setScreenSharing(false);
      screenSharingRef.current = false;
      setPeers([]);
      setScreenShares([]);
      setActiveScreenShare(null);
      focusedShareIdRef.current = null;
      viewPausedRef.current = false;
      setScreenShareViewPaused(false);
    },
    [client, clearScreenShareView, stopNsfwMonitor],
  );

  const yieldToOtherClient = useCallback(
    async (platform?: string | null) => {
      if (yieldingRef.current) return;
      yieldingRef.current = true;
      const ch = voiceChannelIdRef.current;
      try {
        await teardownRoom(ch, voiceGuildIdRef.current, {
          leavePresence: false,
          playLeaveTone: false,
        });
        setVoiceOnOtherClient(true);
        setVoiceElsewherePlatform(platform ?? null);
      } finally {
        yieldingRef.current = false;
      }
    },
    [teardownRoom],
  );

  const join = useCallback(
    async (
      guildId: string,
      channel: { id: string; name: string; type?: string },
      opts?: { password?: string; keepOnFail?: boolean },
    ) => {
      if (voiceChannelIdRef.current === channel.id && roomRef.current) {
        setVoiceGuildId(guildId);
        voiceGuildIdRef.current = guildId;
        setVoiceChannelName(channel.name);
        setVoiceOnOtherClient(false);
        setVoiceElsewherePlatform(null);
        if (channel.type) {
          voiceChannelTypeRef.current = channel.type;
          setVoiceChannelType(channel.type);
        }
        return;
      }
      const gen = ++joinGen.current;
      const prevId = voiceChannelIdRef.current;
      const prevGuild = voiceGuildIdRef.current;
      const sameChannelReclaim = prevId === channel.id && !roomRef.current;
      // Kanal değişimi / yeniden giriş: çıkış tonu (web parity)
      if (!sameChannelReclaim) {
        await teardownRoom(prevId, prevGuild, { playLeaveTone: Boolean(prevId) });
      } else {
        await teardownRoom(prevId, prevGuild, {
          leavePresence: false,
          playLeaveTone: false,
        });
      }
      afkSilenceRef.current = false;
      setVoiceOnOtherClient(false);
      setVoiceElsewherePlatform(null);

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        // Web ile aynı: ayardaki ses kalitesi; dtx sessizlikte yapay hışırtı ürettiği için kapalı
        publishDefaults: {
          audioPreset: { maxBitrate: audioBitrateToMaxBitrate(audioSettingsRef.current.audioBitrateKbps) },
          dtx: false,
        },
      });
      roomRef.current = room;
      voiceChannelIdRef.current = channel.id;
      voiceGuildIdRef.current = guildId;
      voiceChannelTypeRef.current = channel.type ?? 'VOICE';
      setVoiceChannelId(channel.id);
      setVoiceGuildId(guildId);
      setVoiceChannelName(channel.name);
      setVoiceChannelType(channel.type ?? 'VOICE');
      setStatus(null);
      knownPeersRef.current.clear();

      const audioElements = new Map<RemoteTrack, HTMLMediaElement>();
      const attachRemote = (
        track: RemoteTrack,
        pub: RemoteTrackPublication,
        participant: RemoteParticipant,
      ) => {
        if (pub.kind === Track.Kind.Audio) {
          const el = track.attach();
          el.dataset.peer = participant.identity;
          el.dataset.source = String(pub.source);
          document.body.appendChild(el);
          attached.current.push(el);
          audioElements.set(track, el);
          if (deafenedRef.current || afkSilenceRef.current) el.muted = true;
          if (pub.source === Track.Source.ScreenShareAudio) {
            const sharePct = screenShareVolumesRef.current[participant.identity] ?? 100;
            try {
              (track as unknown as { setVolume?: (v: number) => void }).setVolume?.(
                listenLevel(audioSettingsRef.current.outputVolume, sharePct),
              );
            } catch {
              /* ignore */
            }
          } else {
            if (participant.identity !== DRACORD_BOT_USER_ID) {
              boostRef.current.set(
                el,
                createVoiceBoost(el, track.mediaStreamTrack, () => participant.isSpeaking),
              );
            }
            applyMicVolumes();
          }
        }
        refresh();
      };
      const detachRemote = (track: RemoteTrack) => {
        // LiveKit bu olaydan önce iz–eleman bağını siler; elemanı kendi kaydımızdan bul
        const el = audioElements.get(track);
        if (el) {
          audioElements.delete(track);
          boostRef.current.get(el)?.release();
          boostRef.current.delete(el);
          attached.current = attached.current.filter((x) => x !== el);
          el.srcObject = null;
          el.remove();
        }
        refresh();
      };

      room.on(RoomEvent.ParticipantConnected, (p) => {
        if (!knownPeersRef.current.has(p.identity)) {
          knownPeersRef.current.add(p.identity);
          playUiTone('peer-join');
        }
        refresh();
      });
      room.on(RoomEvent.ParticipantDisconnected, (p) => {
        if (knownPeersRef.current.has(p.identity)) {
          knownPeersRef.current.delete(p.identity);
          if (!intentionalLeaveRef.current) {
            playUiTone('peer-leave');
          }
        }
        refresh();
      });
      room.on(RoomEvent.TrackSubscribed, attachRemote);
      room.on(RoomEvent.TrackUnsubscribed, detachRemote);
      // Bağlantı dayanıklılığı: LiveKit kendi denemesinde durum göster; tamamen koparsa (uyku, ağ değişimi)
      // aynı kanala geri dön
      room.on(RoomEvent.Reconnecting, () => {
        setConnected(false);
        setStatus('Yeniden bağlanılıyor…');
      });
      room.on(RoomEvent.Reconnected, () => {
        setConnected(true);
        setStatus(null);
      });
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current !== room || intentionalLeaveRef.current) return;
        if (voiceChannelIdRef.current !== channel.id) return;
        setConnected(false);
        scheduleRejoinRef.current(guildId, channel);
      });
      // Konuşma halkası — ekran track’ini yeniden bağlama (takılma / flicker)
      room.on(RoomEvent.ActiveSpeakersChanged, refreshPeers);
      stopDuckingRef.current?.();
      stopDuckingRef.current = watchShareDucking(
        room,
        () => applyShareAudioVolumes(room),
        (id) => id === DRACORD_BOT_USER_ID,
      );
      room.on(RoomEvent.LocalTrackPublished, refresh);
      // Telefon kamerasını kapatınca yayın yalnız sessize alınır; siyah kare kalmasın
      room.on(RoomEvent.TrackMuted, refresh);
      room.on(RoomEvent.TrackUnmuted, refresh);
      // Mikrofon hiç ses vermiyorsa kullanıcı bunu bilmeden konuşuyor; izleyip uyar
      room.on(RoomEvent.LocalAudioSilenceDetected, (pub) => {
        const mic = pub.audioTrack;
        if (roomRef.current !== room || pub.source !== Track.Source.Microphone || !(mic instanceof LocalAudioTrack)) return;
        stopMicWatchRef.current?.();
        stopMicWatchRef.current = watchMicSilence(mic.mediaStreamTrack, {
          isMuted: () => mic.isMuted,
          onSilent: () => setStatus(MIC_SILENT_MSG),
          onSound: () => {
            stopMicWatchRef.current = null;
            setStatus((cur) => (cur === MIC_SILENT_MSG ? null : cur));
          },
        });
      });
      room.on(RoomEvent.LocalTrackUnpublished, refresh);

      try {
        // Presence her zaman yenilensin (TTL); reclaim’te de roster’da görünmek için şart
        await client.joinVoiceState(channel.id, {
          muted: mutedRef.current || afkSilenceRef.current,
          deafened: deafenedRef.current || afkSilenceRef.current,
          password: opts?.password,
        });
        if (sameChannelReclaim) {
          await client.claimVoiceClient(channel.id).catch(() => undefined);
        }
        const tok = await client.getVoiceToken(channel.id, opts?.password);
        if (gen !== joinGen.current) return;
        await connectVoiceWithFallback(voiceUrlCandidates(tok), (u) => room.connect(u, tok.token), {
          cancelled: () => gen !== joinGen.current,
          onRetry: () => setStatus('Ses sunucusuna yeniden bağlanılıyor…'),
        });
        setStatus(null);
        const micOn = !mutedRef.current && !afkSilenceRef.current;
        // push-to-talk: publish the mic once (so the first press is instant), then hold it closed
        await room.localParticipant.setMicrophoneEnabled(micOn);
        if (micOn && !micShouldSend()) await room.localParticipant.setMicrophoneEnabled(false);
        rnnoiseRef.current = null; // a new room publishes a new track
        void applyNoise().then(() => applySavedDevices(room));
        if (afkSilenceRef.current) {
          for (const el of attached.current) el.muted = true;
        }
        // Odada zaten olanlar peer-join çalmasın
        for (const p of room.remoteParticipants.values()) {
          knownPeersRef.current.add(p.identity);
        }
        if (!opts?.keepOnFail) playUiTone('join');
        rejoinAttemptRef.current = 0;
        setConnected(true);
        refresh();
      } catch (e) {
        if (gen !== joinGen.current) return;
        if (opts?.keepOnFail && !intentionalLeaveRef.current) {
          // Yeniden bağlanma denemesi: kanalı bırakma, biraz sonra tekrar dene
          roomRef.current = null;
          scheduleRejoinRef.current(guildId, channel);
          return;
        }
        setStatus(e instanceof Error ? e.message : 'Ses bağlantısı başarısız');
        await teardownRoom(channel.id, guildId, { playLeaveTone: false });
        voiceChannelIdRef.current = null;
        voiceGuildIdRef.current = null;
        setVoiceChannelId(null);
        setVoiceGuildId(null);
        setVoiceChannelName(null);
      }
    },
    [client, deafened, muted, refresh, refreshPeers, teardownRoom],
  );

  const joinFnRef = useRef(join);
  joinFnRef.current = join;
  const scheduleRejoinRef = useRef<(g: string, c: { id: string; name: string; type?: string }) => void>(() => undefined);
  scheduleRejoinRef.current = (g, c) => {
    if (rejoinTimerRef.current) return;
    const delays = [1000, 3000, 6000, 12000, 20000, 30000];
    const d = delays[Math.min(rejoinAttemptRef.current, delays.length - 1)]!;
    rejoinAttemptRef.current += 1;
    setStatus(`Bağlantı koptu — yeniden bağlanılıyor (${rejoinAttemptRef.current})…`);
    rejoinTimerRef.current = window.setTimeout(() => {
      rejoinTimerRef.current = null;
      if (intentionalLeaveRef.current || voiceChannelIdRef.current !== c.id) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        scheduleRejoinRef.current(g, c);
        return;
      }
      roomRef.current = null;
      void joinFnRef.current(g, c, { keepOnFail: true });
    }, d);
  };

  const leave = useCallback(async () => {
    if (rejoinTimerRef.current) {
      window.clearTimeout(rejoinTimerRef.current);
      rejoinTimerRef.current = null;
    }
    rejoinAttemptRef.current = 0;
    joinGen.current += 1;
    const id = voiceChannelIdRef.current;
    const gid = voiceGuildIdRef.current;
    voiceChannelIdRef.current = null;
    voiceGuildIdRef.current = null;
    setVoiceChannelId(null);
    setVoiceGuildId(null);
    setVoiceChannelName(null);
    setVoiceOnOtherClient(false);
    setVoiceElsewherePlatform(null);
    setStatus(null);
    await teardownRoom(id, gid, { playLeaveTone: Boolean(id) });
    return id;
  }, [teardownRoom]);

  const reclaimVoice = useCallback(async () => {
    const channelId = voiceChannelIdRef.current;
    const guildId = voiceGuildIdRef.current;
    const name = voiceChannelName;
    if (!channelId || !guildId) return;
    await join(guildId, {
      id: channelId,
      name: name ?? 'Ses',
      type: voiceChannelTypeRef.current ?? 'VOICE',
    });
  }, [join, voiceChannelName]);

  useEffect(() => {
    if (!user) return;
    const sock = client.connectSocket();
    const onTakeover = (payload: VoiceTakeoverPayload) => {
      if (!voiceChannelIdRef.current) return;
      if (payload.clientId === client.getVoiceClientId()) return;
      void yieldToOtherClient(payload.platform ?? null);
    };
    // a moderator moved me to another room (only while I am in one — otherwise it is a summon)
    const onVoiceState = (payload: VoiceStatePayload) => {
      if (payload.user?.id !== user.id || payload.action !== 'move') return;
      if (!payload.targetChannelId || !payload.guildId || !voiceChannelIdRef.current) return;
      if (payload.targetChannelId === voiceChannelIdRef.current) return;
      const target = payload.targetChannelId;
      void client
        .getGuildChannels(payload.guildId)
        .then((list) => list.find((c) => c.id === target))
        .catch(() => undefined)
        .then((ch) => join(payload.guildId, { id: target, name: ch?.name ?? 'Ses', type: ch?.type ?? 'VOICE' }))
        .catch(() => undefined);
    };
    sock.on(SocketEvents.VOICE_TAKEOVER, onTakeover);
    sock.on(SocketEvents.VOICE_STATE, onVoiceState);
    return () => {
      sock.off(SocketEvents.VOICE_TAKEOVER, onTakeover);
      sock.off(SocketEvents.VOICE_STATE, onVoiceState);
    };
  }, [user, client, yieldToOtherClient, join]);

  // Presence TTL (90s) — heartbeat yoksa sidebar’da görünmezsiniz
  useEffect(() => {
    if (!voiceChannelId || !connected) return;
    const tick = () => {
      void client
        .voiceHeartbeat(voiceChannelId)
        .then((r) => {
          if (!r?.ok) {
            void client
              .joinVoiceState(voiceChannelId, {
                muted: mutedRef.current || afkSilenceRef.current,
                deafened: deafenedRef.current || afkSilenceRef.current,
              })
              .catch(() => undefined);
            return;
          }
          if (r.active === false) {
            void yieldToOtherClient(null);
          }
        })
        .catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [voiceChannelId, connected, client, yieldToOtherClient]);

  const patchAudioSettings = useCallback((patch: Partial<VoiceAudioSettings>) => {
    const next = { ...audioSettingsRef.current, ...patch };
    audioSettingsRef.current = next;
    setAudioSettings(next);
    saveVoiceAudioSettings(next);
  }, []);

  // oyun penceresi açılıp kapanınca konuşmacı seviyelerini yeniden uygula
  useEffect(
    () =>
      onGameFrameChange(() => {
        const room = roomRef.current;
        if (room) applyMicVolumes();
      }),
    [applyMicVolumes],
  );

  const refreshAudioDevices = useCallback(async (_force?: boolean) => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioInputDevices(
        devices
          .filter((d) => d.kind === 'audioinput')
          .map((d) => ({ deviceId: d.deviceId, label: d.label || `Mikrofon (${d.deviceId.slice(0, 6)})` })),
      );
      setAudioOutputDevices(
        devices
          .filter((d) => d.kind === 'audiooutput')
          .map((d) => ({
            deviceId: d.deviceId,
            label: d.label || `Hoparlör (${d.deviceId.slice(0, 6)})`,
          })),
      );
      setVideoDevices(
        devices
          .filter((d) => d.kind === 'videoinput')
          .map((d) => ({ deviceId: d.deviceId, label: d.label || `Kamera (${d.deviceId.slice(0, 6)})` })),
      );
    } catch {
      /* ignore */
    }
  }, []);

  // Hayalet sessizlik onarımı: abone olunmamış, kapatılmış ya da duraklamış gelen sesi geri aç
  useEffect(() => {
    if (!connected) return;
    const check = createReceiveCheck();
    const t = window.setInterval(() => {
      const room = roomRef.current;
      if (!room) return;
      // Kulaklık kapalıyken ses çekilmez; ölçüm yanıltır
      const listening = !deafenedRef.current && !afkSilenceRef.current;
      if (listening) void check(room).then((silent) => {
        if (roomRef.current !== room) return;
        setStatus((cur) => {
          const ours = cur?.endsWith(PEER_SILENT_SUFFIX);
          if (cur && !ours) return cur;
          return silent ? `${silent}${PEER_SILENT_SUFFIX}` : ours ? null : cur;
        });
      });
      for (const p of room.remoteParticipants.values()) {
        for (const pub of p.audioTrackPublications.values()) {
          if (isLeftShareAudio(room, pub)) continue;
          if (!pub.isDesired) pub.setSubscribed(true);
          if (!pub.isEnabled) pub.setEnabled(true);
        }
      }
      for (const el of attached.current) {
        if (el.paused && el.srcObject) void el.play().catch(() => undefined);
      }
    }, REMOTE_AUDIO_CHECK_MS);
    return () => window.clearInterval(t);
  }, [connected]);

  // Kulaklık takılıp çıkınca listeyi ve seçili cihazı yenile
  useEffect(() => {
    const onChange = () => {
      void refreshAudioDevices();
      const room = roomRef.current;
      if (room && !screenSharingRef.current) void applySavedDevices(room);
    };
    navigator.mediaDevices?.addEventListener('devicechange', onChange);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', onChange);
  }, [applySavedDevices, refreshAudioDevices]);

  const getParticipantVolume = useCallback((identity: string) => {
    return participantVolumesRef.current[identity] ?? 100;
  }, []);

  const setParticipantVolume = useCallback(
    (identity: string, volume: number) => {
      const v = Math.max(0, Math.min(MAX_PARTICIPANT_VOLUME, Math.round(volume)));
      const next = { ...participantVolumesRef.current, [identity]: v };
      participantVolumesRef.current = next;
      setParticipantVolumes(next);
      saveParticipantVolumes(next);
      applyMicVolumes();
    },
    [applyMicVolumes],
  );

  const isLocalMutedParticipant = useCallback((identity: string) => {
    return (participantVolumesRef.current[identity] ?? 100) === 0;
  }, []);

  const toggleLocalMuteParticipant = useCallback(
    (identity: string) => {
      const cur = participantVolumesRef.current[identity] ?? 100;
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

  const setMicVolume = useCallback(
    (v: number) => {
      patchAudioSettings({ micVolume: Math.min(2, Math.max(0, v)) });
      applyMic();
    },
    [applyMic, patchAudioSettings],
  );

  const setOutputVolume = useCallback(
    (v: number) => {
      patchAudioSettings({ outputVolume: Math.min(2, Math.max(0, v)) });
      const room = roomRef.current;
      if (room) {
        applyMicVolumes();
        applyShareAudioVolumes(room);
      }
    },
    [applyMicVolumes, applyShareAudioVolumes, patchAudioSettings],
  );

  const setInputDevice = useCallback(
    async (deviceId: string) => {
      patchAudioSettings({ inputDeviceId: deviceId });
      const room = roomRef.current;
      if (room) {
        setStatus(null);
        await applySavedDevices(room);
      }
    },
    [applySavedDevices, patchAudioSettings],
  );

  const setOutputDevice = useCallback(
    async (deviceId: string) => {
      patchAudioSettings({ outputDeviceId: deviceId });
      const room = roomRef.current;
      if (room) {
        await applySavedDevices(room);
      }
    },
    [applySavedDevices, patchAudioSettings],
  );

  const setVideoDevice = useCallback(
    async (deviceId: string) => {
      patchAudioSettings({ videoDeviceId: deviceId });
      const room = roomRef.current;
      if (room && deviceId) {
        try {
          await room.switchActiveDevice('videoinput', deviceId);
        } catch {
          /* ignore */
        }
      }
    },
    [patchAudioSettings],
  );

  const setAudioBitrate = useCallback(
    (kbps: VoiceBitrateKbps) => {
      patchAudioSettings({ audioBitrateKbps: normalizeBitrateKbps(kbps) });
    },
    [patchAudioSettings],
  );

  const toggleNoiseCancellation = useCallback(() => {
    const next = !noiseCancellationRef.current;
    noiseCancellationRef.current = next;
    setNoiseCancellation(next);
    saveNoiseOn(next);
    void applyNoise();
  }, [applyNoise]);

  const setMuted = useCallback(
    (next: boolean) => {
      if (afkSilenceRef.current && !next) return;
      mutedRef.current = next;
      setMutedState(next);
      applyMic();
      const chId = voiceChannelIdRef.current;
      if (chId) {
        void client.updateVoiceState(chId, {
          muted: next,
          deafened: deafenedRef.current,
        });
      }
      const room = roomRef.current;
      if (room) refresh();
    },
    [applyMic, client, refresh],
  );

  const setDeafened = useCallback(
    (next: boolean) => {
      if (afkSilenceRef.current && !next) return;
      deafenedRef.current = next;
      setDeafenedState(next);
      const silence = next || afkSilenceRef.current;
      for (const el of attached.current) el.muted = silence;
      let nextMuted = mutedRef.current;
      if (next) {
        nextMuted = true;
        mutedRef.current = true;
        setMutedState(true);
        void roomRef.current?.localParticipant.setMicrophoneEnabled(false);
      } else if (!afkSilenceRef.current && mutedRef.current) {
        nextMuted = false;
        mutedRef.current = false;
        setMutedState(false);
        applyMic();
      }
      const chId = voiceChannelIdRef.current;
      if (chId) {
        void client.updateVoiceState(chId, {
          muted: nextMuted,
          deafened: next,
        });
      }
      const room = roomRef.current;
      if (room) refresh();
    },
    [applyMic, client, refresh],
  );

  /** A8 — push-to-talk + mute / deafen hotkeys (in-window, plus global ones from the desktop app) */
  const desktopVoice = typeof window !== 'undefined' ? window.dracordDesktop : undefined;
  const [externalPttHeld, setExternalPttHeld] = useState(false);
  const [globalToggles, setGlobalToggles] = useState(false);
  const onPttHeldChange = useCallback(
    (held: boolean) => {
      pttHeldRef.current = held;
      setPttHeld(held);
      applyMic();
    },
    [applyMic],
  );
  usePushToTalk({
    active: !!voiceChannelId,
    settings: voiceInput,
    onHeldChange: onPttHeldChange,
    onToggleMute: () => setMuted(!mutedRef.current),
    onToggleDeafen: () => setDeafened(!deafenedRef.current),
    externalHeld: externalPttHeld,
    windowHotkeys: !globalToggles,
  });
  // switching voice activity <-> push-to-talk mid-call
  useEffect(() => {
    if (voiceInput.mode === 'voice') {
      pttHeldRef.current = false;
      setPttHeld(false);
    }
    applyMic();
  }, [voiceInput.mode, applyMic]);
  useEffect(() => {
    const api = desktopVoice;
    if (!api?.configureVoiceHotkeys) return;
    const offKey = api.onVoiceHotkey?.(({ action }) => {
      if (action === 'mute') setMuted(!mutedRef.current);
      else if (action === 'deafen') setDeafened(!deafenedRef.current);
    });
    const offPtt = api.onVoicePtt?.(({ held }) => setExternalPttHeld(!!held));
    return () => {
      offKey?.();
      offPtt?.();
    };
  }, [desktopVoice, setMuted, setDeafened]);
  useEffect(() => {
    const api = desktopVoice;
    if (!api?.configureVoiceHotkeys) return;
    const active = !!voiceChannelId;
    const muteAccel = toElectronAccelerator(voiceInput.muteKey);
    const deafenAccel = toElectronAccelerator(voiceInput.deafenKey);
    let cancelled = false;
    void api
      .configureVoiceHotkeys({
        active,
        pttVks: voiceInput.mode === 'ptt' ? toWindowsVks(voiceInput.pttKey) : null,
        muteAccel,
        deafenAccel,
      })
      .then((r) => {
        if (cancelled) return;
        // window key events would toggle a second time when the shortcut is global
        setGlobalToggles(active && r.ok && r.failed.length === 0 && !!(muteAccel || deafenAccel));
      })
      .catch(() => setGlobalToggles(false));
    return () => {
      cancelled = true;
    };
  }, [desktopVoice, voiceChannelId, voiceInput.mode, voiceInput.pttKey, voiceInput.muteKey, voiceInput.deafenKey]);
  useEffect(
    () => () => {
      void desktopVoice?.configureVoiceHotkeys?.({ active: false, pttVks: null, muteAccel: null, deafenAccel: null }).catch(() => undefined);
    },
    [desktopVoice],
  );

  const setAfkSilence = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        if (!afkSilenceRef.current) return;
        afkSilenceRef.current = false;
        for (const el of attached.current) el.muted = deafenedRef.current;
        void (async () => {
          await Promise.resolve();
          setDeafened(false);
          setMuted(false);
        })();
        return;
      }
      if (!afkSilenceRef.current) {
        beforeAfkRef.current = { muted: mutedRef.current, deafened: deafenedRef.current };
      }
      afkSilenceRef.current = true;
      for (const el of attached.current) el.muted = true;
      void roomRef.current?.localParticipant.setMicrophoneEnabled(false);
      mutedRef.current = true;
      deafenedRef.current = true;
      setMutedState(true);
      setDeafenedState(true);
      const chId = voiceChannelIdRef.current;
      if (chId) {
        void client.updateVoiceState(chId, { muted: true, deafened: true });
      }
      const room = roomRef.current;
      if (room) refresh();
    },
    [client, refresh, setDeafened, setMuted],
  );

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;

    const next = !cameraEnabled;
    if (!next) {
      setStatus(null);
      try {
        await room.localParticipant.setCameraEnabled(false);
      } catch {
        /* ignore */
      }
      syncCameraTracks(room);
      refresh();
      void refreshAudioDevices();
      return;
    }

    const devices = await listVideoInputDevices();
    setVideoDevices(
      devices.map((d) => ({
        deviceId: d.deviceId,
        label: d.label || `Kamera (${d.deviceId.slice(0, 6)})`,
      })),
    );

    if (!devices.length) {
      setCameraEnabled(false);
      setStatus(NO_CAMERA_MSG);
      try {
        await room.localParticipant.setCameraEnabled(false);
      } catch {
        /* ignore */
      }
      syncCameraTracks(room);
      return;
    }

    const preferred = audioSettingsRef.current.videoDeviceId;
    const deviceId =
      preferred && devices.some((d) => d.deviceId === preferred)
        ? preferred
        : devices[0]!.deviceId;

    try {
      setStatus(null);
      await room.localParticipant.setCameraEnabled(true, { deviceId });
      const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      if (!pub?.track) {
        await room.localParticipant.setCameraEnabled(false);
        setCameraEnabled(false);
        setStatus(NO_CAMERA_MSG);
        syncCameraTracks(room);
        return;
      }
      syncCameraTracks(room);
      refresh();
      void refreshAudioDevices();
    } catch (err) {
      setCameraEnabled(false);
      setStatus(cameraErrorMessage(err));
      try {
        await room.localParticipant.setCameraEnabled(false);
      } catch {
        /* ignore */
      }
      syncCameraTracks(room);
    }
  }, [cameraEnabled, refresh, refreshAudioDevices, syncCameraTracks]);

  const toggleScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (!room || !voiceChannelIdRef.current) return;

    if (screenSharingRef.current) {
      setStatus(null);
      await stopLocalScreenShare();
      return;
    }

    if (
      audioSettingsRef.current.nsfwContentFilter &&
      Date.now() < nsfwCooldownUntilRef.current
    ) {
      const sec = Math.ceil((nsfwCooldownUntilRef.current - Date.now()) / 1000);
      setStatus(
        `Uygunsuz içerik engeli aktif — ekran paylaşımı ${sec} sn sonra tekrar denenebilir.`,
      );
      return;
    }

    setStatus(null);
    const selection = await pickScreenShareSource();
    if (!selection) return;

    const desktop = window.dracordDesktop;
    if (desktop?.setDisplayMediaSelection && selection.sourceId) {
      await desktop.setDisplayMediaSelection({
        sourceId: selection.sourceId,
        systemAudio: selection.systemAudio,
      });
    }

    const wantAudio = selection.systemAudio;
    let shareCap = screenShareCaptureResolution(audioSettingsRef.current);
    // ≥30 FPS / oyun: framerate koru; düşük FPS metin: çözünürlük
    const preferFps = shareCap.frameRate >= 30;
    const shareCaptureOpts = (withAudio: boolean) =>
      ({
        audio: withAudio ? SHARE_AUDIO_CAPTURE : false,
        resolution: {
          width: shareCap.width,
          height: shareCap.height,
          frameRate: shareCap.frameRate,
        },
        contentHint: (preferFps ? 'motion' : 'detail') as 'motion' | 'detail',
      }) as const;

    // AV1/VP9 ekran kartında kodlanamıyorsa işlemciye düşer (6 fps, bulanık) → H.264'e geç
    const codec = await resolveShareCodec(shareCap);
    if (codec.capture) shareCap = codec.capture;
    if (codec.note) setStatus(codec.note);
    const sharePublishOpts = {
      simulcast: true,
      screenShareEncoding: {
        maxBitrate: shareCap.maxBitrate,
        maxFramerate: shareCap.frameRate,
      },
      screenShareSimulcastLayers: screenShareSimulcastLayersForHeight(shareCap.height),
      ...codec.options,
      degradationPreference: (preferFps
        ? 'maintain-framerate'
        : 'maintain-resolution') as 'maintain-framerate' | 'maintain-resolution',
    };

    try {
      try {
        await room.localParticipant.setScreenShareEnabled(
          true,
          shareCaptureOpts(wantAudio),
          sharePublishOpts,
        );
      } catch (audioErr) {
        if (!wantAudio || !isScreenShareAudioFailure(audioErr)) throw audioErr;
        try {
          await room.localParticipant.setScreenShareEnabled(false);
        } catch {
          /* ignore */
        }
        if (desktop?.setDisplayMediaSelection && selection.sourceId) {
          await desktop.setDisplayMediaSelection({
            sourceId: selection.sourceId,
            systemAudio: false,
          });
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
      focusedShareIdRef.current = room.localParticipant.identity;
      applyScreenShareView(room);
      refresh();
      startLocalScreenShareNsfwGuard(room);
    } catch (err) {
      setScreenSharing(false);
      screenSharingRef.current = false;
      syncSharePresence(false);
      setStatus(screenShareErrorMessage(err));
      try {
        await desktop?.clearDisplayMediaSelection?.();
      } catch {
        /* ignore */
      }
      try {
        await room.localParticipant.setScreenShareEnabled(false);
      } catch {
        /* ignore */
      }
      try {
        if (!muted) await room.localParticipant.setMicrophoneEnabled(micShouldSend());
      } catch {
        /* ignore */
      }
    }
  }, [
    applyScreenShareView,
    muted,
    pickScreenShareSource,
    refresh,
    startLocalScreenShareNsfwGuard,
    stopLocalScreenShare,
    syncSharePresence,
  ]);

  const focusScreenShare = useCallback(
    (identity: string) => {
      const room = roomRef.current;
      if (!room) return;
      focusedShareIdRef.current = identity;
      applyScreenShareView(room);
    },
    [applyScreenShareView],
  );

  const pauseScreenShareView = useCallback(() => {
    const room = roomRef.current;
    const focus =
      focusedShareIdRef.current && focusedShareIdRef.current !== '__none__'
        ? focusedShareIdRef.current
        : activeScreenShare?.identity ?? null;
    if (focus) focusedShareIdRef.current = focus;
    viewPausedRef.current = true;
    setScreenShareViewPaused(true);
    clearScreenShareView();
    if (room) applyScreenShareView(room);
  }, [activeScreenShare?.identity, applyScreenShareView, clearScreenShareView]);

  const resumeScreenShareView = useCallback(() => {
    const room = roomRef.current;
    viewPausedRef.current = false;
    setScreenShareViewPaused(false);
    if (!room) return;
    const shares = listScreenShares(room);
    if (shares.length === 0) return;
    if (
      !focusedShareIdRef.current ||
      !shares.some((s) => s.identity === focusedShareIdRef.current)
    ) {
      focusedShareIdRef.current =
        shares.find((s) => !s.isLocal)?.identity ?? shares[0]!.identity;
    }
    applyScreenShareView(room);
  }, [applyScreenShareView, listScreenShares]);

  const getScreenShareStats = useCallback(async (): Promise<RTCStatsReport | undefined> => {
    const t = boundShareTrackRef.current as unknown as { getRTCStatsReport?: () => Promise<RTCStatsReport | undefined> } | null;
    return t?.getRTCStatsReport?.();
  }, []);

  const setScreenVideoElement = useCallback(
    (el: HTMLVideoElement | null) => {
      const prev = screenVideoElRef.current;
      const track = boundShareTrackRef.current;
      if (prev && track && prev !== el) {
        try {
          track.detach(prev);
        } catch {
          /* ignore */
        }
      }
      screenVideoElRef.current = el;
      if (el && track) {
        track.attach(el);
        el.playsInline = true;
        el.autoplay = true;
        el.muted = activeScreenShare?.isLocal ?? false;
        void el.play().catch(() => undefined);
      }
    },
    [activeScreenShare?.isLocal],
  );

  const setScreenShareVolume = useCallback(
    (identity: string, volume: number) => {
      const v = Math.max(0, Math.min(100, Math.round(volume)));
      setScreenShareVolumes((prev) => {
        const next = { ...prev, [identity]: v };
        screenShareVolumesRef.current = next;
        saveScreenShareVolumes(next);
        return next;
      });
      const room = roomRef.current;
      if (!room) return;
      const p = room.remoteParticipants.get(identity);
      if (p) {
        setRemoteSourceVolume(
          p,
          Track.Source.ScreenShareAudio,
          listenLevel(audioSettingsRef.current.outputVolume, v),
        );
      }
    },
    [],
  );

  const setScreenShareViewQuality = useCallback(
    (id: ScreenShareViewQualityId) => {
      const q = normalizeScreenShareViewQuality(id);
      patchAudioSettings({ screenShareViewQuality: q });
      const room = roomRef.current;
      if (room) applyScreenShareView(room);
    },
    [applyScreenShareView, patchAudioSettings],
  );

  /** Uzak kontrol edilirken paylaşımda metin netliği (contentHint=detail, çözünürlük koru) */
  const sharerDetailPrevRef = useRef<string | null>(null);
  const getScreenShareStream = useCallback((identity: string): MediaStream | null => {
    const room = roomRef.current;
    if (!room) return null;
    const p = room.localParticipant.identity === identity ? room.localParticipant : room.remoteParticipants.get(identity);
    if (!p) return null;
    const video = p.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack;
    if (!video || video.readyState !== 'live') return null;
    const audio = p.getTrackPublication(Track.Source.ScreenShareAudio)?.track?.mediaStreamTrack;
    return new MediaStream(audio && audio.readyState === 'live' ? [video, audio] : [video]);
  }, []);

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

  const setScreenShareResolution = useCallback(
    async (id: ScreenShareResolutionId) => {
      const res = normalizeScreenShareResolution(id);
      patchAudioSettings({ screenShareResolution: res });
      if (screenSharingRef.current) {
        await stopLocalScreenShare();
        await toggleScreenShare();
      }
    },
    [patchAudioSettings, stopLocalScreenShare, toggleScreenShare],
  );

  const setScreenShareFps = useCallback(
    async (fps: ScreenShareFps) => {
      const next = normalizeScreenShareFps(fps);
      patchAudioSettings({ screenShareFps: next });
      if (screenSharingRef.current) {
        await stopLocalScreenShare();
        await toggleScreenShare();
      }
    },
    [patchAudioSettings, stopLocalScreenShare, toggleScreenShare],
  );

  const setNsfwContentFilter = useCallback(
    (enabled: boolean) => {
      patchAudioSettings({ nsfwContentFilter: enabled });
      const room = roomRef.current;
      if (!enabled) {
        stopNsfwMonitor();
      } else if (room && screenSharingRef.current) {
        startLocalScreenShareNsfwGuard(room);
      }
    },
    [patchAudioSettings, startLocalScreenShareNsfwGuard, stopNsfwMonitor],
  );

  const attachCamera = useCallback(
    (identity: string, el: HTMLVideoElement | null) => {
      const prev = cameraEls.current.get(identity);
      const track = cameraTracksRef.current.get(identity);
      if (prev && track && prev !== el) {
        try {
          track.detach(prev);
        } catch {
          /* ignore */
        }
        prev.srcObject = null;
      }
      if (!el) {
        cameraEls.current.delete(identity);
        return;
      }
      cameraEls.current.set(identity, el);
      if (track) {
        attachCameraEl(identity, track, el);
        return;
      }
      const room = roomRef.current;
      if (!room) return;
      if (identity === userId) {
        const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
        if (pub?.track) attachCameraEl(identity, pub.track, el);
      } else {
        const p = room.remoteParticipants.get(identity);
        const pub = p
          ? Array.from(p.trackPublications.values()).find((x) => x.source === Track.Source.Camera)
          : undefined;
        if (pub?.track) attachCameraEl(identity, pub.track, el);
      }
    },
    [attachCameraEl, userId],
  );

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    deafenedRef.current = deafened;
    for (const el of attached.current) el.muted = deafened || afkSilenceRef.current;
  }, [deafened]);

  useEffect(() => {
    void refreshAudioDevices(true);
  }, [refreshAudioDevices]);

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
    const base = API_URL.replace(/\/$/, '');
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

  useEffect(() => {
    return () => {
      joinGen.current += 1;
      const id = voiceChannelIdRef.current;
      void teardownRoom(id, voiceGuildIdRef.current, {
        playLeaveTone: Boolean(id),
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only
  }, []);

  /** A10 — camera background (blur / virtual), applied on this device */
  const [cameraBg] = useCameraBackground();
  useEffect(() => {
    const room = roomRef.current;
    const pub = room?.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = cameraEnabled ? (pub?.track as unknown as CameraTrackLike | undefined) : null;
    void applyCameraBackground(track, cameraBg, () => import('@livekit/track-processors') as unknown as Promise<TrackProcessorsModule>)
      .then((ok) => {
        if (!ok) setStatus('Bu cihaz kamera arka planını desteklemiyor.');
      })
      .catch(() => setStatus('Kamera arka planı uygulanamadı.'));
  }, [cameraEnabled, cameraBg]);

  const value = useMemo<VoiceSessionApi>(
    () => ({
      pushToTalk: voiceInput.mode === 'ptt',
      pttHeld,
      voiceChannelId,
      voiceGuildId,
      voiceChannelName,
      connected,
      latencyMs,
      serverLatencyMs,
      status,
      muted,
      deafened,
      cameraEnabled,
      screenSharing,
      noiseCancellation,
      peers,
      participants: peers,
      screenShares,
      activeScreenShare,
      screenShareViewPaused,
      screenShareVolumes,
      participantVolumes,
      audioSettings,
      audioInputDevices,
      audioOutputDevices,
      videoDevices,
      room: roomRef.current,
      voiceOnOtherClient,
      voiceElsewherePlatform,
      reclaimVoice,
      join,
      leave,
      setMuted,
      setDeafened,
      setAfkSilence,
      voiceChannelType,
      toggleCamera,
      toggleScreenShare,
      toggleNoiseCancellation,
      focusScreenShare,
      pauseScreenShareView,
      resumeScreenShareView,
      setScreenVideoElement,
      getScreenShareStats,
      setScreenShareVolume,
      setParticipantVolume,
      getParticipantVolume,
      isLocalMutedParticipant,
      toggleLocalMuteParticipant,
      setMicVolume,
      setOutputVolume,
      setInputDevice,
      setOutputDevice,
      setVideoDevice,
      setAudioBitrate,
      refreshAudioDevices,
      setScreenShareResolution,
      setScreenShareFps,
      setScreenShareViewQuality,
      setRemoteControlQualityBoost,
      setRemoteControlSharerDetail,
      getScreenShareStream,
      setNsfwContentFilter,
      attachCamera,
    }),
    [
      activeScreenShare,
      attachCamera,
      audioInputDevices,
      audioOutputDevices,
      audioSettings,
      cameraEnabled,
      connected,
      deafened,
      focusScreenShare,
      getParticipantVolume,
      isLocalMutedParticipant,
      join,
      latencyMs,
      leave,
      muted,
      reclaimVoice,
      serverLatencyMs,
      voiceElsewherePlatform,
      voiceOnOtherClient,
      toggleLocalMuteParticipant,
      noiseCancellation,
      pauseScreenShareView,
      participantVolumes,
      peers,
      refreshAudioDevices,
      resumeScreenShareView,
      screenShareViewPaused,
      screenShareVolumes,
      screenShares,
      screenSharing,
      setAfkSilence,
      setAudioBitrate,
      setDeafened,
      setInputDevice,
      setMicVolume,
      setMuted,
      setNsfwContentFilter,
      setOutputDevice,
      setOutputVolume,
      setParticipantVolume,
      setScreenShareFps,
      setScreenShareResolution,
      setScreenShareViewQuality,
      setRemoteControlQualityBoost,
      setRemoteControlSharerDetail,
      getScreenShareStream,
      setScreenShareVolume,
      setScreenVideoElement,
      getScreenShareStats,
      setVideoDevice,
      status,
      toggleCamera,
      toggleNoiseCancellation,
      toggleScreenShare,
      videoDevices,
      voiceChannelId,
      voiceChannelName,
      voiceChannelType,
      voiceGuildId,
      voiceInput.mode,
      pttHeld,
    ],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <ScreenSharePicker
        open={pickerOpen}
        sources={pickerSources}
        loading={pickerLoading}
        onCancel={() => {
          void window.dracordDesktop?.clearDisplayMediaSelection?.();
          closeScreenSharePicker(null);
        }}
        onConfirm={(sel) => closeScreenSharePicker(sel)}
      />
    </Ctx.Provider>
  );
}

export function useVoiceSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('VoiceSessionProvider gerekli');
  return v;
}

export { SCREEN_SHARE_VIEW_QUALITY_SPECS };
