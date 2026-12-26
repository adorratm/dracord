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
import { Alert, AppState, LogBox, Platform, type AppStateStatus } from 'react-native';
import { getRecordingPermissionsAsync } from 'expo-audio';
import {
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  VideoQuality,
  type LocalVideoTrack,
  type RemoteTrack,
  type RemoteTrackPublication,
} from 'livekit-client';
import { DATA_SAVER_AUDIO_BITRATE, isDataSaverOn } from '../../lib/dataSaver';
import {
  AudioSession,
  AndroidAudioTypePresets,
  registerGlobals,
} from '@livekit/react-native';
import type { VoiceStatePayload, VoiceTakeoverPayload } from '@dracord/types';
import { SocketEvents, connectVoiceWithFallback, voiceUrlCandidates } from '@dracord/sdk';
import { useAuth } from '../../lib/auth';
import {
  startVoiceCallService,
  stopVoiceCallService,
  updateVoiceCallService,
  setupVoiceCallServiceListeners,
} from '../../lib/voiceCallService';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { playUiTone } from '../../lib/sounds';
import { setVoiceCallActive } from '../../lib/audio-mode';
import { useKeepScreenOn } from '../../lib/keep-screen-on';
import { useCameraWatchdog } from './useCameraWatchdog';

type CameraFacing = 'user' | 'environment';

// LiveKit kopma / arka plan uyarıları LogBox’ı doldurmasın (zararsız)
LogBox.ignoreLogs([
  'error reading from signal stream',
  'ConnectionError',
  'closed unexpectedly',
  'DATA_TRACK_LOSSY',
  'publisher data channel',
  "right operand of 'in' is not an object",
]);

/**
 * RN AbortController polyfill çoğu zaman abort(reason) yok sayar → reason undefined.
 * LiveKit `getAbortReasonAsString` içinde `'toString' in reason` TypeError atar.
 */
function patchAbortControllerForLiveKit() {
  try {
    const g = globalThis as typeof globalThis & {
      AbortController?: typeof AbortController;
      __dracordAbortPatched?: boolean;
    };
    if (g.__dracordAbortPatched || !g.AbortController) return;
    const proto = g.AbortController.prototype;
    const orig = proto.abort;
    proto.abort = function abort(this: AbortController, reason?: unknown) {
      // Her zaman object — LiveKit `'x' in reason` için null/string kırılır
      const safe =
        reason !== undefined &&
        reason !== null &&
        typeof reason === 'object'
          ? reason
          : new Error(
              typeof reason === 'string' && reason
                ? reason
                : 'Aborted',
            );
      return orig.call(this, safe);
    };
    g.__dracordAbortPatched = true;
  } catch {
    /* ignore */
  }
}

let globalsReady = false;
function ensureLiveKit() {
  if (!globalsReady) {
    patchAbortControllerForLiveKit();
    registerGlobals();
    globalsReady = true;
  }
}

export type VoicePeer = {
  id: string;
  name: string;
  speaking?: boolean;
  camera?: boolean;
  /** Ekran paylaşıyor (uzak katılımcı) */
  screenShare?: boolean;
};

type VoiceSessionApi = {
  voiceChannelId: string | null;
  voiceGuildId: string | null;
  voiceChannelName: string | null;
  connected: boolean;
  status: string;
  muted: boolean;
  deafened: boolean;
  camOn: boolean;
  screenSharing: boolean;
  cameraFacing: CameraFacing;
  peers: VoicePeer[];
  voiceOnOtherClient: boolean;
  elsewherePlatform: string | null;
  /** Bağlı kanal tipi — AFK zamanlayıcı GAME/WATCH_PARTY’de çalışmaz */
  voiceChannelType: string | null;
  join: (
    guildId: string,
    channel: { id: string; name: string; type?: string },
    opts?: { reclaim?: boolean },
  ) => Promise<void>;
  leave: () => Promise<void>;
  reclaim: () => Promise<void>;
  setMuted: (v: boolean) => void;
  setDeafened: (v: boolean) => void;
  /** A8 — push-to-talk: the mic sends only while the talk button is held */
  pushToTalk: boolean;
  setPushToTalk: (on: boolean) => void;
  pttHeld: boolean;
  setPttHeld: (held: boolean) => void;
  toggleCamera: () => Promise<void>;
  flipCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  /** Kamera VideoView için LiveKit track (yoksa null) */
  getCameraTrack: (identity: string) => LocalVideoTrack | RemoteTrack | null;
  /** Uzak ekran paylaşımı track + boyut (uzak kontrol koordinatları için) */
  getScreenShareTrack: (
    identity: string,
  ) => { track: RemoteTrack; width: number; height: number } | null;
  /** İzlemekten çıkınca yayının sesini de kapat */
  setScreenShareAudio: (identity: string, on: boolean) => void;
  /** D3 Mahalle — dinleyici olarak kişi başı ses kazancı (0..1); null = herkes tam ses */
  setSpatialGains: (gains: Map<string, number> | null) => void;
};

const Ctx = createContext<VoiceSessionApi | null>(null);

/**
 * Uzak sesin düzeyi: sağırlaştırılmışsa 0, yoksa Mahalle kazancı (yayın sesine uygulanmaz).
 * RN'de uzak sesi native katman çalar; `track.attach()` ÇAĞIRMA — `document` ister, telefonda yoktur
 * ve hata `room.connect`i düşürür.
 */
