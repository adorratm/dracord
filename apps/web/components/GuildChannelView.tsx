'use client';

import type {
  CategoryDto,
  ChannelSummary,
  PublicUser,
  VoiceMemberSummary,
  VoiceStatePayload,
  VoiceSyncPayload,
} from '@dracord/types';
import { DRACORD_BOT_USER_ID } from '@dracord/types';
import { SocketEvents, needsChannelPassword } from '@dracord/sdk';
import {
  Avatar,
  ChannelSidebar,
  ChatInput,
  ChatSkeleton,
  ConfirmDialog,
  GuildNavSkeleton,
  MemberList,
  MessageList,
  Modal,
  SearchableSelect,
  UserProfileCard,
  VoiceStage,
  VolumeSlider,
  cn,
  useVoiceChannelStatuses,
  useScheduledMessages,
  voiceStatusErrorMessage,
  LevelsPanel,
  TournamentsPanel,
  LfgBoard,
  GuildQuickActions,
  HeaderOverflowMenu,
  Whiteboard,
  KanbanBoard,
  FocusTimer,
  SpatialRoom,
  MahalleButton,
  useSpatialVoice,
  TicketsPanel,
  SubscriptionsPanel,
  GiveawaysPanel,
  ChallengesPanel,
  SoundboardButton,
  useSoundboard,
  CatchupButton,
  GameFrame,
  GamesLauncherButton,
  useGameSessions,
  useScreenAnnotations,
  useVoiceCaptions,
  CaptionsButton,
  presenceLabelTr,
  type MemberListGroup,
  type MemberListAction,
} from '@dracord/ui';
import type { GameAppDto, GameChannelKind, RoleDto } from '@dracord/types';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ActivitiesPicker } from '@/components/ActivitiesPicker';
import { AppShell, rememberChannel } from '@/components/AppShell';
import { useAuth } from '@/components/AuthProvider';
import { DracoEmpty } from '@/components/Draco';
import { openMessageSearch } from '@/components/GlobalSearch';
import { MobileDrawer } from '@/components/MobileDrawer';
import { VoiceSideChat } from '@/components/VoiceSideChat';
import {
  filterMessageContent,
  isSuspiciousUrl,
} from '@/lib/content-filter';
import {
  extractForumTags,
  sortForumMessages,
  type ForumSort,
} from '@/lib/forum';
import { useChatChannel } from '@/hooks/useChatChannel';
import { invalidateGuildNavCache, useGuildNav } from '@/hooks/useGuildNav';
import { useVoiceSession } from '@/components/VoiceSessionProvider';
import { useUserPreferences } from '@/lib/user-preferences';
import {
  SCREEN_SHARE_VIEW_QUALITY_PRESETS,
  SCREEN_SHARE_VIEW_QUALITY_SPECS,
  type ScreenShareViewQualityId,
} from '@/lib/voice-settings';
import { MusicPlayerBar } from '@/components/MusicPlayerBar';
import { PinnedMessageBar } from '@/components/PinnedMessageBar';
import dynamic from 'next/dynamic';
import { GuildEventsModal } from '@/components/GuildEventsModal';
import { useImageModeration } from '@/lib/use-image-moderation';
import { ChannelPasswordForm, PlatformAdminDialog, type PlatformAdminAction, AnnouncementFollowButton, ChannelExtrasSettings, MediaGalleryModal, GuildOnboardingModal, buildSidebarCategories, useFriendIds, useGuildRolesVersion, useRemoteControl, type RcRoomLike } from '@dracord/ui';

// Oyun/etkinlik görünümü (three.js vb.) ayrı parçada — kanal sayfası daha hızlı açılır
const ActivityChannelView = dynamic(
  () => import('@/components/activities/ActivityChannelView').then((m) => m.ActivityChannelView),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-1 items-center justify-center text-on-surface-variant" role="status">
        <span className="material-symbols-outlined animate-spin text-[28px]">progress_activity</span>
      </div>
    ),
  },
);

interface GuildChannelViewProps {
  guildId: string;
  channelId: string;
  aroundMessageId?: string | null;
  /** Arama / deep-link ile thread aç */
  openThreadId?: string | null;
}

type ConfirmState =
  | { kind: 'channel'; channel: ChannelSummary }
  | { kind: 'category'; category: CategoryDto }
  | { kind: 'guild' }
  | null;

