'use client';

import { StreamStatsOverlay } from './StreamStatsOverlay';
import { RemoteControlSurface } from './RemoteControlSurface';
import { AnnotationLayer, AnnotationToolbar } from './AnnotationLayer';
import type { ScreenAnnotationController } from '../lib/use-screen-annotations';
import type { VoiceCaptionsController } from '../lib/use-voice-captions';
import { CaptionsOverlay } from './Captions';
import { VoiceChannelStatusChip } from './VoiceChannelStatusChip';
import { useCallback, useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '../lib/cn';
import { Avatar } from './Avatar';
import { ParticipantVideo } from './ParticipantVideo';
import { VolumeSlider } from './VolumeSlider';

export interface VoiceParticipant {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  speaking?: boolean;
  muted?: boolean;
  /** Ekran paylaşımı açık */
  video?: boolean;
  /** Kamera (webcam) açık */
  camera?: boolean;
  isBot?: boolean;
}

export interface VoiceStageScreenShare {
  identity?: string;
  displayName: string;
  isLocal?: boolean;
  videoRef: (el: HTMLVideoElement | null) => void;
  /** Yayın istatistikleri katmanı için (LiveKit track.getRTCStatsReport) */
  getStatsReport?: () => Promise<RTCStatsReport | undefined> | undefined;
}

export interface VoiceStageScreenShareOption {
  identity: string;
  displayName: string;
  isLocal?: boolean;
}

export interface VoiceStageProps {
  channelName: string;
  /** Ses kanalı durum metni */
  voiceStatus?: string | null;
  /** Kullanıcı kanalda → düzenleyebilir */
  canEditVoiceStatus?: boolean;
  onSaveVoiceStatus?: (status: string | null) => Promise<{ ok: boolean; error?: string } | void> | void;
  participants: VoiceParticipant[];
  /** Yerel katılımcı id — ses kaydırıcısı gösterilmez */
  localParticipantId?: string | null;
  /** 0–100 kişi başı ses (mikrofon) */
  participantVolumes?: Record<string, number>;
  onParticipantVolumeChange?: (participantId: string, volume: number) => void;
  /** 0–100 ekran paylaşımı / yayın sistemi sesi */
  screenShareVolumes?: Record<string, number>;
  onScreenShareVolumeChange?: (identity: string, volume: number) => void;
  onCameraVideoRef?: (participantId: string, el: HTMLVideoElement | null) => void;
  /** Ekran paylaşan katılımcıya tıklanınca o yayını odakla */
  onFocusScreenShare?: (identity: string) => void;
  rtcConnected?: boolean;
  muted?: boolean;
  deafened?: boolean;
  cameraEnabled?: boolean;
  screenSharing?: boolean;
  screenShare?: VoiceStageScreenShare | null;
  /** Odadaki tüm ekran paylaşımları (çoklu seçim) */
  screenShares?: VoiceStageScreenShareOption[];
  /** İzleyici ekranı duraklattı */
  screenShareViewPaused?: boolean;
  onPauseScreenShareView?: () => void;
  onResumeScreenShareView?: () => void;
  /** İzleyici yayın kalitesi (uzak paylaşım) */
  screenShareViewQuality?: string;
  screenShareViewQualityOptions?: Array<{ value: string; label: string }>;
  onScreenShareViewQualityChange?: (quality: string) => void;
  /** Uzak kontrol (tek controller) */
  remoteControl?: {
    status: 'idle' | 'pending' | 'active';
    /** Bu istemci controller mı */
    isController?: boolean;
    /** Bu istemci paylaşan mı */
    isSharer?: boolean;
    controllerName?: string | null;
    pendingFromName?: string | null;
    notice?: string | null;
    transport?: 'direct' | 'server';
    latencyMs?: number | null;
  } | null;
  onRequestRemoteControl?: () => void;
  onAcceptRemoteControl?: () => void;
  onRejectRemoteControl?: () => void;
  onStopRemoteControl?: () => void;
  /** Aktif kontrolde video üzerinde pointer/keyboard olayları */
  onRemoteControlPointer?: (ev: {
    type: 'move' | 'down' | 'up' | 'wheel';
    nx: number;
    ny: number;
    button?: number;
    deltaY?: number;
  }) => void;
  onRemoteControlKey?: (ev: {
    type: 'key';
    keyAction: 'down' | 'up';
    key: string;
    code: string;
    ctrl?: boolean;
    alt?: boolean;
    shift?: boolean;
    meta?: boolean;
  }) => void;
  participantsDrawerOpen?: boolean;
  chatDrawerOpen?: boolean;
  onToggleMute?: () => void;
  onToggleDeafen?: () => void;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  /** Kontrol çubuğuna ek düğme (ör. SoundboardButton) */
  controlsExtra?: ReactNode;
  onLeave?: () => void;
  onToggleParticipants?: () => void;
  onToggleChat?: () => void;
  /** Mobil kanal listesi */
  onOpenChannels?: () => void;
  stageOverlay?: ReactNode;
  /** Sahneyi kaplayan oyun katmanı (GameFrame) */
  gameLayer?: ReactNode;
  /** A4 — odaktaki paylaşıma çizim (yalnız ses kanalındayken) */
  annotations?: ScreenAnnotationController | null;
  /** A7 — canlı altyazı katmanı */
  captions?: VoiceCaptionsController | null;
  chatPanel?: ReactNode;
  participantsPanel?: ReactNode;
  /** Desktop sohbet paneli genişliği (px) */
  chatPanelWidth?: number;
  onChatPanelWidthChange?: (width: number) => void;
  /** Desktop kullanıcı paneli genişliği (px) */
  participantsPanelWidth?: number;
  onParticipantsPanelWidthChange?: (width: number) => void;
  className?: string;
}

function usePanelResize(
  width: number,
  onChange: ((w: number) => void) | undefined,
  min: number,
  max: number,
) {
  const startRef = useRef<{ x: number; w: number } | null>(null);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (!onChange) return;
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      startRef.current = { x: e.clientX, w: width };
    },
    [onChange, width],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      if (!onChange || !startRef.current) return;
      const dx = e.clientX - startRef.current.x;
      const next = Math.min(max, Math.max(min, startRef.current.w + dx));
      onChange(next);
    },
    [onChange, min, max],
  );

  const onPointerUp = useCallback(() => {
    startRef.current = null;
  }, []);

  return { onPointerDown, onPointerMove, onPointerUp };
}