function applyTrackGain(
  track: RemoteTrack,
  owner: string | undefined,
  gains: Map<string, number> | null,
  deafened: boolean,
) {
  const t = track as unknown as { setVolume?: (v: number) => void; source?: Track.Source };
  if (typeof t.setVolume !== 'function') return;
  const spatial = owner && t.source !== Track.Source.ScreenShareAudio ? (gains?.get(owner) ?? 1) : 1;
  try {
    t.setVolume(deafened ? 0 : spatial);
  } catch (err) {
    console.warn('[voice] ses düzeyi uygulanamadı', err);
  }
}

function applyRoomGains(room: Room, gains: Map<string, number> | null, deafened: boolean) {
  for (const p of room.remoteParticipants.values()) {
    for (const pub of p.trackPublications.values()) {
      if (pub.kind === Track.Kind.Audio && pub.track) {
        applyTrackGain(pub.track as RemoteTrack, p.identity, gains, deafened);
      }
    }
  }
}

export function useVoiceSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('VoiceSessionProvider gerekli');
  return v;
}

export function useVoiceSessionOptional() {
  return useContext(Ctx);
}

async function prepareAudioSession() {
  try {
    await AudioSession.configureAudio({
      android: {
        preferredOutputList: ['bluetooth', 'headset', 'speaker', 'earpiece'],
        audioTypeOptions: AndroidAudioTypePresets.communication,
      },
      ios: {
        defaultOutput: 'speaker',
      },
    });
    await AudioSession.startAudioSession();
  } catch {
    /* Expo Go / eksik native */
  }
}

const MIC_RETRY_MS = 700;

/** Mikrofon neden açılmadı — kullanıcı ne yapacağını bilsin */
async function micFailureMessage(): Promise<string> {
  const perm = await getRecordingPermissionsAsync().catch(() => null);
  return perm && !perm.granted
    ? 'Mikrofon izni kapalı — dinleyici olarak bağlandın. Cihaz Ayarları › Dracord › Mikrofon’u aç.'
    : 'Mikrofon açılamadı — dinleyici olarak bağlandın. Mikrofonu kullanan başka uygulamayı kapatıp mikrofon düğmesine dokun.';
}

/** iOS'ta ses oturumu yerleşirken ilk deneme düşebiliyor; bir kez daha dene */
async function enableMicrophone(room: Room): Promise<boolean> {
  const publish = isDataSaverOn() ? { audioPreset: { maxBitrate: DATA_SAVER_AUDIO_BITRATE } } : undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await room.localParticipant.setMicrophoneEnabled(true, undefined, publish);
      return true;
    } catch (err) {
      console.warn('[voice] mikrofon açılamadı', err);
      if (attempt === 0) await new Promise((r) => setTimeout(r, MIC_RETRY_MS));
      if (room.state !== ConnectionState.Connected) return false;
    }
  }
  return false;
}