export function GuildChannelView({
  guildId,
  channelId,
  aroundMessageId,
  openThreadId,
}: GuildChannelViewProps) {
  const router = useRouter();
  const { user, client, setUser } = useAuth();
  const {
    guilds,
    guild,
    channels,
    categories: guildCategories,
    loading,
    error: navError,
    reload,
    patchGuild,
    patchChannelUnread,
  } = useGuildNav(guildId);
  const channel = channels.find((c) => c.id === channelId);
  const isVoiceView = channel?.type === 'VOICE';
  const isForumView = channel?.type === 'FORUM';
  /** Şifre girilmeden içerik istenmez; yerine şifre ekranı gösterilir */
  const channelLockedForMe = needsChannelPassword(channel);
  const isActivityView =
    channel?.type === 'GAME' || channel?.type === 'WATCH_PARTY';
  const [forumSort, setForumSort] = useState<ForumSort>('newest');
  const [forumTag, setForumTag] = useState<string | null>(null);
  const channelPending = !channel && loading;
  const channelMissing = !channel && !loading && channels.length > 0;
  const channelsEmpty = !channel && !loading && channels.length === 0;

  const {
    messages,
    loading: chatLoading,
    loadingOlder,
    hasMore,
    pendingNewCount,
    setAtLiveEdge,
    loadOlder,
    jumpToPresent,
    sendMessage,
    sendWithAttachments,
    sendMedia,
    sendPoll,
    editMessage,
    deleteMessage,
    reactToMessage,
    votePoll,
    hideMessage,
    unhideMessage,
    pinMessage,
    bookmarkMessage,
    error: chatError,
    typingUsers,
    notifyTyping,
  } = useChatChannel(
    isVoiceView || isActivityView || channelLockedForMe ? undefined : channelId,
    aroundMessageId,
  );
  const voice = useVoiceSession();
  const remote = useRemoteControl({
    client,
    userId: user?.id,
    guildId: voice.voiceGuildId,
    channelId: voice.voiceChannelId,
    sharerId: voice.activeScreenShare?.isLocal
      ? user?.id
      : voice.activeScreenShare?.identity ?? null,
    localSharing: Boolean(voice.screenSharing),
    room: voice.room as unknown as RcRoomLike | null,
  });

  // Uzak kontrol: kontrol edende en yüksek yayın katmanı, paylaşanda metin netliği
  const rcControlling = Boolean(
    remote.remoteControl?.isController && remote.remoteControl.status === 'active',
  );
  const rcControlled = Boolean(
    remote.remoteControl?.isSharer &&
      remote.remoteControl.status === 'active' &&
      voice.screenSharing,
  );
  const { setRemoteControlQualityBoost, setRemoteControlSharerDetail } = voice;
  useEffect(() => {
    setRemoteControlQualityBoost(rcControlling);
    return () => setRemoteControlQualityBoost(false);
  }, [rcControlling, setRemoteControlQualityBoost]);
  useEffect(() => {
    setRemoteControlSharerDetail(rcControlled);
    return () => setRemoteControlSharerDetail(false);
  }, [rcControlled, setRemoteControlSharerDetail]);
  const { voiceStatuses, setVoiceStatus } = useVoiceChannelStatuses(client, guildId);
  const scheduler = useScheduledMessages(client, isVoiceView || isActivityView || channelLockedForMe ? null : channelId);
  const annotSharer = voice.activeScreenShare
    ? voice.activeScreenShare.isLocal
      ? user?.id ?? null
      : voice.activeScreenShare.identity
    : null;
  const captions = useVoiceCaptions(
    client,
    voice.voiceGuildId && voice.voiceChannelId ? { guildId: voice.voiceGuildId, channelId: voice.voiceChannelId } : null,
    user ? { id: user.id, name: user.displayName || user.username } : null,
    { muted: voice.muted || voice.deafened },
  );
  const spatial = useSpatialVoice(
    client,
    voice.voiceGuildId && voice.voiceChannelId ? { guildId: voice.voiceGuildId, channelId: voice.voiceChannelId } : null,
    user?.id,
    voice.participants.map((p) => p.id),
  );
  const [mahalleOpen, setMahalleOpen] = useState(false);
  const annotations = useScreenAnnotations(
    client,
    voice.voiceGuildId && voice.voiceChannelId && annotSharer
      ? { guildId: voice.voiceGuildId, channelId: voice.voiceChannelId, sharerId: annotSharer }
      : null,
    user?.id,
  );
  const games = useGameSessions(
    client,
    voice.voiceGuildId === guildId ? guildId : null,
    voice.voiceGuildId === guildId ? voice.voiceChannelId : null,
  );
  const soundboard = useSoundboard(
    client,
    guildId,
    voice.voiceGuildId === guildId ? voice.voiceChannelId : null,
    { deafened: voice.deafened, outputVolume: voice.audioSettings.outputVolume },
  );
  const { prefs } = useUserPreferences();
  const imageModeration = useImageModeration();
  const guildSkin = prefs.appearance.guildSkins?.[guildId];
  const lastSpokeAtRef = useRef(Date.now());
  const afkMovingRef = useRef(false);
  const afkVoiceChannelTrackedRef = useRef<string | null>(null);
  const selfSpeakingRef = useRef(false);

  const voiceChannel = channels.find((c) => c.id === voice.voiceChannelId);
  const inVoiceInThisGuild =
    Boolean(voice.voiceChannelId) && voice.voiceGuildId === guildId;
  const inVoice = inVoiceInThisGuild;
  const voiceInActivityChannel =
    voiceChannel?.type === 'GAME' || voiceChannel?.type === 'WATCH_PARTY';

  // Oyun / watch party sesinde ekran paylaşımı kapalı
  useEffect(() => {
    if (voiceInActivityChannel && voice.screenSharing) {
      void voice.toggleScreenShare();
    }
  }, [voiceInActivityChannel, voice.screenSharing, voice.toggleScreenShare]);
  const showingVoiceStage =
    isVoiceView && inVoiceInThisGuild && voice.voiceChannelId === channelId;
  const isConnecting =
    isVoiceView &&
    inVoiceInThisGuild &&
    voice.voiceChannelId === channelId &&
    !voice.connected &&
    !voice.error;

  const [participantsOpen, setParticipantsOpen] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [voiceChatChannelId, setVoiceChatChannelId] = useState<string | null>(null);
  const [voiceChatWidth, setVoiceChatWidth] = useState(340);
  const [voicePartsWidth, setVoicePartsWidth] = useState(288);
  const [voiceMembersByChannel, setVoiceMembersByChannel] = useState<
    Record<string, VoiceMemberSummary[]>
  >({});
  const [voiceRosterReady, setVoiceRosterReady] = useState(false);
  const [channelModal, setChannelModal] = useState<{
    mode: 'create' | 'edit';
    categoryId: string | null;
    channel?: ChannelSummary;
  } | null>(null);
  const [categoryModal, setCategoryModal] = useState<{
    mode: 'create' | 'edit';
    category?: CategoryDto;
  } | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const [channelName, setChannelName] = useState('');
  const [channelType, setChannelType] = useState<
    'TEXT' | 'VOICE' | 'FORUM' | 'GAME' | 'WATCH_PARTY'
  >('TEXT');
  const [gameKind, setGameKind] = useState<GameChannelKind>('billiards');
  /** gameKind 'app': developer-portal game shown in the channel */
  const [gameAppId, setGameAppId] = useState<string | null>(null);
  const [gameCatalog, setGameCatalog] = useState<Array<GameAppDto & { testMode: boolean }> | null>(null);
  const [serverMenuOpen, setServerMenuOpen] = useState(false);
  const [activitiesPickerOpen, setActivitiesPickerOpen] = useState(false);
  const [serverSettingsOpen, setServerSettingsOpen] = useState(false);
  const [serverNameDraft, setServerNameDraft] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [canManageChannels, setCanManageChannels] = useState(false);
  const [canManageMessages, setCanManageMessages] = useState(false);
  const [canManageGuild, setCanManageGuild] = useState(false);
  const [canManageRoles, setCanManageRoles] = useState(false);
  const [canMoveMembers, setCanMoveMembers] = useState(false);
  const [canKickMembers, setCanKickMembers] = useState(false);
  const [canBanMembers, setCanBanMembers] = useState(false);
  const [canModerateMembers, setCanModerateMembers] = useState(false);
  const [moveTargetUser, setMoveTargetUser] = useState<{
    id: string;
    displayName: string;
  } | null>(null);
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(`dracord.collapsedCats.${guildId}`);
      if (!raw) return new Set();
      return new Set(JSON.parse(raw) as string[]);
    } catch {
      return new Set();
    }
  });
  const [deleteMessageTarget, setDeleteMessageTarget] = useState<{
    id: string;
    preview: string;
  } | null>(null);
  const [editMessageTarget, setEditMessageTarget] = useState<{
    id: string;
    content: string;
  } | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState('Evet\nHayır');
  const [msgBusy, setMsgBusy] = useState(false);
  const [replyTo, setReplyTo] = useState<{
    id: string;
    authorName: string;
    contentPreview: string;
  } | null>(null);
  const [headingOpen, setHeadingOpen] = useState(false);
  const [headingText, setHeadingText] = useState('');
  const [forwardTarget, setForwardTarget] = useState<{
    id: string;
    contentPreview: string;
  } | null>(null);
  const [forwardChannelId, setForwardChannelId] = useState('');
  const [forwardNote, setForwardNote] = useState('');
  const [pinsOpen, setPinsOpen] = useState(false);
  const [threadRoot, setThreadRoot] = useState<import('@dracord/types').MessageDto | null>(
    null,
  );
  const [threadMessages, setThreadMessages] = useState<
    import('@dracord/types').MessageDto[]
  >([]);
  const [threadBusy, setThreadBusy] = useState(false);
  const [botSlashCommands, setBotSlashCommands] = useState<
    Array<{ name: string; aliases?: string[]; description: string; usage: string }>
  >([]);
  const [pins, setPins] = useState<
    Array<{ id: string; content: string; authorName: string }>
  >([]);
  const [latestPin, setLatestPin] = useState<import('@dracord/types').MessageDto | null>(
    null,
  );
  const [pinCount, setPinCount] = useState(0);
  const [threadsPreviewOpen, setThreadsPreviewOpen] = useState(false);
  const [threadsPreview, setThreadsPreview] = useState<
    import('@dracord/types').MessageDto[]
  >([]);
  const [threadsPreviewBusy, setThreadsPreviewBusy] = useState(false);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [voiceInviteChannel, setVoiceInviteChannel] = useState<ChannelSummary | null>(null);
  const [voiceInviteFriends, setVoiceInviteFriends] = useState<PublicUser[]>([]);
  const [voiceInviteBusyId, setVoiceInviteBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [busy, setBusy] = useState(false);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [eventsOpen, setEventsOpen] = useState(false);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [tournamentsOpen, setTournamentsOpen] = useState(false);
  const [lfgOpen, setLfgOpen] = useState(false);
  const [giveawaysOpen, setGiveawaysOpen] = useState(false);
  const [ticketsOpen, setTicketsOpen] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [kanbanOpen, setKanbanOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [tournamentFocus, setTournamentFocus] = useState<string | null>(null);
  // Bildirim bağlantısı: ?tournament=<id>
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const id = new URLSearchParams(window.location.search).get('tournament');
    if (id) {
      setTournamentFocus(id);
      setTournamentsOpen(true);
    }
  }, [guildId]);
  /** "Ne kaçırdım?" çapası: kanal açıldığı andaki okuma durumu (okundu işaretinden önce) */
  const catchupAnchor = useRef<{ channelId?: string; after: string | null; unread: number; at?: string }>({
    after: null,
    unread: 0,
  });
  const [membersOpen, setMembersOpen] = useState(false);
  const [guildMembers, setGuildMembers] = useState<PublicUser[]>([]);
  const [guildRoles, setGuildRoles] = useState<RoleDto[]>([]);
  const [profileUser, setProfileUser] = useState<PublicUser | null>(null);
  const [guildGone, setGuildGone] = useState<string | null>(null);
  const [adminAction, setAdminAction] = useState<PlatformAdminAction | null>(null);
  const [voicePasswordPrompt, setVoicePasswordPrompt] = useState<{
    channel: ChannelSummary;
  } | null>(null);
  const [channelLocked, setChannelLocked] = useState(false);
  const [channelPasswordDraft, setChannelPasswordDraft] = useState('');
  const [channelDeniedIds, setChannelDeniedIds] = useState<string[]>([]);
  const [channelOverwrites, setChannelOverwrites] = useState<
    Array<{ id: string; type: 'role' | 'member'; allow: string[]; deny: string[] }>
  >([]);
  const [showOverwriteEditor, setShowOverwriteEditor] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  /** ses kanalına çağrı gönderildi bilgisi */
  const [moveNotice, setMoveNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!moveNotice) return;
    const t = setTimeout(() => setMoveNotice(null), 4000);
    return () => clearTimeout(t);
  }, [moveNotice]);

  const mentionNames = useMemo(() => {
    if (!user) return [] as string[];
    const names = [user.username, user.displayName].filter(Boolean);
    return [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  }, [user]);

  const channelNames = useMemo(
    () =>
      channels
        .filter((c) => c.type === 'TEXT' || c.type === 'FORUM')
        .map((c) => c.name),
    [channels],
  );

  const mentionUsers = useMemo(
    () =>
      guildMembers.map((m) => ({
        id: m.id,
        username: m.username,
        displayName: m.displayName,
        avatarUrl: m.avatarUrl,
      })),
    [guildMembers],
  );

  const mentionChannels = useMemo(
    () =>
      channels
        .filter((c) => c.type === 'TEXT' || c.type === 'VOICE')
        .map((c) => ({ id: c.id, name: c.name, type: c.type })),
    [channels],
  );

  useEffect(() => {
    setChannelsOpen(false);
    setMembersOpen(false);
  }, [guildId, channelId]);

  const rolesVersion = useGuildRolesVersion(client, guildId, user?.id);

  useEffect(() => {
    if (!guildId || !user) return;
    void client
      .getGuildMembers(guildId)
      .then((members) => {
        setGuildMembers(
          members.map((m) => {
            if (m.id !== user.id) return m;
            // Sayfa geçişinde API hâlâ OFFLINE dönebilir; oturum açıkken kendini çevrimdışı gösterme
            const live =
              user.status === 'IDLE' || user.status === 'DND' || user.status === 'ONLINE'
                ? user.status
                : 'ONLINE';
            return {
              ...m,
              status: live,
              customStatus: user.customStatus ?? m.customStatus,
            };
          }),
        );
      })
      .catch(() => setGuildMembers([]));
    void client
      .listGuildRoles(guildId)
      .then(setGuildRoles)
      .catch(() => setGuildRoles([]));
  }, [client, guildId, user, rolesVersion]);

  // Canlı presence: sayfa geçişlerinde stale OFFLINE kalmasın
  useEffect(() => {
    if (!user) return;
    const sock = client.connectSocket();
    const onPresence = (payload: {
      userId: string;
      status: PublicUser['status'];
      customStatus?: string | null;
      activity?: PublicUser['activity'];
      activities?: PublicUser['activities'];
    }) => {
      // Kendi oturumun bağlıyken gelen OFFLINE (reconnect grace) yok say
      if (
        payload.userId === user.id &&
        payload.status === 'OFFLINE' &&
        client.socket?.connected
      ) {
        return;
      }
      // Seste görünen biri OFFLINE gelirse çevrimiçi tut
      const inVoiceNow = voice.participants.some((p) => p.id === payload.userId);
      const nextStatus =
        inVoiceNow && payload.status === 'OFFLINE' ? ('ONLINE' as const) : payload.status;

      setGuildMembers((prev) =>
        prev.map((m) =>
          m.id === payload.userId
            ? {
                ...m,
                status: nextStatus,
                customStatus:
                  payload.customStatus !== undefined ? payload.customStatus : m.customStatus,
                activity:
                  payload.activity !== undefined ? payload.activity : m.activity,
                activities:
                  payload.activities !== undefined ? payload.activities : m.activities,
              }
            : m,
        ),
      );
      setProfileUser((cur) =>
        cur && cur.id === payload.userId
          ? {
              ...cur,
              status: nextStatus,
              customStatus:
                payload.customStatus !== undefined ? payload.customStatus : cur.customStatus,
              activity: payload.activity !== undefined ? payload.activity : cur.activity,
              activities:
                payload.activities !== undefined ? payload.activities : cur.activities,
            }
          : cur,
      );
    };
    const onUserUpdate = (payload: {
      userId: string;
      displayName?: string;
      username?: string;
      avatarUrl?: string | null;
      bannerUrl?: string | null;
      bannerColor?: string | null;
      accentColor?: string | null;
      bio?: string | null;
      avatarDecoration?: PublicUser['avatarDecoration'];
      profileEffect?: PublicUser['profileEffect'];
    }) => {
      setGuildMembers((prev) =>
        prev.map((m) =>
          m.id === payload.userId
            ? {
                ...m,
                displayName: payload.displayName ?? m.displayName,
                username: payload.username ?? m.username,
                avatarUrl:
                  payload.avatarUrl !== undefined ? payload.avatarUrl : m.avatarUrl,
                bannerUrl:
                  payload.bannerUrl !== undefined ? payload.bannerUrl : m.bannerUrl,
                bannerColor:
                  payload.bannerColor !== undefined ? payload.bannerColor : m.bannerColor,
                bio: payload.bio !== undefined ? payload.bio : m.bio,
                avatarDecoration: payload.avatarDecoration !== undefined ? payload.avatarDecoration : m.avatarDecoration,
                profileEffect: payload.profileEffect !== undefined ? payload.profileEffect : m.profileEffect,
              }
            : m,
        ),
      );
      setProfileUser((cur) =>
        cur && cur.id === payload.userId
          ? {
              ...cur,
              displayName: payload.displayName ?? cur.displayName,
              username: payload.username ?? cur.username,
              avatarUrl:
                payload.avatarUrl !== undefined ? payload.avatarUrl : cur.avatarUrl,
              bannerUrl:
                payload.bannerUrl !== undefined ? payload.bannerUrl : cur.bannerUrl,
              bannerColor:
                payload.bannerColor !== undefined ? payload.bannerColor : cur.bannerColor,
              bio: payload.bio !== undefined ? payload.bio : cur.bio,
                avatarDecoration: payload.avatarDecoration !== undefined ? payload.avatarDecoration : cur.avatarDecoration,
                profileEffect: payload.profileEffect !== undefined ? payload.profileEffect : cur.profileEffect,
            }
          : cur,
      );
    };
    sock.on(SocketEvents.PRESENCE_UPDATE, onPresence);
    sock.on(SocketEvents.USER_UPDATE, onUserUpdate);
    return () => {
      sock.off(SocketEvents.PRESENCE_UPDATE, onPresence);
      sock.off(SocketEvents.USER_UPDATE, onUserUpdate);
    };
  }, [client, user, voice.participants]);

  // Kendi status'umuzu üye listesinde canlı tut
  useEffect(() => {
    if (!user) return;
    const live =
      user.status === 'OFFLINE' && client.socket?.connected
        ? ('ONLINE' as const)
        : user.status;
    setGuildMembers((prev) =>
      prev.map((m) =>
        m.id === user.id
          ? {
              ...m,
              status: live,
              customStatus: user.customStatus,
              activity: user.activity !== undefined ? user.activity : m.activity,
              activities:
                user.activities !== undefined ? user.activities : m.activities,
            }
          : m,
      ),
    );
  }, [
    user?.id,
    user?.status,
    user?.customStatus,
    user?.activity,
    user?.activities,
    client,
  ]);

  /** API OFFLINE döndürse bile: ses kanalındaysa veya kendi oturumun açıksa canlı durum */
  const liveMemberStatus = useCallback(
    (memberId: string, fallback?: PublicUser['status'] | null): PublicUser['status'] => {
      const inVoiceNow = voice.participants.some((p) => p.id === memberId);
      if (user && memberId === user.id) {
        if (user.status === 'IDLE' || user.status === 'DND') return user.status;
        if (user.status === 'ONLINE') return 'ONLINE';
        // OFFLINE / eksik: socket veya seste ise online göster
        if (client.socket?.connected || inVoiceNow) return 'ONLINE';
        return 'OFFLINE';
      }
      if (inVoiceNow) {
        if (fallback === 'IDLE' || fallback === 'DND' || fallback === 'ONLINE') return fallback;
        return 'ONLINE';
      }
      return fallback ?? 'OFFLINE';
    },
    [user, voice.participants, client],
  );

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`dracord.collapsedCats.${guildId}`);
      setCollapsedCats(raw ? new Set(JSON.parse(raw) as string[]) : new Set());
    } catch {
      setCollapsedCats(new Set());
    }
  }, [guildId]);

  const toggleCategoryCollapse = useCallback(
    (categoryId: string) => {
      setCollapsedCats((prev) => {
        const next = new Set(prev);
        if (next.has(categoryId)) next.delete(categoryId);
        else next.add(categoryId);
        try {
          localStorage.setItem(
            `dracord.collapsedCats.${guildId}`,
            JSON.stringify([...next]),
          );
        } catch {
          // ignore
        }
        return next;
      });
    },
    [guildId],
  );

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  useEffect(() => {
    if (!guildId || !user) return;
    void client
      .getGuildPermissions(guildId)
      .then((p) => {
        const set = new Set(p.permissions);
        const god = Boolean(p.platformAdmin) || Boolean(user.isPlatformAdmin);
        setCanManageGuild(
          god || p.owner || set.has('MANAGE_GUILD') || set.has('ADMINISTRATOR'),
        );
        setCanManageChannels(
          god || p.owner || set.has('MANAGE_CHANNELS') || set.has('ADMINISTRATOR'),
        );
        setCanManageMessages(
          god || p.owner || set.has('MANAGE_MESSAGES') || set.has('ADMINISTRATOR'),
        );
        setCanManageRoles(
          god || p.owner || set.has('MANAGE_ROLES') || set.has('ADMINISTRATOR'),
        );
        setCanMoveMembers(
          god ||
            p.owner ||
            set.has('MOVE_MEMBERS') ||
            set.has('MANAGE_CHANNELS') ||
            set.has('ADMINISTRATOR'),
        );
        setCanKickMembers(
          god || p.owner || set.has('KICK_MEMBERS') || set.has('ADMINISTRATOR'),
        );
        setCanBanMembers(
          god || p.owner || set.has('BAN_MEMBERS') || set.has('ADMINISTRATOR'),
        );
        setCanModerateMembers(
          god || p.owner || set.has('MODERATE_MEMBERS') || set.has('ADMINISTRATOR'),
        );
      })
      .catch(() => {
        setCanManageGuild(false);
        setCanManageChannels(false);
        setCanManageMessages(false);
        setCanManageRoles(false);
        setCanMoveMembers(false);
        setCanKickMembers(false);
        setCanBanMembers(false);
        setCanModerateMembers(false);
      });
  }, [client, guildId, user, rolesVersion]);

  useEffect(() => {
    rememberChannel(guildId, channelId);
  }, [guildId, channelId]);

  useEffect(() => {
    setReplyTo(null);
    setPinsOpen(false);
    if (!channelId || isVoiceView || channelLockedForMe) return;
    void client.markChannelRead(channelId).catch(() => undefined);
    patchChannelUnread(channelId, 0, true);
  }, [channelId, client, isVoiceView, channelLockedForMe, patchChannelUnread]);

  // Kanal şifresi değişti ya da sunucu yönetimce kapatıldı
  useEffect(() => {
    if (!user) return;
    const offChannel = client.onChannelAccess((p) => {
      if (p.guildId === guildId) void reload();
    });
    const offGuild = client.onGuildAccess((p) => {
      invalidateGuildNavCache();
      if (p.guildId === guildId && p.state !== 'open') {
        if (voice.voiceGuildId === guildId) voice.leave();
        setGuildGone(
          p.state === 'deleted'
            ? `${p.guildName} Dracord yönetimi tarafından silindi.`
            : `${p.guildName} Dracord yönetimi tarafından kapatıldı.${p.reason ? ` Neden: ${p.reason}` : ''}`,
        );
      } else void reload();
    });
    return () => {
      offChannel();
      offGuild();
    };
  }, [client, guildId, reload, user, voice]);

  const refreshPins = useCallback(async () => {
    if (!channelId || isVoiceView || channelLockedForMe) {
      setLatestPin(null);
      setPinCount(0);
      setPins([]);
      return;
    }
    try {
      const list = await client.listPinnedMessages(channelId);
      setPinCount(list.length);
      setLatestPin(list[0] ?? null);
      setPins(
        list.map((m) => ({
          id: m.id,
          content: m.content.slice(0, 100),
          authorName: m.author.displayName,
        })),
      );
    } catch {
      setLatestPin(null);
      setPinCount(0);
      setPins([]);
    }
  }, [channelId, client, isVoiceView, channelLockedForMe]);

  useEffect(() => {
    void refreshPins();
  }, [refreshPins]);

  useEffect(() => {
    if (!channelId) return;
    const sock = client.connectSocket();
    const onUpdate = (message: import('@dracord/types').MessageDto) => {
      if (message.channelId !== channelId) return;
      if (message.pinnedAt || latestPin?.id === message.id) {
        void refreshPins();
      }
    };
    const onDelete = (payload: { id: string; channelId: string }) => {
      if (payload.channelId !== channelId) return;
      if (latestPin?.id === payload.id) void refreshPins();
    };
    sock.on(SocketEvents.MESSAGE_UPDATE, onUpdate);
    sock.on(SocketEvents.MESSAGE_DELETE, onDelete);
    return () => {
      sock.off(SocketEvents.MESSAGE_UPDATE, onUpdate);
      sock.off(SocketEvents.MESSAGE_DELETE, onDelete);
    };
  }, [channelId, client, refreshPins, latestPin?.id]);

  useEffect(() => {
    if (!pinsOpen || !channelId) return;
    void refreshPins();
  }, [pinsOpen, channelId, refreshPins]);

  // Kanal değişince thread kapat
  useEffect(() => {
    setThreadRoot(null);
    setThreadsPreviewOpen(false);
    setThreadsPreview([]);
  }, [channelId]);

  const openThreadsPreview = useCallback(
    (targetChannelId?: string) => {
      const id = targetChannelId ?? channelId;
      if (!id) return;
      setThreadsPreviewOpen(true);
      setThreadsPreviewBusy(true);
      void client
        .listChannelThreads(id, 10)
        .then((page) => {
          setThreadsPreview(page.items);
        })
        .catch(() => setThreadsPreview([]))
        .finally(() => setThreadsPreviewBusy(false));
    },
    [channelId, client],
  );

  // Arama deep-link: ?thread= kök id
  useEffect(() => {
    if (!openThreadId) return;
    let cancelled = false;
    void client
      .getMessageThread(openThreadId)
      .then((page) => {
        if (cancelled) return;
        const items = page.items ?? [];
        const root = items.find((m) => m.id === openThreadId) ?? items[0];
        if (root) {
          setThreadRoot(root);
          setThreadMessages(items.length ? items : [root]);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [openThreadId, client, channelId]);

  useEffect(() => {
    if (!threadRoot) {
      setThreadMessages([]);
      return;
    }
    setThreadBusy(true);
    void client
      .getMessageThread(threadRoot.id)
      .then((page) => setThreadMessages(page.items))
      .catch(() => setThreadMessages([threadRoot]))
      .finally(() => setThreadBusy(false));
  }, [threadRoot, client]);

  useEffect(() => {
    if (!threadRoot) return;
    const sock = client.connectSocket();
    const onCreate = (message: import('@dracord/types').MessageDto) => {
      if (message.threadRootId !== threadRoot.id && message.id !== threadRoot.id) return;
      setThreadMessages((prev) => {
        if (prev.some((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
    };
    sock.on(SocketEvents.MESSAGE_CREATE, onCreate);
    return () => {
      sock.off(SocketEvents.MESSAGE_CREATE, onCreate);
    };
  }, [threadRoot, client]);

  useEffect(() => {
    void client
      .listBotCommands(guildId)
      .then((res) => setBotSlashCommands(res.commands ?? []))
      .catch(() => setBotSlashCommands([]));
  }, [client, guildId]);

  useEffect(() => {
    setVoiceRosterReady(false);
  }, [guildId]);

  useEffect(() => {
    setVoiceMembersByChannel((prev) => {
      const next: Record<string, VoiceMemberSummary[]> = {};
      for (const ch of channels) {
        if (ch.type !== 'VOICE' && ch.type !== 'GAME' && ch.type !== 'WATCH_PARTY') {
          continue;
        }
        const prevList = prev[ch.id];
        // Socket/roster yerleştikten sonra kanallar REST’i üye eklemesin (leave flicker)
        if (voiceRosterReady && prevList !== undefined) {
          let list = prevList;
          if (user && voice.voiceChannelId !== ch.id) {
            list = list.filter((m) => m.id !== user.id);
          }
          next[ch.id] = list;
          continue;
        }
        let apiList = [...(ch.voiceMembers ?? [])];
        if (user && voice.voiceChannelId !== ch.id) {
          apiList = apiList.filter((m) => m.id !== user.id);
        }
        // İlk seed: API; ayrılanları prev’den geri ekleme
        const byId = new Map(apiList.map((m) => [m.id, m]));
        if (prevList) {
          for (const m of prevList) {
            const existing = byId.get(m.id);
            if (!existing) continue;
            byId.set(m.id, {
              ...existing,
              ...m,
              speaking: m.speaking ?? existing.speaking,
            });
          }
        }
        next[ch.id] = [...byId.values()];
      }
      if (user && (!voice.voiceChannelId || voice.voiceGuildId !== guildId)) {
        for (const key of Object.keys(next)) {
          next[key] = (next[key] ?? []).filter((m) => m.id !== user.id);
        }
      }
      return next;
    });
  }, [channels, voice.voiceChannelId, voice.voiceGuildId, guildId, user, voiceRosterReady]);

  useEffect(() => {
    if (!user) return;
    const sock = client.connectSocket();
    // Guild ses odası VOICE_SYNC ile join edilir (CHANNEL_JOIN kanal id ister)
    client.requestVoiceSync(guildId);
    const offReconnect = client.onSocketReconnect(() => {
      client.requestVoiceSync(guildId);
    });

    const applyRoster = (
      membersByChannel: Record<string, VoiceMemberSummary[]>,
    ) => {
      setVoiceMembersByChannel((prev) => {
        const next: Record<string, VoiceMemberSummary[]> = {};
        for (const ch of channels) {
          if (
            ch.type !== 'VOICE' &&
            ch.type !== 'GAME' &&
            ch.type !== 'WATCH_PARTY'
          ) {
            continue;
          }
          let list = [...(membersByChannel[ch.id] ?? [])];
          if (voice.voiceChannelId !== ch.id) {
            list = list.filter((m) => m.id !== user.id);
          }
          // Aktif kanalda speaking vb. yerel alanları koru; ayrılanları geri ekleme
          const prevList = prev[ch.id] ?? [];
          if (
            voice.voiceGuildId === guildId &&
            voice.voiceChannelId === ch.id &&
            prevList.length
          ) {
            const prevById = new Map(prevList.map((m) => [m.id, m]));
            list = list.map((m) => {
              const prior = prevById.get(m.id);
              if (!prior) return m;
              return {
                ...m,
                ...prior,
                muted: m.muted,
                deafened: m.deafened ?? prior.deafened,
                speaking: prior.speaking ?? m.speaking,
                screenSharing: prior.screenSharing ?? m.screenSharing,
              };
            });
          }
          next[ch.id] = list;
        }
        return next;
      });
    };

    const onVoice = (payload: VoiceStatePayload) => {
      if (payload.guildId !== guildId) return;
      // Uzaktan gelen self join: yalnızca gerçekten o kanaldayken kabul et
      if (
        payload.user.id === user.id &&
        payload.action !== 'leave' &&
        payload.channelId &&
        voice.voiceChannelId !== payload.channelId
      ) {
        return;
      }
      setVoiceMembersByChannel((prev) => {
        const next = { ...prev };
        if (payload.action === 'leave' || !payload.channelId) {
          for (const key of Object.keys(next)) {
            next[key] = (next[key] ?? []).filter((m) => m.id !== payload.user.id);
          }
          // Hedef kanal anahtarı yoksa bile yaz — aksi halde API fallback hayalet bırakır
          if (payload.channelId) {
            next[payload.channelId] = (next[payload.channelId] ?? []).filter(
              (m) => m.id !== payload.user.id,
            );
          }
          return next;
        }
        for (const key of Object.keys(next)) {
          next[key] = (next[key] ?? []).filter((m) => m.id !== payload.user.id);
        }
        const list = [...(next[payload.channelId] ?? []).filter((m) => m.id !== payload.user.id)];
        const isAfk = Boolean(
          guild?.afkChannelId && payload.channelId === guild.afkChannelId,
        );
        list.push(
          isAfk
            ? { ...payload.user, muted: true, deafened: true, speaking: false }
            : payload.user,
        );
        next[payload.channelId] = list;
        return next;
      });
    };

    const onSync = (payload: VoiceSyncPayload) => {
      if (payload.guildId !== guildId) return;
      setVoiceRosterReady(true);
      applyRoster(payload.membersByChannel);
    };

    sock.on(SocketEvents.VOICE_STATE, onVoice);
    sock.on(SocketEvents.VOICE_SYNC, onSync);
    return () => {
      sock.off(SocketEvents.VOICE_STATE, onVoice);
      sock.off(SocketEvents.VOICE_SYNC, onSync);
      offReconnect();
    };
  }, [
    client,
    guildId,
    user,
    voice.voiceChannelId,
    voice.voiceGuildId,
    guild?.afkChannelId,
    channels,
  ]);

  // REST roster poll — kanala girmeden kimler var
  useEffect(() => {
    if (!user || !guildId) return;
    let cancelled = false;
    const pull = () => {
      void client
        .getGuildVoiceRoster(guildId)
        .then((roster) => {
          if (cancelled) return;
          setVoiceRosterReady(true);
          setVoiceMembersByChannel((prev) => {
            const next: Record<string, VoiceMemberSummary[]> = {};
            for (const ch of channels) {
              if (
                ch.type !== 'VOICE' &&
                ch.type !== 'GAME' &&
                ch.type !== 'WATCH_PARTY'
              ) {
                continue;
              }
              let list = [...(roster.membersByChannel[ch.id] ?? [])];
              if (voice.voiceChannelId !== ch.id) {
                list = list.filter((m) => m.id !== user.id);
              }
              const prevList = prev[ch.id] ?? [];
              if (
                voice.voiceGuildId === guildId &&
                voice.voiceChannelId === ch.id &&
                prevList.length
              ) {
                const prevById = new Map(prevList.map((m) => [m.id, m]));
                list = list.map((m) => {
                  const prior = prevById.get(m.id);
                  if (!prior) return m;
                  return {
                    ...m,
                    ...prior,
                    muted: m.muted,
                    deafened: m.deafened ?? prior.deafened,
                    speaking: prior.speaking ?? m.speaking,
                    screenSharing: prior.screenSharing ?? m.screenSharing,
                  };
                });
              }
              next[ch.id] = list;
            }
            return next;
          });
        })
        .catch(() => undefined);
    };
    pull();
    const id = window.setInterval(pull, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [client, guildId, user, channels, voice.voiceChannelId, voice.voiceGuildId]);

  // Tüm metin kanallarına join + okunmamış sayaç (aktif kanal hariç)
  useEffect(() => {
    if (!user) return;
    const sock = client.connectSocket();
    const textIds = channels
      .filter((c) => (c.type === 'TEXT' || c.type === 'FORUM') && !needsChannelPassword(c))
      .map((c) => c.id);
    for (const id of textIds) client.joinChannel(id);

    const onCreate = (msg: { channelId: string; author?: { id?: string } }) => {
      if (!msg?.channelId) return;
      if (msg.channelId === channelId) return;
      if (msg.author?.id === user.id) return;
      if (!textIds.includes(msg.channelId)) return;
      patchChannelUnread(msg.channelId, 1);
    };
    sock.on(SocketEvents.MESSAGE_CREATE, onCreate);
    return () => {
      sock.off(SocketEvents.MESSAGE_CREATE, onCreate);
    };
  }, [client, user, channels, channelId, patchChannelUnread]);

  // AFK kanalı: konuşma yoksa süre dolunca AFK’ya taşı (mute girişte uygulanır)
  // GAME / WATCH_PARTY odalarında sessizlik AFK sayılmaz
  useEffect(() => {
    const afkId = guild?.afkChannelId;
    const timeoutMin = guild?.afkTimeoutMinutes ?? 0;
    const chId = voice.voiceChannelId;
    if (
      !afkId ||
      timeoutMin <= 0 ||
      !chId ||
      voice.voiceGuildId !== guildId ||
      !voice.connected ||
      !user
    ) {
      afkVoiceChannelTrackedRef.current = null;
      return;
    }

    // Kanala yeni girince idle sayacı sıfırla — aksi halde sayfa uzun açıksa
    // ilk 5 sn tick’te hemen AFK’ya atılıyordu
    if (chId !== afkVoiceChannelTrackedRef.current) {
      afkVoiceChannelTrackedRef.current = chId;
      if (chId !== afkId) {
        lastSpokeAtRef.current = Date.now();
      }
    }

    const voiceCh = channels.find((c) => c.id === chId);
    if (voiceCh?.type === 'GAME' || voiceCh?.type === 'WATCH_PARTY') {
      lastSpokeAtRef.current = Date.now();
      return;
    }

    const self = voice.participants.find((p) => p.id === user.id);
    selfSpeakingRef.current = Boolean(self?.speaking);
    if (selfSpeakingRef.current) {
      lastSpokeAtRef.current = Date.now();
    }

    const tick = window.setInterval(() => {
      if (afkMovingRef.current) return;
      if (voice.voiceChannelId === afkId) return;
      const ch = channels.find((c) => c.id === voice.voiceChannelId);
      if (ch?.type === 'GAME' || ch?.type === 'WATCH_PARTY') {
        lastSpokeAtRef.current = Date.now();
        return;
      }
      if (selfSpeakingRef.current) {
        lastSpokeAtRef.current = Date.now();
        return;
      }
      const idleMs = Date.now() - lastSpokeAtRef.current;
      if (idleMs < timeoutMin * 60_000) return;
      afkMovingRef.current = true;
      void (async () => {
        try {
          await voice.join(afkId, guildId);
          router.push(`/channels/${guildId}/${afkId}`);
        } finally {
          window.setTimeout(() => {
            afkMovingRef.current = false;
          }, 2000);
        }
      })();
    }, 5000);

    return () => window.clearInterval(tick);
  }, [
    guild?.afkChannelId,
    guild?.afkTimeoutMinutes,
    voice.voiceChannelId,
    voice.voiceGuildId,
    voice.connected,
    voice.participants,
    voice.join,
    user,
    guildId,
    router,
    channels,
  ]);

  // AFK kanalı: zorla sessizlik (mic+kulaklık); çıkınca aç
  useEffect(() => {
    const afkId = guild?.afkChannelId;
    const inAfk = Boolean(
      afkId &&
        voice.connected &&
        voice.voiceGuildId === guildId &&
        voice.voiceChannelId === afkId,
    );
    voice.setAfkSilence(inAfk);
  }, [
    guild?.afkChannelId,
    guildId,
    voice.connected,
    voice.voiceChannelId,
    voice.voiceGuildId,
    voice.setAfkSilence,
  ]);

  useEffect(() => {
    if (!voice.voiceChannelId || voice.voiceGuildId !== guildId) {
      // Aktif ses yoksa / başka sunucudaysa kendimizi bu sunucu listelerinden çıkar.
      if (!user) return;
      setVoiceMembersByChannel((prev) => {
        let changed = false;
        const next: Record<string, VoiceMemberSummary[]> = {};
        for (const [id, list] of Object.entries(prev)) {
          const filtered = list.filter((m) => m.id !== user.id);
          if (filtered.length !== list.length) changed = true;
          next[id] = filtered;
        }
        return changed ? next : prev;
      });
      return;
    }
    setVoiceMembersByChannel((prev) => {
      const channelIdLive = voice.voiceChannelId!;
      const existing = prev[channelIdLive] ?? [];
      const byId = new Map(existing.map((m) => [m.id, m]));
      const isAfkChannel = Boolean(
        guild?.afkChannelId && channelIdLive === guild.afkChannelId,
      );
      // LiveKit peers yalnızca upsert — ayrılanları VOICE_STATE siler (replace flicker yok)
      for (const p of voice.participants) {
        const m = guildMembers.find((g) => g.id === p.id);
        const prior = byId.get(p.id);
        const isSelf = p.id === user?.id;
        byId.set(p.id, {
          id: p.id,
          displayName: p.displayName || m?.displayName || prior?.displayName || p.id,
          avatarUrl: p.avatarUrl || m?.avatarUrl || prior?.avatarUrl || null,
          muted: isAfkChannel ? true : isSelf ? voice.muted : Boolean(p.muted),
          deafened: isAfkChannel
            ? true
            : isSelf
              ? voice.deafened
              : Boolean(prior?.deafened),
          speaking: isAfkChannel ? false : Boolean(p.speaking),
          screenSharing: Boolean(
            (p as { screenSharing?: boolean }).screenSharing ?? prior?.screenSharing,
          ),
          isBot: Boolean((p as { isBot?: boolean }).isBot || m?.isBot || prior?.isBot),
          joinedAt: prior?.joinedAt,
        });
      }
      return {
        ...prev,
        [channelIdLive]: [...byId.values()],
      };
    });
  }, [
    guildId,
    guild?.afkChannelId,
    voice.voiceChannelId,
    voice.voiceGuildId,
    voice.participants,
    voice.muted,
    voice.deafened,
    user,
    guildMembers,
  ]);

  const leaveActivityIfNeeded = useCallback(
    async (fromChannelId: string | null | undefined) => {
      if (!fromChannelId || !user) return;
      const ch = channels.find((c) => c.id === fromChannelId);
      if (!ch || (ch.type !== 'GAME' && ch.type !== 'WATCH_PARTY')) return;
      try {
        const s = await client.getChannelActivity(guildId, fromChannelId);
        if (!s) return;
        if (!s.playerIds.includes(user.id) && !s.spectatorIds.includes(user.id)) return;
        await client.leaveActivity(s.id);
      } catch {
        /* yok / ağ */
      }
    },
    [channels, user, client, guildId],
  );

  const prevVoiceChannelRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevVoiceChannelRef.current;
    const cur = voice.voiceChannelId;
    if (prev && prev !== cur) {
      void leaveActivityIfNeeded(prev);
    }
    prevVoiceChannelRef.current = cur;
  }, [voice.voiceChannelId, leaveActivityIfNeeded]);

  const leaveVoiceAndMaybeNavigate = useCallback(() => {
    const leftId = voice.leave();
    if (leftId) void leaveActivityIfNeeded(leftId);
    if (user) {
      setVoiceMembersByChannel((prev) => {
        const next: Record<string, VoiceMemberSummary[]> = {};
        for (const [id, list] of Object.entries(prev)) {
          next[id] = list.filter((m) => m.id !== user.id);
        }
        if (leftId && !(leftId in next)) next[leftId] = [];
        return next;
      });
    }
    if (isVoiceView || isActivityView || (leftId && channelId === leftId)) {
      const text =
        channels.find((c) => c.type === 'TEXT') ??
        channels.find((c) => c.type === 'FORUM');
      if (text) router.push(`/channels/${guildId}/${text.id}`);
    }
  }, [
    voice,
    user,
    isVoiceView,
    isActivityView,
    channelId,
    channels,
    guildId,
    router,
    leaveActivityIfNeeded,
  ]);

  const openEditChannel = useCallback((ch: ChannelSummary) => {
    setChannelName(ch.name);
    setChannelType(
      ch.type === 'VOICE'
        ? 'VOICE'
        : ch.type === 'FORUM'
          ? 'FORUM'
          : ch.type === 'GAME'
            ? 'GAME'
            : ch.type === 'WATCH_PARTY'
              ? 'WATCH_PARTY'
              : 'TEXT',
    );
    if (ch.gameKind) setGameKind(ch.gameKind);
    setGameAppId(ch.gameAppId ?? null);
    setChannelLocked(Boolean(ch.locked));
    setChannelPasswordDraft('');
    setChannelDeniedIds(ch.deniedUserIds ?? []);
    setChannelOverwrites(
      (ch.permissionOverwrites ?? []).map((o) => ({
        id: o.id,
        type: o.type,
        allow: [...(o.allow ?? [])],
        deny: [...(o.deny ?? [])],
      })),
    );
    setShowOverwriteEditor(false);
    setChannelModal({ mode: 'edit', categoryId: ch.categoryId, channel: ch });
  }, []);

  const setOverwritePerm = useCallback(
    (
      targetId: string,
      targetType: 'role' | 'member',
      perm: string,
      mode: 'inherit' | 'allow' | 'deny',
    ) => {
      setChannelOverwrites((prev) => {
        const idx = prev.findIndex((o) => o.id === targetId && o.type === targetType);
        const base =
          idx >= 0
            ? { ...prev[idx], allow: [...prev[idx].allow], deny: [...prev[idx].deny] }
            : { id: targetId, type: targetType, allow: [] as string[], deny: [] as string[] };
        base.allow = base.allow.filter((p) => p !== perm);
        base.deny = base.deny.filter((p) => p !== perm);
        if (mode === 'allow') base.allow.push(perm);
        if (mode === 'deny') base.deny.push(perm);
        const empty = base.allow.length === 0 && base.deny.length === 0;
        if (idx < 0) {
          return empty ? prev : [...prev, base];
        }
        if (empty) return prev.filter((_, i) => i !== idx);
        const next = [...prev];
        next[idx] = base;
        return next;
      });
    },
    [],
  );

  const isNonDmUser = useCallback(
    (memberId: string, isBot?: boolean) =>
      Boolean(isBot) || memberId === DRACORD_BOT_USER_ID,
    [],
  );

  const voiceDmTargets = useMemo(
    () =>
      guildMembers
        .filter((m) => m.id !== user?.id && !isNonDmUser(m.id, m.isBot))
        .slice(0, 24)
        .map((m) => ({
          id: m.id,
          displayName: m.displayName,
          avatarUrl: m.avatarUrl,
        })),
    [guildMembers, user?.id, isNonDmUser],
  );

  const openMemberDm = useCallback(
    async (memberId: string, isBot?: boolean) => {
      if (isNonDmUser(memberId, isBot)) {
        setDmError('Bot’a DM açılamaz');
        return;
      }
      setDmError(null);
      try {
        const ch = await client.openDm(memberId);
        setMembersOpen(false);
        if (isVoiceView && voice.voiceChannelId === channelId) {
          setChatOpen(true);
          setVoiceChatChannelId(ch.id);
          return;
        }
        router.push(`/channels/me/${ch.id}`);
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'DM açılamadı');
      }
    },
    [client, router, isVoiceView, voice.voiceChannelId, channelId, isNonDmUser],
  );

  const joinVoiceChannel = useCallback(
    async (ch: ChannelSummary) => {
      try {
        // iOS: mikrofon izni router.push öncesinde (jest içinde) alınmalı
        await voice.join(ch.id, guildId);
      } catch {
        return;
      }
      setChannelsOpen(false);
      router.push(`/channels/${guildId}/${ch.id}`);
    },
    [voice, guildId, router],
  );

  const selectChannel = useCallback(
    (ch: ChannelSummary) => {
      if (ch.type === 'VOICE') {
        if (needsChannelPassword(ch)) {
          setVoicePasswordPrompt({ channel: ch });
          return;
        }
        joinVoiceChannel(ch);
        return;
      }
      // Oyun / watch party: mevcut sesten çıkıp aktivite odasının sesine geç
      if (ch.type === 'GAME' || ch.type === 'WATCH_PARTY') {
        if (needsChannelPassword(ch)) {
          setVoicePasswordPrompt({ channel: ch });
          return;
        }
        void joinVoiceChannel(ch);
        return;
      }
      setChannelsOpen(false);
      router.push(`/channels/${guildId}/${ch.id}`);
    },
    [joinVoiceChannel, guildId, router],
  );

  /** @threads / /threads [kanal-adı] [opsiyonel içerik] — thread hub kanalına git / oluştur */
  const handleThreadsCommand = useCallback(
    (raw: string) => {
      const m = raw.trim().match(/^[@/]threads(?:\s+([\s\S]+))?$/i);
      if (!m) {
        openThreadsPreview();
        return;
      }
      const rest = (m[1] ?? '').trim();

      const norm = (s: string) =>
        s.replace(/^@/, '').toLocaleLowerCase('tr-TR').replace(/\s+/g, '-');

      const textChannels = channels.filter(
        (c) => c.type === 'TEXT' || c.type === 'FORUM',
      );

      const defaultHub =
        textChannels.find((c) => {
          const n = norm(c.name);
          return n === 'threads' || n === 'thread';
        }) ??
        textChannels.find((c) => norm(c.name).includes('thread')) ??
        channel ??
        undefined;

      let target: ChannelSummary | undefined = defaultHub;
      let body = rest;

      if (rest.length > 0) {
        const space = rest.search(/\s/);
        const firstToken = (space === -1 ? rest : rest.slice(0, space)).replace(
          /^#/,
          '',
        );
        const remainder = space === -1 ? '' : rest.slice(space).trim();
        const named = textChannels.find(
          (c) => norm(c.name) === norm(firstToken),
        );
        if (named) {
          target = named;
          body = remainder;
        } else if (space === -1) {
          // Tek kelime kanal değilse varsayılan hub’a mesaj olarak yaz
          body = rest;
        }
      }

      if (!target) {
        setDmError('Thread kanalı bulunamadı. Önce bir #threads kanalı oluşturun.');
        return;
      }

      void (async () => {
        try {
          if (body) {
            const msg = await client.sendMessage(target.id, body);
            setThreadRoot(msg);
          } else {
            openThreadsPreview(target.id);
          }
          if (target.id !== channelId) {
            selectChannel(target);
          }
        } catch (err) {
          setDmError(err instanceof Error ? err.message : 'Thread açılamadı');
        }
      })();
    },
    [
      channels,
      channel,
      channelId,
      client,
      openThreadsPreview,
      selectChannel,
    ],
  );

  const disconnectFromVoice = useCallback(
    async (targetUserId: string, channelOverrideId?: string) => {
      const chId =
        channelOverrideId ??
        voice.voiceChannelId ??
        (isVoiceView || isActivityView ? channelId : null);
      if (!chId) {
        setDmError('Hedef oda bulunamadı');
        return;
      }
      if (!canMoveMembers) {
        setDmError('Üyeleri taşıma / odadan ayırma yetkin yok');
        return;
      }
      // Anında UI’dan düş — socket gecikse bile hayalet kalmasın
      setVoiceMembersByChannel((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          next[key] = (next[key] ?? []).filter((m) => m.id !== targetUserId);
        }
        if (chId) {
          next[chId] = (next[chId] ?? []).filter((m) => m.id !== targetUserId);
        }
        return next;
      });
      try {
        await client.disconnectVoiceUser(chId, targetUserId);
        await reload();
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Odadan ayrılamadı');
        await reload();
      }
    },
    [
      voice.voiceChannelId,
      isVoiceView,
      isActivityView,
      channelId,
      canMoveMembers,
      client,
      reload,
    ],
  );

  const platformAdminIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of guildMembers) {
      if (m.isPlatformAdmin) ids.add(m.id);
    }
    if (user?.isPlatformAdmin && user.id) ids.add(user.id);
    return ids;
  }, [guildMembers, user?.id, user?.isPlatformAdmin]);

  const joinActivityRoom = useCallback(
    async (ch: ChannelSummary) => {
      if (ch.type !== 'GAME' && ch.type !== 'WATCH_PARTY') return;
      // developer-portal games run their own session (AppGameRoom), not a built-in activity
      if (ch.gameKind === 'app') return;
      try {
        let s = await client.getChannelActivity(guildId, ch.id);
        if (!s) s = await client.startActivity({ guildId, channelId: ch.id });
        if (!user?.id) return;
        if (!s.playerIds.includes(user.id) && !s.spectatorIds.includes(user.id)) {
          await client.joinActivity(s.id, ch.type === 'WATCH_PARTY');
        }
      } catch {
        /* lobi / izin */
      }
    },
    [client, guildId, user?.id],
  );

  const moveToVoiceChannel = useCallback(
    async (targetUserId: string, targetChannelId: string) => {
      const isSelf = Boolean(user?.id && targetUserId === user.id);
      if (!isSelf && !canMoveMembers) return;
      if (!isSelf && platformAdminIds.has(targetUserId)) {
        setDmError('Süper admin başka kanala taşınamaz');
        return;
      }
      try {
        if (isSelf) {
          const ch = channels.find((c) => c.id === targetChannelId);
          if (
            !ch ||
            (ch.type !== 'VOICE' && ch.type !== 'GAME' && ch.type !== 'WATCH_PARTY')
          ) {
            return;
          }
          if (needsChannelPassword(ch)) {
            setVoicePasswordPrompt({ channel: ch });
            return;
          }
          await joinVoiceChannel(ch);
          if (ch.type === 'GAME' || ch.type === 'WATCH_PARTY') {
            await joinActivityRoom(ch);
          }
        } else {
          const r = await client.moveVoiceUser(targetUserId, targetChannelId);
          if (r.summoned) {
            const name = guildMembers.find((m) => m.id === targetUserId)?.displayName ?? 'Üye';
            setMoveNotice(`${name} seste değil — kanala çağrı gönderildi.`);
          }
          await reload();
        }
        setMoveTargetUser(null);
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Taşıma başarısız');
      }
    },
    [
      canMoveMembers,
      canManageChannels,
      isPlatformAdmin,
      platformAdminIds,
      user?.id,
      channels,
      client,
      reload,
      joinVoiceChannel,
      joinActivityRoom,
    ],
  );

  const denyFromVoice = useCallback(
    async (targetUserId: string, channelOverrideId?: string) => {
      const chId =
        channelOverrideId ??
        voice.voiceChannelId ??
        (isVoiceView ? channelId : null);
      if (!chId || !canManageChannels) return;
      try {
        const updated = await client.denyVoiceUser(chId, targetUserId);
        setChannelDeniedIds(updated.deniedUserIds ?? []);
        await reload();
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Oda engeli eklenemedi');
      }
    },
    [voice.voiceChannelId, isVoiceView, channelId, canManageChannels, client, reload],
  );

  /** Ses odası engelini kaldır — API hemen uygulanır */
  const allowFromVoice = useCallback(
    async (targetUserId: string, channelOverrideId?: string) => {
      const chId =
        channelOverrideId ??
        voice.voiceChannelId ??
        (isVoiceView ? channelId : null) ??
        channelModal?.channel?.id ??
        null;
      if (!chId || !canManageChannels) return;
      try {
        const updated = await client.allowVoiceUser(chId, targetUserId);
        setChannelDeniedIds(updated.deniedUserIds ?? []);
        await reload();
        setDmError(null);
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Engel kaldırılamadı');
      }
    },
    [
      voice.voiceChannelId,
      isVoiceView,
      channelId,
      channelModal?.channel?.id,
      canManageChannels,
      client,
      reload,
    ],
  );

  const blockMember = useCallback(
    async (targetUserId: string) => {
      if (!user || targetUserId === user.id) return;
      try {
        await client.blockUser(targetUserId);
        setDmError(null);
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Engellenemedi');
      }
    },
    [user, client],
  );

  const [friendIds, setFriendIds] = useFriendIds(client, user?.id, profileUser?.id);
  const sendFriendRequest = useCallback(
    async (targetUserId: string) => {
      if (!user || targetUserId === user.id) return;
      try {
        await client.sendFriendRequest(targetUserId);
        setFriendIds((prev) => new Set([...prev, targetUserId]));
        setDmError(null);
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'İstek gönderilemedi');
      }
    },
    [user, client],
  );

  const toggleMemberRole = useCallback(
    async (targetUserId: string, roleId: string, hasRole: boolean) => {
      try {
        if (hasRole) await client.removeMemberRole(guildId, targetUserId, roleId);
        else await client.addMemberRole(guildId, targetUserId, roleId);
        const members = await client.getGuildMembers(guildId);
        setGuildMembers(
          members.map((m) => {
            if (m.id !== user?.id) return m;
            const live =
              user.status === 'IDLE' || user.status === 'DND' || user.status === 'ONLINE'
                ? user.status
                : 'ONLINE';
            return { ...m, status: live, customStatus: user.customStatus ?? m.customStatus };
          }),
        );
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Rol güncellenemedi');
      }
    },
    [client, guildId, user],
  );

  const kickMember = useCallback(
    async (targetUserId: string) => {
      if (!canKickMembers) return;
      try {
        await client.kickGuildMember(guildId, targetUserId);
        setGuildMembers((prev) => prev.filter((m) => m.id !== targetUserId));
        await reload();
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Üye atılamadı');
      }
    },
    [canKickMembers, client, guildId, reload],
  );

  const banMember = useCallback(
    async (targetUserId: string) => {
      if (!canBanMembers) return;
      try {
        await client.banGuildMember(guildId, targetUserId);
        setGuildMembers((prev) => prev.filter((m) => m.id !== targetUserId));
        await reload();
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Yasaklama başarısız');
      }
    },
    [canBanMembers, client, guildId, reload],
  );

  const timeoutMember = useCallback(
    async (targetUserId: string, minutes: number) => {
      if (!canModerateMembers) return;
      try {
        await client.timeoutGuildMember(guildId, targetUserId, minutes);
      } catch (err) {
        setDmError(err instanceof Error ? err.message : 'Timeout uygulanamadı');
      }
    },
    [canModerateMembers, client, guildId],
  );

  /** Aktif ses kanalındaki oda engelleri (yetkiliye görünür) */
  const activeVoiceDeniedIds = useMemo(() => {
    const chId = voice.voiceChannelId ?? (isVoiceView ? channelId : null);
    if (!chId) return channelDeniedIds;
    const ch = channels.find((c) => c.id === chId);
    return ch?.deniedUserIds ?? channelDeniedIds;
  }, [voice.voiceChannelId, isVoiceView, channelId, channels, channelDeniedIds]);

  const voiceDeniedInChannel = useCallback(
    (targetUserId: string, voiceChannelId?: string | null) => {
      const chId =
        voiceChannelId ??
        voice.voiceChannelId ??
        (isVoiceView ? channelId : null);
      if (!chId) return activeVoiceDeniedIds.includes(targetUserId);
      const ch = channels.find((c) => c.id === chId);
      return (ch?.deniedUserIds ?? []).includes(targetUserId);
    },
    [voice.voiceChannelId, isVoiceView, channelId, channels, activeVoiceDeniedIds],
  );

  type VoiceMemberActionTarget = {
    id: string;
    displayName: string;
    isBot?: boolean;
    voiceChannelId?: string | null;
    inLocalVoiceSession?: boolean;
  };

  const platformUserActions = useCallback(
    (u: { id: string; name: string }): MemberListAction[] => [
      {
        id: 'platform-ban',
        label: 'Dracord’dan yasakla…',
        danger: true,
        onSelect: () => setAdminAction({ kind: 'ban-user', ...u }),
      },
      {
        id: 'platform-delete',
        label: 'Hesabı kalıcı sil…',
        danger: true,
        onSelect: () => setAdminAction({ kind: 'delete-user', ...u }),
      },
    ],
    [],
  );

  const buildVoiceMemberActions = useCallback(
    (target: VoiceMemberActionTarget): MemberListAction[] => {
      const gm = guildMembers.find((g) => g.id === target.id);
      const isSelf = target.id === user?.id;
      // Platform admin’e yönetim menüsü yok; kendi self menüsü yine açılsın
      if (
        !isSelf &&
        (platformAdminIds.has(target.id) || gm?.isPlatformAdmin)
      ) {
        return [];
      }

      const isBot = Boolean(target.isBot ?? gm?.isBot);
      const voiceChId =
        target.voiceChannelId ??
        voice.voiceChannelId ??
        (isVoiceView ? channelId : null);
      const denied = voiceDeniedInChannel(target.id, voiceChId);
      const actions: MemberListAction[] = [];

      if (target.inLocalVoiceSession && !isSelf) {
        actions.push({
          id: 'local-mute',
          label: voice.isLocalMutedParticipant(target.id)
            ? 'Yerel susturmayı kaldır'
            : 'Yerel sustur',
          onSelect: () => voice.toggleLocalMuteParticipant(target.id),
        });
      }

      if (isSelf) {
        actions.push(
          {
            id: 'profile',
            label: 'Profil',
            onSelect: () => router.push('/settings/profile'),
          },
          {
            id: 'settings',
            label: 'Kullanıcı ayarları',
            onSelect: () => router.push('/settings'),
          },
          {
            id: 'voice-settings',
            label: 'Ses ve görüntü ayarları',
            onSelect: () => router.push('/settings/voice'),
          },
          {
            id: 'copy-id',
            label: 'Kullanıcı ID’sini kopyala',
            onSelect: () => {
              void navigator.clipboard.writeText(target.id).catch(() => undefined);
            },
          },
        );
        return actions;
      }

      if (!isSelf && !isBot && target.id !== DRACORD_BOT_USER_ID) {
        actions.push({
          id: 'dm',
          label: 'Mesaj gönder',
          onSelect: () => void openMemberDm(target.id, isBot),
        });
        actions.push({
          id: 'block',
          label: 'Kullanıcıyı engelle',
          danger: true,
          onSelect: () => void blockMember(target.id),
        });
      }
      if (!isSelf && canManageChannels && voiceChId) {
        if (denied) {
          actions.push({
            id: 'allow-voice',
            label: 'Ses odası engelini kaldır',
            onSelect: () => void allowFromVoice(target.id, voiceChId),
          });
        } else {
          actions.push({
            id: 'deny-voice',
            label: 'Ses odasından engelle',
            danger: true,
            onSelect: () => void denyFromVoice(target.id, voiceChId),
          });
        }
      }
      if (!isSelf && canMoveMembers && voiceChId) {
        actions.push({
          id: 'move-voice',
          label: 'Ses kanalına taşı…',
          onSelect: () =>
            setMoveTargetUser({ id: target.id, displayName: target.displayName }),
        });
        actions.push({
          id: 'disconnect-voice',
          label: 'Odadan ayır',
          onSelect: () => void disconnectFromVoice(target.id, voiceChId),
        });
      }
      if (!isSelf && !isBot && canKickMembers) {
        actions.push({
          id: 'kick',
          label: 'Sunucudan at',
          danger: true,
          onSelect: () => void kickMember(target.id),
        });
      }
      if (!isSelf && !isBot && canBanMembers) {
        actions.push({
          id: 'ban',
          label: 'Yasakla',
          danger: true,
          onSelect: () => void banMember(target.id),
        });
      }
      if (!isSelf && !isBot && canModerateMembers) {
        actions.push({
          id: 'timeout',
          label: 'Timeout (10 dk)',
          danger: true,
          onSelect: () => void timeoutMember(target.id, 10),
        });
      }
      if (!isSelf && !isBot && isPlatformAdmin) {
        actions.push(...platformUserActions({ id: target.id, name: target.displayName }));
      }
      return actions;
    },
    [
      guildMembers,
      platformAdminIds,
      user?.id,
      voice,
      isVoiceView,
      channelId,
      voiceDeniedInChannel,
      openMemberDm,
      blockMember,
      canManageChannels,
      allowFromVoice,
      denyFromVoice,
      canMoveMembers,
      disconnectFromVoice,
      canKickMembers,
      canBanMembers,
      canModerateMembers,
      kickMember,
      banMember,
      timeoutMember,
      router,
    ],
  );

  const enrichVoiceMember = useCallback(
    (member: VoiceMemberSummary, voiceChannelId: string) => {
      const gm = guildMembers.find((g) => g.id === member.id);
      const isSelf = member.id === user?.id;
      if (
        !isSelf &&
        (platformAdminIds.has(member.id) || gm?.isPlatformAdmin)
      ) {
        return {};
      }
      const inLocalVoiceSession =
        voice.voiceChannelId === voiceChannelId &&
        voice.participants.some((p) => p.id === member.id);
      const actions = buildVoiceMemberActions({
        id: member.id,
        displayName: member.displayName,
        isBot: member.isBot,
        voiceChannelId,
        inLocalVoiceSession,
      });
      return {
        activity: gm?.activity ?? null,
        activities: gm?.activities ?? null,
        contextActions: actions.length ? actions : undefined,
        ...(inLocalVoiceSession && !isSelf
          ? {
              participantVolume: voice.participantVolumes[member.id] ?? 100,
              onParticipantVolumeChange: (v: number) =>
                voice.setParticipantVolume(member.id, v),
            }
          : {}),
      };
    },
    [
      guildMembers,
      platformAdminIds,
      user?.id,
      voice,
      buildVoiceMemberActions,
    ],
  );

  const categories = useMemo(
    () =>
      buildSidebarCategories(channels, channelId, selectChannel, {
        voiceMembersByChannel,
        voiceRosterReady,
        voiceStatusByChannel: voiceStatuses,
        selfUserId: user?.id,
        selfVoiceChannelId: inVoiceInThisGuild ? voice.voiceChannelId : null,
        platformAdminIds,
        guildCategories,
        onAddChannel: canManageChannels
          ? (categoryId) => {
              setChannelName('');
              if (categoryId === '__games__') {
                setChannelType('GAME');
                setGameKind('billiards');
              } else if (categoryId === '__watch__') {
                setChannelType('WATCH_PARTY');
              } else {
                setChannelType('TEXT');
              }
              setChannelLocked(false);
              setChannelPasswordDraft('');
              setChannelDeniedIds([]);
              setChannelOverwrites([]);
              setShowOverwriteEditor(false);
              const realCategoryId =
                categoryId === '__games__' || categoryId === '__watch__'
                  ? null
                  : categoryId;
              setChannelModal({ mode: 'create', categoryId: realCategoryId });
            }
          : undefined,
        onEditChannel: canManageChannels ? openEditChannel : undefined,
        onDeleteChannel: canManageChannels
          ? (ch) => setConfirm({ kind: 'channel', channel: ch })
          : undefined,
        onEditCategory: canManageChannels
          ? (cat) => {
              setCategoryName(cat.name);
              setCategoryModal({ mode: 'edit', category: cat });
            }
          : undefined,
        onDeleteCategory: canManageChannels
          ? (cat) => setConfirm({ kind: 'category', category: cat })
          : undefined,
        onDropMember: (userId, channel) => {
          if (
            channel.type !== 'VOICE' &&
            channel.type !== 'GAME' &&
            channel.type !== 'WATCH_PARTY'
          ) {
            return;
          }
          const isSelf = Boolean(user?.id && userId === user.id);
          if (!isSelf && !canMoveMembers) return;
          void moveToVoiceChannel(userId, channel.id);
        },
        canDragVoiceMembers: canMoveMembers,
        canDragSelf: Boolean(voice.voiceChannelId),
        enrichVoiceMember,
        afkChannelId: guild?.afkChannelId ?? null,
        collapsedCategoryIds: collapsedCats,
        onToggleCategory: toggleCategoryCollapse,
        onInviteChannel: (ch) => {
          setVoiceInviteChannel(ch);
          void (async () => {
            try {
              const friends = await client.getFriends();
              setVoiceInviteFriends(friends);
            } catch {
              setVoiceInviteFriends([]);
            }
          })();
        },
        onOpenVoiceChat: (ch) => {
          router.push(`/channels/${guildId}/${ch.id}`);
        },
        onReorderChannels: canManageChannels
          ? (categoryId, orderedIds) => {
              void (async () => {
                try {
                  await client.reorderGuildChannels(
                    guildId,
                    orderedIds.map((id, position) => ({
                      id,
                      position,
                      categoryId,
                    })),
                  );
                  await reload();
                } catch (err) {
                  setDmError(err instanceof Error ? err.message : 'Sıralama kaydedilemedi');
                }
              })();
            }
          : undefined,
      }),
    [
      channels,
      channelId,
      selectChannel,
      voiceMembersByChannel,
      voiceRosterReady,
      voiceStatuses,
      openEditChannel,
      user?.id,
      voice.voiceChannelId,
      platformAdminIds,
      guildCategories,
      canManageChannels,
      canMoveMembers,
      moveToVoiceChannel,
      enrichVoiceMember,
      collapsedCats,
      toggleCategoryCollapse,
      client,
      guildId,
      guild?.afkChannelId,
      reload,
    ],
  );

  const memberGroups: MemberListGroup[] = useMemo(() => {
    const voiceList = inVoice
      ? voice.participants.map((p) => {
          const isBot = Boolean((p as { isBot?: boolean }).isBot);
          const voiceChId = voice.voiceChannelId ?? (isVoiceView ? channelId : null);
          const gm = guildMembers.find((g) => g.id === p.id);
          const isSelf = p.id === user?.id;
          const actions = buildVoiceMemberActions({
            id: p.id,
            displayName: p.displayName,
            isBot,
            voiceChannelId: voiceChId,
            inLocalVoiceSession: true,
          });
          return {
            id: p.id,
            displayName: p.displayName,
            username: gm?.username,
            avatarUrl:
              p.avatarUrl || gm?.avatarUrl || (isSelf ? user.avatarUrl : null),
            bannerUrl: gm?.bannerUrl,
            bannerColor: gm?.bannerColor,
            bio: gm?.bio,
            socialLinks: gm?.socialLinks,
            roles: gm?.roles,
            status: liveMemberStatus(p.id, gm?.status),
            customStatus: isSelf
              ? user?.customStatus ?? gm?.customStatus
              : gm?.customStatus,
            activity: isSelf ? user?.activity ?? gm?.activity : gm?.activity,
            activities: isSelf
              ? user?.activities ?? gm?.activities
              : gm?.activities,
            isBot,
            subtitle: presenceLabelTr(
              liveMemberStatus(p.id, gm?.status),
              isSelf ? user?.customStatus ?? gm?.customStatus : gm?.customStatus,
            ),
            onClick:
              isBot || p.id === DRACORD_BOT_USER_ID
                ? undefined
                : () => void openMemberDm(p.id, isBot),
            contextActions: actions.length ? actions : undefined,
          };
        })
      : [];

    const deniedOnlyMembers: MemberListGroup['members'] =
      canManageChannels && activeVoiceDeniedIds.length > 0
        ? activeVoiceDeniedIds
            .filter((id) => !voice.participants.some((p) => p.id === id))
            .map((id) => {
              const m = guildMembers.find((g) => g.id === id);
              return {
                id,
                displayName: m?.displayName ?? `Kullanıcı ${id.slice(0, 6)}`,
                avatarUrl: m?.avatarUrl,
                status: (m?.status ?? 'OFFLINE') as MemberListGroup['members'][number]['status'],
                customStatus: m?.customStatus,
                isBot: Boolean(m?.isBot),
                subtitle: m
                  ? presenceLabelTr(m.status, m.customStatus)
                  : 'Odaya girişi engelli',
                contextActions: [
                  {
                    id: 'allow-voice',
                    label: 'Ses odası engelini kaldır',
                    onSelect: () => void allowFromVoice(id),
                  },
                  ...(m && !m.isBot
                    ? [
                        {
                          id: 'dm',
                          label: 'Mesaj gönder',
                          onSelect: () => void openMemberDm(id, Boolean(m.isBot)),
                        } satisfies MemberListAction,
                      ]
                    : []),
                ],
              };
            })
        : [];

    return [
      {
        id: 'voice',
        label: inVoice ? 'Seste' : 'Çevrimiçi',
        members:
          voiceList.length > 0
            ? voiceList
            : user
              ? [
                  {
                    id: user.id,
                    displayName: user.displayName,
                    avatarUrl: user.avatarUrl,
                    status: liveMemberStatus(user.id, user.status),
                    customStatus: user.customStatus,
                    activity: user.activity,
                    activities: user.activities,
                    isBot: Boolean(user.isBot),
                    subtitle: presenceLabelTr(
                      liveMemberStatus(user.id, user.status),
                      user.customStatus,
                    ),
                    onClick: () => void openMemberDm(user.id, Boolean(user.isBot)),
                  },
                ]
              : [],
      },
      ...(deniedOnlyMembers.length > 0
        ? [
            {
              id: 'voice-denied',
              label: 'Odadan engellenenler',
              members: deniedOnlyMembers,
            } satisfies MemberListGroup,
          ]
        : []),
      {
        id: 'members',
        label: 'Üyeler',
        members: guildMembers.map((m) => {
          const isSelf = m.id === user?.id;
          const isBot = Boolean(m.isBot);
          const denied = activeVoiceDeniedIds.includes(m.id);
          const topRole = (m.roles ?? [])
            .filter((r) => r.name !== '@everyone')
            .sort((a, b) => b.position - a.position)[0];
          const actions: MemberListAction[] = [];
          actions.push({
            id: 'profile',
            label: 'Profili gör',
            onSelect: () => setProfileUser(m),
          });
          if (!isSelf && !isBot && m.id !== DRACORD_BOT_USER_ID) {
            actions.push({
              id: 'dm',
              label: 'Mesaj gönder',
              onSelect: () => void openMemberDm(m.id, isBot),
            });
            if (!friendIds.has(m.id)) {
              actions.push({
                id: 'friend',
                label: 'Arkadaşlık isteği gönder',
                onSelect: () => void sendFriendRequest(m.id),
              });
            }
            actions.push({
              id: 'block',
              label: 'Kullanıcıyı engelle',
              danger: true,
              onSelect: () => void blockMember(m.id),
            });
          }
          if (!isSelf && canManageChannels && (inVoice || isVoiceView)) {
            if (denied) {
              actions.push({
                id: 'allow-voice',
                label: 'Ses odası engelini kaldır',
                onSelect: () => void allowFromVoice(m.id),
              });
            } else {
              actions.push({
                id: 'deny-voice',
                label: 'Ses odasından engelle',
                danger: true,
                onSelect: () => void denyFromVoice(m.id),
              });
            }
          }
          if (!isSelf && canMoveMembers) {
            actions.push({
              id: 'move-voice',
              label: 'Ses kanalına taşı…',
              onSelect: () =>
                setMoveTargetUser({ id: m.id, displayName: m.displayName }),
            });
            if (inVoice || isVoiceView) {
              actions.push({
                id: 'disconnect-voice',
                label: 'Odadan ayır',
                onSelect: () => void disconnectFromVoice(m.id),
              });
            }
          }
          if (!isSelf && !isBot && canKickMembers) {
            actions.push({
              id: 'kick',
              label: 'Sunucudan at',
              danger: true,
              onSelect: () => void kickMember(m.id),
            });
          }
          if (!isSelf && !isBot && canBanMembers) {
            actions.push({
              id: 'ban',
              label: 'Yasakla',
              danger: true,
              onSelect: () => void banMember(m.id),
            });
          }
          if (!isSelf && !isBot && canModerateMembers) {
            actions.push({
              id: 'timeout',
              label: 'Timeout (10 dk)',
              danger: true,
              onSelect: () => void timeoutMember(m.id, 10),
            });
          }
          if (!isSelf && !isBot && isPlatformAdmin) {
            actions.push(...platformUserActions({ id: m.id, name: m.displayName }));
          }
          if (canManageRoles && !isBot) {
            for (const role of guildRoles.filter((r) => r.name !== '@everyone')) {
              const has = (m.roles ?? []).some((r) => r.id === role.id);
              actions.push({
                id: `role-${role.id}`,
                label: has ? `Rol kaldır: ${role.name}` : `Rol ver: ${role.name}`,
                onSelect: () => void toggleMemberRole(m.id, role.id, has),
              });
            }
          }
          return {
            id: m.id,
            displayName: m.displayName,
            username: m.username,
            avatarUrl: m.avatarUrl,
            avatarDecoration: m.avatarDecoration,
            bannerUrl: m.bannerUrl,
            bannerColor: m.bannerColor,
            bio: m.bio,
            socialLinks: m.socialLinks,
            roles: m.roles,
            status: liveMemberStatus(m.id, m.status),
            customStatus: isSelf ? user?.customStatus ?? m.customStatus : m.customStatus,
            activity: isSelf ? user?.activity ?? m.activity : m.activity,
            activities: isSelf ? user?.activities ?? m.activities : m.activities,
            isBot,
            roleColor: prefs.accessibility.roleColors ? topRole?.color : undefined,
            badges: (m.roles ?? [])
              .filter((r) => r.badgeKey && r.badgeKey !== 'none')
              .map((r) => ({
                id: r.id,
                badgeKey: r.badgeKey,
                color: r.color,
                label: r.name,
              })),
            subtitle: denied
              ? `Engelli · ${presenceLabelTr(liveMemberStatus(m.id, m.status), m.customStatus)}`
              : presenceLabelTr(liveMemberStatus(m.id, m.status), m.customStatus),
            onClick: () => setProfileUser(m),
            draggable:
              (isSelf && inVoice) ||
              (canMoveMembers && !isSelf && !m.isPlatformAdmin && !isBot),
            contextActions: actions.length ? actions : undefined,
          };
        }),
      },
    ];
  }, [
    user,
    inVoice,
    isVoiceView,
    voice.participants,
    guildMembers,
    guildRoles,
    openMemberDm,
    canManageChannels,
    canManageRoles,
    buildVoiceMemberActions,
    denyFromVoice,
    allowFromVoice,
    blockMember,
    friendIds,
    sendFriendRequest,
    toggleMemberRole,
    disconnectFromVoice,
    canMoveMembers,
    canKickMembers,
    canBanMembers,
    canModerateMembers,
    kickMember,
    banMember,
    timeoutMember,
    activeVoiceDeniedIds,
    liveMemberStatus,
    prefs.accessibility.roleColors,
  ]);

  const messagesWithRoleColors = useMemo(() => {
    let list = messages;
    if (prefs.accessibility.roleColors) {
      list = list.map((msg) => {
        const m = guildMembers.find((g) => g.id === msg.author.id);
        const topRole = (m?.roles ?? [])
          .filter((r) => r.name !== '@everyone')
          .sort((a, b) => b.position - a.position)[0];
        if (!topRole?.color) return msg;
        return {
          ...msg,
          author: { ...msg.author, bannerColor: topRole.color },
        };
      });
    }
    if (prefs.messaging.filterExplicit) {
      list = list.map((msg) => {
        const content = filterMessageContent(msg.content, true);
        const embeds = msg.embeds?.filter((e) => {
          const probe = [e.url, e.imageUrl, e.title, e.description]
            .filter(Boolean)
            .join(' ');
          return !isSuspiciousUrl(probe);
        });
        if (content === msg.content && embeds?.length === (msg.embeds?.length ?? 0)) {
          return msg;
        }
        return { ...msg, content, embeds };
      });
    }
    if (isForumView) {
      list = sortForumMessages(list, forumSort, forumTag);
    }
    return list;
  }, [
    messages,
    guildMembers,
    prefs.accessibility.roleColors,
    prefs.messaging.filterExplicit,
    isForumView,
    forumSort,
    forumTag,
  ]);

  const forumTags = useMemo(() => {
    if (!isForumView) return [] as string[];
    const set = new Set<string>();
    for (const m of messages) {
      for (const t of extractForumTags(m.content)) set.add(t);
    }
    return [...set].sort();
  }, [isForumView, messages]);

  const saveChannel = useCallback(async () => {
    if (!channelModal) return;
    const trimmed = channelName.trim();
    if (!trimmed) {
      setDmError('Kanal adı gerekli');
      return;
    }
    setBusy(true);
    setDmError(null);
    try {
      if (channelModal.mode === 'create') {
        const created = await client.createChannel(guildId, {
          name: trimmed,
          type: channelType,
          categoryId: channelModal.categoryId,
          gameKind: channelType === 'GAME' ? gameKind || 'billiards' : null,
          gameAppId: channelType === 'GAME' && gameKind === 'app' ? gameAppId : null,
          password: channelPasswordDraft.trim() || null,
        });
        if (channelType === 'VOICE' && channelLocked && !channelPasswordDraft.trim()) {
          await client.updateChannel(created.id, { locked: true });
        }
        await reload();
        setChannelModal(null);
        router.push(`/channels/${guildId}/${created.id}`);
      } else if (channelModal.channel) {
        const patch: {
          name: string;
          locked?: boolean;
          password?: string | null;
          deniedUserIds?: string[];
          permissionOverwrites?: Array<{
            id: string;
            type: 'role' | 'member';
            allow: string[];
            deny: string[];
          }> | null;
        } = { name: trimmed };
        const nextPassword = channelPasswordDraft.trim();
        if (nextPassword) patch.password = nextPassword;
        else if (!channelLocked) patch.password = null;
        if (channelModal.channel.type === 'VOICE') {
          patch.locked = channelLocked || Boolean(nextPassword);
          patch.deniedUserIds = channelDeniedIds;
        }
        patch.permissionOverwrites =
          channelOverwrites.length > 0 ? channelOverwrites : null;
        await client.updateChannel(channelModal.channel.id, patch);
        await reload();
        setChannelModal(null);
      }
    } catch (err) {
      setDmError(err instanceof Error ? err.message : 'Kanal kaydedilemedi');
    } finally {
      setBusy(false);
    }
  }, [
    channelModal,
    channelName,
    channelType,
    gameKind,
    channelLocked,
    channelPasswordDraft,
    channelDeniedIds,
    channelOverwrites,
    client,
    guildId,
    reload,
    router,
  ]);

  const saveServerSettings = useCallback(async () => {
    if (!serverNameDraft.trim()) {
      setServerError('Sunucu adı boş olamaz');
      return;
    }
    setBusy(true);
    setServerError(null);
    try {
      const updated = await client.updateGuild(guildId, { name: serverNameDraft.trim() });
      patchGuild(updated);
      setServerSettingsOpen(false);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Sunucu kaydedilemedi');
    } finally {
      setBusy(false);
    }
  }, [client, guildId, patchGuild, serverNameDraft]);

  const uploadGuildImage = useCallback(
    async (file: File, kind: 'icon' | 'banner') => {
      setBusy(true);
      setServerError(null);
      try {
        const uploaded = await client.uploadFile(file, kind === 'icon' ? 'avatars' : 'banners');
        const updated = await client.updateGuild(
          guildId,
          kind === 'icon' ? { iconUrl: uploaded.url } : { bannerUrl: uploaded.url },
        );
        patchGuild(updated);
      } catch (err) {
        setServerError(err instanceof Error ? err.message : 'Görsel yüklenemedi');
      } finally {
        setBusy(false);
      }
    },
    [client, guildId, patchGuild],
  );
  const createInvite = useCallback(async () => {
    const invite = await client.createInvite(guildId);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    setInviteUrl(`${origin}/invite/${invite.code}`);
    setServerMenuOpen(false);
  }, [client, guildId]);

  const runConfirm = useCallback(async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'channel') {
        const deletingId = confirm.channel.id;
        await client.deleteChannel(deletingId);
        setConfirm(null);
        setChannelModal(null);
        await reload();
        if (deletingId === channelId) {
          const fallback = channels.find((c) => c.id !== deletingId && c.type !== 'CATEGORY');
          if (fallback) router.push(`/channels/${guildId}/${fallback.id}`);
          else router.push('/channels/@me');
        }
      } else if (confirm.kind === 'category') {
        await client.deleteGuildCategory(guildId, confirm.category.id);
        setConfirm(null);
        setCategoryModal(null);
        await reload();
      } else {
        await client.deleteGuild(guildId);
        setConfirm(null);
        router.push('/channels/@me');
      }
    } finally {
      setBusy(false);
    }
  }, [confirm, client, reload, channelId, channels, guildId, router]);

  const saveCategory = useCallback(async () => {
    if (!categoryModal || !categoryName.trim()) return;
    setBusy(true);
    try {
      if (categoryModal.mode === 'create') {
        await client.createGuildCategory(guildId, categoryName.trim());
      } else if (categoryModal.category) {
        await client.updateGuildCategory(guildId, categoryModal.category.id, {
          name: categoryName.trim(),
        });
      }
      setCategoryModal(null);
      await reload();
    } catch (err) {
      setDmError(err instanceof Error ? err.message : 'Kategori kaydedilemedi');
    } finally {
      setBusy(false);
    }
  }, [categoryModal, categoryName, client, guildId, reload]);

  const searchGifs = useCallback(
    async (query: string) => {
      const list = await client.searchGifs(query);
      return list.map((g) => ({
        id: g.id,
        url: g.url,
        previewUrl: g.previewUrl,
        label: g.label,
      }));
    },
    [client],
  );

  const loadFeaturedGifs = useCallback(async () => {
    const list = await client.featuredGifs();
    return list.map((g) => ({
      id: g.id,
      url: g.url,
      previewUrl: g.previewUrl,
      label: g.label,
    }));
  }, [client]);

  const chatInputProps = {
    channelName: channel?.name,
    slowModeSec: channel?.slowModeSec,
    scheduler: isForumView ? null : scheduler,
    voiceMessages: isForumView || !channelId ? null : { client, channelId },
    placeholder: isForumView
      ? `Yeni gönderi · #${channel?.name ?? 'forum'}`
      : undefined,
    onSend: (text: string, meta?: { replyToId?: string }) => {
      const trimmed = text.trim();
      if (
        !meta?.replyToId &&
        !isForumView &&
        (/^@threads\b/i.test(trimmed) || /^\/threads\b/i.test(trimmed))
      ) {
        handleThreadsCommand(trimmed);
        return;
      }
      void sendMessage(
        text,
        undefined,
        meta?.replyToId ? { replyToId: meta.replyToId } : undefined,
      ).then((msg) => {
        setReplyTo(null);
        if (isForumView && msg && !meta?.replyToId) {
          setThreadRoot(msg);
        }
      });
    },
    onAttachFiles: (files: FileList | File[]) => void sendWithAttachments(files),
    onSendMedia: (payload: Parameters<typeof sendMedia>[0]) => void sendMedia(payload),
    onPollClick: () => setPollOpen(true),
    onHeadingClick: isForumView
      ? undefined
      : () => {
          setHeadingText('');
          setHeadingOpen(true);
        },
    onTyping: notifyTyping,
    replyTo: isForumView ? null : replyTo,
    onCancelReply: () => setReplyTo(null),
    searchGifs,
    loadFeaturedGifs,
    mentionUsers,
    mentionChannels,
    botSlashCommands: botSlashCommands.length ? botSlashCommands : undefined,
    spellCheck: prefs.messaging.spellcheck,
    uploadStickerFile: async (file: File) => {
      const uploaded = await client.uploadFile(file, 'stickers');
      return { url: uploaded.url, contentType: uploaded.contentType };
    },
  };

  if (loading && !guild) {
    return (
      <AppShell guilds={guilds} activeGuildId={guildId} onGuildsChanged={() => void reload()}>
        <div className="flex flex-1 min-h-0 min-w-0">
          <GuildNavSkeleton className="hidden md:flex" />
          <ChatSkeleton />
        </div>
      </AppShell>
    );
  }

  const serverName = guild?.name ?? 'Sunucu';

  const renderSidebar = () => (
    <ChannelSidebar
      serverName={serverName}
      serverBannerUrl={guild?.bannerUrl || '/guild-banner-default.webp'}
      categories={categories}
      threadsSection={null}
      onServerHeaderClick={() => setServerMenuOpen(true)}
      onVoiceMemberClick={(userId) => {
        const m = guildMembers.find((g) => g.id === userId);
        if (m) {
          setProfileUser(m);
          return;
        }
        const fromVoice = Object.values(voiceMembersByChannel)
          .flat()
          .find((v) => v.id === userId);
        if (fromVoice) {
          setProfileUser({
            id: fromVoice.id,
            displayName: fromVoice.displayName,
            avatarUrl: fromVoice.avatarUrl,
            isBot: fromVoice.isBot,
          } as PublicUser);
        }
      }}
      className={cn(
        'h-full w-full md:w-72',
        guildSkin?.sidebarTint && 'bg-(--guild-sidebar-tint)',
      )}
      userPanel={{
        displayName: user?.displayName ?? 'Kullanıcı',
        username: user?.username ?? null,
        avatarUrl: user?.avatarUrl,
        avatarDecoration: user?.avatarDecoration,
        status: liveMemberStatus(user?.id ?? '', user?.status) || user?.status || 'ONLINE',
        customStatus: user?.customStatus ?? null,
        activity: user?.activity ?? null,
        activities: user?.activities ?? null,
        muted: inVoice ? voice.muted : undefined,
        deafened: inVoice ? voice.deafened : undefined,
        noiseCancellation: voice.noiseCancellation,
        noiseNote: voice.noiseNote,
        voiceConnected: inVoice,
        voiceChannelName: voiceChannel?.name ?? null,
        pushToTalkHeld: inVoice && voice.pushToTalk ? voice.pttHeld : null,
        voiceServerName: guild?.name ?? null,
        voiceLatencyMs: inVoice ? voice.latencyMs : null,
        serverLatencyMs: inVoice ? voice.serverLatencyMs : null,
        selfMenuActions: user
          ? [
              {
                id: 'profile',
                label: 'Profil',
                onSelect: () => router.push('/settings/profile'),
              },
              {
                id: 'settings',
                label: 'Kullanıcı ayarları',
                onSelect: () => router.push('/settings'),
              },
              {
                id: 'voice',
                label: 'Ses ve görüntü ayarları',
                onSelect: () => router.push('/settings/voice'),
              },
              {
                id: 'status',
                label: 'Durumu değiştir',
                onSelect: () => router.push('/settings/profile'),
              },
              {
                id: 'copy-id',
                label: 'Kullanıcı ID’sini kopyala',
                onSelect: () => {
                  void navigator.clipboard.writeText(user.id).catch(() => undefined);
                },
              },
            ]
          : undefined,
        cameraOn: inVoice ? voice.cameraEnabled : false,
        screenSharing: inVoice ? voice.screenSharing : false,
        onToggleCamera: inVoice ? () => void voice.toggleCamera() : undefined,
        onToggleScreenShare:
          inVoice &&
          voiceChannel?.type !== 'GAME' &&
          voiceChannel?.type !== 'WATCH_PARTY'
            ? () => void voice.toggleScreenShare()
            : undefined,
        onActivitiesClick: inVoice
          ? () => setActivitiesPickerOpen(true)
          : undefined,
        screenShareViewControl:
          inVoice &&
          (Boolean(voice.activeScreenShare) || voice.screenShareViewPaused) &&
          voice.availableScreenShares.length > 0
            ? {
                paused: voice.screenShareViewPaused,
                onToggle: () =>
                  voice.screenShareViewPaused
                    ? voice.resumeScreenShareView()
                    : voice.pauseScreenShareView(),
              }
            : null,
        micVolume: voice.audioSettings.micVolume,
        outputVolume: voice.audioSettings.outputVolume,
        inputDeviceId: voice.audioSettings.inputDeviceId,
        outputDeviceId: voice.audioSettings.outputDeviceId,
        inputDevices: voice.audioInputDevices.map((d) => ({
          deviceId: d.deviceId,
          label: d.label || `Mikrofon (${d.deviceId.slice(0, 8)})`,
        })),
        outputDevices: voice.audioOutputDevices.map((d) => ({
          deviceId: d.deviceId,
          label: d.label || `Hoparlör (${d.deviceId.slice(0, 8)})`,
        })),
        onSettingsClick: () => router.push('/settings'),
        onVoiceSettingsClick: () => router.push('/settings/voice'),
        onProfileClick: () => router.push('/settings/profile'),
        onStatusChange: (status, customStatus) => {
          const share =
            prefs.privacy.shareActivityStatus !== false &&
            prefs.activity.displayActivity !== false;
          void client
            .updatePresence({
              status,
              customStatus: share ? customStatus : null,
            })
            .then((me) => setUser(me))
            .catch(() => undefined);
        },
        onMicClick:
          inVoice && voice.voiceChannelId !== guild?.afkChannelId
            ? () => void voice.toggleMute()
            : undefined,
        onHeadphonesClick:
          inVoice && voice.voiceChannelId !== guild?.afkChannelId
            ? () => void voice.toggleDeafen()
            : undefined,
        onNoiseClick: inVoice ? () => void voice.toggleNoiseCancellation() : undefined,
        onMicVolumeChange: (v) => voice.setMicVolume(v),
        onOutputVolumeChange: (v) => voice.setOutputVolume(v),
        onInputDeviceChange: (id) => void voice.setInputDevice(id),
        onOutputDeviceChange: (id) => void voice.setOutputDevice(id),
        onAudioMenuOpen: () => {
          void voice.refreshAudioDevices(true);
        },
        onVoiceReturnClick: () => {
          if (voice.voiceChannelId && voice.voiceGuildId) {
            router.push(`/channels/${voice.voiceGuildId}/${voice.voiceChannelId}`);
          }
        },
        onVoiceDisconnectClick: () => {
          leaveVoiceAndMaybeNavigate();
        },
      }}
      headerExtra={
        <GuildQuickActions
          onInvite={() => void createInvite()}
          actions={[
            { id: 'events', icon: 'event', label: 'Etkinlikler', onClick: () => setEventsOpen(true) },
            { id: 'levels', icon: 'military_tech', label: 'Seviyeler', onClick: () => setLevelsOpen(true) },
            { id: 'giveaways', icon: 'redeem', label: 'Çekilişler', onClick: () => setGiveawaysOpen(true) },
            { id: 'lfg', icon: 'group_add', label: 'Takım ara', onClick: () => setLfgOpen(true) },
            { id: 'tournaments', icon: 'emoji_events', label: 'Turnuvalar', onClick: () => setTournamentsOpen(true) },
            { id: 'tickets', icon: 'support_agent', label: 'Destek talebi', onClick: () => setTicketsOpen(true) },
            { id: 'subscriptions', icon: 'workspace_premium', label: 'Abonelikler', onClick: () => setSubsOpen(true) },
            { id: 'boost', icon: 'diamond', label: 'Sunucu Takviyeleri', accent: true, onClick: () => router.push(`/guilds/${guildId}/boost`) },
          ]}
        />
      }
    />
  );

  return (
    <AppShell
      guilds={guilds}
      activeGuildId={guildId}
      onGuildsChanged={() => void reload()}
    >
      {guild ? (
        <GuildOnboardingModal
          key={guildId}
          client={client}
          guildId={guildId}
          guildName={guild.name}
          channelName={(id) => channels.find((c) => c.id === id)?.name}
          onDone={(r) => {
            const first = r?.suggestedChannelIds[0];
            if (first && first !== channelId) router.push(`/channels/${guildId}/${first}`);
          }}
        />
      ) : null}
      <div
        className={cn(
          'contents',
          guildSkin?.density === 'compact' && '[&_.font-body-md]:text-[13px]',
        )}
        style={
          {
            ...(guildSkin?.accent
              ? { ['--color-primary-container' as string]: guildSkin.accent }
              : {}),
            ...(guildSkin?.sidebarTint
              ? { ['--guild-sidebar-tint' as string]: guildSkin.sidebarTint }
              : {}),
          } as CSSProperties
        }
      >
      {moveNotice && (
        <div role="status" className="fixed top-14 left-1/2 -translate-x-1/2 z-90 max-w-md w-[min(100%-2rem,28rem)] rounded-xl bg-surface-container-high border border-primary/40 text-on-surface px-space-md py-space-sm shadow-float flex items-start gap-space-sm">
          <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5 text-primary">campaign</span>
          <p className="font-body-sm flex-1 min-w-0">{moveNotice}</p>
        </div>
      )}
      {dmError && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-90 max-w-md w-[min(100%-2rem,28rem)] rounded-xl bg-error/15 border border-error/40 text-error px-space-md py-space-sm shadow-float flex items-start gap-space-sm">
          <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">error</span>
          <p className="font-body-sm flex-1 min-w-0">{dmError}</p>
          <button
            type="button"
            className="font-label-sm underline shrink-0"
            onClick={() => setDmError(null)}
          >
            Kapat
          </button>
        </div>
      )}
      {voice.error && !voice.voiceChannelId && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-90 max-w-md w-[min(100%-2rem,28rem)] rounded-xl bg-error/15 border border-error/40 text-error px-space-md py-space-sm shadow-float flex items-start gap-space-sm">
          <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">mic_off</span>
          <p className="font-body-sm flex-1 min-w-0">{voice.error}</p>
        </div>
      )}
      {voice.voiceOnOtherTab && voice.voiceChannelId && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-90 max-w-lg w-[min(100%-2rem,32rem)] rounded-xl bg-surface-container-high border border-primary-container/40 text-on-surface px-space-md py-space-sm shadow-float flex items-center gap-space-sm">
          <span className="material-symbols-outlined text-primary-container text-[20px]">
            {voice.voiceElsewherePlatform === 'desktop'
              ? 'desktop_windows'
              : voice.voiceElsewherePlatform === 'mobile'
                ? 'smartphone'
                : 'tab'}
          </span>
          <p className="font-body-sm flex-1 min-w-0">
            {voice.voiceElsewherePlatform === 'desktop'
              ? 'Ses masaüstü uygulamasında açık.'
              : voice.voiceElsewherePlatform === 'mobile'
                ? 'Ses mobil uygulamada açık.'
                : voice.voiceElsewherePlatform === 'web'
                  ? 'Ses başka sekmede açık.'
                  : 'Ses başka bir cihazda açık.'}{' '}
            Buraya almak için tıkla.
          </p>
          <button
            type="button"
            className="h-8 px-space-sm rounded-lg bg-primary-container text-on-primary-container font-label-sm shrink-0"
            onClick={() => {
              void voice.reclaimVoice();
            }}
          >
            Buraya al
          </button>
        </div>
      )}
      <div className="hidden md:flex h-full min-h-0 shrink-0 overflow-visible relative z-20">
        {renderSidebar()}
      </div>

      <MobileDrawer
        open={channelsOpen}
        onClose={() => setChannelsOpen(false)}
        side="left"
        title={serverName}
      >
        {renderSidebar()}
      </MobileDrawer>

      <button
        type="button"
        className="hidden fixed bottom-20 left-3 z-40 h-11 w-11 rounded-full bg-surface-container-high text-on-surface shadow-float items-center justify-center border border-surface-container-highest"
        aria-label="Kanallar"
        onClick={() => setChannelsOpen(true)}
        style={
          channelsOpen ||
          (!isVoiceView && !isActivityView && !channelPending && !channelMissing)
            ? { display: 'none' }
            : undefined
        }
      >
        <span className="material-symbols-outlined text-[22px]">tag</span>
      </button>

      {channel && channelLockedForMe ? (
        <div className="flex min-w-0 flex-1 flex-col bg-surface-container">
          <div className="flex h-12 items-center px-space-md md:hidden">
            <button type="button" aria-label="Kanallar" onClick={() => setChannelsOpen(true)}>
              <span className="material-symbols-outlined">menu</span>
            </button>
          </div>
          <ChannelPasswordForm
            key={channel.id}
            className="flex-1"
            channel={channel}
            onUnlock={async (pwd) => {
              const opened = await client.unlockChannel(channel.id, pwd);
              await reload();
              if (opened.type !== 'TEXT' && opened.type !== 'FORUM') await joinVoiceChannel(opened);
            }}
          />
        </div>
      ) : isActivityView && channel ? (
        <ActivityChannelView
          guildId={guildId}
          channel={channel}
          className="flex-1 min-w-0 min-h-0"
          onOpenChannels={() => setChannelsOpen(true)}
          chatOpen={chatOpen}
          participantsOpen={participantsOpen}
          chatPanelWidth={voiceChatWidth}
          onChatPanelWidthChange={setVoiceChatWidth}
          participantsPanelWidth={voicePartsWidth}
          onParticipantsPanelWidthChange={setVoicePartsWidth}
          onToggleChat={() => {
            setChatOpen((v) => {
              const next = !v;
              if (next) {
                if (
                  typeof window !== 'undefined' &&
                  window.matchMedia('(max-width: 767px)').matches
                ) {
                  setParticipantsOpen(false);
                }
                if (!voiceChatChannelId) {
                  const text = channels.find((c) => c.type === 'TEXT');
                  if (text) setVoiceChatChannelId(text.id);
                }
              }
              return next;
            });
          }}
          onToggleParticipants={() => {
            setParticipantsOpen((v) => {
              const next = !v;
              if (
                next &&
                typeof window !== 'undefined' &&
                window.matchMedia('(max-width: 767px)').matches
              ) {
                setChatOpen(false);
              }
              return next;
            });
          }}
          chatPanel={
            chatOpen ? (
              <VoiceSideChat
                guildId={guildId}
                textChannels={channels.filter((c) => c.type === 'TEXT')}
                channelId={voiceChatChannelId}
                onChannelIdChange={setVoiceChatChannelId}
                onClose={() => setChatOpen(false)}
                dmTargets={voiceDmTargets}
                onSelectDm={(userId) => {
                  const m = guildMembers.find((g) => g.id === userId);
                  void openMemberDm(userId, m?.isBot);
                }}
              />
            ) : undefined
          }
          participantsPanel={
            participantsOpen ? (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex items-center justify-between gap-2 border-b border-surface-container-high px-space-md py-space-sm">
                  <p className="font-label-sm uppercase tracking-wide text-outline">
                    Odadakiler
                  </p>
                  <button
                    type="button"
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-outline hover:bg-surface-container"
                    aria-label="Üyeleri kapat"
                    onClick={() => setParticipantsOpen(false)}
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
                <ul className="flex-1 space-y-space-sm overflow-y-auto p-space-sm">
                  {voice.participants.map((p) => {
                    const isLocal = p.id === user?.id;
                    const m = guildMembers.find((g) => g.id === p.id);
                    const avatarUrl =
                      p.avatarUrl || m?.avatarUrl || (isLocal ? user?.avatarUrl : null);
                    const vol = voice.participantVolumes[p.id] ?? 100;
                    return (
                      <li
                        key={p.id}
                        className="box-border w-full rounded-lg bg-surface-container px-space-sm py-space-sm"
                      >
                        {p.camera ? (
                          <div className="mb-space-xs aspect-video w-full overflow-hidden rounded-md bg-black">
                            <video
                              ref={(el) => voice.setCameraVideoElement(p.id, el)}
                              className="h-full w-full object-cover"
                              playsInline
                              autoPlay
                              muted
                            />
                          </div>
                        ) : null}
                        <div className="flex min-w-0 items-center gap-space-sm">
                          <Avatar
                            displayName={p.displayName}
                            imageUrl={avatarUrl}
                            size="sm"
                            statusRing={false}
                          />
                          <span className="min-w-0 flex-1 truncate font-body-sm text-on-surface">
                            {p.displayName}
                            {isLocal ? ' (sen)' : ''}
                          </span>
                          {p.muted && (
                            <span className="material-symbols-outlined text-[16px] text-error">
                              mic_off
                            </span>
                          )}
                          {p.camera && (
                            <span className="material-symbols-outlined text-[16px] text-primary-container">
                              videocam
                            </span>
                          )}
                        </div>
                        {!isLocal && (
                          <label className="mt-space-xs flex items-center gap-space-xs">
                            <span className="material-symbols-outlined text-[16px] text-outline">
                              {vol === 0 ? 'volume_off' : 'volume_up'}
                            </span>
                            <VolumeSlider
                              value={vol}
                              aria-label={`${p.displayName} ses`}
                              onChange={(v) => voice.setParticipantVolume(p.id, v)}
                            />
                            <span className="w-7 text-right font-label-sm tabular-nums text-outline">
                              {vol}
                            </span>
                          </label>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="max-h-[45%] min-h-0 overflow-y-auto border-t border-surface-container-high">
                  <MemberList groups={memberGroups} className="w-full" />
                </div>
              </div>
            ) : undefined
          }
        />
      ) : showingVoiceStage ? (
        <div className="flex flex-1 min-w-0 min-h-0 flex-col">
          <VoiceStage
          annotations={inVoiceInThisGuild && annotSharer ? annotations : null}
          captions={inVoiceInThisGuild ? captions : null}
          channelName={channel?.name ?? voiceChannel?.name ?? 'Ses'}
          voiceStatus={voice.voiceChannelId ? voiceStatuses[voice.voiceChannelId] ?? null : null}
          canEditVoiceStatus={inVoiceInThisGuild && Boolean(voice.voiceChannelId)}
          gameLayer={
            !games.openSession && mahalleOpen && inVoiceInThisGuild && user ? (
              <SpatialRoom
                spatial={spatial}
                meId={user.id}
                people={voice.participants.map((p) => ({ id: p.id, displayName: p.displayName, avatarUrl: p.avatarUrl, speaking: p.speaking, muted: p.muted }))}
                onClose={() => setMahalleOpen(false)}
              />
            ) : games.openSession ? (
              <GameFrame
                client={client}
                session={games.openSession}
                platform="web"
                apiBase={client.apiBaseUrl}
                resolveParticipant={(id) => {
                  const m = guildMembers.find((g) => g.id === id);
                  return { id, displayName: m?.displayName ?? 'Oyuncu', avatarUrl: m?.avatarUrl ?? null };
                }}
                onClose={(o) => void games.close(o)}
                onInvite={() => void createInvite()}
                onSetStatus={(t) => {
                  if (voice.voiceChannelId) void setVoiceStatus(voice.voiceChannelId, t);
                }}
              />
            ) : null
          }
          controlsExtra={
            inVoiceInThisGuild ? (
              <>
              <GamesLauncherButton
                loadCatalog={() => client.getGameCatalog()}
                sessions={games.sessions}
                openSessionId={games.openSession?.id}
                platform="web"
                onStart={(id) => void games.start(id)}
                onJoin={(id) => void games.join(id)}
                onReopen={(id) => void games.join(id)}
                error={games.error}
              />
              <SoundboardButton
                sounds={soundboard.sounds}
                onPlay={soundboard.play}
                guildId={guildId}
                canManage={canManageGuild}
                manageClient={client}
                onChanged={() => void soundboard.reload()}
                disabled={voice.deafened}
              />
              <CaptionsButton ctl={captions} />
              <MahalleButton open={mahalleOpen} active={spatial.enabled} onToggle={() => setMahalleOpen((v) => !v)} />
              </>
            ) : null
          }
          onSaveVoiceStatus={async (status) => {
            if (!voice.voiceChannelId) return;
            const res = await setVoiceStatus(voice.voiceChannelId, status);
            return res.ok ? res : { ...res, error: voiceStatusErrorMessage(res.error) };
          }}
          onOpenChannels={() => setChannelsOpen(true)}
          participants={voice.participants.map((p) => {
            const m = guildMembers.find((g) => g.id === p.id);
            const inAfk =
              Boolean(guild?.afkChannelId) &&
              voice.voiceChannelId === guild?.afkChannelId;
            return {
              ...p,
              avatarUrl:
                p.avatarUrl || m?.avatarUrl || (p.id === user?.id ? user.avatarUrl : null),
              displayName: p.displayName || m?.displayName || p.id,
              isBot: Boolean(p.isBot || m?.isBot),
              muted: inAfk ? true : p.muted,
              speaking: inAfk ? false : p.speaking,
              deafened: inAfk ? true : voice.deafened && p.id === user?.id,
            };
          })}
          localParticipantId={user?.id}
          participantVolumes={voice.participantVolumes}
          onParticipantVolumeChange={voice.setParticipantVolume}
          screenShareVolumes={voice.screenShareVolumes}
          onScreenShareVolumeChange={voice.setScreenShareVolume}
          onCameraVideoRef={voice.setCameraVideoElement}
          rtcConnected={voice.connected}
          muted={voice.muted}
          deafened={voice.deafened}
          cameraEnabled={voice.cameraEnabled}
          screenSharing={voice.screenSharing}
          screenShare={
            voice.activeScreenShare
              ? {
                  identity: voice.activeScreenShare.identity,
                  displayName: voice.activeScreenShare.displayName,
                  isLocal: voice.activeScreenShare.isLocal,
                  videoRef: voice.setScreenVideoElement,
                  getStatsReport: voice.getScreenShareStats,
                }
              : null
          }
          screenShares={voice.availableScreenShares}
          screenShareViewPaused={voice.screenShareViewPaused}
          onPauseScreenShareView={voice.pauseScreenShareView}
          onResumeScreenShareView={voice.resumeScreenShareView}
          screenShareViewQuality={voice.audioSettings.screenShareViewQuality}
          screenShareViewQualityOptions={SCREEN_SHARE_VIEW_QUALITY_PRESETS.map((id) => ({
            value: id,
            label: SCREEN_SHARE_VIEW_QUALITY_SPECS[id].label,
          }))}
          onScreenShareViewQualityChange={(q) =>
            voice.setScreenShareViewQuality(q as ScreenShareViewQualityId)
          }
          onFocusScreenShare={voice.focusScreenShare}
          remoteControl={remote.remoteControl}
          onRequestRemoteControl={remote.requestRemoteControl}
          onAcceptRemoteControl={remote.acceptRemoteControl}
          onRejectRemoteControl={remote.rejectRemoteControl}
          onStopRemoteControl={remote.stopRemoteControl}
          onRemoteControlPointer={remote.sendRemoteControlPointer}
          onRemoteControlKey={remote.sendRemoteControlKey}
          participantsDrawerOpen={participantsOpen}
          chatDrawerOpen={chatOpen}
          chatPanelWidth={voiceChatWidth}
          onChatPanelWidthChange={setVoiceChatWidth}
          participantsPanelWidth={voicePartsWidth}
          onParticipantsPanelWidthChange={setVoicePartsWidth}
          onToggleMute={() => void voice.toggleMute()}
          onToggleDeafen={() => void voice.toggleDeafen()}
          onToggleCamera={() => void voice.toggleCamera()}
          onToggleScreenShare={
            voiceInActivityChannel
              ? undefined
              : () => void voice.toggleScreenShare()
          }
          onLeave={() => {
            leaveVoiceAndMaybeNavigate();
          }}
          onToggleParticipants={() => {
            setParticipantsOpen((v) => {
              const next = !v;
              if (next && typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
                setChatOpen(false);
              }
              return next;
            });
          }}
          onToggleChat={() => {
            setChatOpen((v) => {
              const next = !v;
              if (next) {
                if (typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches) {
                  setParticipantsOpen(false);
                }
                if (!voiceChatChannelId) {
                  const text = channels.find((c) => c.type === 'TEXT');
                  if (text) setVoiceChatChannelId(text.id);
                }
              }
              return next;
            });
          }}
          stageOverlay={
            voice.error || voice.audioPlaybackBlocked ? (
              <div className="flex flex-col gap-space-sm px-space-md items-center">
                {voice.error && <p className="text-error font-body-sm">{voice.error}</p>}
                {voice.audioPlaybackBlocked && (
                  <button
                    type="button"
                    onClick={() => void voice.unlockAudio()}
                    className="h-10 px-space-md rounded-xl bg-primary-container text-on-primary-container font-label-md"
                  >
                    Ses için dokun
                  </button>
                )}
              </div>
            ) : undefined
          }
          participantsPanel={
            participantsOpen ? (
              <div className="flex flex-col h-full min-h-0">
                <div className="px-space-md py-space-sm border-b border-surface-container-high flex items-center justify-between gap-2">
                  <p className="font-label-sm text-outline uppercase tracking-wide">Sestekiler</p>
                  <button
                    type="button"
                    className="h-7 w-7 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container"
                    aria-label="Üyeleri kapat"
                    onClick={() => setParticipantsOpen(false)}
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
                <ul className="flex-1 overflow-y-auto p-space-sm space-y-space-sm">
                  {voice.participants.map((p) => {
                    const isLocal = p.id === user?.id;
                    const m = guildMembers.find((g) => g.id === p.id);
                    const avatarUrl =
                      p.avatarUrl || m?.avatarUrl || (isLocal ? user?.avatarUrl : null);
                    const vol = voice.participantVolumes[p.id] ?? 100;
                    return (
                      <li
                        key={p.id}
                        className="w-full rounded-lg bg-surface-container px-space-sm py-space-sm box-border"
                      >
                        <div className="flex items-center gap-space-sm min-w-0">
                          <Avatar
                            displayName={p.displayName}
                            imageUrl={avatarUrl}
                            size="sm"
                            statusRing={false}
                          />
                          <span className="font-body-sm text-on-surface truncate flex-1">
                            {p.displayName}
                            {isLocal ? ' (sen)' : ''}
                          </span>
                          {p.muted && (
                            <span className="material-symbols-outlined text-[16px] text-error">
                              mic_off
                            </span>
                          )}
                          {p.camera && (
                            <span className="material-symbols-outlined text-[16px] text-primary-container">
                              videocam
                            </span>
                          )}
                        </div>
                        {!isLocal && (
                          <label className="mt-space-xs flex items-center gap-space-xs">
                            <span className="material-symbols-outlined text-[16px] text-outline">
                              {vol === 0 ? 'volume_off' : 'volume_up'}
                            </span>
                            <VolumeSlider
                              value={vol}
                              aria-label={`${p.displayName} ses`}
                              onChange={(v) => voice.setParticipantVolume(p.id, v)}
                            />
                            <span className="font-label-sm text-outline w-7 text-right tabular-nums">
                              {vol}
                            </span>
                          </label>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="border-t border-surface-container-high min-h-0 max-h-[45%] overflow-y-auto">
                  <MemberList groups={memberGroups} className="w-full" />
                </div>
              </div>
            ) : undefined
          }
          chatPanel={
            chatOpen ? (
              <VoiceSideChat
                guildId={guildId}
                textChannels={channels.filter((c) => c.type === 'TEXT')}
                channelId={voiceChatChannelId}
                onChannelIdChange={setVoiceChatChannelId}
                onClose={() => setChatOpen(false)}
                dmTargets={voiceDmTargets}
                onSelectDm={(userId) => {
                  const m = guildMembers.find((g) => g.id === userId);
                  void openMemberDm(userId, m?.isBot);
                }}
              />
            ) : undefined
          }
        />
          <MusicPlayerBar
            guildId={guildId}
            textChannelId={channels.find((c) => c.type === 'TEXT')?.id ?? null}
            variant="stage"
          />
        </div>
      ) : channelPending ? (
        <ChatSkeleton />
      ) : channelsEmpty || navError ? (
        <div className="flex flex-1 min-w-0 min-h-0 flex-col items-center justify-center gap-3 bg-surface px-4 text-center">
          <p className="font-body-md text-outline">
            {navError ?? 'Bu sunucuda görüntülenebilir kanal yok.'}
          </p>
          <button
            type="button"
            className="h-9 px-space-md rounded-lg bg-primary-container text-on-primary-container font-label-md"
            onClick={() => void reload()}
          >
            Yeniden dene
          </button>
        </div>
      ) : channelMissing ? (
        <div className="flex flex-1 min-w-0 min-h-0 items-center justify-center bg-surface text-outline font-body-md">
          Kanal bulunamadı.
        </div>
      ) : isVoiceView ? (
        <div className="flex flex-1 min-w-0 min-h-0 flex-col bg-surface items-center justify-center gap-space-md p-space-lg">
          <span className="material-symbols-outlined text-[48px] text-primary-container">volume_up</span>
          <p className="font-headline-md text-on-surface">{channel?.name}</p>
          <p className="font-body-sm text-on-surface-variant text-center max-w-sm">
            {isConnecting
              ? 'Bu ses kanalına bağlanıyorsun…'
              : inVoice && voice.voiceChannelId !== channelId
                ? `Şu an #${voiceChannel?.name ?? 'başka bir kanal'}da bağlısın. Bu kanala geçmek için katıl.`
                : 'Bu ses kanalına katılmak için aşağıdaki butonu kullan.'}
          </p>
          {voice.error && <p className="text-error font-body-sm">{voice.error}</p>}
          {dmError && <p className="text-error font-body-sm">{dmError}</p>}
          {!isConnecting && channel && (
            <button
              type="button"
              className="h-10 px-space-md rounded-lg bg-primary-container text-on-primary-container"
              onClick={() => selectChannel(channel)}
            >
              {inVoice && voice.voiceChannelId !== channelId ? 'Bu kanala geç' : 'Kanala katıl'}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-1 min-w-0 min-h-0 flex-col bg-surface">
          <header className="@container h-12 px-space-md flex items-center gap-space-sm border-b border-surface-container-high shadow-bar shrink-0">
            <button
              type="button"
              className="md:hidden h-8 w-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
              aria-label="Kanallar"
              onClick={() => setChannelsOpen(true)}
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <span
              className={
                isForumView
                  ? 'material-symbols-outlined text-[20px] text-outline'
                  : 'text-outline font-headline-md'
              }
            >
              {isForumView ? 'forum' : '#'}
            </span>
            <span className="font-headline-md text-headline-md text-on-surface truncate min-w-0">
              {channel?.name ?? 'kanal'}
            </span>
            {isForumView && (
              <span className="font-label-sm text-outline shrink-0">Forum</span>
            )}
            {isForumView && (
              <div className="flex items-center gap-1 ml-2 min-w-0">
                <SearchableSelect
                  value={forumSort}
                  onChange={(v) => setForumSort(v as ForumSort)}
                  aria-label="Sıralama"
                  className="min-w-32! sm:min-w-36!"
                  options={[
                    { value: 'newest', label: 'En yeni' },
                    { value: 'oldest', label: 'En eski' },
                    { value: 'pinned', label: 'Sabitlenenler önce' },
                  ]}
                />
                <SearchableSelect
                  value={forumTag ?? ''}
                  onChange={(v) => setForumTag(v || null)}
                  aria-label="Etiket"
                  className="min-w-28! sm:min-w-36! max-w-40"
                  options={[
                    { value: '', label: 'Tüm etiketler' },
                    ...forumTags.map((tag) => ({ value: tag, label: `#${tag}` })),
                  ]}
                />
              </div>
            )}
            {prefs.developer.developerMode && (
              <>
                <button
                  type="button"
                  title="Kanal ID kopyala"
                  className="h-8 px-2 rounded-lg text-outline hover:bg-surface-container font-label-sm"
                  onClick={() => void navigator.clipboard.writeText(channelId)}
                >
                  #ID
                </button>
                <button
                  type="button"
                  title="Sunucu ID kopyala"
                  className="h-8 px-2 rounded-lg text-outline hover:bg-surface-container font-label-sm"
                  onClick={() => void navigator.clipboard.writeText(guildId)}
                >
                  G-ID
                </button>
              </>
            )}
            {prefs.billing.nitroPlan !== 'none' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary-container/30 text-primary-container font-label-sm">
                NITRO
              </span>
            )}
            {channel && !isForumView && (() => {
              if (catchupAnchor.current.channelId !== channel.id) {
                catchupAnchor.current = {
                  channelId: channel.id,
                  after: channel.lastReadMessageId ?? null,
                  unread: channel.unreadCount ?? 0,
                  at: new Date().toISOString(),
                };
              }
              return (
                <CatchupButton
                  client={client}
                  channelId={channel.id}
                  afterMessageId={catchupAnchor.current.after}
                  unreadCount={catchupAnchor.current.unread}
                  openedAt={catchupAnchor.current.at}
                  onJump={(id) => router.push(`/channels/${guildId}/${channel.id}?around=${id}`)}
                  className="ml-auto"
                />
              );
            })()}
            <button
              type="button"
              className={cn(
                'h-8 w-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface',
                (!channel || isForumView) && 'ml-auto',
              )}
              aria-label="Mesajlarda ara (Ctrl+F)"
              onClick={() => openMessageSearch()}
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
            </button>
            <button
              type="button"
              className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
              aria-label="Sabitlenen mesajlar"
              onClick={() => setPinsOpen((v) => !v)}
            >
              <span className="material-symbols-outlined text-[18px]">push_pin</span>
            </button>
            {channel && !isForumView ? (
              <>
                <button
                  type="button"
                  className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                  aria-label="Medya galerisi"
                  title="Görseller, videolar ve dosyalar"
                  onClick={() => setGalleryOpen(true)}
                >
                  <span className="material-symbols-outlined text-[18px]">photo_library</span>
                </button>
                <button
                  type="button"
                  className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                  aria-label="Beyaz tahta"
                  title="Ortak beyaz tahta"
                  onClick={() => setBoardOpen(true)}
                >
                  <span className="material-symbols-outlined text-[18px]">draw</span>
                </button>
                <button
                  type="button"
                  className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                  aria-label="Pano"
                  title="Görev panosu"
                  onClick={() => setKanbanOpen(true)}
                >
                  <span className="material-symbols-outlined text-[18px]">view_kanban</span>
                </button>
                <button
                  type="button"
                  className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                  aria-label="Odak zamanlayıcısı"
                  title="Ortak odak zamanlayıcısı (Pomodoro)"
                  onClick={() => setFocusOpen(true)}
                >
                  <span className="material-symbols-outlined text-[18px]">timer</span>
                </button>
              </>
            ) : null}
            {!isForumView && (
              <button
                type="button"
                className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                aria-label="Son threadler"
                title="Son threadler (@threads)"
                onClick={() => openThreadsPreview()}
              >
                <span className="material-symbols-outlined text-[18px]">forum</span>
              </button>
            )}
            {channel?.isAnnouncement ? (
              <span className="hidden @3xl:inline-flex">
                <AnnouncementFollowButton client={client} channel={channel} guilds={guilds.map((g) => ({ id: g.id, name: g.name }))} />
              </span>
            ) : null}
            <HeaderOverflowMenu
              className="@3xl:hidden"
              items={[
                { id: 'pins', icon: 'push_pin', label: 'Sabitlenenler', badge: pinCount || null, onClick: () => setPinsOpen(true) },
                ...(channel && !isForumView ? [{ id: 'media', icon: 'photo_library', label: 'Medya', onClick: () => setGalleryOpen(true) }] : []),
                ...(channel && !isForumView ? [{ id: 'board', icon: 'draw', label: 'Beyaz tahta', onClick: () => setBoardOpen(true) }] : []),
                ...(channel && !isForumView ? [{ id: 'kanban', icon: 'view_kanban', label: 'Görev panosu', onClick: () => setKanbanOpen(true) }] : []),
                ...(channel && !isForumView ? [{ id: 'focus', icon: 'timer', label: 'Odak zamanlayıcısı', onClick: () => setFocusOpen(true) }] : []),
                ...(!isForumView ? [{ id: 'threads', icon: 'forum', label: 'Son threadler', onClick: () => openThreadsPreview() }] : []),
                ...(channel && canManageChannels ? [{ id: 'edit', icon: 'edit', label: 'Kanalı düzenle', onClick: () => openEditChannel(channel) }] : []),
              ]}
            />
            {channel && canManageChannels && (
              <button
                type="button"
                className="hidden @3xl:flex h-8 w-8 rounded-lg items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                aria-label="Kanalı düzenle"
                onClick={() => openEditChannel(channel)}
              >
                <span className="material-symbols-outlined text-[18px]">edit</span>
              </button>
            )}
            <button
              type="button"
              className="lg:hidden h-8 w-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface shrink-0"
              aria-label="Üyeler"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMembersOpen(true);
              }}
            >
              <span className="material-symbols-outlined text-[18px] leading-none">group</span>
            </button>
          </header>
          {latestPin && !isVoiceView && (
            <PinnedMessageBar
              message={latestPin}
              pinCount={pinCount}
              onJump={() => {
                router.replace(
                  `/channels/${guildId}/${channelId}?messageId=${latestPin.id}`,
                  { scroll: false },
                );
              }}
              onViewAll={() => setPinsOpen(true)}
            />
          )}
          {chatError && (
            <p className="px-space-md py-space-sm text-error font-body-sm">{chatError}</p>
          )}
          {threadRoot ? (
            <div className="flex flex-1 min-h-0 min-w-0 flex-col bg-surface-container-low">
              <div className="h-12 px-space-md flex items-center gap-space-sm border-b border-surface-container-high shrink-0">
                <button
                  type="button"
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                  aria-label="Kanala dön"
                  onClick={() => setThreadRoot(null)}
                >
                  <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                </button>
                <span className="material-symbols-outlined text-[18px] text-primary-container">
                  forum
                </span>
                <span className="font-headline-sm text-on-surface truncate flex-1">
                  {isForumView ? 'Gönderi' : 'Thread'} · {threadRoot.author.displayName}
                </span>
                <button
                  type="button"
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container hover:text-on-surface"
                  aria-label="Thread’i kapat"
                  onClick={() => setThreadRoot(null)}
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
              <p className="px-space-md pt-space-sm font-body-sm text-outline line-clamp-2 shrink-0">
                {threadRoot.content.trim() || 'Ek / medya'}
              </p>
              {threadBusy && (
                <p className="px-space-md py-space-sm font-body-sm text-outline">Yükleniyor…</p>
              )}
              <MessageList
                className="flex-1 min-h-0"
                scrollKey={`thread-${threadRoot.id}`}
                messages={
                  threadMessages.some((m) => m.id === threadRoot.id)
                    ? threadMessages
                    : [threadRoot, ...threadMessages]
                }
                mentionNames={mentionNames}
                channelNames={channelNames}
                imageModeration={imageModeration}
                censorLinkPreviews={Boolean(user?.censorLinkPreviews)}
                hideEmbeds={!prefs.messaging.autoEmbed}
                messageActions={{
                  currentUserId: user?.id,
                  guildId,
                  canManageMessages,
                  developerMode: prefs.developer.developerMode,
                  onEdit: (m) => {
                    setEditMessageTarget({ id: m.id, content: m.content });
                  },
                  onDelete: (m) => {
                    setDeleteMessageTarget({
                      id: m.id,
                      preview: m.content.slice(0, 80) || 'Ek / medya',
                    });
                  },
                  onReact: (m, emoji) => {
                    void reactToMessage(m.id, emoji).then((msg) => {
                      if (!msg) return;
                      setThreadMessages((prev) =>
                        prev.map((x) => (x.id === msg.id ? msg : x)),
                      );
                    });
                  },
                  onReply: (m) =>
                    setReplyTo({
                      id: m.id,
                      authorName: m.author.displayName,
                      contentPreview: m.content.slice(0, 120) || 'Ek / medya',
                    }),
                  onPin: (m, pin) => {
                    void pinMessage(m.id, pin).then((msg) => {
                      if (msg) {
                        setThreadMessages((prev) =>
                          prev.map((x) => (x.id === msg.id ? msg : x)),
                        );
                      }
                      void refreshPins();
                    });
                  },
                  onRemind: (m, remindAt) => {
                    void client.createReminder(m.id, remindAt).catch(() => undefined);
                  },
                  onBookmark: (m, bookmark) => {
                    void bookmarkMessage(m.id, bookmark).then((msg) => {
                      if (!msg) return;
                      setThreadMessages((prev) =>
                        prev.map((x) => (x.id === msg.id ? msg : x)),
                      );
                    });
                  },
                  onVotePoll: (m, optionId) => {
                    void votePoll(m.id, optionId).then((msg) => {
                      if (!msg) return;
                      setThreadMessages((prev) =>
                        prev.map((x) => (x.id === msg.id ? msg : x)),
                      );
                    });
                  },
                  onAuthorClick: (author) => {
                    const m = guildMembers.find((g) => g.id === author.id);
                    if (m) setProfileUser(m);
                  },
                }}
                emptyState={
                  <p className="px-space-md py-space-sm font-body-sm text-outline">
                    Henüz yanıt yok — ilk yanıtı sen yaz.
                  </p>
                }
              />
              <div className="shrink-0 border-t border-surface-container-high relative z-100">
                <ChatInput
                  key={`thread-${threadRoot.id}`}
                  channelName={channel?.name}
                  placeholder="Thread’e yanıt yaz…"
                  onSend={(text, meta) => {
                    void sendMessage(text, undefined, {
                      threadRootId: threadRoot.id,
                      replyToId: meta?.replyToId ?? replyTo?.id,
                    }).then(() => setReplyTo(null));
                  }}
                  onAttachFiles={(files) =>
                    void sendWithAttachments(files, {
                      threadRootId: threadRoot.id,
                      replyToId: replyTo?.id,
                    }).then(() => setReplyTo(null))
                  }
                  onSendMedia={(payload) =>
                    void sendMedia(payload, { threadRootId: threadRoot.id })
                  }
                  onPollClick={() => setPollOpen(true)}
                  onTyping={notifyTyping}
                  replyTo={replyTo}
                  onCancelReply={() => setReplyTo(null)}
                  searchGifs={searchGifs}
                  loadFeaturedGifs={loadFeaturedGifs}
                  mentionUsers={mentionUsers}
                  mentionChannels={mentionChannels}
                  botSlashCommands={
                    botSlashCommands.length ? botSlashCommands : undefined
                  }
                  spellCheck={prefs.messaging.spellcheck}
                  uploadStickerFile={async (file) => {
                    const uploaded = await client.uploadFile(file, 'stickers');
                    return { url: uploaded.url, contentType: uploaded.contentType };
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 min-w-0 flex-col">
              {chatLoading && messages.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-outline font-body-md">
                  Mesajlar yükleniyor…
                </div>
              ) : (
                <MessageList
                  scrollKey={channelId}
                  messages={messagesWithRoleColors}
                  mentionNames={mentionNames}
                  channelNames={channelNames}
                  imageModeration={imageModeration}
                  censorLinkPreviews={Boolean(user?.censorLinkPreviews)}
                  hideEmbeds={!prefs.messaging.autoEmbed}
                  messageGrouping={
                    prefs.accessibility.messageGrouping &&
                    prefs.appearance.messageDensity !== 'compact'
                  }
                  dense={prefs.appearance.messageDensity === 'compact'}
                  hour24={prefs.language.hour24}
                  locale={prefs.language.locale === 'en' ? 'en-US' : 'tr-TR'}
                  messageActions={{
                    currentUserId: user?.id,
                    canManageMessages,
                    guildId,
                    developerMode: prefs.developer.developerMode,
                    onAuthorClick: (author) => {
                      const m = guildMembers.find((g) => g.id === author.id);
                      setProfileUser(m ?? author);
                    },
                    onEdit: (m) => setEditMessageTarget({ id: m.id, content: m.content }),
                    onDelete: (m) =>
                      setDeleteMessageTarget({
                        id: m.id,
                        preview: m.content.slice(0, 80) || 'Bu mesaj',
                      }),
                    onReact: (m, emoji) => void reactToMessage(m.id, emoji),
                    onHide: (m, permanent) => void hideMessage(m.id, permanent),
                    onUnhide: (m) => void unhideMessage(m.id),
                    onReport: (m) => {
                      void hideMessage(m.id, true);
                    },
                    onBlockAuthor: (m) => {
                      void client.blockUser(m.author.id).then(() => hideMessage(m.id, true));
                    },
                    onVotePoll: (m, optionId) => void votePoll(m.id, optionId),
                    onEmbedAction: (m, action, embed) => {
                      const http = (u?: string | null) =>
                        Boolean(u && /^https?:\/\//i.test(u.trim()));
                      const qFrom = (u?: string | null) =>
                        (u || '').replace(/^ytsearch\d*:/i, '').trim();
                      void import('@/lib/toast').then(({ toast }) => {
                        if (action.action === 'replay') {
                          const play =
                            (http(action.url) && action.url!.trim()) ||
                            (http(embed.url) && embed.url!.trim()) ||
                            qFrom(action.url) ||
                            qFrom(embed.url) ||
                            embed.title?.trim() ||
                            '';
                          if (!play) {
                            toast.error('Tekrar oynatılacak kaynak yok');
                            return;
                          }
                          void sendMessage(`/oynat ${play}`);
                          toast.success('Tekrar kuyruğa eklendi');
                          return;
                        }
                        if (action.action === 'lyrics') {
                          const title =
                            embed.title?.trim() ||
                            qFrom(action.url) ||
                            qFrom(embed.url);
                          if (!title) {
                            toast.error('Parça adı yok');
                            return;
                          }
                          window.open(
                            `https://www.google.com/search?q=${encodeURIComponent(`${title} lyrics`)}`,
                            '_blank',
                            'noopener,noreferrer',
                          );
                          return;
                        }
                        if (action.action === 'open' || !action.action) {
                          const raw = action.url || embed.url;
                          const href = http(raw)
                            ? raw!.trim()
                            : `https://www.youtube.com/results?search_query=${encodeURIComponent(
                                qFrom(raw) || embed.title || 'music',
                              )}`;
                          window.open(href, '_blank', 'noopener,noreferrer');
                        }
                      });
                    },
                    onReply: isForumView
                      ? (m) => setThreadRoot(m)
                      : (m) =>
                          setReplyTo({
                            id: m.id,
                            authorName: m.author.displayName,
                            contentPreview: m.content.slice(0, 120) || 'Ek / medya',
                          }),
                    onForward: (m) => {
                      setForwardTarget({ id: m.id, contentPreview: m.content.slice(0, 80) });
                      setForwardChannelId(
                        channels.find(
                          (c) =>
                            (c.type === 'TEXT' || c.type === 'FORUM') && c.id !== channelId,
                        )?.id ?? '',
                      );
                      setForwardNote('');
                    },
                    onPin: (m, pin) => {
                      void pinMessage(m.id, pin).then(() => void refreshPins());
                    },
                    onBookmark: (m, bookmark) => void bookmarkMessage(m.id, bookmark),
                    onRemind: (m, remindAt) => {
                      void client.createReminder(m.id, remindAt).catch(() => undefined);
                    },
                    onOpenThread: (m) => setThreadRoot(m),
                    onCreateHeading: isForumView
                      ? undefined
                      : (m) => {
                          setHeadingText(m.content.slice(0, 120));
                          setHeadingOpen(true);
                        },
                    onMarkUnread: (m) => {
                      void client
                        .markChannelRead(channelId, { messageId: m.id, unreadFrom: true })
                        .then(() => void reload())
                        .catch(() => undefined);
                    },
                    onJumpToMessage: (id) => {
                      router.replace(`/channels/${guildId}/${channelId}?messageId=${id}`, {
                        scroll: false,
                      });
                    },
                  }}
                  hasMore={hasMore}
                  loadingOlder={loadingOlder}
                  pendingNewCount={pendingNewCount}
                  highlightMessageId={aroundMessageId}
                  onLoadOlder={() => void loadOlder()}
                  onJumpToPresent={() => void jumpToPresent()}
                  onLiveEdgeChange={setAtLiveEdge}
                  onHighlightSettled={() => {
                    if (!aroundMessageId) return;
                    router.replace(`/channels/${guildId}/${channelId}`, { scroll: false });
                  }}
                  emptyState={
                    <DracoEmpty
                      mood="idle"
                      size={120}
                      title={isForumView ? 'Henüz gönderi yok' : 'Henüz mesaj yok'}
                      description={
                        isForumView
                          ? 'İlk konuyu aç — yanıtlar thread panelinde toplanır.'
                          : 'Draco dinliyor — sohbeti sen başlat!'
                      }
                    />
                  }
                />
              )}
              <div className="relative shrink-0 z-100">
                {typingUsers.length > 0 && (
                  <p className="px-space-md pb-1 font-label-sm text-outline truncate">
                    {typingUsers.length === 1
                      ? `${typingUsers[0]!.username} yazıyor…`
                      : typingUsers.length === 2
                        ? `${typingUsers[0]!.username} ve ${typingUsers[1]!.username} yazıyor…`
                        : `${typingUsers.length} kişi yazıyor…`}
                  </p>
                )}
                {inVoice && (
                  <MusicPlayerBar
                    guildId={guildId}
                    textChannelId={
                      isVoiceView
                        ? channels.find((c) => c.type === 'TEXT' || c.type === 'FORUM')?.id
                        : channelId
                    }
                    variant="chat"
                  />
                )}
                <ChatInput key={channelId} {...chatInputProps} />
              </div>
            </div>
          )}
        </div>
      )}

      {!showingVoiceStage && !isActivityView && (
        <>
          <MemberList groups={memberGroups} className="hidden lg:flex lg:w-64" />
          <MobileDrawer
            open={membersOpen}
            onClose={() => setMembersOpen(false)}
            side="right"
            title="Üyeler"
            until="lg"
          >
            <MemberList groups={memberGroups} className="w-full h-full" />
          </MobileDrawer>
        </>
      )}

      <Modal
        open={serverMenuOpen}
        title={serverName}
        onClose={() => setServerMenuOpen(false)}
      >
        <div className="flex flex-col gap-1">
          <button
            type="button"
            className="h-10 px-space-sm rounded-lg text-left hover:bg-surface-container-high font-body-sm flex items-center gap-space-sm"
            onClick={() => void createInvite()}
          >
            <span className="material-symbols-outlined text-[18px]">person_add</span>
            İnsanları davet et
          </button>
          {canManageChannels && (
            <>
              <button
                type="button"
                className="h-10 px-space-sm rounded-lg text-left hover:bg-surface-container-high font-body-sm flex items-center gap-space-sm"
                onClick={() => {
                  setServerMenuOpen(false);
                  setChannelName('');
                  setChannelType('TEXT');
                  setGameKind('billiards');
                  setChannelLocked(false);
                  setChannelPasswordDraft('');
                  setChannelDeniedIds([]);
                  setChannelOverwrites([]);
                  setShowOverwriteEditor(false);
                  setDmError(null);
                  setChannelModal({ mode: 'create', categoryId: null });
                }}
              >
                <span className="material-symbols-outlined text-[18px]">tag</span>
                Kanal oluştur
              </button>
              <button
                type="button"
                className="h-10 px-space-sm rounded-lg text-left hover:bg-surface-container-high font-body-sm flex items-center gap-space-sm"
                onClick={() => {
                  setServerMenuOpen(false);
                  setCategoryName('');
                  setDmError(null);
                  setCategoryModal({ mode: 'create' });
                }}
              >
                <span className="material-symbols-outlined text-[18px]">create_new_folder</span>
                Kategori oluştur
              </button>
            </>
          )}
          <button
            type="button"
            className="h-10 px-space-sm rounded-lg text-left hover:bg-surface-container-high font-body-sm flex items-center gap-space-sm"
            onClick={() => {
              setServerMenuOpen(false);
              router.push(`/guilds/${guildId}/boost`);
            }}
          >
            <span className="material-symbols-outlined text-[18px] text-primary-container">
              diamond
            </span>
            Sunucu Takviyeleri
          </button>
          <button
            type="button"
            className="h-10 px-space-sm rounded-lg text-left hover:bg-surface-container-high font-body-sm flex items-center gap-space-sm"
            onClick={() => {
              setServerMenuOpen(false);
              router.push(`/guilds/${guildId}/settings`);
            }}
            disabled={!canManageGuild}
          >
            <span className="material-symbols-outlined text-[18px]">settings</span>
            Sunucu ayarları
          </button>
          {canManageGuild && (
            <button
              type="button"
              className="h-10 px-space-sm rounded-lg text-left hover:bg-error/10 text-error font-body-sm flex items-center gap-space-sm"
              onClick={() => {
                setServerMenuOpen(false);
                if (isPlatformAdmin) setAdminAction({ kind: 'delete-guild', id: guildId, name: serverName });
                else setConfirm({ kind: 'guild' });
              }}
            >
              <span className="material-symbols-outlined text-[18px]">delete</span>
              Sunucuyu sil
            </button>
          )}
          {isPlatformAdmin && (
            <button
              type="button"
              className="h-10 px-space-sm rounded-lg text-left hover:bg-error/10 text-error font-body-sm flex items-center gap-space-sm"
              onClick={() => {
                setServerMenuOpen(false);
                setAdminAction({ kind: 'close-guild', id: guildId, name: serverName });
              }}
            >
              <span className="material-symbols-outlined text-[18px]">lock</span>
              Sunucuyu kapat (yönetim)
            </button>
          )}
        </div>
      </Modal>

      <Modal
        open={serverSettingsOpen}
        title="Sunucu ayarları"
        onClose={() => setServerSettingsOpen(false)}
        footer={
          <button
            type="button"
            disabled={busy || !serverNameDraft.trim()}
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
            onClick={() => void saveServerSettings()}
          >
            {busy ? 'Kaydediliyor…' : 'Kaydet'}
          </button>
        }
      >
        <div className="space-y-space-md">
          {serverError && (
            <p className="font-body-sm text-error bg-error/10 rounded-lg px-space-sm py-space-xs">
              {serverError}
            </p>
          )}

          <div className="relative h-28 rounded-xl overflow-hidden bg-surface-container-highest border border-surface-container-high">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={guild?.bannerUrl || '/guild-banner-default.webp'}
              alt=""
              className="absolute inset-0 h-full w-full object-cover"
            />
            {!guild?.bannerUrl && (
              <div className="absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 font-label-sm text-white/90">
                Varsayılan kapak · özel görsel yükleyebilirsin
              </div>
            )}
            <label className="absolute right-2 bottom-2 h-8 px-space-sm rounded-lg bg-black/60 text-white font-label-sm flex items-center gap-1 cursor-pointer hover:bg-black/75">
              <span className="material-symbols-outlined text-[16px]">image</span>
              Kapak
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void uploadGuildImage(file, 'banner');
                }}
              />
            </label>
            {guild?.bannerUrl && (
              <button
                type="button"
                disabled={busy}
                className="absolute left-2 bottom-2 h-8 px-space-sm rounded-lg bg-black/60 text-white font-label-sm hover:bg-black/75 disabled:opacity-50"
                onClick={() => {
                  void (async () => {
                    setBusy(true);
                    setServerError(null);
                    try {
                      const updated = await client.updateGuild(guildId, { bannerUrl: null });
                      patchGuild(updated);
                    } catch (err) {
                      setServerError(err instanceof Error ? err.message : 'Kaldırılamadı');
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}
              >
                Kaldır
              </button>
            )}
          </div>

          <div className="flex items-center gap-space-md">
            <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-surface-container-highest border border-surface-container-high shrink-0">
              {guild?.iconUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={guild.iconUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center font-headline-md text-on-surface">
                  {serverName.slice(0, 1).toUpperCase()}
                </div>
              )}
            </div>
            <div className="flex flex-col gap-space-xs min-w-0">
              <p className="font-label-sm text-on-surface-variant">Sunucu ikonu</p>
              <label className="h-8 px-space-sm rounded-lg bg-surface-container-high font-label-sm inline-flex items-center gap-1 cursor-pointer hover:bg-surface-bright w-fit">
                <span className="material-symbols-outlined text-[16px]">upload</span>
                Yükle
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) void uploadGuildImage(file, 'icon');
                  }}
                />
              </label>
            </div>
          </div>

          <label className="flex flex-col gap-space-xs">
            <span className="font-label-sm text-on-surface-variant">Sunucu adı</span>
            <input
              value={serverNameDraft}
              onChange={(e) => setServerNameDraft(e.target.value)}
              className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveServerSettings();
              }}
            />
          </label>
        </div>
      </Modal>
      <Modal
        open={Boolean(channelModal)}
        title={channelModal?.mode === 'edit' ? 'Kanalı düzenle' : 'Kanal oluştur'}
        onClose={() => setChannelModal(null)}
        footer={
          <div className="flex w-full items-center justify-between gap-space-sm">
            {channelModal?.mode === 'edit' && channelModal.channel ? (
              <button
                type="button"
                className="px-space-md py-space-sm rounded-lg text-error hover:bg-error/10 font-body-sm"
                onClick={() => {
                  if (channelModal.channel) {
                    setConfirm({ kind: 'channel', channel: channelModal.channel });
                  }
                }}
              >
                Kanalı sil
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={busy || !channelName.trim()}
              className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
              onClick={() => void saveChannel()}
            >
              Kaydet
            </button>
          </div>
        }
      >
        {dmError ? (
          <p className="font-body-sm text-error mb-space-sm">{dmError}</p>
        ) : null}
        <label className="flex flex-col gap-space-xs mb-space-md">
          <span className="font-label-sm text-on-surface-variant">Kanal adı</span>
          <input
            value={channelName}
            onChange={(e) => setChannelName(e.target.value)}
            className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
          />
        </label>
        {channelModal?.mode === 'create' && (
          <div className="space-y-space-sm">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-space-sm">
              {(
                [
                  { id: 'TEXT' as const, label: 'Metin' },
                  { id: 'FORUM' as const, label: 'Forum' },
                  { id: 'VOICE' as const, label: 'Ses' },
                  { id: 'GAME' as const, label: 'Oyun' },
                  { id: 'WATCH_PARTY' as const, label: 'Watch Party' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`h-10 rounded-lg font-label-sm ${
                    channelType === opt.id
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-container-high'
                  }`}
                  onClick={() => setChannelType(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {channelType === 'GAME' && (
              <label className="flex flex-col gap-space-xs">
                <span className="font-label-sm text-on-surface-variant">Oyun türü</span>
                <select
                  value={gameKind === 'app' ? `app:${gameAppId ?? ''}` : gameKind}
                  onFocus={() => {
                    if (!gameCatalog) void client.getGameCatalog().then(setGameCatalog).catch(() => setGameCatalog([]));
                  }}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v.startsWith('app:')) {
                      const id = v.slice(4);
                      setGameKind('app');
                      setGameAppId(id);
                      const g = gameCatalog?.find((x) => x.id === id);
                      if (g && !channelName.trim()) setChannelName(g.name);
                    } else {
                      setGameKind(v as GameChannelKind);
                      setGameAppId(null);
                    }
                  }}
                  className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
                >
                  <optgroup label="Dracord oyunları">
                    <option value="billiards">Bilardo</option>
                    <option value="okey">Okey</option>
                    <option value="bowling">Bowling</option>
                    <option value="tavla">Tavla</option>
                    <option value="blackjack">21 Blackjack</option>
                    <option value="trivia">Trivia</option>
                    <option value="words">Kelime</option>
                  </optgroup>
                  <optgroup label="Geliştirici oyunları">
                    {gameCatalog === null ? (
                      <option value="__loading" disabled>
                        Yükleniyor…
                      </option>
                    ) : gameCatalog.length === 0 ? (
                      <option value="__none" disabled>
                        Yayında oyun yok
                      </option>
                    ) : (
                      gameCatalog.map((g) => (
                        <option key={g.id} value={`app:${g.id}`}>
                          {g.name}
                          {g.testMode ? ' (test)' : ''}
                        </option>
                      ))
                    )}
                  </optgroup>
                </select>
              </label>
            )}
          </div>
        )}
        {channelModal?.mode === 'edit' && canManageChannels && channelModal.channel?.type === 'TEXT' ? (
          <ChannelExtrasSettings client={client} channel={channelModal.channel} onUpdated={() => void reload()} />
        ) : null}
        {channelModal?.mode === 'edit' && canManageChannels && (
          <div className="mt-space-md space-y-space-sm">
            <button
              type="button"
              className="font-label-sm text-primary-container hover:underline"
              onClick={() => setShowOverwriteEditor((v) => !v)}
            >
              {showOverwriteEditor ? 'İzinleri gizle' : 'Kanal izinleri (rol)'}
            </button>
            {showOverwriteEditor && (
              <div className="space-y-space-sm max-h-64 overflow-y-auto rounded-lg bg-surface-container-highest p-space-sm">
                <p className="font-body-sm text-outline">
                  İzin: Varsayılan / İzin ver / Reddet
                </p>
                {(
                  [
                    { id: 'VIEW_CHANNEL', label: 'Kanalı gör' },
                    { id: 'SEND_MESSAGES', label: 'Mesaj gönder' },
                    { id: 'CONNECT', label: 'Sese bağlan' },
                    { id: 'SPEAK', label: 'Konuş' },
                  ] as const
                ).map((perm) => (
                  <div key={perm.id} className="space-y-space-xs">
                    <p className="font-label-sm text-on-surface-variant">{perm.label}</p>
                    {guildRoles.map((role) => {
                      const ow = channelOverwrites.find(
                        (o) => o.type === 'role' && o.id === role.id,
                      );
                      const mode = ow?.deny.includes(perm.id)
                        ? 'deny'
                        : ow?.allow.includes(perm.id)
                          ? 'allow'
                          : 'inherit';
                      return (
                        <div
                          key={`${perm.id}-${role.id}`}
                          className="flex items-center justify-between gap-space-sm"
                        >
                          <span
                            className="font-body-sm truncate"
                            style={role.color ? { color: role.color } : undefined}
                          >
                            {role.name}
                          </span>
                          <SearchableSelect
                            className="min-w-30!"
                            value={mode}
                            onChange={(v) =>
                              setOverwritePerm(
                                role.id,
                                'role',
                                perm.id,
                                v as 'inherit' | 'allow' | 'deny',
                              )
                            }
                            options={[
                              { value: 'inherit', label: 'Varsayılan' },
                              { value: 'allow', label: 'İzin ver' },
                              { value: 'deny', label: 'Reddet' },
                            ]}
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {channelModal && (
          <div className="mt-space-md space-y-space-sm">
            {(channelType === 'VOICE' || channelModal.channel?.hasPassword) && (
              <label className="flex items-center gap-space-sm font-body-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={channelLocked}
                  onChange={(e) => setChannelLocked(e.target.checked)}
                />
                {channelModal.channel?.hasPassword
                  ? 'Şifre açık (işareti kaldırırsan şifre silinir)'
                  : 'Odayı kilitle (şifre yoksa yalnız yetkililer girer)'}
              </label>
            )}
            <label className="flex flex-col gap-space-xs">
              <span className="font-label-sm text-on-surface-variant">
                Kanal şifresi{' '}
                {channelModal.channel?.hasPassword
                  ? '(boş bırak: aynı kalır; yenisi herkese bir kez sorulur)'
                  : '(isteğe bağlı)'}
              </span>
              <input
                type="password"
                value={channelPasswordDraft}
                onChange={(e) => setChannelPasswordDraft(e.target.value)}
                placeholder="Şifre"
                maxLength={64}
                autoComplete="new-password"
                className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
              />
            </label>
            {channelModal.channel?.type === 'VOICE' && channelDeniedIds.length > 0 && (
              <div className="space-y-space-xs">
                <p className="font-label-sm text-on-surface-variant">Engellenen kullanıcılar</p>
                {channelDeniedIds.map((id) => {
                  const m = guildMembers.find((g) => g.id === id);
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-space-sm rounded-lg bg-surface-container-highest px-space-sm py-space-xs"
                    >
                      <span className="font-body-sm truncate">
                        {m?.displayName ?? id.slice(0, 8)}
                      </span>
                      <button
                        type="button"
                        className="font-label-sm text-primary-container hover:underline shrink-0"
                        onClick={() =>
                          void allowFromVoice(id, channelModal.channel?.id)
                        }
                      >
                        İzin ver
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {channelModal?.mode === 'edit' &&
              channelModal.channel?.type === 'VOICE' &&
              channelDeniedIds.length === 0 && (
                <p className="font-body-sm text-outline">
                  Bu odadan engellenmiş kullanıcı yok.
                </p>
              )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(categoryModal)}
        title={categoryModal?.mode === 'edit' ? 'Kategoriyi düzenle' : 'Kategori oluştur'}
        onClose={() => setCategoryModal(null)}
        footer={
          <div className="flex w-full items-center justify-between gap-space-sm">
            {categoryModal?.mode === 'edit' && categoryModal.category ? (
              <button
                type="button"
                className="px-space-md py-space-sm rounded-lg text-error hover:bg-error/10 font-body-sm"
                onClick={() => {
                  if (categoryModal.category) {
                    setConfirm({ kind: 'category', category: categoryModal.category });
                  }
                }}
              >
                Kategoriyi sil
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={busy || !categoryName.trim()}
              className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
              onClick={() => void saveCategory()}
            >
              Kaydet
            </button>
          </div>
        }
      >
        {dmError ? (
          <p className="font-body-sm text-error mb-space-sm">{dmError}</p>
        ) : null}
        <label className="flex flex-col gap-space-xs">
          <span className="font-label-sm text-on-surface-variant">Kategori adı</span>
          <input
            value={categoryName}
            onChange={(e) => setCategoryName(e.target.value)}
            className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && categoryName.trim()) void saveCategory();
            }}
          />
        </label>
      </Modal>

      <Modal
        open={Boolean(voicePasswordPrompt)}
        title="Şifreli kanal"
        onClose={() => setVoicePasswordPrompt(null)}
      >
        {voicePasswordPrompt && (
          <ChannelPasswordForm
            channel={voicePasswordPrompt.channel}
            onUnlock={async (pwd) => {
              const ch = await client.unlockChannel(voicePasswordPrompt.channel.id, pwd);
              setVoicePasswordPrompt(null);
              void reload();
              await joinVoiceChannel(ch);
            }}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(guildGone) && !adminAction}
        title="Sunucu artık açık değil"
        onClose={() => router.push('/channels/@me')}
      >
        <p className="font-body-sm text-on-surface-variant">{guildGone}</p>
        <button
          type="button"
          className="mt-4 h-10 w-full rounded-lg bg-primary-container font-bold text-on-primary-container"
          onClick={() => router.push('/channels/@me')}
        >
          Tamam
        </button>
      </Modal>

      <PlatformAdminDialog
        client={client}
        action={adminAction}
        onClose={() => setAdminAction(null)}
        onDone={(a) => {
          setAdminAction(null);
          if (a.kind === 'close-guild' || a.kind === 'delete-guild') {
            invalidateGuildNavCache();
            router.push('/channels/@me');
          } else {
            setGuildMembers((prev) => prev.filter((m) => m.id !== a.id));
            void reload();
          }
        }}
      />

      <Modal
        open={Boolean(voiceInviteChannel)}
        title="Sesli Sohbete Davet et"
        onClose={() => {
          setVoiceInviteChannel(null);
          setVoiceInviteFriends([]);
        }}
      >
        <p className="font-body-sm text-on-surface-variant mb-space-sm">
          {voiceInviteChannel
            ? `${voiceInviteChannel.name} kanalına arkadaşlarını davet et.`
            : ''}
        </p>
        <ul className="max-h-72 overflow-y-auto flex flex-col gap-1">
          {voiceInviteFriends.length === 0 && (
            <li className="py-6 text-center font-body-sm text-outline">Arkadaş listesi boş</li>
          )}
          {voiceInviteFriends.map((f) => (
            <li
              key={f.id}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-surface-container"
            >
              <Avatar displayName={f.displayName} imageUrl={f.avatarUrl} size="md" />
              <span className="flex-1 font-label-md text-on-surface truncate">
                {f.displayName}
              </span>
              <button
                type="button"
                disabled={voiceInviteBusyId === f.id}
                className="h-8 px-2.5 rounded-md bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container font-label-sm flex items-center gap-1 disabled:opacity-50"
                onClick={() => {
                  void (async () => {
                    if (!voiceInviteChannel) return;
                    setVoiceInviteBusyId(f.id);
                    try {
                      const invite = await client.createInvite(guildId);
                      const origin =
                        typeof window !== 'undefined' ? window.location.origin : '';
                      const url = `${origin}/invite/${invite.code}`;
                      const dm = await client.openDm(f.id);
                      await client.sendMessage(
                        dm.id,
                        `Sesli sohbete davet: **${voiceInviteChannel.name}** — ${url}`,
                      );
                      setVoiceInviteChannel(null);
                    } catch (err) {
                      setDmError(
                        err instanceof Error ? err.message : 'Davet gönderilemedi',
                      );
                    } finally {
                      setVoiceInviteBusyId(null);
                    }
                  })();
                }}
              >
                <span className="material-symbols-outlined text-[16px]">person_add</span>
                Davet
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="mt-3 w-full h-9 rounded-lg bg-surface-container-high font-label-sm text-on-surface-variant hover:text-on-surface"
          onClick={() => {
            void createInvite();
            setVoiceInviteChannel(null);
          }}
        >
          Davet linki kopyala…
        </button>
      </Modal>

      <Modal open={Boolean(inviteUrl)} title="Davet linki" onClose={() => setInviteUrl(null)}>
        <p className="font-body-sm text-on-surface-variant mb-space-sm">
          Bu linki paylaşarak sunucuya davet edebilirsin.
        </p>
        <input
          aria-label="Davet linki"
          readOnly
          value={inviteUrl ?? ''}
          className="w-full h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="mt-space-md w-full h-10 rounded-lg bg-primary-container text-on-primary-container"
          onClick={() => {
            if (inviteUrl) void navigator.clipboard.writeText(inviteUrl);
          }}
        >
          Kopyala
        </button>
      </Modal>

      <Modal
        open={Boolean(moveTargetUser)}
        title={
          moveTargetUser
            ? `${moveTargetUser.displayName} — kanala taşı`
            : 'Kanala taşı'
        }
        onClose={() => setMoveTargetUser(null)}
      >
        <div className="flex flex-col gap-1 max-h-64 overflow-y-auto">
          {channels
            .filter(
              (c) =>
                c.type === 'VOICE' || c.type === 'GAME' || c.type === 'WATCH_PARTY',
            )
            .map((c) => (
              <button
                key={c.id}
                type="button"
                className="h-10 px-space-sm rounded-lg text-left hover:bg-surface-container-high font-body-sm flex items-center gap-space-sm"
                onClick={() => {
                  if (!moveTargetUser) return;
                  void moveToVoiceChannel(moveTargetUser.id, c.id);
                }}
              >
                <span className="material-symbols-outlined text-[18px] text-outline">
                  {c.type === 'GAME'
                    ? 'sports_esports'
                    : c.type === 'WATCH_PARTY'
                      ? 'live_tv'
                      : 'volume_up'}
                </span>
                {c.name}
              </button>
            ))}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirm)}
        danger
        busy={busy}
        title={
          confirm?.kind === 'guild'
            ? 'Sunucuyu sil?'
            : confirm?.kind === 'category'
              ? `"${confirm.category.name}" kategorisini sil?`
              : confirm?.kind === 'channel'
                ? `#${confirm.channel.name} kanalını sil?`
                : 'Sil?'
        }
        description={
          confirm?.kind === 'guild' ? (
            <p>
              <strong>{serverName}</strong> kalıcı olarak silinecek. Tüm kanallar ve mesajlar
              kaybolur. Bu işlem geri alınamaz.
            </p>
          ) : confirm?.kind === 'category' ? (
            <p>
              Kategori silinecek; içindeki kanallar kategorisiz kalır (silinmez).
            </p>
          ) : (
            <p>
              Bu kanal ve içindeki tüm mesajlar kalıcı olarak silinecek. Bu işlem geri alınamaz.
            </p>
          )
        }
        confirmLabel="Sil"
        cancelLabel="Vazgeç"
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runConfirm()}
      />

      <ConfirmDialog
        open={Boolean(deleteMessageTarget)}
        danger
        busy={msgBusy}
        title="Mesajı sil?"
        description={
          <p>
            <span className="text-on-surface-variant">
              {deleteMessageTarget?.preview}
            </span>{' '}
            kalıcı olarak silinecek.
          </p>
        }
        confirmLabel="Sil"
        cancelLabel="Vazgeç"
        onCancel={() => setDeleteMessageTarget(null)}
        onConfirm={() => {
          if (!deleteMessageTarget) return;
          setMsgBusy(true);
          void deleteMessage(deleteMessageTarget.id)
            .then(() => setDeleteMessageTarget(null))
            .finally(() => setMsgBusy(false));
        }}
      />

      <Modal
        open={Boolean(editMessageTarget)}
        title="Mesajı düzenle"
        onClose={() => setEditMessageTarget(null)}
        footer={
          <button
            type="button"
            disabled={msgBusy || !editMessageTarget?.content.trim()}
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
            onClick={() => {
              if (!editMessageTarget) return;
              setMsgBusy(true);
              void editMessage(editMessageTarget.id, editMessageTarget.content)
                .then(() => setEditMessageTarget(null))
                .finally(() => setMsgBusy(false));
            }}
          >
            Kaydet
          </button>
        }
      >
        <textarea
          aria-label="Mesaj içeriği"
          value={editMessageTarget?.content ?? ''}
          onChange={(e) =>
            setEditMessageTarget((prev) =>
              prev ? { ...prev, content: e.target.value } : prev,
            )
          }
          rows={4}
          className="w-full rounded-lg bg-surface-container-highest px-space-sm py-space-sm outline-none font-body-md"
        />
      </Modal>

      <Modal
        open={pollOpen}
        title="Anket oluştur"
        onClose={() => setPollOpen(false)}
        footer={
          <button
            type="button"
            disabled={msgBusy || !pollQuestion.trim()}
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
            onClick={() => {
              const options = pollOptions
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean);
              if (options.length < 2) return;
              setMsgBusy(true);
              void sendPoll(
                pollQuestion.trim(),
                options,
                false,
                threadRoot ? { threadRootId: threadRoot.id } : undefined,
              )
                .then(() => {
                  setPollOpen(false);
                  setPollQuestion('');
                  setPollOptions('Evet\nHayır');
                })
                .finally(() => setMsgBusy(false));
            }}
          >
            Gönder
          </button>
        }
      >
        <label className="flex flex-col gap-space-xs mb-space-md">
          <span className="font-label-sm text-on-surface-variant">Soru</span>
          <input
            value={pollQuestion}
            onChange={(e) => setPollQuestion(e.target.value)}
            className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
          />
        </label>
        <label className="flex flex-col gap-space-xs">
          <span className="font-label-sm text-on-surface-variant">Seçenekler (her satır bir seçenek)</span>
          <textarea
            value={pollOptions}
            onChange={(e) => setPollOptions(e.target.value)}
            rows={4}
            className="w-full rounded-lg bg-surface-container-highest px-space-sm py-space-sm outline-none"
          />
        </label>
      </Modal>

      <Modal
        open={headingOpen}
        title="Bölüm başlığı"
        onClose={() => setHeadingOpen(false)}
        footer={
          <button
            type="button"
            disabled={msgBusy || !headingText.trim()}
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
            onClick={() => {
              const text = headingText.trim();
              if (!text) return;
              setMsgBusy(true);
              void sendMessage(text, undefined, { type: 'heading' })
                .then(() => {
                  setHeadingOpen(false);
                  setHeadingText('');
                })
                .finally(() => setMsgBusy(false));
            }}
          >
            Oluştur
          </button>
        }
      >
        <label className="flex flex-col gap-space-xs">
          <span className="font-label-sm text-on-surface-variant">Başlık</span>
          <input
            value={headingText}
            onChange={(e) => setHeadingText(e.target.value.slice(0, 120))}
            maxLength={120}
            placeholder="Örn. Duyurular"
            className="h-10 px-space-sm rounded-lg bg-surface-container-highest outline-none"
            autoFocus
          />
        </label>
      </Modal>

      <Modal
        open={Boolean(forwardTarget)}
        title="Mesajı ilet"
        onClose={() => setForwardTarget(null)}
        footer={
          <button
            type="button"
            disabled={msgBusy || !forwardTarget || !forwardChannelId}
            className="px-space-md py-space-sm rounded-lg bg-primary-container text-on-primary-container disabled:opacity-50"
            onClick={() => {
              if (!forwardTarget || !forwardChannelId) return;
              setMsgBusy(true);
              void client
                .forwardMessage(
                  forwardTarget.id,
                  forwardChannelId,
                  forwardNote.trim() || undefined,
                )
                .then(() => {
                  setForwardTarget(null);
                  router.push(`/channels/${guildId}/${forwardChannelId}`);
                })
                .catch(() => undefined)
                .finally(() => setMsgBusy(false));
            }}
          >
            İlet
          </button>
        }
      >
        {forwardTarget && (
          <p className="font-body-sm text-outline mb-space-md truncate">
            {forwardTarget.contentPreview || 'Ek / medya'}
          </p>
        )}
        <label className="flex flex-col gap-space-xs mb-space-md">
          <span className="font-label-sm text-on-surface-variant">Hedef kanal</span>
          <SearchableSelect
            fullWidth
            value={forwardChannelId}
            onChange={setForwardChannelId}
            placeholder="Kanal seç…"
            options={[
              { value: '', label: 'Kanal seç…' },
              ...channels
                .filter((c) => c.type === 'TEXT' || c.type === 'FORUM')
                .map((c) => ({
                  value: c.id,
                  label: `${c.type === 'FORUM' ? 'forum: ' : '#'}${c.name}`,
                })),
            ]}
          />
        </label>
        <label className="flex flex-col gap-space-xs">
          <span className="font-label-sm text-on-surface-variant">Not (isteğe bağlı)</span>
          <textarea
            value={forwardNote}
            onChange={(e) => setForwardNote(e.target.value)}
            rows={2}
            className="w-full rounded-lg bg-surface-container-highest px-space-sm py-space-sm outline-none"
          />
        </label>
      </Modal>

      <Modal
        open={pinsOpen}
        title="Sabitlenen mesajlar"
        onClose={() => setPinsOpen(false)}
      >
        {pins.length === 0 ? (
          <p className="font-body-sm text-outline">Bu kanalda sabitlenmiş mesaj yok.</p>
        ) : (
          <ul className="flex flex-col gap-space-sm max-h-80 overflow-y-auto">
            {pins.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="w-full text-left rounded-lg px-space-sm py-space-sm hover:bg-surface-container-high"
                  onClick={() => {
                    setPinsOpen(false);
                    router.replace(
                      `/channels/${guildId}/${channelId}?messageId=${p.id}`,
                      { scroll: false },
                    );
                  }}
                >
                  <span className="block font-label-sm text-primary-container truncate">
                    {p.authorName}
                  </span>
                  <span className="block font-body-sm text-on-surface truncate">
                    {p.content || 'Ek / medya'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      <Modal
        open={threadsPreviewOpen}
        title="Thread kanalı"
        onClose={() => setThreadsPreviewOpen(false)}
      >
        {threadsPreviewBusy && (
          <p className="font-body-sm text-outline mb-space-sm">Yükleniyor…</p>
        )}
        {!threadsPreviewBusy && threadsPreview.length === 0 && (
          <p className="font-body-sm text-outline">Bu kanalda henüz thread yok.</p>
        )}
        {threadsPreview.length > 0 && (
          <ul className="flex flex-col gap-1">
            {threadsPreview.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  className="w-full text-left rounded-lg px-space-sm py-space-sm hover:bg-surface-container-highest"
                  onClick={() => {
                    const root = m;
                    setThreadsPreviewOpen(false);
                    if (root.channelId && root.channelId !== channelId) {
                      const ch = channels.find((c) => c.id === root.channelId);
                      if (ch) selectChannel(ch);
                      window.setTimeout(() => setThreadRoot(root), 150);
                    } else {
                      setThreadRoot(root);
                    }
                  }}
                >
                  <p className="font-label-sm text-primary-container truncate">
                    {m.author.displayName}
                    {(m.threadReplyCount ?? 0) > 0
                      ? ` · ${m.threadReplyCount} yanıt`
                      : ''}
                  </p>
                  <p className="font-body-sm text-on-surface line-clamp-2">
                    {m.content.trim() || 'Ek / medya'}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      {channel && user ? (
        <>
        <Modal open={focusOpen} title={`#${channel.name} · odak zamanlayıcısı`} onClose={() => setFocusOpen(false)}>
          {focusOpen ? (
            <FocusTimer
              client={client}
              channelId={channel.id}
              nameOf={(id) => {
                const m = guildMembers.find((g) => g.id === id);
                return m?.displayName || m?.username;
              }}
            />
          ) : null}
        </Modal>
        <Modal open={kanbanOpen} title={`#${channel.name} · görev panosu`} onClose={() => setKanbanOpen(false)} className="sm:max-w-6xl">
          <div className="h-[72vh]">
            {kanbanOpen ? (
              <KanbanBoard client={client} channelId={channel.id} meId={user.id} members={guildMembers} canModerate={canManageMessages} />
            ) : null}
          </div>
        </Modal>
        </>
      ) : null}
      {channel && user ? (
        <Modal open={boardOpen} title={`#${channel.name} · beyaz tahta`} onClose={() => setBoardOpen(false)} className="sm:max-w-6xl">
          <div className="h-[72vh]">
            {boardOpen ? <Whiteboard client={client} channelId={channel.id} meId={user.id} canClear={canManageMessages} /> : null}
          </div>
        </Modal>
      ) : null}
      {channel ? (
        <MediaGalleryModal
          client={client}
          channelId={channel.id}
          channelName={channel.name}
          open={galleryOpen}
          onClose={() => setGalleryOpen(false)}
          onJump={(id) => {
            setGalleryOpen(false);
            router.push(`/channels/${guildId}/${channel.id}?around=${id}`);
          }}
        />
      ) : null}
      <Modal open={subsOpen} title="Sunucu abonelikleri" onClose={() => setSubsOpen(false)} className="sm:max-w-2xl">
        <div className="max-h-[75vh] overflow-y-auto pr-1">{subsOpen ? <SubscriptionsPanel client={client} guildId={guildId} /> : null}</div>
      </Modal>
      <Modal open={ticketsOpen} title="Destek talepleri" onClose={() => setTicketsOpen(false)} className="sm:max-w-xl">
        <div className="max-h-[75vh] overflow-y-auto pr-1">
          {ticketsOpen && user && (
            <TicketsPanel
              client={client}
              guildId={guildId}
              meId={user.id}
              memberName={(id) => guildMembers.find((g) => g.id === id)?.displayName ?? 'Üye'}
              onOpenChannel={(chId) => {
                setTicketsOpen(false);
                void reload().then(() => router.push(`/channels/${guildId}/${chId}`));
              }}
            />
          )}
        </div>
      </Modal>
      <Modal open={giveawaysOpen} title="Çekilişler" onClose={() => setGiveawaysOpen(false)} className="sm:max-w-2xl">
        <div className="max-h-[75vh] overflow-y-auto pr-1">
          {giveawaysOpen && user && (
            <GiveawaysPanel
              client={client}
              guildId={guildId}
              meId={user.id}
              canHost={canManageGuild || canModerateMembers}
              channels={channels.filter((c) => c.type === 'TEXT').map((c) => ({ id: c.id, name: c.name }))}
              roles={guildRoles}
              memberName={(id) => {
                const m = guildMembers.find((g) => g.id === id);
                return m ? m.displayName || m.username : id === user.id ? 'Sen' : 'Üye';
              }}
            />
          )}
        </div>
      </Modal>
      <Modal open={lfgOpen} title="Takım arkadaşı ara" onClose={() => setLfgOpen(false)} className="sm:max-w-2xl">
        <div className="max-h-[75vh] overflow-y-auto pr-1">
          {lfgOpen && user && (
            <LfgBoard
              client={client}
              guildId={guildId}
              meId={user.id}
              canModerate={canModerateMembers}
              voiceChannels={channels.filter((c) => c.type === 'VOICE').map((c) => ({ id: c.id, name: c.name }))}
              memberName={(id) => {
                const m = guildMembers.find((g) => g.id === id);
                return m ? m.displayName || m.username : id === user.id ? 'Sen' : 'Üye';
              }}
              onJoinVoice={(chId) => {
                const ch = channels.find((c) => c.id === chId);
                if (ch) {
                  setLfgOpen(false);
                  void joinVoiceChannel(ch);
                }
              }}
            />
          )}
        </div>
      </Modal>
      <Modal open={tournamentsOpen} title="Turnuvalar" onClose={() => setTournamentsOpen(false)} className="sm:max-w-3xl">
        <div className="max-h-[75vh] overflow-y-auto pr-1">
          {tournamentsOpen && user && (
            <TournamentsPanel
              client={client}
              guildId={guildId}
              meId={user.id}
              canManage={canManageGuild}
              initialId={tournamentFocus}
              onPlayGame={(game) => {
                const room = channels.find((c) => c.type === 'GAME' && c.gameKind === game);
                if (!room) return undefined;
                return () => {
                  setTournamentsOpen(false);
                  router.push(`/channels/${guildId}/${room.id}`);
                };
              }}
            />
          )}
        </div>
      </Modal>
      <Modal open={levelsOpen} title="Seviyeler ve görevler" onClose={() => setLevelsOpen(false)} className="sm:max-w-xl">
        <div className="max-h-[70vh] overflow-y-auto pr-1 space-y-space-lg">
          {levelsOpen && user && <ChallengesPanel client={client} guildId={guildId} meId={user.id} />}
          {levelsOpen && <LevelsPanel client={client} guildId={guildId} mode="leaderboard" />}
        </div>
      </Modal>

      <GuildEventsModal
        open={eventsOpen}
        onClose={() => setEventsOpen(false)}
        guildId={guildId}
        channels={channels}
      />

      <UserProfileCard
        open={Boolean(profileUser)}
        onClose={() => setProfileUser(null)}
        loadShowcase={(id) => client.getUserShowcase(id)}
        variant="popout"
        user={{
          id: profileUser?.id ?? '',
          displayName: profileUser?.displayName ?? '',
          username: profileUser?.username,
          avatarUrl: profileUser?.avatarUrl,
          bannerUrl: profileUser?.bannerUrl,
          bannerColor: profileUser?.bannerColor,
          bio: profileUser?.bio,
          status: profileUser?.status,
          customStatus: profileUser?.customStatus,
          activity: profileUser?.activity,
          isBot: profileUser?.isBot,
          roles: profileUser?.roles,
          socialLinks: profileUser?.socialLinks,
          accentColor: profileUser?.accentColor,
        }}
        onJoinActivity={(act) => {
          if (act.join?.guildId && act.join.channelId) {
            setProfileUser(null);
            router.push(`/channels/${act.join.guildId}/${act.join.channelId}`);
          }
        }}
        actions={
          profileUser && profileUser.id !== user?.id
            ? [
                ...(profileUser.isBot || profileUser.id === DRACORD_BOT_USER_ID
                  ? []
                  : [
                      {
                        id: 'dm',
                        label: 'Mesaj gönder',
                        onClick: () =>
                          void openMemberDm(profileUser.id, Boolean(profileUser.isBot)),
                      },
                      ...(friendIds.has(profileUser.id)
                        ? []
                        : [
                            {
                              id: 'friend',
                              label: 'Arkadaşlık isteği gönder',
                              onClick: () => void sendFriendRequest(profileUser.id),
                            },
                          ]),
                      {
                        id: 'block',
                        label: 'Engelle',
                        danger: true,
                        onClick: () => void blockMember(profileUser.id),
                      },
                    ]),
              ]
            : []
        }
      />
      <ActivitiesPicker
        open={activitiesPickerOpen}
        onClose={() => setActivitiesPickerOpen(false)}
        guildId={guildId}
        channels={channels}
      />
      </div>
    </AppShell>
  );
}