export function VoiceStage({
  channelName,
  voiceStatus = null,
  canEditVoiceStatus = false,
  onSaveVoiceStatus,
  participants,
  localParticipantId,
  participantVolumes,
  onParticipantVolumeChange,
  screenShareVolumes,
  onScreenShareVolumeChange,
  onCameraVideoRef,
  onFocusScreenShare,
  rtcConnected = true,
  muted,
  deafened,
  cameraEnabled,
  screenSharing,
  screenShare,
  screenShares = [],
  screenShareViewPaused = false,
  onPauseScreenShareView,
  onResumeScreenShareView,
  screenShareViewQuality,
  screenShareViewQualityOptions = [],
  onScreenShareViewQualityChange,
  remoteControl = null,
  onRequestRemoteControl,
  onAcceptRemoteControl,
  onRejectRemoteControl,
  onStopRemoteControl,
  onRemoteControlPointer,
  onRemoteControlKey,
  participantsDrawerOpen,
  chatDrawerOpen,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  controlsExtra,
  onLeave,
  onToggleParticipants,
  onToggleChat,
  onOpenChannels,
  stageOverlay,
  gameLayer,
  annotations = null,
  captions = null,
  chatPanel,
  participantsPanel,
  chatPanelWidth = 340,
  onChatPanelWidthChange,
  participantsPanelWidth = 288,
  onParticipantsPanelWidthChange,
  className,
}: VoiceStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoCbRef = useRef(screenShare?.videoRef);
  screenVideoCbRef.current = screenShare?.videoRef;

  const mapPointerToNorm = useCallback((clientX: number, clientY: number) => {
    const video = videoElRef.current;
    if (!video) return null;
    const rect = video.getBoundingClientRect();
    const vw = video.videoWidth || 1;
    const vh = video.videoHeight || 1;
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const cw = vw * scale;
    const ch = vh * scale;
    const left = rect.left + (rect.width - cw) / 2;
    const top = rect.top + (rect.height - ch) / 2;
    if (cw <= 0 || ch <= 0) return null;
    const nx = (clientX - left) / cw;
    const ny = (clientY - top) / ch;
    if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return null;
    return { nx, ny };
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  /** Ekran paylaşımı izlerken sinema (tiyatro) görünümü */
  const [cinemaMode, setCinemaMode] = useState(false);
  const [cinemaChrome, setCinemaChrome] = useState(true);
  const cinemaHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pinnedCameraId, setPinnedCameraId] = useState<string | null>(null);
  const lastCameraSpeakerRef = useRef<string | null>(null);
  const [localChatW, setLocalChatW] = useState(chatPanelWidth);
  const [localPartW, setLocalPartW] = useState(participantsPanelWidth);

  useEffect(() => setLocalChatW(chatPanelWidth), [chatPanelWidth]);
  useEffect(() => setLocalPartW(participantsPanelWidth), [participantsPanelWidth]);

  const setChatW = useCallback(
    (w: number) => {
      setLocalChatW(w);
      onChatPanelWidthChange?.(w);
    },
    [onChatPanelWidthChange],
  );
  const setPartW = useCallback(
    (w: number) => {
      setLocalPartW(w);
      onParticipantsPanelWidthChange?.(w);
    },
    [onParticipantsPanelWidthChange],
  );

  const chatResize = usePanelResize(localChatW, setChatW, 240, 560);

  useEffect(() => {
    const onFs = () => {
      const node = stageRef.current;
      setIsFullscreen(Boolean(node && document.fullscreenElement === node));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const setVideoRef = useCallback((el: HTMLVideoElement | null) => {
    videoElRef.current = el;
    screenVideoCbRef.current?.(el);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const box = stageRef.current;
    if (!box) return;
    try {
      if (document.fullscreenElement === box) {
        await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
      await box.requestFullscreen();
    } catch {
      const v = videoElRef.current as HTMLVideoElement & {
        webkitEnterFullscreen?: () => void;
      };
      try {
        v?.webkitEnterFullscreen?.();
      } catch {
        // ignore
      }
    }
  }, []);

  const bumpCinemaChrome = useCallback(() => {
    setCinemaChrome(true);
    if (cinemaHideTimer.current) clearTimeout(cinemaHideTimer.current);
    cinemaHideTimer.current = setTimeout(() => setCinemaChrome(false), 2800);
  }, []);

  useEffect(() => {
    if (!screenShare) setCinemaMode(false);
  }, [screenShare]);

  useEffect(() => {
    if (!cinemaMode) {
      setCinemaChrome(true);
      if (cinemaHideTimer.current) clearTimeout(cinemaHideTimer.current);
      return;
    }
    bumpCinemaChrome();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCinemaMode(false);
      } else {
        bumpCinemaChrome();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (cinemaHideTimer.current) clearTimeout(cinemaHideTimer.current);
    };
  }, [cinemaMode, bumpCinemaChrome]);

  const focusedId = screenShare?.identity;
  const inCinema = Boolean(cinemaMode && screenShare);
  const shareOptions = screenShares.length > 0 ? screenShares : screenShare
    ? [
        {
          identity: screenShare.identity ?? 'active',
          displayName: screenShare.displayName,
          isLocal: screenShare.isLocal,
        },
      ]
    : [];

  const focusShare = (identity: string) => {
    onFocusScreenShare?.(identity);
    if (screenShareViewPaused) onResumeScreenShareView?.();
  };
  const leaveShareView = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    // Kontrol eden kişi görmediği ekrana tıklamasın
    if (remoteControl?.isController) onStopRemoteControl?.();
    onPauseScreenShareView?.();
  };
  const leftShares = screenShareViewPaused ? screenShares.filter((s) => !s.isLocal) : [];

  const showChat = Boolean(chatDrawerOpen && chatPanel);
  const showParts = Boolean(participantsDrawerOpen && participantsPanel);

  return (
    <div
      className={cn(
        'flex flex-col flex-1 min-h-0 bg-surface relative',
        inCinema && 'bg-black',
        className,
      )}
    >
      {!inCinema && (
      <div className="h-12 px-space-md flex items-center justify-between border-b border-surface-container-highest shrink-0">
        <div className="flex items-center gap-space-sm min-w-0">
          {onOpenChannels && (
            <button
              type="button"
              className="md:hidden h-8 w-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface shrink-0"
              aria-label="Kanallar"
              onClick={onOpenChannels}
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
          )}
          <span className="material-symbols-outlined text-primary-container">volume_up</span>
          <span className="font-headline-md text-headline-md text-on-surface truncate">{channelName}</span>
          <VoiceChannelStatusChip
            status={voiceStatus}
            canEdit={canEditVoiceStatus && Boolean(onSaveVoiceStatus)}
            onSave={onSaveVoiceStatus}
            className="hidden sm:inline-flex"
          />
          {screenShare && (
            <span className="hidden sm:inline font-label-sm text-label-sm text-primary-container truncate">
              · {screenShare.displayName} ekran paylaşıyor
            </span>
          )}
        </div>
        <div className="flex items-center gap-space-sm">
          {rtcConnected && (
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-dracula-green/20 text-dracula-green font-label-sm text-label-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-dracula-green" />
              Bağlı
            </span>
          )}
          {screenShare && (
            <button
              type="button"
              onClick={() => {
                setCinemaMode(true);
                bumpCinemaChrome();
              }}
              className="hidden sm:inline-flex h-8 items-center gap-1 rounded-lg bg-primary-container/20 px-2.5 text-primary-container hover:bg-primary-container/35 font-label-sm transition-colors"
              aria-label="Sinema modu"
              title="Sinema modu"
            >
              <span className="material-symbols-outlined text-[18px]">movie</span>
              Sinema
            </button>
          )}
          <button
            type="button"
            onClick={onToggleChat}
            className={cn(
              'w-9 h-9 rounded-lg flex items-center justify-center transition-colors duration-200',
              chatDrawerOpen
                ? 'bg-surface-container-high text-on-surface'
                : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            )}
            aria-label="Sohbet"
            aria-pressed={chatDrawerOpen}
          >
            <span className="material-symbols-outlined text-[20px]">chat</span>
          </button>
          <button
            type="button"
            onClick={onToggleParticipants}
            className={cn(
              'w-9 h-9 rounded-lg flex items-center justify-center transition-colors duration-200',
              participantsDrawerOpen
                ? 'bg-surface-container-high text-on-surface'
                : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            )}
            aria-label="Katılımcılar"
            aria-pressed={participantsDrawerOpen}
          >
            <span className="material-symbols-outlined text-[20px]">group</span>
          </button>
        </div>
      </div>
      )}

      <div className="flex flex-1 min-h-0 relative">
        {/* Metin — masaüstü yan panel */}
        {showChat && !inCinema && (
          <aside
            className="relative border-r border-surface-container-high bg-surface-container shrink-0 flex-col min-h-0 hidden md:flex"
            style={{ width: localChatW }}
          >
            {chatPanel}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Sohbet genişliği"
              className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary-container/40 z-10"
              onPointerDown={chatResize.onPointerDown}
              onPointerMove={chatResize.onPointerMove}
              onPointerUp={chatResize.onPointerUp}
            />
          </aside>
        )}

        <div
          className={cn(
            'flex-1 flex flex-col min-w-0 relative',
            inCinema
              ? 'p-0 gap-0 bg-black'
              : 'p-space-sm sm:p-space-md gap-space-sm sm:gap-space-md',
          )}
          onPointerMove={inCinema ? bumpCinemaChrome : undefined}
        >
          {(() => {
            const cameraParticipants = participants.filter((p) => p.camera);
            const autoSpeaker =
              !screenShare && cameraParticipants.length > 0
                ? cameraParticipants.find((p) => p.speaking) ??
                  // Susunca ilk kişiye geri zıplama; son konuşan büyük kalsın
                  cameraParticipants.find((p) => p.id === lastCameraSpeakerRef.current) ??
                  cameraParticipants[0]
                : null;
            if (autoSpeaker) lastCameraSpeakerRef.current = autoSpeaker.id;
            const featuredCameraId = screenShare
              ? null
              : pinnedCameraId && cameraParticipants.some((p) => p.id === pinnedCameraId)
                ? pinnedCameraId
                : autoSpeaker?.id ?? null;
            const featuredCamera = featuredCameraId
              ? participants.find((p) => p.id === featuredCameraId)
              : null;
            const showMainStage = Boolean(screenShare || featuredCamera);
            const stripMode = showMainStage && !inCinema;

            return (
              <>
                {screenShare ? (
                  <div
                    ref={stageRef}
                    className={cn(
                      'flex-1 min-h-0 bg-black overflow-hidden relative flex flex-col',
                      inCinema
                        ? 'rounded-none border-0'
                        : 'rounded-xl border border-surface-container-high',
                      isFullscreen && 'rounded-none border-0',
                    )}
                  >
                    {shareOptions.length > 1 && (
                      <div
                        className={cn(
                          'absolute top-space-sm left-space-sm right-space-sm z-[2] flex flex-wrap gap-1.5 pointer-events-auto transition-opacity duration-300',
                          inCinema && !cinemaChrome && 'opacity-0 pointer-events-none',
                        )}
                      >
                        {shareOptions.map((s) => {
                          const active = s.identity === focusedId;
                          return (
                            <button
                              key={s.identity}
                              type="button"
                              onClick={() => focusShare(s.identity)}
                              className={cn(
                                'px-space-sm py-1 rounded-lg font-label-sm truncate max-w-[10rem] transition-colors',
                                active
                                  ? 'bg-primary-container text-on-primary-container'
                                  : 'bg-black/65 text-white hover:bg-black/80',
                              )}
                            >
                              {s.displayName}
                              {s.isLocal ? ' (sen)' : ''}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {/* Kendi paylaşımını tam/sinema izlemek capture feedback → yeşil/ghost; placeholder göster */}
                    {screenShare.isLocal && (inCinema || isFullscreen) ? (
                      <div className="flex-1 min-h-0 w-full h-full bg-surface-container-lowest flex flex-col items-center justify-center gap-3 px-6 text-center">
                        <span className="material-symbols-outlined text-[48px] text-primary-container">
                          present_to_all
                        </span>
                        <p className="font-headline-sm text-on-surface">Ekranını paylaşıyorsun</p>
                        <p className="font-body-sm text-on-surface-variant max-w-sm">
                          Kendi paylaşımını tam ekranda izlemek görüntü bozulmasına yol açar. Diğer
                          katılımcılar ekranını normal görür.
                        </p>
                      </div>
                    ) : (
                      <video
                        ref={setVideoRef}
                        className="flex-1 min-h-0 w-full h-full object-contain bg-black"
                        playsInline
                        autoPlay
                        muted={screenShare.isLocal}
                      />
                    )}
                    {annotations && !(screenShare.isLocal && (inCinema || isFullscreen)) &&
                      !(remoteControl?.isController && remoteControl.status === 'active') ? (
                      <>
                        <AnnotationLayer ctl={annotations} videoRef={videoElRef} />
                        <AnnotationToolbar ctl={annotations} className="absolute bottom-space-sm left-space-sm z-[4]" />
                      </>
                    ) : null}
                    {remoteControl?.isController &&
                      remoteControl.status === 'active' &&
                      !screenShare.isLocal && (
                        <RemoteControlSurface
                          mapPointerToNorm={mapPointerToNorm}
                          onPointer={onRemoteControlPointer}
                          onKey={onRemoteControlKey}
                          onStop={onStopRemoteControl}
                          transport={remoteControl?.transport}
                          latencyMs={remoteControl?.latencyMs}
                        />
                      )}
                    {remoteControl?.isSharer &&
                      remoteControl.status === 'pending' &&
                      remoteControl.pendingFromName && (
                        <div className="absolute top-space-sm right-space-sm z-[4] max-w-sm rounded-xl bg-surface-container border border-surface-container-high p-3 shadow-lg space-y-2">
                          <p className="font-label-md text-on-surface">
                            Uzak kontrol isteği
                          </p>
                          <p className="font-body-sm text-on-surface-variant">
                            <strong>{remoteControl.pendingFromName}</strong> ekranını
                            kontrol etmek istiyor. Aynı anda yalnızca bir kişi
                            kontrol edebilir.
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              className="h-8 px-3 rounded-lg bg-primary-container text-on-primary-container font-label-sm"
                              onClick={() => onAcceptRemoteControl?.()}
                            >
                              Kabul et
                            </button>
                            <button
                              type="button"
                              className="h-8 px-3 rounded-lg bg-surface-container-high font-label-sm"
                              onClick={() => onRejectRemoteControl?.()}
                            >
                              Reddet
                            </button>
                          </div>
                        </div>
                      )}
                    {screenShare.getStatsReport ? (
                      <StreamStatsOverlay
                        getStatsReport={screenShare.getStatsReport}
                        className={cn(
                          'absolute right-space-sm z-[4] transition-opacity duration-300',
                          shareOptions.length > 1 ? 'top-12' : 'top-space-sm',
                          inCinema && !cinemaChrome && 'opacity-0 pointer-events-none',
                        )}
                      />
                    ) : null}
                    {/* Sinema letterbox — kendi paylaşımında GPU yeşil/ghost artefaktı yapabiliyor */}
                    {inCinema && !screenShare.isLocal && (
                      <div
                        className="pointer-events-none absolute inset-0 z-[1]"
                        style={{
                          background:
                            'linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, transparent 12%, transparent 88%, rgba(0,0,0,0.65) 100%)',
                        }}
                      />
                    )}
                    <div
                      className={cn(
                        'absolute left-space-sm bottom-space-sm px-space-sm py-1 rounded-lg bg-black/60 text-white font-label-sm z-[4] flex items-center gap-2 max-w-[min(100%-8rem,32rem)] flex-wrap transition-opacity duration-300',
                        inCinema && !cinemaChrome && 'opacity-0 pointer-events-none',
                      )}
                    >
                      <span className="truncate">
                        {screenShare.displayName}
                        {screenShare.isLocal ? ' (sen)' : ''}
                        {inCinema ? ' · Sinema' : ''}
                      </span>
                      {!screenShare.isLocal &&
                        screenShare.identity &&
                        onScreenShareVolumeChange && (
                          <div
                            className="flex items-center gap-1.5 shrink-0 w-28"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <span
                              className="material-symbols-outlined text-[16px] text-white/80"
                              aria-hidden
                            >
                              volume_up
                            </span>
                            <VolumeSlider
                              value={screenShareVolumes?.[screenShare.identity] ?? 100}
                              onChange={(v) =>
                                onScreenShareVolumeChange(screenShare.identity!, v)
                              }
                              size="sm"
                              tone="neutral"
                              aria-label="Yayın sesi"
                            />
                          </div>
                        )}
                      {!screenShare.isLocal &&
                        onScreenShareViewQualityChange &&
                        screenShareViewQualityOptions.length > 0 && (
                          <label
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                            onPointerDown={(e) => e.stopPropagation()}
                          >
                            <span className="sr-only">Yayın kalitesi</span>
                            <select
                              value={screenShareViewQuality ?? screenShareViewQualityOptions[0]?.value}
                              onChange={(e) =>
                                onScreenShareViewQualityChange(e.target.value)
                              }
                              className="h-7 max-w-[9.5rem] rounded-md bg-black/70 border border-white/20 text-white text-[12px] px-1.5 outline-none focus:border-white/50 cursor-pointer"
                              aria-label="Yayın kalitesi"
                              title="Yayın kalitesi"
                            >
                              {screenShareViewQualityOptions.map((opt) => (
                                <option key={opt.value} value={opt.value} className="bg-surface text-on-surface">
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      {!screenShare.isLocal && onRequestRemoteControl && (
                        <button
                          type="button"
                          disabled={
                            remoteControl?.status === 'active' &&
                            !remoteControl.isController
                          }
                          className={cn(
                            'h-7 px-2 rounded-md font-label-sm shrink-0 transition-colors disabled:opacity-60 disabled:cursor-not-allowed',
                            remoteControl?.isController && remoteControl.status === 'active'
                              ? 'bg-dracula-green/90 text-black'
                              : remoteControl?.status === 'pending' && remoteControl.isController
                                ? 'bg-white/20 text-white'
                                : 'bg-white/15 hover:bg-white/25 text-white',
                          )}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (
                              remoteControl?.isController &&
                              (remoteControl.status === 'active' ||
                                remoteControl.status === 'pending')
                            ) {
                              onStopRemoteControl?.();
                              return;
                            }
                            if (
                              remoteControl?.status === 'active' &&
                              !remoteControl.isController
                            ) {
                              return;
                            }
                            onRequestRemoteControl();
                          }}
                          title={
                            remoteControl?.status === 'active' && !remoteControl.isController
                              ? 'Başka biri kontrol ediyor'
                              : 'Uzak kontrol'
                          }
                        >
                          {remoteControl?.isController && remoteControl.status === 'active'
                            ? 'Kontrolü bırak'
                            : remoteControl?.status === 'pending' && remoteControl.isController
                              ? 'İstek bekleniyor…'
                              : remoteControl?.status === 'active'
                                ? `${remoteControl.controllerName || 'Biri'} kontrol ediyor`
                                : 'Kontrol iste'}
                        </button>
                      )}
                      {screenShare.isLocal &&
                        remoteControl?.status === 'active' &&
                        remoteControl.controllerName && (
                          <button
                            type="button"
                            className="h-7 px-2 rounded-md bg-dracula-orange/90 text-black font-label-sm shrink-0"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStopRemoteControl?.();
                            }}
                            title="Uzak kontrolü sonlandır"
                          >
                            {remoteControl.controllerName} kontrol ediyor · Durdur
                          </button>
                        )}
                      {screenShare.isLocal && remoteControl?.notice && (
                        <span className="basis-full font-label-sm text-dracula-orange">{remoteControl.notice}</span>
                      )}
                    </div>
                    <div
                      className={cn(
                        'absolute right-space-sm bottom-space-sm z-[4] flex items-center gap-1 transition-opacity duration-300',
                        inCinema && !cinemaChrome && 'opacity-0 pointer-events-none',
                      )}
                    >
                      {!screenShare.isLocal && onPauseScreenShareView && (
                        <button
                          type="button"
                          onClick={leaveShareView}
                          className="h-9 rounded-lg px-2.5 bg-black/60 hover:bg-error hover:text-on-error text-white flex items-center justify-center gap-1 transition-colors"
                          aria-label="İzlemekten çık"
                          title="İzlemekten çık — görüntü ve yayın sesi kapanır, odada kalırsın"
                        >
                          <span className="material-symbols-outlined text-[20px]">close</span>
                          <span className="hidden sm:inline font-label-sm text-[12px]">İzlemekten çık</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (inCinema) setCinemaMode(false);
                          else {
                            setCinemaMode(true);
                            bumpCinemaChrome();
                          }
                        }}
                        className={cn(
                          'h-9 rounded-lg px-2.5 bg-black/60 hover:bg-black/80 text-white flex items-center justify-center gap-1 transition-colors',
                          inCinema && 'bg-primary-container/90 text-on-primary-container hover:bg-primary-container',
                        )}
                        aria-label={inCinema ? 'Sinema modundan çık' : 'Sinema modu'}
                        title={inCinema ? 'Sinemadan çık (Esc)' : 'Sinema modu'}
                      >
                        <span className="material-symbols-outlined text-[20px]">
                          {inCinema ? 'close_fullscreen' : 'movie'}
                        </span>
                        <span className="hidden sm:inline font-label-sm text-[12px]">
                          {inCinema ? 'Çık' : 'Sinema'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className="w-9 h-9 rounded-lg bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
                        aria-label={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                      >
                        <span className="material-symbols-outlined text-[20px]">
                          {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
                        </span>
                      </button>
                    </div>
                    {inCinema && !cinemaChrome && (
                      <button
                        type="button"
                        className="absolute inset-0 z-[1]"
                        aria-label="Kontrolleri göster"
                        onClick={bumpCinemaChrome}
                      />
                    )}
                  </div>
                ) : featuredCamera ? (
                  <div
                    ref={stageRef}
                    className={cn(
                      'flex-1 min-h-0 rounded-xl bg-black border border-surface-container-high overflow-hidden relative flex flex-col',
                      isFullscreen && 'rounded-none border-0',
                    )}
                  >
                    <ParticipantVideo
                      key={featuredCamera.id}
                      participantId={featuredCamera.id}
                      onVideoRef={onCameraVideoRef}
                      className="flex-1 min-h-0 w-full h-full object-contain bg-black"
                      muted
                    />
                    <div className="absolute left-space-sm bottom-space-sm px-space-sm py-1 rounded-lg bg-black/60 text-white font-label-sm z-[1]">
                      {featuredCamera.displayName}
                      {featuredCamera.id === localParticipantId ? ' (sen)' : ''}
                      {pinnedCameraId === featuredCamera.id ? ' · sabit' : ''}
                    </div>
                    <div className="absolute right-space-sm bottom-space-sm z-[1] flex gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPinnedCameraId((cur) =>
                            cur === featuredCamera.id ? null : featuredCamera.id,
                          )
                        }
                        className="w-9 h-9 rounded-lg bg-black/60 hover:bg-black/80 text-white flex items-center justify-center"
                        aria-label="Kamerayı sabitle"
                        title="Sabitle / serbest"
                      >
                        <span className="material-symbols-outlined text-[20px]">
                          {pinnedCameraId === featuredCamera.id ? 'keep' : 'keep_off'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleFullscreen()}
                        className="w-9 h-9 rounded-lg bg-black/60 hover:bg-black/80 text-white flex items-center justify-center"
                        aria-label={isFullscreen ? 'Tam ekrandan çık' : 'Tam ekran'}
                      >
                        <span className="material-symbols-outlined text-[20px]">
                          {isFullscreen ? 'fullscreen_exit' : 'fullscreen'}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : null}

                {!screenShare && leftShares.length > 0 && onResumeScreenShareView && (
                  <div className="shrink-0 flex flex-wrap items-center gap-2 rounded-xl border border-surface-container-high bg-surface-container-low px-space-md py-2">
                    <span className="material-symbols-outlined text-[20px] text-primary-container">present_to_all</span>
                    <span className="flex-1 min-w-0 truncate font-body-sm text-on-surface-variant">
                      {leftShares.map((s) => s.displayName).join(', ')} ekran paylaşıyor
                    </span>
                    {leftShares.map((s) => (
                      <button
                        key={s.identity}
                        type="button"
                        onClick={() => focusShare(s.identity)}
                        className="h-8 max-w-[14rem] truncate rounded-lg bg-primary-container px-3 font-label-sm text-on-primary-container"
                      >
                        {leftShares.length > 1 ? `${s.displayName}: izle` : 'İzle'}
                      </button>
                    ))}
                  </div>
                )}

                {!inCinema && (
                <div
                  className={cn(
                    'grid gap-space-sm sm:gap-space-md content-start overflow-y-auto p-0.5 min-w-0',
                    // minmax: dar masaüstü panellerinde kutu küçülmesin, sütun sayısı azalsın
                    stripMode
                      ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,9.5rem),1fr))] shrink-0 max-h-52'
                      : 'flex-1 grid-cols-[repeat(auto-fill,minmax(min(100%,12rem),1fr))]',
                  )}
                >
                  {participants.map((p) => {
                    const isLocal = Boolean(localParticipantId && p.id === localParticipantId);
                    const vol = participantVolumes?.[p.id] ?? 100;
                    const showVolume = !isLocal && Boolean(onParticipantVolumeChange);
                    const isFocusedShare = Boolean(p.video && focusedId === p.id);
                    const canFocusShare = Boolean(p.video && onFocusScreenShare);
                    const isFeaturedCam = Boolean(featuredCameraId && p.id === featuredCameraId);
                    const canFocusCam = Boolean(p.camera && !screenShare);

                    return (
                      <div
                        key={p.id}
                        role={canFocusShare || canFocusCam ? 'button' : undefined}
                        tabIndex={canFocusShare || canFocusCam ? 0 : undefined}
                        onClick={() => {
                          if (canFocusShare) focusShare(p.id);
                          else if (canFocusCam) setPinnedCameraId(p.id);
                        }}
                        onKeyDown={
                          canFocusShare || canFocusCam
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  if (canFocusShare) focusShare(p.id);
                                  else if (canFocusCam) setPinnedCameraId(p.id);
                                }
                              }
                            : undefined
                        }
                        className={cn(
                          'rounded-xl bg-surface-container-low flex flex-col items-center justify-center gap-space-sm p-space-sm relative overflow-hidden transition-shadow duration-200 box-border w-full',
                          stripMode
                            ? 'aspect-video min-h-[6.5rem] min-w-[9.5rem]'
                            : 'aspect-video min-h-[8.5rem] min-w-[12rem]',
                          p.speaking && 'ring-2 ring-inset ring-primary-container',
                          (isFocusedShare || isFeaturedCam) && 'ring-2 ring-inset ring-primary',
                          p.isBot && 'ring-1 ring-inset ring-secondary-container/60',
                          (canFocusShare || canFocusCam) && 'cursor-pointer hover:bg-surface-container',
                        )}
                        title={
                          canFocusShare
                            ? 'Ekran paylaşımını göster'
                            : canFocusCam
                              ? 'Kamerayı büyük göster'
                              : undefined
                        }
                      >
                        {p.camera && !isFeaturedCam ? (
                          <ParticipantVideo
                            participantId={p.id}
                            onVideoRef={onCameraVideoRef}
                            className="absolute inset-0 w-full h-full object-cover bg-black pointer-events-none"
                            muted
                          />
                        ) : p.camera && isFeaturedCam ? (
                          <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                            <Avatar displayName={p.displayName} imageUrl={p.avatarUrl} size="lg" statusRing={false} />
                          </div>
                        ) : (
                          <Avatar displayName={p.displayName} imageUrl={p.avatarUrl} size="lg" statusRing={false} />
                        )}
                        <div
                          className={cn(
                            'absolute left-space-sm bottom-space-sm right-space-sm flex flex-col gap-1 min-w-0 z-[1]',
                            p.camera && 'rounded-lg bg-black/55 px-space-sm py-1',
                          )}
                        >
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className={cn(
                                'font-body-sm text-body-sm truncate flex-1',
                                p.camera ? 'text-white' : 'text-on-surface',
                              )}
                            >
                              {p.displayName}
                              {isLocal ? ' (sen)' : ''}
                            </span>
                            {p.isBot && (
                              <span className="h-4 px-1 rounded bg-primary text-on-primary text-[9px] font-bold uppercase shrink-0">
                                Bot
                              </span>
                            )}
                            {p.muted && (
                              <span className="material-symbols-outlined text-[16px] text-error shrink-0">
                                mic_off
                              </span>
                            )}
                            {p.video && (
                              <span className="material-symbols-outlined text-[16px] text-primary-container shrink-0">
                                present_to_all
                              </span>
                            )}
                            {p.camera && (
                              <span className="material-symbols-outlined text-[16px] text-white/80 shrink-0">
                                videocam
                              </span>
                            )}
                          </div>
                          {showVolume && (
                            <label
                              className="flex items-center gap-1.5 min-w-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span
                                className={cn(
                                  'material-symbols-outlined text-[14px] shrink-0',
                                  p.camera ? 'text-white/70' : 'text-outline',
                                )}
                                title={p.isBot ? 'Bot yerel sesi (senin)' : 'Kullanıcı sesi'}
                              >
                                {vol === 0 ? 'volume_off' : p.isBot ? 'smart_toy' : 'volume_up'}
                              </span>
                              <VolumeSlider
                                size="sm"
                                max={p.isBot ? 100 : 200}
                                value={vol}
                                aria-label={
                                  p.isBot
                                    ? `${p.displayName} yerel ses (senin)`
                                    : `${p.displayName} ses seviyesi`
                                }
                                onChange={(v) => onParticipantVolumeChange?.(p.id, v)}
                              />
                              <span
                                className={cn(
                                  'font-label-sm tabular-nums w-7 text-right shrink-0',
                                  p.camera ? 'text-white/70' : 'text-outline',
                                )}
                              >
                                {vol}
                              </span>
                            </label>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
              </>
            );
          })()}
          {!inCinema && stageOverlay}
          {captions ? <CaptionsOverlay ctl={captions} /> : null}
          {gameLayer && <div className="absolute inset-0 z-[20]">{gameLayer}</div>}
        </div>

        {/* Kullanıcılar — masaüstü yan panel */}
        {showParts && !inCinema && (
          <aside
            className="relative border-l border-surface-container-high bg-surface-container-low shrink-0 overflow-hidden flex-col min-h-0 hidden md:flex"
            style={{ width: localPartW }}
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Üye paneli genişliği"
              className="absolute top-0 left-0 bottom-0 w-1.5 cursor-col-resize hover:bg-primary-container/40 z-10"
              onPointerDown={(e) => {
                const startX = e.clientX;
                const startW = localPartW;
                const target = e.target as HTMLElement;
                target.setPointerCapture?.(e.pointerId);
                const move = (ev: PointerEvent) => {
                  const dx = startX - ev.clientX;
                  setPartW(Math.min(420, Math.max(200, startW + dx)));
                };
                const up = () => {
                  window.removeEventListener('pointermove', move);
                  window.removeEventListener('pointerup', up);
                };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', up);
              }}
            />
            {participantsPanel}
          </aside>
        )}

        {/* Mobil: sohbet / üyeler üstten overlay */}
        {showChat && !inCinema && (
          <div className="md:hidden absolute inset-0 z-50 flex flex-col pointer-events-none">
            <button
              type="button"
              className="absolute inset-0 bg-black/55 pointer-events-auto"
              aria-label="Sohbeti kapat"
              onClick={onToggleChat}
            />
            <div className="relative z-10 pointer-events-auto flex flex-col h-[min(88dvh,42rem)] w-full rounded-b-2xl overflow-hidden border-b border-surface-container-highest bg-surface-container shadow-float dracord-slide-up">
              {chatPanel}
            </div>
          </div>
        )}
        {showParts && !inCinema && (
          <div className="md:hidden absolute inset-0 z-[51] flex flex-col pointer-events-none">
            <button
              type="button"
              className="absolute inset-0 bg-black/55 pointer-events-auto"
              aria-label="Üyeleri kapat"
              onClick={onToggleParticipants}
            />
            <div className="relative z-10 pointer-events-auto flex flex-col h-[min(88dvh,42rem)] w-full rounded-b-2xl overflow-hidden border-b border-surface-container-highest bg-surface-container-low shadow-float dracord-slide-up">
              {participantsPanel}
            </div>
          </div>
        )}
      </div>

      {/* Sinema: alt ses kontrolleri yüzer; normalde sabit bar */}
      <div
        className={cn(
          'px-space-lg flex items-center justify-center gap-space-md shrink-0 transition-all duration-300',
          inCinema
            ? cn(
                'absolute bottom-4 left-1/2 z-30 h-14 -translate-x-1/2 rounded-2xl border border-white/10 bg-black/70 backdrop-blur-md',
                !cinemaChrome && 'opacity-0 pointer-events-none translate-y-2',
              )
            : 'h-16 bg-surface-container-lowest border-t border-surface-container-highest',
        )}
      >
        <button
          type="button"
          onClick={onToggleMute}
          className={cn(
            'w-12 h-12 rounded-full flex items-center justify-center transition-colors duration-200',
            muted
              ? 'bg-error-container text-on-error-container'
              : 'bg-surface-container-highest text-on-surface hover:bg-surface-bright',
          )}
          aria-label={muted ? 'Susturmayı kaldır' : 'Sustur'}
        >
          <span className="material-symbols-outlined text-[24px] leading-none">
            {muted ? 'mic_off' : 'mic'}
          </span>
        </button>
        <button
          type="button"
          onClick={onToggleDeafen}
          className={cn(
            'w-12 h-12 rounded-full flex items-center justify-center transition-colors duration-200',
            deafened
              ? 'bg-error-container text-on-error-container'
              : 'bg-surface-container-highest text-on-surface hover:bg-surface-bright',
          )}
          aria-label={deafened ? 'Sağırlaştırmayı kaldır' : 'Sağırlaştır'}
        >
          <span
            className="relative inline-flex items-center justify-center"
            style={{ width: 24, height: 24 }}
            aria-hidden
          >
            <span
              className="material-symbols-outlined leading-none"
              style={{ fontSize: 24, fontVariationSettings: "'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}
            >
              headphones
            </span>
            {deafened && (
              <span className="absolute left-1/2 top-1/2 block w-[28px] h-[2.5px] -translate-x-1/2 -translate-y-1/2 rotate-[-45deg] rounded-full bg-current" />
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={onToggleCamera}
          className={cn(
            'w-12 h-12 rounded-full flex items-center justify-center transition-colors duration-200',
            cameraEnabled
              ? 'bg-primary-container text-on-primary-container'
              : 'bg-surface-container-highest text-on-surface hover:bg-surface-bright',
          )}
          aria-label={cameraEnabled ? 'Kamerayı kapat' : 'Kamerayı aç'}
        >
          <span className="material-symbols-outlined text-[24px]">
            {cameraEnabled ? 'videocam' : 'videocam_off'}
          </span>
        </button>
        <button
          type="button"
          onClick={onToggleScreenShare}
          className={cn(
            'w-12 h-12 rounded-full flex items-center justify-center transition-colors duration-200',
            screenSharing
              ? 'bg-primary-container text-on-primary-container'
              : 'bg-surface-container-highest text-on-surface hover:bg-surface-bright',
          )}
          aria-label={screenSharing ? 'Paylaşımı durdur' : 'Ekran paylaş'}
        >
          <span className="material-symbols-outlined text-[24px]">
            {screenSharing ? 'stop_screen_share' : 'present_to_all'}
          </span>
        </button>
        {controlsExtra}
        <button
          type="button"
          onClick={onLeave}
          className="w-12 h-12 rounded-full bg-error hover:bg-error-container text-on-error flex items-center justify-center transition-colors duration-200"
          aria-label="Kanaldan ayrıl"
        >
          <span className="material-symbols-outlined text-[24px]">call_end</span>
        </button>
      </div>
    </div>
  );
}