export function VoiceSessionProvider({ children }: { children: ReactNode }) {
  const { client, user } = useAuth();
  const roomRef = useRef<Room | null>(null);
  const connectGen = useRef(0);
  const channelIdRef = useRef<string | null>(null);
  const guildIdRef = useRef<string | null>(null);
  const channelNameRef = useRef<string | null>(null);
  const channelTypeRef = useRef<string | null>(null);
  const mutedRef = useRef(false);
  /** A8 — push-to-talk (kept on this device) */
  const [pushToTalk, setPushToTalkState] = useState(false);
  const pushToTalkRef = useRef(false);
  const [pttHeld, setPttHeldState] = useState(false);
  const pttHeldRef = useRef(false);
  const pttGateOpen = () => !pushToTalkRef.current || pttHeldRef.current;
  const deafenedRef = useRef(false);
  /** Kullanıcı kamerasını açık istiyor — bildirim/arka plan kapatırsa geri açılır */
  const cameraWantedRef = useRef(false);
  /** D3 Mahalle — kişi başı kazanç; yeni abone olunan izlere de uygulanır */
  const spatialGainsRef = useRef<Map<string, number> | null>(null);
  const intentionalLeaveRef = useRef(false);
  /** Süren katılma: aynı kanala ikinci istek ilkini iptal etmesin */
  const joiningRef = useRef<string | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const afkSilenceRef = useRef(false);
  const lastSpokeAtRef = useRef(Date.now());
  const afkMovingRef = useRef(false);
  const afkVoiceChannelTrackedRef = useRef<string | null>(null);
  const selfSpeakingRef = useRef(false);
  const [voiceChannelId, setVoiceChannelId] = useState<string | null>(null);
  const [voiceGuildId, setVoiceGuildId] = useState<string | null>(null);
  const [voiceChannelName, setVoiceChannelName] = useState<string | null>(null);
  const [voiceChannelType, setVoiceChannelType] = useState<string | null>(null);
  const [afkChannelId, setAfkChannelId] = useState<string | null>(null);
  const [afkTimeoutMinutes, setAfkTimeoutMinutes] = useState(0);
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState('');
  const [muted, setMutedState] = useState(false);
  const [deafened, setDeafenedState] = useState(false);
  const [camOn, setCamOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<CameraFacing>('user');
  const cameraFacingRef = useRef<CameraFacing>('user');
  cameraFacingRef.current = cameraFacing;
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [voiceOnOtherClient, setVoiceOnOtherClient] = useState(false);
  const [elsewherePlatform, setElsewherePlatform] = useState<string | null>(null);

  mutedRef.current = muted;
  deafenedRef.current = deafened;
  channelNameRef.current = voiceChannelName;

  const syncCallNotification = useCallback(
    (partial?: {
      connected?: boolean;
      muted?: boolean;
      deafened?: boolean;
      camOn?: boolean;
      screenSharing?: boolean;
      channelName?: string;
    }) => {
      const name = partial?.channelName ?? channelNameRef.current;
      if (!name || !channelIdRef.current) return;
      void updateVoiceCallService({
        channelName: name,
        connected:
          partial?.connected ??
          (!!roomRef.current && roomRef.current.state === ConnectionState.Connected),
        muted: partial?.muted ?? mutedRef.current,
        deafened: partial?.deafened ?? deafenedRef.current,
        camOn: partial?.camOn ?? camOn,
        screenSharing: partial?.screenSharing ?? screenSharing,
      });
    },
    [camOn, screenSharing],
  );

  const disconnectLiveKit = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      try {
        await room.disconnect();
      } catch {
        /* RN AbortController + LiveKit abort reason yarışı */
      }
    }
    setPeers([]);
    setCamOn(false);
    setScreenSharing(false);
    setCameraFacing('user');
    setConnected(false);
  }, []);

  const refreshPeers = useCallback(
    (room: Room) => {
      // Kamera: yayın var, track bağlı ve sessize alınmamış
      const hasCam = (
        pubs: Iterable<{ source?: Track.Source; track?: unknown; isMuted?: boolean }>,
      ) =>
        Array.from(pubs).some(
          (pub) => pub.source === Track.Source.Camera && pub.track != null && !pub.isMuted,
        );
      // Yerel durum için LiveKit'in kendi bayrağı — track henüz bağlanmamışken butonu kapatmasın
      const localCamOn = room.localParticipant.isCameraEnabled;
      const list: VoicePeer[] = Array.from(room.remoteParticipants.values()).map((p) => ({
        id: p.identity,
        name: p.name || p.identity,
        speaking: p.isSpeaking,
        camera: hasCam(p.trackPublications.values()),
        screenShare: Array.from(p.trackPublications.values()).some(
          (pub) => pub.source === Track.Source.ScreenShare && pub.track != null,
        ),
      }));
      // Gerçek user id — 'self' ayrı satır üretir (API üyesi + (sen) çifti)
      if (user?.id) {
        list.unshift({
          id: user.id,
          name: user.displayName || user.id,
          speaking: room.localParticipant.isSpeaking,
          camera: localCamOn,
        });
      }
      setPeers(list);
      setCamOn(localCamOn);
    },
    [user?.id, user?.displayName],
  );

  const leave = useCallback(async () => {
    intentionalLeaveRef.current = true;
    cameraWantedRef.current = false;
    connectGen.current += 1;
    joiningRef.current = null;
    if (reconnectTimer.current) {
      clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
    const ch = channelIdRef.current;
    const gid = guildIdRef.current;
    // Ref’leri hemen kes — AppState reconnect / heartbeat olmasın
    channelIdRef.current = null;
    guildIdRef.current = null;
    channelNameRef.current = null;
    channelTypeRef.current = null;
    afkSilenceRef.current = false;
    afkVoiceChannelTrackedRef.current = null;
    setVoiceChannelType(null);
    // Ayrılma tonu — AudioSession kapanmadan önce
    if (ch) playUiTone('leave');
    // Presence önce — sonra UI; aksi halde reload eski üyeyi geri getirir
    if (ch) {
      try {
        await client.leaveVoiceState(ch);
      } catch {
        /* ignore */
      }
      if (gid) {
        try {
          client.emitVoiceState({ guildId: gid, channelId: null });
        } catch {
          /* ignore */
        }
      }
    }
    setVoiceChannelId(null);
    setVoiceGuildId(null);
    setVoiceChannelName(null);
    setVoiceOnOtherClient(false);
    setElsewherePlatform(null);
    setStatus('');
    setPeers([]);
    await disconnectLiveKit();
    void stopVoiceCallService();
    try {
      await AudioSession.stopAudioSession();
    } catch {
      /* ignore */
    }
    await setVoiceCallActive(false);
  }, [client, disconnectLiveKit]);

  const joinRef = useRef<VoiceSessionApi['join'] | null>(null);
  const join = useCallback(
    async (
      guildId: string,
      channel: { id: string; name: string; type?: string },
      opts?: { reclaim?: boolean },
    ) => {
      ensureLiveKit();
      intentionalLeaveRef.current = false;
      const chType = channel.type ?? channelTypeRef.current ?? 'VOICE';

      if (channelIdRef.current === channel.id && roomRef.current && !opts?.reclaim) {
        const state = roomRef.current.state;
        if (state === ConnectionState.Connected || state === ConnectionState.Reconnecting) {
          setVoiceGuildId(guildId);
          guildIdRef.current = guildId;
          setVoiceChannelName(channel.name);
          channelNameRef.current = channel.name;
          channelTypeRef.current = chType;
          setVoiceChannelType(chType);
          setVoiceOnOtherClient(false);
          return;
        }
        // İzin penceresi / bildirim uygulamayı bir an arka plana atar; dönüşte bağlantı baştan başlamasın
        if (joiningRef.current === channel.id) return;
      }

      const gen = ++connectGen.current;
      joiningRef.current = channel.id;
      const stillThisJoin = () =>
        gen === connectGen.current && !intentionalLeaveRef.current;

      const prev = channelIdRef.current;
      // Aynı odaya yeniden bağlanırken kamera isteği korunur, başka odaya taşınmaz
      if (prev !== channel.id) cameraWantedRef.current = false;
      if (prev && prev !== channel.id) {
        try {
          await client.leaveVoiceState(prev);
        } catch {
          /* ignore */
        }
      }
      if (!stillThisJoin()) return;
      await disconnectLiveKit();
      if (!stillThisJoin()) return;

      await setVoiceCallActive(true);
      await prepareAudioSession();
      if (!stillThisJoin()) return;
      void startVoiceCallService({
        channelName: channel.name,
        connected: false,
        muted: mutedRef.current,
        deafened: deafenedRef.current,
      });

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        reconnectPolicy: {
          nextRetryDelayInMs: (context) => {
            // En fazla ~30 sn aralıkla yeniden dene; arka planda kopunca toparlansın
            if (context.retryCount > 20) return null;
            return Math.min(1000 * 2 ** Math.min(context.retryCount, 4), 30_000);
          },
        },
      });
      // Leave yarışı: await sonrası hâlâ bu join mi?
      if (!stillThisJoin()) {
        try {
          await room.disconnect();
        } catch {
          /* ignore */
        }
        return;
      }
      roomRef.current = room;
      channelIdRef.current = channel.id;
      guildIdRef.current = guildId;
      channelNameRef.current = channel.name;
      channelTypeRef.current = chType;
      setVoiceChannelId(channel.id);
      setVoiceGuildId(guildId);
      setVoiceChannelName(channel.name);
      setVoiceChannelType(chType);
      setStatus('Bağlanıyor…');
      setVoiceOnOtherClient(false);
      setElsewherePlatform(null);
      // Yeni kanala giriş → AFK idle sayacı (AFK hedefi değilse)
      lastSpokeAtRef.current = Date.now();
      afkVoiceChannelTrackedRef.current = channel.id;

      const onTrackSubscribed = (track: RemoteTrack, pub: { kind?: Track.Kind }, participant?: { identity: string }) => {
        // G2 — data saver: lowest video layer
        if (pub.kind === Track.Kind.Video && isDataSaverOn()) {
          try {
            (pub as unknown as RemoteTrackPublication).setVideoQuality(VideoQuality.LOW);
          } catch {
            /* not a simulcast track */
          }
        }
        if (pub.kind === Track.Kind.Audio) {
          applyTrackGain(track, participant?.identity, spatialGainsRef.current, deafenedRef.current);
        }
        refreshPeers(room);
      };

      room.on(RoomEvent.ParticipantConnected, () => {
        playUiTone('peer-join');
        refreshPeers(room);
      });
      room.on(RoomEvent.ParticipantDisconnected, () => {
        if (!intentionalLeaveRef.current) playUiTone('peer-leave');
        refreshPeers(room);
      });
      room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
      room.on(RoomEvent.TrackUnsubscribed, () => refreshPeers(room));
      room.on(RoomEvent.LocalTrackPublished, () => refreshPeers(room));
      room.on(RoomEvent.LocalTrackUnpublished, () => refreshPeers(room));
      // Kamera aç/kapat (mute) ve yayın değişiklikleri — kareler ve buton güncel kalsın
      room.on(RoomEvent.TrackMuted, () => refreshPeers(room));
      room.on(RoomEvent.TrackUnmuted, () => refreshPeers(room));
      room.on(RoomEvent.TrackPublished, () => refreshPeers(room));
      room.on(RoomEvent.TrackUnpublished, () => refreshPeers(room));
      room.on(RoomEvent.ActiveSpeakersChanged, () => refreshPeers(room));
      room.on(RoomEvent.Reconnecting, () => {
        setConnected(false);
        setStatus('Yeniden bağlanılıyor…');
        void updateVoiceCallService({
          channelName: channelNameRef.current ?? channel.name,
          connected: false,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
      });
      room.on(RoomEvent.Reconnected, () => {
        setConnected(true);
        setStatus('Bağlı');
        void updateVoiceCallService({
          channelName: channelNameRef.current ?? channel.name,
          connected: true,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
      });
      room.on(RoomEvent.Disconnected, () => {
        setConnected(false);
        if (intentionalLeaveRef.current) return;
        if (!channelIdRef.current) return;
        setStatus('Yeniden bağlanılıyor…');
        void updateVoiceCallService({
          channelName: channelNameRef.current ?? 'Ses',
          connected: false,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
      });

      try {
        // Presence her zaman (TTL / roster); reclaim’te de sidebar’da görünsün
        await client.joinVoiceState(channel.id, {
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
        if (opts?.reclaim) {
          await client.claimVoiceClient(channel.id).catch(() => undefined);
        }
        if (!stillThisJoin()) {
          await client.leaveVoiceState(channel.id).catch(() => undefined);
          if (roomRef.current === room) {
            roomRef.current = null;
            channelIdRef.current = null;
            guildIdRef.current = null;
            channelNameRef.current = null;
            setVoiceChannelId(null);
            setVoiceGuildId(null);
            setVoiceChannelName(null);
            setConnected(false);
          }
          try {
            await room.disconnect();
          } catch {
            /* ignore */
          }
          return;
        }
        const tok = await client.getVoiceToken(channel.id);
        if (!stillThisJoin()) {
          await client.leaveVoiceState(channel.id).catch(() => undefined);
          if (roomRef.current === room) {
            roomRef.current = null;
            channelIdRef.current = null;
            guildIdRef.current = null;
            channelNameRef.current = null;
            setVoiceChannelId(null);
            setVoiceGuildId(null);
            setVoiceChannelName(null);
            setConnected(false);
          }
          try {
            await room.disconnect();
          } catch {
            /* ignore */
          }
          return;
        }
        await connectVoiceWithFallback(voiceUrlCandidates(tok), (u) => room.connect(u, tok.token));
        if (!stillThisJoin()) {
          try {
            await room.disconnect();
          } catch {
            /* ignore */
          }
          await client.leaveVoiceState(channel.id).catch(() => undefined);
          if (roomRef.current === room) {
            roomRef.current = null;
            channelIdRef.current = null;
            setVoiceChannelId(null);
            setVoiceGuildId(null);
            setVoiceChannelName(null);
            setConnected(false);
          }
          return;
        }
        const micOn = !mutedRef.current && !deafenedRef.current;
        setConnected(true);
        setStatus('Bağlı');
        // Mikrofon açılmasa da odada kal: en azından dinleyebilsin
        if (micOn && !(await enableMicrophone(room))) {
          if (!stillThisJoin()) return;
          mutedRef.current = true;
          setMutedState(true);
          void client.updateVoiceState(channel.id, { muted: true }).catch(() => undefined);
          setStatus(await micFailureMessage());
        }
        if (!stillThisJoin()) return;
        // push-to-talk: published (first press is instant), then held closed
        if (micOn && !pttGateOpen()) await room.localParticipant.setMicrophoneEnabled(false);
        refreshPeers(room);
        if (!opts?.reclaim) playUiTone('join');
        void startVoiceCallService({
          channelName: channel.name,
          connected: true,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
      } catch (e) {
        if (!stillThisJoin()) return;
        setStatus(e instanceof Error ? e.message : 'Ses bağlantısı başarısız');
        channelIdRef.current = null;
        guildIdRef.current = null;
        channelNameRef.current = null;
        setVoiceChannelId(null);
        setVoiceGuildId(null);
        setVoiceChannelName(null);
        await disconnectLiveKit();
        await setVoiceCallActive(false);
        void stopVoiceCallService();
      } finally {
        if (gen === connectGen.current) joiningRef.current = null;
      }
    },
    [client, disconnectLiveKit, refreshPeers],
  );
  joinRef.current = join;

  const reclaim = useCallback(async () => {
    const ch = channelIdRef.current;
    const gid = guildIdRef.current;
    const name = voiceChannelName;
    const type = channelTypeRef.current ?? undefined;
    if (!ch || !gid) return;
    await join(gid, { id: ch, name: name ?? 'Ses', type }, { reclaim: true });
  }, [join, voiceChannelName]);

  const setMuted = useCallback(
    (v: boolean) => {
      if (afkSilenceRef.current && !v) return; // AFK kanalında mic açılamaz
      setMutedState(v);
      mutedRef.current = v;
      const room = roomRef.current;
      const open = !v && !deafenedRef.current && !afkSilenceRef.current && pttGateOpen();
      if (room && open) {
        void enableMicrophone(room).then(async (ok) => {
          if (roomRef.current !== room || mutedRef.current) return;
          if (ok) {
            setStatus('Bağlı');
            return;
          }
          mutedRef.current = true;
          setMutedState(true);
          const chId = channelIdRef.current;
          if (chId) void client.updateVoiceState(chId, { muted: true }).catch(() => undefined);
          setStatus(await micFailureMessage());
        });
      } else {
        void room?.localParticipant.setMicrophoneEnabled(open).catch(() => undefined);
      }
      const ch = channelIdRef.current;
      if (ch) void client.updateVoiceState(ch, { muted: v }).catch(() => undefined);
      syncCallNotification({ muted: v });
    },
    [client, syncCallNotification],
  );

  const setDeafened = useCallback(
    (v: boolean) => {
      if (afkSilenceRef.current && !v) return; // AFK kanalında deafen kaldırılamaz
      setDeafenedState(v);
      deafenedRef.current = v;
      if (roomRef.current) applyRoomGains(roomRef.current, spatialGainsRef.current, v);
      if (v) {
        setMutedState(true);
        mutedRef.current = true;
        void roomRef.current?.localParticipant.setMicrophoneEnabled(false);
      }
      const ch = channelIdRef.current;
      if (ch) {
        void client
          .updateVoiceState(ch, { deafened: v, muted: v ? true : mutedRef.current })
          .catch(() => undefined);
      }
      syncCallNotification({ deafened: v, muted: v ? true : mutedRef.current });
    },
    [client, syncCallNotification],
  );

  const PTT_KEY = 'dracord.voice-ptt.v1';
  useEffect(() => {
    void AsyncStorage.getItem(PTT_KEY)
      .then((v) => {
        const on = v === '1';
        pushToTalkRef.current = on;
        setPushToTalkState(on);
      })
      .catch(() => undefined);
  }, []);
  const applyMicGate = useCallback(() => {
    const room = roomRef.current;
    if (!room || mutedRef.current || deafenedRef.current || afkSilenceRef.current) return;
    void room.localParticipant.setMicrophoneEnabled(pttGateOpen()).catch(() => undefined);
  }, []);
  const setPushToTalk = useCallback(
    (on: boolean) => {
      pushToTalkRef.current = on;
      setPushToTalkState(on);
      pttHeldRef.current = false;
      setPttHeldState(false);
      void AsyncStorage.setItem(PTT_KEY, on ? '1' : '0').catch(() => undefined);
      applyMicGate();
    },
    [applyMicGate],
  );
  const pttReleaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setPttHeld = useCallback(
    (held: boolean) => {
      if (pttReleaseTimer.current) {
        clearTimeout(pttReleaseTimer.current);
        pttReleaseTimer.current = null;
      }
      const commit = (h: boolean) => {
        pttHeldRef.current = h;
        setPttHeldState(h);
        applyMicGate();
      };
      // a short tail so the last word is not cut
      if (held) commit(true);
      else pttReleaseTimer.current = setTimeout(() => commit(false), 200);
    },
    [applyMicGate],
  );

  const applyAfkSilence = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        if (!afkSilenceRef.current) return;
        afkSilenceRef.current = false;
        setDeafened(false);
        setMuted(false);
        return;
      }
      if (afkSilenceRef.current) return;
      afkSilenceRef.current = true;
      setMuted(true);
      setDeafened(true);
    },
    [setMuted, setDeafened],
  );

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !camOn;
    cameraWantedRef.current = next;
    try {
      if (next) {
        await room.localParticipant.setCameraEnabled(true, { facingMode: cameraFacing });
        setCamOn(true);
        syncCallNotification({ camOn: true });
      } else {
        await room.localParticipant.setCameraEnabled(false);
        setCamOn(false);
        syncCallNotification({ camOn: false });
      }
      refreshPeers(room);
    } catch (e) {
      cameraWantedRef.current = false;
      setCamOn(false);
      refreshPeers(room);
      Alert.alert('Kamera', e instanceof Error ? e.message : 'Kamera açılamadı');
    }
  }, [camOn, cameraFacing, refreshPeers, syncCallNotification]);

  const flipCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next: CameraFacing = cameraFacing === 'user' ? 'environment' : 'user';
    try {
      const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const track = pub?.track as LocalVideoTrack | undefined;
      if (camOn && track && typeof track.restartTrack === 'function') {
        await track.restartTrack({ facingMode: next });
      } else {
        await room.localParticipant.setCameraEnabled(true, { facingMode: next });
        cameraWantedRef.current = true;
        setCamOn(true);
      }
      setCameraFacing(next);
    } catch (e) {
      Alert.alert('Kamera', e instanceof Error ? e.message : 'Kamera döndürülemedi');
    }
  }, [cameraFacing, camOn]);

  useKeepScreenOn(camOn);
  useCameraWatchdog({
    active: connected,
    roomRef,
    wantedRef: cameraWantedRef,
    facingRef: cameraFacingRef,
    onRecovered: refreshPeers,
  });

  const toggleScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const chType = channelTypeRef.current ?? voiceChannelType;
    if (
      !screenSharing &&
      (chType === 'GAME' || chType === 'WATCH_PARTY')
    ) {
      return;
    }
    const next = !screenSharing;
    try {
      await room.localParticipant.setScreenShareEnabled(next);
      setScreenSharing(next);
      syncCallNotification({ screenSharing: next });
    } catch (e) {
      setScreenSharing(false);
      Alert.alert(
        'Ekran paylaşımı',
        e instanceof Error
          ? e.message
          : 'Ekran paylaşımı bu cihazda kullanılamıyor. Geliştirme derlemesi (dev client) gerekir.',
      );
    }
  }, [screenSharing, syncCallNotification, voiceChannelType]);

  // Oyun / watch party: açıksa ekran paylaşımını kapat
  useEffect(() => {
    if (
      (voiceChannelType === 'GAME' || voiceChannelType === 'WATCH_PARTY') &&
      screenSharing
    ) {
      void toggleScreenShare();
    }
  }, [voiceChannelType, screenSharing, toggleScreenShare]);

  const getCameraTrack = useCallback((identity: string) => {
    const room = roomRef.current;
    if (!room) return null;
    if (identity === user?.id || identity === room.localParticipant.identity) {
      return (
        (room.localParticipant.getTrackPublication(Track.Source.Camera)
          ?.track as LocalVideoTrack | undefined) ?? null
      );
    }
    const p = room.remoteParticipants.get(identity);
    const track = p?.getTrackPublication(Track.Source.Camera)?.track;
    return (track as RemoteTrack | undefined) ?? null;
  }, [user?.id]);

  const getScreenShareTrack = useCallback((identity: string) => {
    const room = roomRef.current;
    const p = room?.remoteParticipants.get(identity);
    const pub = p?.getTrackPublication(Track.Source.ScreenShare);
    const track = pub?.track as RemoteTrack | undefined;
    if (!pub || !track) return null;
    const dims = (pub as unknown as { dimensions?: { width: number; height: number } }).dimensions;
    return { track, width: dims?.width || 1920, height: dims?.height || 1080 };
  }, []);

  const setScreenShareAudio = useCallback((identity: string, on: boolean) => {
    const pub = roomRef.current?.remoteParticipants
      .get(identity)
      ?.getTrackPublication(Track.Source.ScreenShareAudio);
    if (pub && pub.isEnabled !== on) (pub as RemoteTrackPublication).setEnabled(on);
  }, []);

  // Bildirim / ada butonları
  useEffect(() => {
    return setupVoiceCallServiceListeners({
      onMuteToggle: () => {
        setMuted(!mutedRef.current);
      },
      onLeave: () => {
        void leave();
      },
    });
  }, [leave, setMuted]);

  // Arka plan: FGS/bildirim + audio session canlı kalsın; öne gelince kopuksa reconnect
  useEffect(() => {
    const onAppState = (next: AppStateStatus) => {
      const ch = channelIdRef.current;
      const gid = guildIdRef.current;
      const name = channelNameRef.current;
      if (!ch || !gid || intentionalLeaveRef.current) return;

      // iOS: oturumu LiveKit yönetir; her geçişte yeniden etkinleştirmek sayacı şişirip oturumu bozuyor
      const keepSession = () => {
        if (Platform.OS === 'android') void prepareAudioSession();
      };
      if (next === 'background' || next === 'inactive') {
        keepSession();
        // iOS: bildirime bakmak uygulamayı yalnızca `inactive` yapar; üstüne kendi bildirimimizi atma
        if (Platform.OS === 'ios' && next === 'inactive') return;
        void startVoiceCallService({
          channelName: name ?? 'Ses',
          connected: roomRef.current?.state === ConnectionState.Connected,
          muted: mutedRef.current,
          deafened: deafenedRef.current,
        });
        return;
      }

      if (next !== 'active') return;

      const room = roomRef.current;
      if (joiningRef.current) return;
      if (room && room.state === ConnectionState.Connected) {
        keepSession();
        syncCallNotification({ connected: true });
        return;
      }

      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      reconnectTimer.current = setTimeout(() => {
        if (!channelIdRef.current || intentionalLeaveRef.current) return;
        void join(gid, {
          id: ch,
          name: name ?? 'Ses',
          type: channelTypeRef.current ?? undefined,
        });
      }, 400);
    };

    const sub = AppState.addEventListener('change', onAppState);
    return () => {
      sub.remove();
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    };
  }, [join, syncCallNotification]);

  useEffect(() => {
    if (!user) return;
    const sock = client.connectSocket();
    const onTakeover = (payload: VoiceTakeoverPayload) => {
      if (payload.clientId === client.getVoiceClientId()) return;
      if (!channelIdRef.current) return;
      void (async () => {
        intentionalLeaveRef.current = true;
        cameraWantedRef.current = false;
        await disconnectLiveKit();
        void stopVoiceCallService();
        setVoiceOnOtherClient(true);
        setElsewherePlatform(payload.platform ?? null);
        setStatus(
          payload.platform === 'desktop'
            ? 'Ses masaüstünde'
            : payload.platform === 'web'
              ? 'Ses webde'
              : 'Ses başka cihazda',
        );
      })();
    };
    // a moderator moved me to another room while I am in voice
    const onVoiceState = (payload: VoiceStatePayload) => {
      if (payload.user?.id !== user.id || payload.action !== 'move') return;
      const target = payload.targetChannelId;
      if (!target || !payload.guildId || !channelIdRef.current || target === channelIdRef.current) return;
      void client
        .getGuildChannels(payload.guildId)
        .then((list) => list.find((c) => c.id === target))
        .catch(() => undefined)
        .then((ch) => joinRef.current?.(payload.guildId, { id: target, name: ch?.name ?? 'Ses', type: ch?.type ?? 'VOICE' }))
        .catch(() => undefined);
    };
    sock.on(SocketEvents.VOICE_TAKEOVER, onTakeover);
    sock.on(SocketEvents.VOICE_STATE, onVoiceState);
    return () => {
      sock.off(SocketEvents.VOICE_TAKEOVER, onTakeover);
      sock.off(SocketEvents.VOICE_STATE, onVoiceState);
    };
  }, [user, client, disconnectLiveKit]);

  // Sunucu AFK ayarlarını yükle
  useEffect(() => {
    if (!voiceGuildId || !user) {
      setAfkChannelId(null);
      setAfkTimeoutMinutes(0);
      return;
    }
    let cancelled = false;
    void client
      .getGuild(voiceGuildId)
      .then((g) => {
        if (cancelled) return;
        setAfkChannelId(g.afkChannelId ?? null);
        setAfkTimeoutMinutes(g.afkTimeoutMinutes ?? 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [voiceGuildId, user, client]);

  // AFK kanalındayken zorla sessizlik
  useEffect(() => {
    const inAfk = Boolean(
      afkChannelId && connected && voiceChannelId === afkChannelId && voiceGuildId,
    );
    applyAfkSilence(inAfk);
  }, [afkChannelId, voiceChannelId, voiceGuildId, connected, applyAfkSilence]);

  // AFK otomatik taşıma: sadece VOICE; GAME / WATCH_PARTY hariç
  // Belirlenen süre (dk) boyunca konuşma yoksa AFK kanalına al
  useEffect(() => {
    const afkId = afkChannelId;
    const timeoutMin = afkTimeoutMinutes;
    const chId = voiceChannelId;
    if (!afkId || timeoutMin <= 0 || !chId || !voiceGuildId || !connected || !user) {
      afkVoiceChannelTrackedRef.current = null;
      return;
    }

    if (chId !== afkVoiceChannelTrackedRef.current) {
      afkVoiceChannelTrackedRef.current = chId;
      if (chId !== afkId) {
        lastSpokeAtRef.current = Date.now();
      }
    }

    const chType = voiceChannelType ?? channelTypeRef.current ?? 'VOICE';
    if (chType === 'GAME' || chType === 'WATCH_PARTY') {
      lastSpokeAtRef.current = Date.now();
      return;
    }

    const self = peers.find((p) => p.id === user.id);
    selfSpeakingRef.current = Boolean(self?.speaking);
    if (selfSpeakingRef.current) {
      lastSpokeAtRef.current = Date.now();
    }

    const tick = setInterval(() => {
      if (afkMovingRef.current) return;
      if (channelIdRef.current === afkId) return;
      const typeNow = channelTypeRef.current ?? 'VOICE';
      if (typeNow === 'GAME' || typeNow === 'WATCH_PARTY') {
        lastSpokeAtRef.current = Date.now();
        return;
      }
      if (selfSpeakingRef.current) {
        lastSpokeAtRef.current = Date.now();
        return;
      }
      const idleMs = Date.now() - lastSpokeAtRef.current;
      if (idleMs < timeoutMin * 60_000) return;

      const gid = guildIdRef.current;
      if (!gid) return;
      afkMovingRef.current = true;
      void (async () => {
        try {
          const chs = await client.getGuildChannels(gid);
          const afkCh = chs.find((c) => c.id === afkId);
          if (!afkCh) return;
          await join(gid, {
            id: afkCh.id,
            name: afkCh.name,
            type: afkCh.type,
          });
        } catch {
          /* ignore */
        } finally {
          setTimeout(() => {
            afkMovingRef.current = false;
          }, 2000);
        }
      })();
    }, 5000);

    return () => clearInterval(tick);
  }, [
    afkChannelId,
    afkTimeoutMinutes,
    voiceChannelId,
    voiceGuildId,
    voiceChannelType,
    connected,
    peers,
    user,
    client,
    join,
  ]);

  // Heartbeat — presence TTL + aktif istemci kontrolü
  useEffect(() => {
    if (!voiceChannelId || !connected) return;
    const id = setInterval(() => {
      void client
        .voiceHeartbeat(voiceChannelId)
        .then((r) => {
          if (r && r.ok === false) {
            void client
              .joinVoiceState(voiceChannelId, {
                muted: mutedRef.current,
                deafened: deafenedRef.current,
              })
              .catch(() => undefined);
            return;
          }
          if (r && 'active' in r && r.active === false) {
            intentionalLeaveRef.current = true;
            void disconnectLiveKit().then(() => {
              void stopVoiceCallService();
              setVoiceOnOtherClient(true);
              setStatus('Ses başka cihazda');
            });
          }
        })
        .catch(() => undefined);
    }, 30_000);
    return () => clearInterval(id);
  }, [voiceChannelId, connected, client, disconnectLiveKit]);

  const setSpatialGains = useCallback((gains: Map<string, number> | null) => {
    spatialGainsRef.current = gains;
    if (roomRef.current) applyRoomGains(roomRef.current, gains, deafenedRef.current);
  }, []);

  const value = useMemo<VoiceSessionApi>(
    () => ({
      setSpatialGains,
      pushToTalk,
      setPushToTalk,
      pttHeld,
      setPttHeld,
      voiceChannelId,
      voiceGuildId,
      voiceChannelName,
      voiceChannelType,
      connected,
      status,
      muted,
      deafened,
      camOn,
      screenSharing,
      cameraFacing,
      peers,
      voiceOnOtherClient,
      elsewherePlatform,
      join,
      leave,
      reclaim,
      setMuted,
      setDeafened,
      toggleCamera,
      flipCamera,
      toggleScreenShare,
      getCameraTrack,
      getScreenShareTrack,
      setScreenShareAudio,
    }),
    [
      pushToTalk,
      setPushToTalk,
      pttHeld,
      setPttHeld,
      voiceChannelId,
      voiceGuildId,
      voiceChannelName,
      voiceChannelType,
      connected,
      status,
      muted,
      deafened,
      camOn,
      screenSharing,
      cameraFacing,
      peers,
      voiceOnOtherClient,
      elsewherePlatform,
      join,
      leave,
      reclaim,
      setMuted,
      setDeafened,
      toggleCamera,
      flipCamera,
      toggleScreenShare,
      getCameraTrack,
      getScreenShareTrack,
      setScreenShareAudio,
      setSpatialGains,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
