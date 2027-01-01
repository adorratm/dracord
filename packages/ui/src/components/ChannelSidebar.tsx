'use client';

import type { PresenceStatus, UserActivity } from '@dracord/types';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn';
import { Avatar } from './Avatar';
import { ActivityLine } from './ActivityLine';
import { activityLineTr, presenceDotClass, presenceLabelTr } from '../lib/presence';
import { Tooltip } from './Tooltip';
import { VolumeSlider } from './VolumeSlider';

function formatElapsed(joinedAt: string): string {
  const sec = Math.max(0, Math.floor((Date.now() - new Date(joinedAt).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function useElapsedLabel(joinedAt?: string | null) {
  const [label, setLabel] = useState('');
  useEffect(() => {
    if (!joinedAt) {
      setLabel('');
      return;
    }
    const tick = () => setLabel(formatElapsed(joinedAt));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [joinedAt]);
  return label;
}

export type SidebarChannelType = 'text' | 'voice' | 'forum' | 'game' | 'watch';

export interface SidebarVoiceMember {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  muted?: boolean;
  deafened?: boolean;
  speaking?: boolean;
  isBot?: boolean;
  /** ISO — kanala katıldığı an */
  joinedAt?: string;
  activity?: UserActivity | null;
  activities?: UserActivity[] | null;
  /** MOVE_MEMBERS ile başka ses kanalına sürükle */
  draggable?: boolean;
  contextActions?: SidebarVoiceMemberAction[];
  participantVolume?: number;
  onParticipantVolumeChange?: (volume: number) => void;
}

export interface SidebarVoiceMemberAction {
  id: string;
  label: string;
  danger?: boolean;
  onSelect: () => void;
}

export interface SidebarCategory {
  id: string;
  label: string;
  collapsed?: boolean;
  onToggle?: () => void;
  onAddChannel?: () => void;
  onEditCategory?: () => void;
  onDeleteCategory?: () => void;
  channels: SidebarChannelItem[];
  /** Kanal sürükle-sırala (aynı kategori içinde) */
  onReorderChannels?: (orderedIds: string[]) => void;
  /** Sıralama için (UI göstermez) */
  sortPosition?: number;
}

export interface SidebarThreadItem {
  id: string;
  label: string;
  replyCount?: number;
  active?: boolean;
  onClick: () => void;
}

export interface SidebarChannelItem {
  id: string;
  name: string;
  type: SidebarChannelType;
  active?: boolean;
  unread?: boolean;
  locked?: boolean;
  badgeCount?: number;
  memberCount?: string;
  voiceMembers?: SidebarVoiceMember[];
  /** Ses kanalı durum metni (üye varken gösterilir) */
  voiceStatus?: string | null;
  /** Görüntüleyenin bu kanaldaki katılım zamanı — süre sayacı için */
  viewerJoinedAt?: string | null;
  /** Aktif ses/aktivite kanalındaysa davet butonu */
  showVoiceInvite?: boolean;
  onClick?: () => void;
  onContextMenu?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onInvite?: () => void;
  onOpenChat?: () => void;
  /** Üye sürükle-bırak (ses kanalına taşı) */
  onDropMember?: (userId: string) => void;
  /** Kanal sırası için sürükle */
  draggable?: boolean;
}

export interface UserPanelAudioDevice {
  deviceId: string;
  label: string;
}

export interface UserPanelProps {
  displayName: string;
  /** @username satırı */
  username?: string | null;
  avatarUrl?: string | null;
  status?: PresenceStatus;
  customStatus?: string | null;
  /** Canlı aktivite (Spotify / masaüstü oyun / Dracord) */
  activity?: UserActivity | null;
  activities?: UserActivity[] | null;
  muted?: boolean;
  deafened?: boolean;
  noiseCancellation?: boolean;
  noiseNote?: string | null;
  voiceConnected?: boolean;
  voiceChannelName?: string | null;
  /** A8 — push-to-talk: null = voice activity, false = key up (mic closed), true = talking */
  pushToTalkHeld?: boolean | null;
  /** F1 — avatar süsü */
  avatarDecoration?: string | null;
  voiceServerName?: string | null;
  /** WebRTC ping (RTT), ms */
  voiceLatencyMs?: number | null;
  /** API/sunucu ping (RTT), ms */
  serverLatencyMs?: number | null;
  cameraOn?: boolean;
  /** UserPanel sağ tık menü aksiyonları (self) */
  selfMenuActions?: Array<{
    id: string;
    label: string;
    danger?: boolean;
    onSelect: () => void;
  }>;
  screenSharing?: boolean;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  onActivitiesClick?: () => void;
  onSoundboardClick?: () => void;
  /** Aktif ekran paylaşımı izleniyor / duraklatıldı — ses barı yanında kontrol */
  screenShareViewControl?: {
    paused: boolean;
    onToggle: () => void;
  } | null;
  /** 0–2 */
  micVolume?: number;
  /** 0–2 */
  outputVolume?: number;
  inputDeviceId?: string;
  outputDeviceId?: string;
  inputDevices?: UserPanelAudioDevice[];
  outputDevices?: UserPanelAudioDevice[];
  onProfileClick?: () => void;
  onStatusChange?: (status: PresenceStatus, customStatus?: string | null) => void;
  onMicClick?: () => void;
  onHeadphonesClick?: () => void;
  onNoiseClick?: () => void;
  onSettingsClick?: () => void;
  onVoiceSettingsClick?: () => void;
  onMicVolumeChange?: (volume: number) => void;
  onOutputVolumeChange?: (volume: number) => void;
  onInputDeviceChange?: (deviceId: string) => void;
  onOutputDeviceChange?: (deviceId: string) => void;
  onVoiceReturnClick?: () => void;
  onVoiceDisconnectClick?: () => void;
  /** Menü açılınca aygıt listesini yenilemek için */
  onAudioMenuOpen?: () => void;
}

function HeadphonesIcon({ deafened, size = 18 }: { deafened?: boolean; size?: number }) {
  return (
    <span
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <span
        className="material-symbols-outlined leading-none"
        style={{ fontSize: size, fontVariationSettings: "'FILL' 0, 'wght' 400, 'GRAD' 0, 'opsz' 24" }}
      >
        headphones
      </span>
      {deafened && (
        <span
          className="absolute left-1/2 top-1/2 block w-[120%] h-[2px] -translate-x-1/2 -translate-y-1/2 rotate-[-45deg] rounded-full bg-current"
          style={{ boxShadow: '0 0 0 1px color-mix(in srgb, currentColor 20%, transparent)' }}
        />
      )}
    </span>
  );
}

const MENU_PANEL =
  'rounded-xl bg-surface-container-high border border-surface-container-highest shadow-float p-2 z-[200]';

function useAboveAnchor(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  width: number,
  align: 'left' | 'right' = 'right',
) {
  const [style, setStyle] = useState<CSSProperties>({
    position: 'fixed',
    width,
    visibility: 'hidden',
  });

  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const gap = 8;
      const left =
        align === 'right'
          ? Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8))
          : Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      setStyle({
        position: 'fixed',
        width,
        left,
        bottom: Math.max(8, window.innerHeight - r.top + gap),
        visibility: 'visible',
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, anchorRef, width, align]);

  return style;
}

function PortalMenu({
  open,
  anchorRef,
  onClose,
  width,
  align = 'right',
  children,
}: {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  width: number;
  align?: 'left' | 'right';
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const style = useAboveAnchor(open, anchorRef, width, align);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, anchorRef]);

  if (!open || !mounted) return null;
  return createPortal(
    <div ref={menuRef} style={style} className={MENU_PANEL} role="menu">
      {children}
    </div>,
    document.body,
  );
}

export function UserPanel({
  displayName,
  username,
  avatarUrl,
  status = 'ONLINE',
  customStatus = null,
  activity = null,
  activities = null,
  muted,
  deafened,
  noiseCancellation,
  noiseNote,
  voiceConnected,
  voiceChannelName,
  pushToTalkHeld = null,
  avatarDecoration = null,
  voiceServerName = null,
  voiceLatencyMs = null,
  serverLatencyMs = null,
  cameraOn = false,
  screenSharing = false,
  onToggleCamera,
  onToggleScreenShare,
  onActivitiesClick,
  onSoundboardClick,
  selfMenuActions,
  screenShareViewControl = null,
  micVolume = 1,
  outputVolume = 1,
  inputDeviceId = '',
  outputDeviceId = '',
  inputDevices = [],
  outputDevices = [],
  onProfileClick,
  onStatusChange,
  onMicClick,
  onHeadphonesClick,
  onNoiseClick,
  onSettingsClick,
  onVoiceSettingsClick,
  onMicVolumeChange,
  onOutputVolumeChange,
  onInputDeviceChange,
  onOutputDeviceChange,
  onVoiceReturnClick,
  onVoiceDisconnectClick,
  onAudioMenuOpen,
}: UserPanelProps) {
  const [noiseOpen, setNoiseOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [micMenuOpen, setMicMenuOpen] = useState(false);
  const [phonesMenuOpen, setPhonesMenuOpen] = useState(false);
  const [selfMenu, setSelfMenu] = useState<{ x: number; y: number } | null>(null);
  const [draftCustom, setDraftCustom] = useState(customStatus ?? '');
  const rootRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const micMenuRef = useRef<HTMLDivElement>(null);
  const phonesMenuRef = useRef<HTMLDivElement>(null);
  const noiseRef = useRef<HTMLDivElement>(null);
  const selfMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftCustom(customStatus ?? '');
  }, [customStatus]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const publish = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty(
        '--dracord-user-panel-h',
        `${h}px`,
      );
    };
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--dracord-user-panel-h');
    };
  }, [voiceConnected, voiceChannelName]);

  useEffect(() => {
    if (!selfMenu) return;
    const onDoc = (e: MouseEvent) => {
      if (selfMenuRef.current?.contains(e.target as Node)) return;
      setSelfMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelfMenu(null);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [selfMenu]);

  const openMicMenu = () => {
    setPhonesMenuOpen(false);
    setNoiseOpen(false);
    setStatusOpen(false);
    setMicMenuOpen((v) => {
      const next = !v;
      if (next) onAudioMenuOpen?.();
      return next;
    });
  };

  const openPhonesMenu = () => {
    setMicMenuOpen(false);
    setNoiseOpen(false);
    setStatusOpen(false);
    setPhonesMenuOpen((v) => {
      const next = !v;
      if (next) onAudioMenuOpen?.();
      return next;
    });
  };

  const statusOptions: PresenceStatus[] = ['ONLINE', 'IDLE', 'DND', 'OFFLINE'];
  const activityLine =
    activityLineTr(activity) ||
    (activities && activities.length > 0
      ? activityLineTr(activities[0])
      : null);
  const handleLine = voiceConnected
    ? activityLine
      ? null
      : 'Sesli aramada'
    : activityLine ||
      customStatus?.trim() ||
      (username ? `@${username.replace(/^@/, '')}` : presenceLabelTr(status));
  const inputLabel =
    inputDevices.find((d) => d.deviceId === inputDeviceId)?.label || 'Sistem varsayılanı';
  const outputLabel =
    outputDevices.find((d) => d.deviceId === outputDeviceId)?.label || 'Sistem varsayılanı';

  const voiceTone =
    voiceLatencyMs != null && voiceLatencyMs >= 150
      ? 'error'
      : voiceLatencyMs != null && voiceLatencyMs >= 80
        ? 'warn'
        : 'ok';

  const pingTooltip =
    voiceLatencyMs != null || serverLatencyMs != null
      ? [
          voiceLatencyMs != null ? `Ses: ${voiceLatencyMs} ms` : null,
          serverLatencyMs != null ? `Sunucu: ${serverLatencyMs} ms` : null,
        ]
          .filter(Boolean)
          .join(' · ')
      : null;

  return (
    <div
      ref={rootRef}
      className="bg-surface-container-lowest border-t border-white/[0.06] shadow-[0_-4px_16px_rgba(0,0,0,0.2)]"
    >
      {voiceConnected && voiceChannelName && (
        <div className="px-2 pt-2 space-y-1.5">
          <div
            className={cn(
              'rounded-lg border px-2.5 py-1.5 flex items-center gap-1.5',
              voiceTone === 'error'
                ? 'bg-error/15 border-error/35'
                : voiceTone === 'warn'
                  ? 'bg-dracula-orange/15 border-dracula-orange/35'
                  : 'bg-dracula-green/15 border-dracula-green/30',
            )}
          >
            <Tooltip content={pingTooltip || 'Bağlantı kalitesi'} side="top">
              <span
                className={cn(
                  'inline-flex items-center gap-0.5 shrink-0 cursor-default',
                  voiceTone === 'error'
                    ? 'text-error'
                    : voiceTone === 'warn'
                      ? 'text-dracula-orange'
                      : 'text-dracula-green',
                )}
                title={pingTooltip || undefined}
              >
                <span className="material-symbols-outlined text-[16px] leading-none">
                  {voiceTone === 'error'
                    ? 'signal_cellular_alt_1_bar'
                    : voiceTone === 'warn'
                      ? 'signal_cellular_alt_2_bar'
                      : 'signal_cellular_alt'}
                </span>
                {voiceLatencyMs != null && (
                  <span className="font-label-sm tabular-nums text-[11px] leading-none">
                    · {voiceLatencyMs} ms
                  </span>
                )}
              </span>
            </Tooltip>
            <button
              type="button"
              onClick={onVoiceReturnClick}
              className="min-w-0 flex-1 text-left"
            >
              <p
                className={cn(
                  'font-label-sm leading-tight font-semibold',
                  voiceTone === 'error'
                    ? 'text-error'
                    : voiceTone === 'warn'
                      ? 'text-dracula-orange'
                      : 'text-dracula-green',
                )}
              >
                Ses Bağlantısı Kuruldu
              </p>
              <p className="font-label-sm text-on-surface-variant truncate leading-tight text-[11px]">
                {voiceChannelName}
                {voiceServerName ? ` / ${voiceServerName}` : ''}
              </p>
              {pushToTalkHeld !== null && !muted ? (
                <p
                  className={cn(
                    'font-label-sm leading-tight text-[10px] mt-0.5',
                    pushToTalkHeld ? 'text-dracula-green' : 'text-on-surface-variant',
                  )}
                  aria-live="polite"
                >
                  {pushToTalkHeld ? '● Konuşuyorsun (bas-konuş)' : 'Bas-konuş: tuşa basılı tut'}
                </p>
              ) : null}
            </button>
            {screenShareViewControl && (
              <Tooltip
                content={
                  screenShareViewControl.paused ? 'İzlemeye devam et' : 'İzlemeyi durdur'
                }
              >
                <button
                  type="button"
                  onClick={screenShareViewControl.onToggle}
                  className={cn(
                    'h-8 w-8 rounded-md flex items-center justify-center transition-colors',
                    'bg-surface-container-highest/40 border border-outline-variant/30',
                    screenShareViewControl.paused
                      ? 'text-primary-container hover:bg-primary-container/20'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container',
                  )}
                  aria-label={
                    screenShareViewControl.paused
                      ? 'İzlemeye devam et'
                      : 'İzlemeyi durdur'
                  }
                >
                  <span className="material-symbols-outlined text-[16px] leading-none">
                    {screenShareViewControl.paused ? 'play_arrow' : 'graphic_eq'}
                  </span>
                </button>
              </Tooltip>
            )}
            <Tooltip content="Sesten ayrıl">
              <button
                type="button"
                onClick={onVoiceDisconnectClick}
                className="w-8 h-8 rounded-md flex items-center justify-center text-on-surface hover:bg-error/15 hover:text-error"
                aria-label="Sesten ayrıl"
              >
                <span className="material-symbols-outlined text-[18px] leading-none">call_end</span>
              </button>
            </Tooltip>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {(
              [
                {
                  key: 'cam',
                  label: cameraOn ? 'Kamerayı kapat' : 'Kamera',
                  icon: cameraOn ? 'videocam' : 'videocam_off',
                  onClick: onToggleCamera,
                  active: cameraOn,
                },
                {
                  key: 'share',
                  label: screenSharing ? 'Paylaşımı durdur' : 'Ekran paylaş',
                  icon: 'screen_share',
                  onClick: onToggleScreenShare,
                  active: screenSharing,
                },
                {
                  key: 'act',
                  label: 'Aktiviteler',
                  icon: 'rocket_launch',
                  onClick: onActivitiesClick,
                  active: false,
                },
                {
                  key: 'sb',
                  label: 'Ses panosu',
                  icon: 'campaign',
                  onClick: onSoundboardClick,
                  active: false,
                  disabled: !onSoundboardClick,
                },
              ] as const
            ).map((btn) => (
              <Tooltip key={btn.key} content={btn.label}>
                <button
                  type="button"
                  disabled={'disabled' in btn ? Boolean(btn.disabled) : !btn.onClick}
                  onClick={btn.onClick}
                  className={cn(
                    'h-8 rounded-md flex items-center justify-center transition-colors',
                    'bg-surface-container-high text-on-surface-variant',
                    'hover:bg-surface-container-highest hover:text-on-surface',
                    'disabled:opacity-40 disabled:pointer-events-none',
                    btn.active && 'text-primary-container bg-primary-container/15',
                  )}
                  aria-label={btn.label}
                >
                  <span className="material-symbols-outlined text-[18px] leading-none">
                    {btn.icon}
                  </span>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      )}

      <div className="p-2 flex items-center gap-1">
        <div className="relative flex-1 min-w-0" ref={statusRef}>
          <button
            type="button"
            onClick={() => {
              if (onStatusChange) {
                setMicMenuOpen(false);
                setPhonesMenuOpen(false);
                setNoiseOpen(false);
                setStatusOpen((v) => !v);
              } else onProfileClick?.();
            }}
            onContextMenu={(e) => {
              if (!selfMenuActions?.length) return;
              e.preventDefault();
              e.stopPropagation();
              const pad = 8;
              const estH = Math.min(280, 40 + selfMenuActions.length * 36);
              let x = e.clientX;
              let y = e.clientY;
              if (y + estH > window.innerHeight - pad) {
                y = Math.max(pad, e.clientY - estH);
              }
              if (x + 200 > window.innerWidth - pad) {
                x = Math.max(pad, window.innerWidth - 200 - pad);
              }
              setSelfMenu({ x, y });
            }}
            className="flex items-center gap-2.5 min-w-0 px-1.5 py-1.5 rounded-lg hover:bg-surface-container transition-colors duration-200 w-full text-left"
          >
            <Avatar displayName={displayName} imageUrl={avatarUrl} size="md" status={status} decoration={avatarDecoration} />
            <div className="flex flex-col min-w-0 leading-tight gap-0.5">
              <span className="font-label-md text-on-surface truncate font-semibold">
                {displayName}
              </span>
              {activityLine && (activity || (activities && activities.length > 0)) ? (
                <span className="flex flex-col gap-0.5 min-w-0">
                  {voiceConnected ? (
                    <span className="font-label-sm truncate text-[10px] text-dracula-green">
                      <span className="material-symbols-outlined text-[11px] align-[-2px] mr-0.5">
                        volume_up
                      </span>
                      Sesli aramada
                    </span>
                  ) : null}
                  <ActivityLine
                    activity={activity}
                    activities={activities}
                    size="sm"
                    className="font-label-sm text-[11px] text-secondary"
                    textClassName="font-label-sm text-[11px] text-secondary"
                  />
                </span>
              ) : (
                <span
                  className={cn(
                    'font-label-sm truncate text-[11px]',
                    voiceConnected ? 'text-dracula-green' : 'text-on-surface-variant',
                  )}
                >
                  {voiceConnected && (
                    <span className="material-symbols-outlined text-[12px] align-[-2px] mr-0.5">
                      volume_up
                    </span>
                  )}
                  {handleLine}
                </span>
              )}
            </div>
          </button>
          <PortalMenu
            open={!!(statusOpen && onStatusChange)}
            anchorRef={statusRef}
            onClose={() => setStatusOpen(false)}
            width={288}
            align="left"
          >
            <p className="font-label-md text-on-surface mb-space-xs px-1">Durum</p>
            <div className="space-y-0.5 mb-space-sm">
              {statusOptions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    onStatusChange?.(s, customStatus);
                    setStatusOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left font-label-sm',
                    status === s
                      ? 'bg-surface-bright text-on-surface'
                      : 'hover:bg-surface-container text-on-surface-variant',
                  )}
                >
                  <span className={cn('w-2.5 h-2.5 rounded-full', presenceDotClass(s))} />
                  {presenceLabelTr(s)}
                </button>
              ))}
            </div>
            <label className="block space-y-1 px-1">
              <span className="font-label-sm text-on-surface-variant">Özel durum</span>
              <input
                className="w-full h-9 rounded-lg bg-surface-container-lowest px-2 text-on-surface font-body-sm outline-none"
                value={draftCustom}
                maxLength={128}
                placeholder="Ne yapıyorsun?"
                onChange={(e) => setDraftCustom(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onStatusChange?.(status, draftCustom.trim() || null);
                    setStatusOpen(false);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="mt-2 w-full h-8 rounded-lg bg-primary-container text-on-primary-container font-label-sm"
              onClick={() => {
                onStatusChange?.(status, draftCustom.trim() || null);
                setStatusOpen(false);
              }}
            >
              Kaydet
            </button>
            {onProfileClick && (
              <button
                type="button"
                className="mt-1 w-full h-8 rounded-lg text-on-surface-variant font-label-sm hover:bg-surface-container"
                onClick={() => {
                  setStatusOpen(false);
                  onProfileClick();
                }}
              >
                Profili düzenle
              </button>
            )}
          </PortalMenu>
        </div>

        <div className="flex items-center gap-0.5 shrink-0 text-on-surface-variant">
          <div className="relative flex items-stretch rounded-md" ref={micMenuRef}>
            <button
              type="button"
              onClick={onMicClick}
              className={cn(
                'w-8 h-8 flex items-center justify-center rounded-l-md hover:bg-surface-container transition-colors duration-200',
                muted ? 'text-error' : 'hover:text-on-surface',
                !voiceConnected && 'opacity-50',
              )}
              aria-label={muted ? 'Mikrofonu aç' : 'Mikrofonu kapat'}
              disabled={!onMicClick}
              title={muted ? 'Mikrofon kapalı' : 'Mikrofon'}
            >
              <span className="material-symbols-outlined text-[20px] leading-none">
                {muted ? 'mic_off' : 'mic'}
              </span>
            </button>
            <button
              type="button"
              onClick={openMicMenu}
              className={cn(
                'w-4 h-8 flex items-center justify-center rounded-r-md hover:bg-surface-container transition-colors',
                muted ? 'text-error/80' : 'hover:text-on-surface',
                micMenuOpen && 'bg-surface-container text-on-surface',
              )}
              aria-label="Mikrofon ayarları"
              title="Mikrofon ayarları"
              aria-expanded={micMenuOpen}
            >
              <span className="material-symbols-outlined text-[14px] leading-none">
                {micMenuOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>
            <PortalMenu
              open={micMenuOpen}
              anchorRef={micMenuRef}
              onClose={() => setMicMenuOpen(false)}
              width={288}
            >
              <div className="px-2 py-2">
                <p className="font-label-sm text-on-surface">Giriş aygıtı</p>
                <p className="font-label-sm text-outline truncate text-[11px] mb-1">{inputLabel}</p>
                <select
                  aria-label="Giriş aygıtı"
                  value={inputDeviceId}
                  onChange={(e) => onInputDeviceChange?.(e.target.value)}
                  className="w-full h-9 rounded-lg bg-surface-container-lowest px-2 text-on-surface font-body-sm outline-none"
                >
                  <option value="">Sistem varsayılanı</option>
                  {inputDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || d.deviceId.slice(0, 12)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="px-2 py-2">
                <div className="flex items-center justify-between mb-1">
                  <p className="font-label-sm text-on-surface">Giriş sesi</p>
                  <span className="font-label-sm text-outline tabular-nums">
                    {Math.round(micVolume * 100)}%
                  </span>
                </div>
                <VolumeSlider
                  min={0}
                  max={200}
                  value={Math.round(micVolume * 100)}
                  aria-label="Giriş sesi"
                  onChange={(v) => onMicVolumeChange?.(v / 100)}
                />
              </div>
              {onNoiseClick && (
                <button
                  type="button"
                  onClick={() => onNoiseClick()}
                  className="w-full flex items-center justify-between px-2 py-2 rounded-lg hover:bg-surface-container text-left"
                >
                  <span className="font-label-sm text-on-surface">Gürültü engelleme</span>
                  <span className="font-label-sm text-outline">
                    {noiseCancellation ? 'Açık' : 'Kapalı'}
                  </span>
                </button>
              )}
              {(onVoiceSettingsClick || onSettingsClick) && (
                <>
                  <div className="h-px bg-surface-container-highest my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setMicMenuOpen(false);
                      (onVoiceSettingsClick ?? onSettingsClick)?.();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-surface-container text-left font-label-sm text-on-surface"
                  >
                    <span className="material-symbols-outlined text-[16px]">settings</span>
                    Ses ayarları
                  </button>
                </>
              )}
            </PortalMenu>
          </div>

          <div className="relative flex items-stretch rounded-md" ref={phonesMenuRef}>
            <button
              type="button"
              onClick={onHeadphonesClick}
              className={cn(
                'w-8 h-8 flex items-center justify-center rounded-l-md hover:bg-surface-container transition-colors duration-200',
                deafened ? 'text-error' : 'hover:text-on-surface',
                !voiceConnected && 'opacity-50',
              )}
              aria-label={deafened ? 'Sesi aç' : 'Kulaklığı sustur'}
              disabled={!onHeadphonesClick}
              title={deafened ? 'Sağır' : 'Kulaklık'}
            >
              <HeadphonesIcon deafened={deafened} size={20} />
            </button>
            <button
              type="button"
              onClick={openPhonesMenu}
              className={cn(
                'w-4 h-8 flex items-center justify-center rounded-r-md hover:bg-surface-container transition-colors',
                deafened ? 'text-error/80' : 'hover:text-on-surface',
                phonesMenuOpen && 'bg-surface-container text-on-surface',
              )}
              aria-label="Çıkış ayarları"
              title="Çıkış ayarları"
              aria-expanded={phonesMenuOpen}
            >
              <span className="material-symbols-outlined text-[14px] leading-none">
                {phonesMenuOpen ? 'expand_less' : 'expand_more'}
              </span>
            </button>
            <PortalMenu
              open={phonesMenuOpen}
              anchorRef={phonesMenuRef}
              onClose={() => setPhonesMenuOpen(false)}
              width={288}
            >
              <div className="px-2 py-2">
                <p className="font-label-sm text-on-surface">Çıkış aygıtı</p>
                <p className="font-label-sm text-outline truncate text-[11px] mb-1">{outputLabel}</p>
                <select
                  aria-label="Çıkış aygıtı"
                  value={outputDeviceId}
                  onChange={(e) => onOutputDeviceChange?.(e.target.value)}
                  className="w-full h-9 rounded-lg bg-surface-container-lowest px-2 text-on-surface font-body-sm outline-none"
                >
                  <option value="">Sistem varsayılanı</option>
                  {outputDevices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || d.deviceId.slice(0, 12)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="px-2 py-2">
                <div className="flex items-center justify-between mb-1">
                  <p className="font-label-sm text-on-surface">Çıkış sesi</p>
                  <span className="font-label-sm text-outline tabular-nums">
                    {Math.round(outputVolume * 100)}%
                  </span>
                </div>
                <VolumeSlider
                  min={0}
                  max={200}
                  value={Math.round(outputVolume * 100)}
                  aria-label="Çıkış sesi"
                  onChange={(v) => onOutputVolumeChange?.(v / 100)}
                />
              </div>
              {(onVoiceSettingsClick || onSettingsClick) && (
                <>
                  <div className="h-px bg-surface-container-highest my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      setPhonesMenuOpen(false);
                      (onVoiceSettingsClick ?? onSettingsClick)?.();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-2 rounded-lg hover:bg-surface-container text-left font-label-sm text-on-surface"
                  >
                    <span className="material-symbols-outlined text-[16px]">settings</span>
                    Ses ayarları
                  </button>
                </>
              )}
            </PortalMenu>
          </div>

          {voiceConnected && onNoiseClick && (
            <div className="relative" ref={noiseRef}>
              <button
                type="button"
                onClick={() => {
                  setMicMenuOpen(false);
                  setPhonesMenuOpen(false);
                  setStatusOpen(false);
                  setNoiseOpen((v) => !v);
                }}
                className={cn(
                  'w-8 h-8 flex items-center justify-center rounded-md hover:bg-surface-container transition-colors duration-200',
                  noiseCancellation ? 'text-primary-container' : 'hover:text-on-surface',
                )}
                aria-label="Gürültü engelleme"
                title="Gürültü engelleme"
              >
                <span className="material-symbols-outlined text-[18px] leading-none">
                  graphic_eq
                </span>
              </button>
              <PortalMenu
                open={noiseOpen}
                anchorRef={noiseRef}
                onClose={() => setNoiseOpen(false)}
                width={224}
              >
                <p className="font-label-md text-on-surface mb-1 px-1">Gürültü engelleme</p>
                <p className="font-label-sm text-on-surface-variant mb-space-sm px-1">
                  {noiseNote ||
                    (noiseCancellation
                      ? 'Açık — arka plan gürültüsü azaltılıyor.'
                      : 'Kapalı — DeepFilterNet ile arka plan gürültüsünü azalt.')}
                </p>
                <button
                  type="button"
                  onClick={() => onNoiseClick()}
                  className={cn(
                    'w-full h-8 rounded-lg font-label-sm transition-colors',
                    noiseCancellation
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-container-highest text-on-surface hover:bg-surface-bright',
                  )}
                >
                  {noiseCancellation ? 'Kapat' : 'Aç'}
                </button>
              </PortalMenu>
            </div>
          )}

          <button
            type="button"
            onClick={onSettingsClick}
            className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-surface-container hover:text-on-surface transition-colors duration-200"
            aria-label="Ayarlar"
            title="Kullanıcı ayarları"
          >
            <span className="material-symbols-outlined text-[20px] leading-none">settings</span>
          </button>
        </div>
      </div>
      {selfMenu &&
        selfMenuActions &&
        selfMenuActions.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={selfMenuRef}
            role="menu"
            className="fixed z-[260] min-w-[12rem] max-w-[16rem] rounded-lg bg-surface-container-high border border-surface-container-highest shadow-float py-1"
            style={{ left: selfMenu.x, top: selfMenu.y }}
          >
            {selfMenuActions.map((a) => (
              <button
                key={a.id}
                type="button"
                role="menuitem"
                className={cn(
                  'w-full px-3 py-1.5 text-left font-label-sm hover:bg-surface-container',
                  a.danger ? 'text-error' : 'text-on-surface',
                )}
                onClick={() => {
                  setSelfMenu(null);
                  a.onSelect();
                }}
              >
                {a.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

export interface ChannelSidebarProps {
  serverName: string;
  serverBannerUrl?: string | null;
  verified?: boolean;
  onServerHeaderClick?: () => void;
  categories: SidebarCategory[];
  /** Aktif metin kanalının threadleri (kanal listesinin altında) */
  threadsSection?: {
    items: SidebarThreadItem[];
  } | null;
  userPanel: UserPanelProps;
  headerExtra?: ReactNode;
  className?: string;
  /** Ses kanalı üyesine sol tık — Discord tarzı profil kartı */
  onVoiceMemberClick?: (userId: string) => void;
}

type VoiceMemberMenuState = {
  x: number;
  y: number;
  member: SidebarVoiceMember;
  actions: SidebarVoiceMemberAction[];
};

function ChannelRow({
  channel,
  onChannelReorderDrop,
  voiceMemberMenu,
  onVoiceMemberContextMenu,
  onVoiceMemberClick,
}: {
  channel: SidebarChannelItem;
  onChannelReorderDrop?: (draggedId: string, targetId: string) => void;
  voiceMemberMenu: VoiceMemberMenuState | null;
  onVoiceMemberContextMenu: (e: ReactMouseEvent, member: SidebarVoiceMember) => void;
  onVoiceMemberClick?: (userId: string) => void;
}) {
  const isText = channel.type === 'text';
  const isForum = channel.type === 'forum';
  const isGame = channel.type === 'game';
  const isWatch = channel.type === 'watch';
  const isMessageChannel = isText || isForum;
  const isVoiceLike = !isMessageChannel;
  const voiceMembers = channel.voiceMembers ?? [];
  const elapsed = useElapsedLabel(channel.viewerJoinedAt);
  const hasHoverActions = Boolean(
    channel.onOpenChat || channel.onInvite || channel.onEdit || channel.onDelete,
  );
  const [dragOver, setDragOver] = useState(false);
  const [reorderOver, setReorderOver] = useState(false);

  return (
    <div
      className={cn(
        'flex flex-col gap-0.5',
        dragOver && !isMessageChannel && 'ring-2 ring-primary-container/60 rounded-lg',
        reorderOver && 'ring-1 ring-outline rounded-lg',
      )}
      draggable={Boolean(channel.draggable && onChannelReorderDrop)}
      onDragStart={
        channel.draggable && onChannelReorderDrop
          ? (e) => {
              e.dataTransfer.setData('application/x-dracord-channel', channel.id);
              e.dataTransfer.effectAllowed = 'move';
            }
          : undefined
      }
      onDragOver={(e) => {
        const types = [...e.dataTransfer.types];
        if (
          types.includes('application/x-dracord-user') &&
          !isMessageChannel &&
          channel.onDropMember
        ) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setDragOver(true);
          return;
        }
        if (types.includes('application/x-dracord-channel') && onChannelReorderDrop) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          setReorderOver(true);
        }
      }}
      onDragLeave={() => {
        setDragOver(false);
        setReorderOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        setReorderOver(false);
        const userId = e.dataTransfer.getData('application/x-dracord-user');
        if (userId && !isMessageChannel) {
          channel.onDropMember?.(userId);
          return;
        }
        const draggedId = e.dataTransfer.getData('application/x-dracord-channel');
        if (draggedId && onChannelReorderDrop && draggedId !== channel.id) {
          onChannelReorderDrop(draggedId, channel.id);
        }
      }}
    >
      <div
        className={cn(
          'group/row relative flex items-center rounded-lg w-full transition-colors duration-200',
          channel.active
            ? 'bg-surface-container-high text-on-surface'
            : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
        )}
      >
        <button
          type="button"
          onClick={channel.onClick}
          onContextMenu={(e) => {
            if (!channel.onContextMenu && !channel.onEdit) return;
            e.preventDefault();
            (channel.onContextMenu ?? channel.onEdit)?.();
          }}
          className={cn(
            'relative flex items-center gap-space-xs px-space-sm py-space-xs rounded-lg flex-1 min-w-0 text-left',
            channel.active && 'font-semibold',
          )}
        >
          {channel.active && (
            <div className="absolute -left-space-xs top-1.5 bottom-1.5 w-1 bg-primary-container rounded-r-full" />
          )}
          {isForum ? (
            <span
              className={cn(
                'material-symbols-outlined text-[18px]',
                channel.active ? 'text-primary-container' : 'text-outline',
              )}
            >
              {channel.locked ? 'lock' : 'forum'}
            </span>
          ) : isWatch ? (
            <span
              className={cn(
                'material-symbols-outlined text-[18px]',
                channel.active ? 'text-primary-container' : 'text-outline',
              )}
            >
              {channel.locked ? 'lock' : 'live_tv'}
            </span>
          ) : isGame ? (
            <span
              className={cn(
                'material-symbols-outlined text-[18px]',
                channel.active ? 'text-primary-container' : 'text-outline',
              )}
            >
              {channel.locked ? 'lock' : 'sports_esports'}
            </span>
          ) : isText ? (
            <span
              className={cn(
                'font-headline-md text-headline-md',
                channel.active ? 'text-primary-container' : 'text-outline',
              )}
            >
              {channel.locked ? <span className="material-symbols-outlined text-[16px] align-middle">lock</span> : '#'}
            </span>
          ) : (
            <span className="material-symbols-outlined text-[18px] text-outline">
              {channel.locked ? 'lock' : 'volume_up'}
            </span>
          )}
          <span className="font-body-sm text-body-sm truncate flex-1">{channel.name}</span>
          {elapsed && (
            <span className="font-label-sm text-[11px] text-dracula-green tabular-nums font-semibold shrink-0 group-hover/row:opacity-0">
              {elapsed}
            </span>
          )}
          {channel.badgeCount != null && channel.badgeCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-tertiary text-on-tertiary font-label-sm text-label-sm leading-none font-bold">
              {channel.badgeCount}
            </span>
          )}
          {channel.unread && !channel.active && (
            <span className="w-2 h-2 rounded-full bg-primary shrink-0" aria-label="Okunmamış" />
          )}
          {isVoiceLike && voiceMembers.length > 0 && !elapsed && (
            <span className="font-label-sm text-label-sm text-primary font-bold group-hover/row:opacity-0">
              {voiceMembers.length}
            </span>
          )}
        </button>
        {hasHoverActions && (
          <div className="absolute right-1 top-1/2 -translate-y-1/2 hidden md:group-hover/row:flex items-center gap-0.5 bg-surface-container-high rounded-md px-0.5 z-[1]">
            {channel.onOpenChat && (
              <Tooltip content="Sohbeti aç">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    channel.onOpenChat?.();
                  }}
                  className="w-6 h-6 flex items-center justify-center rounded text-outline hover:text-on-surface"
                  aria-label="Sohbeti aç"
                >
                  <span className="material-symbols-outlined text-[14px]">chat_bubble</span>
                </button>
              </Tooltip>
            )}
            {channel.onInvite && (
              <Tooltip content="Sesli Sohbete Davet et">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    channel.onInvite?.();
                  }}
                  className="w-6 h-6 flex items-center justify-center rounded text-outline hover:text-on-surface"
                  aria-label="Sesli Sohbete Davet et"
                >
                  <span className="material-symbols-outlined text-[14px]">person_add</span>
                </button>
              </Tooltip>
            )}
            {channel.onEdit && (
              <Tooltip content="Kanalı düzenle">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    channel.onEdit?.();
                  }}
                  className="w-6 h-6 flex items-center justify-center rounded text-outline hover:text-on-surface"
                  aria-label="Kanalı düzenle"
                >
                  <span className="material-symbols-outlined text-[14px]">settings</span>
                </button>
              </Tooltip>
            )}
            {channel.onDelete && (
              <Tooltip content="Kanalı sil">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    channel.onDelete?.();
                  }}
                  className="w-6 h-6 flex items-center justify-center rounded text-outline hover:text-error"
                  aria-label="Kanalı sil"
                >
                  <span className="material-symbols-outlined text-[14px]">delete</span>
                </button>
              </Tooltip>
            )}
          </div>
        )}
      </div>

      {isVoiceLike && (voiceMembers.length > 0 || channel.showVoiceInvite) && (
        <div className="ml-5 flex flex-col gap-1 mt-0.5">
          {channel.voiceStatus && voiceMembers.length > 0 && (
            <p
              className="flex items-center gap-1 pl-1 font-label-sm text-[11px] text-on-surface-variant min-w-0"
              title={channel.voiceStatus}
            >
              <span className="material-symbols-outlined text-[13px] shrink-0" aria-hidden>
                notes
              </span>
              <span className="truncate">{channel.voiceStatus}</span>
            </p>
          )}
          {voiceMembers.length > 0 && (
            <ul className="flex flex-col gap-1">
              {voiceMembers.map((m) => {
                const hasMenu =
                  (m.contextActions?.length ?? 0) > 0 || Boolean(m.onParticipantVolumeChange);
                return (
                  <li
                    key={m.id}
                    role={onVoiceMemberClick ? 'button' : undefined}
                    tabIndex={onVoiceMemberClick ? 0 : undefined}
                    draggable={Boolean(m.draggable)}
                    onDragStart={
                      m.draggable
                        ? (e) => {
                            e.dataTransfer.setData('application/x-dracord-user', m.id);
                            e.dataTransfer.effectAllowed = 'move';
                          }
                        : undefined
                    }
                    onClick={
                      onVoiceMemberClick
                        ? (e) => {
                            e.stopPropagation();
                            onVoiceMemberClick(m.id);
                          }
                        : undefined
                    }
                    onKeyDown={
                      onVoiceMemberClick
                        ? (e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onVoiceMemberClick(m.id);
                            }
                          }
                        : undefined
                    }
                    onContextMenu={hasMenu ? (e) => onVoiceMemberContextMenu(e, m) : undefined}
                    className={cn(
                      'flex items-center gap-space-sm px-space-sm py-1 rounded-md text-on-surface-variant',
                      m.speaking && 'bg-primary-container/10',
                      onVoiceMemberClick &&
                        'cursor-pointer hover:bg-surface-container hover:text-on-surface',
                      m.draggable && 'cursor-grab active:cursor-grabbing',
                      voiceMemberMenu?.member.id === m.id && 'bg-surface-container',
                    )}
                  >
                    <div
                      className={cn(
                        'rounded-full shrink-0',
                        m.speaking &&
                          'ring-2 ring-primary-container ring-offset-1 ring-offset-surface-container-low',
                      )}
                    >
                      <Avatar
                        displayName={m.displayName}
                        imageUrl={m.avatarUrl}
                        size="md"
                        statusRing={false}
                      />
                    </div>
                    <div className="min-w-0 flex-1 flex flex-col leading-tight gap-0.5">
                      <span
                        className={cn(
                          'font-body-sm text-body-sm truncate',
                          m.speaking && 'text-primary-container font-semibold',
                        )}
                      >
                        {m.displayName}
                      </span>
                      {activityLineTr(m.activity) ||
                      (m.activities && m.activities.length > 0) ? (
                        <ActivityLine
                          activity={m.activity}
                          activities={m.activities}
                          size="sm"
                          className="font-label-sm text-[10px] text-secondary"
                          textClassName="font-label-sm text-[10px] text-secondary"
                        />
                      ) : null}
                    </div>
                    {m.isBot && (
                      <span className="shrink-0 px-1 py-px rounded text-[8px] font-bold uppercase tracking-wide bg-primary-container text-on-primary-container leading-none">
                        BOT
                      </span>
                    )}
                    {m.muted && (
                      <span className="material-symbols-outlined text-[16px] text-error">
                        mic_off
                      </span>
                    )}
                    {m.deafened && (
                      <span className="relative inline-flex w-[16px] h-[16px] text-error" aria-hidden>
                        <span
                          className="material-symbols-outlined leading-none"
                          style={{ fontSize: 16 }}
                        >
                          headphones
                        </span>
                        <span className="absolute left-1/2 top-1/2 block w-[18px] h-[1.5px] -translate-x-1/2 -translate-y-1/2 rotate-[-45deg] rounded-full bg-current" />
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {channel.showVoiceInvite && channel.onInvite && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                channel.onInvite?.();
              }}
              className="flex items-center gap-2 mx-1 mt-0.5 px-2.5 py-1.5 rounded-md bg-surface-container-high hover:bg-surface-bright text-on-surface font-label-sm transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]">person_add</span>
              Sesli Sohbete Davet et
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function ChannelSidebar({
  serverName,
  serverBannerUrl,
  verified,
  onServerHeaderClick,
  categories,
  threadsSection = null,
  userPanel,
  headerExtra,
  className,
  onVoiceMemberClick,
}: ChannelSidebarProps) {
  const [voiceMemberMenu, setVoiceMemberMenu] = useState<VoiceMemberMenuState | null>(null);
  const voiceMenuRef = useRef<HTMLDivElement | null>(null);
  const voiceMenuId = useId();

  useEffect(() => {
    if (!voiceMemberMenu) return;
    let removeClose: (() => void) | undefined;
    const timer = window.setTimeout(() => {
      const onPointerDown = (e: PointerEvent) => {
        const node = voiceMenuRef.current;
        if (node && e.target instanceof Node && node.contains(e.target)) return;
        setVoiceMemberMenu(null);
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setVoiceMemberMenu(null);
      };
      document.addEventListener('pointerdown', onPointerDown, true);
      document.addEventListener('keydown', onKey);
      removeClose = () => {
        document.removeEventListener('pointerdown', onPointerDown, true);
        document.removeEventListener('keydown', onKey);
      };
    }, 0);
    return () => {
      window.clearTimeout(timer);
      removeClose?.();
    };
  }, [voiceMemberMenu]);

  useEffect(() => {
    if (!voiceMemberMenu || !voiceMenuRef.current) return;
    const el = voiceMenuRef.current;
    const pad = 8;
    const originX = voiceMemberMenu.x;
    const originY = voiceMemberMenu.y;
    const place = () => {
      const rect = el.getBoundingClientRect();
      let x = originX;
      let y = originY;
      if (x + rect.width > window.innerWidth - pad) {
        x = Math.max(pad, window.innerWidth - rect.width - pad);
      }
      // Alta sığmazsa imlecin üstüne aç (UserPanel’in altına gömülmesin)
      if (y + rect.height > window.innerHeight - pad) {
        y = Math.max(pad, originY - rect.height);
      }
      if (y < pad) y = pad;
      if (x !== voiceMemberMenu.x || y !== voiceMemberMenu.y) {
        setVoiceMemberMenu((prev) => (prev ? { ...prev, x, y } : prev));
      }
    };
    place();
    const raf = requestAnimationFrame(place);
    return () => cancelAnimationFrame(raf);
  }, [voiceMemberMenu]);

  const openVoiceMemberMenu = (e: ReactMouseEvent, member: SidebarVoiceMember) => {
    const actions = member.contextActions ?? [];
    const hasVolume = Boolean(member.onParticipantVolumeChange);
    if (actions.length === 0 && !hasVolume) return;
    e.preventDefault();
    e.stopPropagation();
    const pad = 8;
    const estH = (hasVolume ? 72 : 36) + Math.max(1, actions.length) * 36;
    let x = e.clientX;
    let y = e.clientY;
    if (y + estH > window.innerHeight - pad) {
      y = Math.max(pad, e.clientY - estH);
    }
    if (x + 220 > window.innerWidth - pad) {
      x = Math.max(pad, window.innerWidth - 220 - pad);
    }
    setVoiceMemberMenu({
      x,
      y,
      member,
      actions,
    });
  };

  return (
    <aside
      data-tour="channels"
      className={cn(
        'w-72 bg-surface-container-low flex flex-col justify-between shadow-bar shrink-0 min-h-0 overflow-visible',
        className,
      )}
    >
      <div className="flex flex-col flex-1 min-h-0 min-w-0">
        <button
          type="button"
          onClick={onServerHeaderClick}
          className={cn(
            'relative h-12 px-space-md flex items-center justify-between shadow-bar shrink-0 overflow-hidden transition-colors duration-200',
            serverBannerUrl
              ? 'hover:brightness-110'
              : 'bg-surface-container-low hover:bg-surface-container',
          )}
        >
          {serverBannerUrl && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={serverBannerUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/45 to-black/70" />
            </>
          )}
          <div className="relative z-[1] flex items-center gap-space-xs min-w-0">
            <span
              className={cn(
                'font-headline-md text-headline-md truncate',
                serverBannerUrl ? 'text-white drop-shadow' : 'text-on-surface',
              )}
            >
              {serverName}
            </span>
            {verified && (
              <span
                className="material-symbols-outlined text-[16px] text-primary"
                style={{ fontVariationSettings: "'FILL' 1" }}
                title="Doğrulanmış"
              >
                verified
              </span>
            )}
          </div>
          <span
            className={cn(
              'material-symbols-outlined text-[20px] relative z-[1]',
              serverBannerUrl ? 'text-white/90' : 'text-on-surface-variant',
            )}
          >
            expand_more
          </span>
        </button>
        {headerExtra}
        <div className="flex-1 overflow-y-auto px-space-sm py-space-md space-y-space-md">
          {categories.map((category) => (
            <div key={category.id}>
              <div className="px-space-sm mb-space-xs flex items-center justify-between text-on-surface-variant hover:text-on-surface group">
                <button
                  type="button"
                  onClick={category.onToggle}
                  className="flex items-center gap-space-xs flex-1 text-left min-w-0"
                >
                  <span
                    className={cn(
                      'material-symbols-outlined text-[12px] transition-transform duration-200 group-hover:text-primary-container',
                      category.collapsed && '-rotate-90',
                    )}
                  >
                    expand_more
                  </span>
                  <span className="font-label-sm text-label-sm uppercase tracking-wider font-bold truncate">
                    {category.label}
                  </span>
                </button>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                  {category.onEditCategory && (
                    <button
                      type="button"
                      onClick={category.onEditCategory}
                      className="material-symbols-outlined text-[14px] cursor-pointer hover:text-primary-container transition-colors duration-200 p-0.5"
                      aria-label="Kategoriyi düzenle"
                    >
                      edit
                    </button>
                  )}
                  {category.onDeleteCategory && (
                    <button
                      type="button"
                      onClick={category.onDeleteCategory}
                      className="material-symbols-outlined text-[14px] cursor-pointer hover:text-error transition-colors duration-200 p-0.5"
                      aria-label="Kategoriyi sil"
                    >
                      delete
                    </button>
                  )}
                  {category.onAddChannel && (
                    <button
                      type="button"
                      onClick={category.onAddChannel}
                      className="material-symbols-outlined text-[14px] cursor-pointer hover:text-primary-container transition-colors duration-200 p-0.5"
                      aria-label="Kanal ekle"
                    >
                      add
                    </button>
                  )}
                </div>
              </div>
              {!category.collapsed && (
                <div className="flex flex-col gap-space-xs">
                  {category.channels.map((ch) => (
                    <ChannelRow
                      key={ch.id}
                      channel={ch}
                      voiceMemberMenu={voiceMemberMenu}
                      onVoiceMemberContextMenu={openVoiceMemberMenu}
                      onVoiceMemberClick={onVoiceMemberClick}
                      onChannelReorderDrop={
                        category.onReorderChannels
                          ? (draggedId, targetId) => {
                              const ids = category.channels.map((c) => c.id);
                              const from = ids.indexOf(draggedId);
                              const to = ids.indexOf(targetId);
                              if (from < 0 || to < 0 || from === to) return;
                              const next = [...ids];
                              next.splice(from, 1);
                              next.splice(to, 0, draggedId);
                              category.onReorderChannels?.(next);
                            }
                          : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        {threadsSection && threadsSection.items.length > 0 && (
          <div className="mt-space-md px-space-sm pb-space-sm">
            <p className="px-space-sm mb-1 font-label-sm text-outline uppercase tracking-wide">
              Threads
            </p>
            <ul className="flex flex-col gap-0.5">
              {threadsSection.items.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={t.onClick}
                    className={cn(
                      'w-full flex items-center gap-2 px-space-sm py-1.5 rounded-lg text-left transition-colors',
                      t.active
                        ? 'bg-surface-container-high text-on-surface'
                        : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
                    )}
                  >
                    <span className="material-symbols-outlined text-[16px] shrink-0 text-outline">
                      forum
                    </span>
                    <span className="font-body-sm truncate flex-1">{t.label}</span>
                    {(t.replyCount ?? 0) > 0 && (
                      <span className="font-label-sm text-outline tabular-nums shrink-0">
                        {t.replyCount}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {/* Discord gibi: panel sunucu çubuğunun altına taşar (72px) */}
      <div className="relative z-30 shrink-0 md:-ml-[72px] md:w-[calc(100%+72px)]">
        <UserPanel {...userPanel} />
      </div>

      {voiceMemberMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={voiceMenuId}
            ref={voiceMenuRef}
            role="menu"
            className="fixed z-[260] min-w-[12rem] max-w-[16rem] rounded-lg bg-surface-container-high border border-surface-container-highest shadow-float py-1"
            style={{ left: voiceMemberMenu.x, top: voiceMemberMenu.y }}
          >
            <p className="px-3 py-1.5 font-label-sm text-outline truncate border-b border-surface-container-highest mb-0.5">
              {voiceMemberMenu.member.displayName}
            </p>
            {voiceMemberMenu.member.onParticipantVolumeChange && (
              <div
                className="px-3 py-2 border-b border-surface-container-highest mb-0.5"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-label-sm text-on-surface-variant">Ses</span>
                  <span className="font-label-sm text-outline tabular-nums">
                    {voiceMemberMenu.member.participantVolume ?? 100}
                  </span>
                </div>
                <VolumeSlider
                  min={0}
                  max={200}
                  value={voiceMemberMenu.member.participantVolume ?? 100}
                  aria-label={`${voiceMemberMenu.member.displayName} ses`}
                  onChange={(v) => {
                    voiceMemberMenu.member.onParticipantVolumeChange?.(v);
                    setVoiceMemberMenu((prev) =>
                      prev ? { ...prev, member: { ...prev.member, participantVolume: v } } : prev,
                    );
                  }}
                />
              </div>
            )}
            {voiceMemberMenu.actions.map((action) => (
              <button
                key={action.id}
                type="button"
                role="menuitem"
                className={cn(
                  'w-full text-left px-3 py-2 font-body-sm hover:bg-surface-bright transition-colors',
                  action.danger ? 'text-error' : 'text-on-surface',
                )}
                onPointerDown={(e) => {
                  // document capture pointerdown menüyü kapatmadan önce aksiyonu çalıştır
                  e.preventDefault();
                  e.stopPropagation();
                  setVoiceMemberMenu(null);
                  action.onSelect();
                }}
              >
                {action.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </aside>
  );
}
