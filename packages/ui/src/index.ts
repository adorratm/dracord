export { cn } from './lib/cn';
export {
  presenceDotClass,
  presenceLabelTr,
  activityLineTr,
  memberSubtitleTr,
} from './lib/presence';
export { ActivityLine } from './components/ActivityLine';
export { openActivityUrl } from './lib/open-activity-url';
export {
  useVoiceChannelStatuses,
  voiceStatusErrorMessage,
} from './lib/use-voice-channel-status';
export type { VoiceChannelStatusClient } from './lib/use-voice-channel-status';
export { VoiceChannelStatusChip } from './components/VoiceChannelStatusChip';
export { useScheduledMessages, formatScheduleTime } from './lib/use-scheduled-messages';
export type {
  ScheduledMessagesClient,
  ScheduledMessagesController,
} from './lib/use-scheduled-messages';
export { ScheduleMessageDialog, ScheduledMessagesBar } from './components/ScheduleMessageDialog';
export {
  externalTranslateUrl,
  languageNameTr,
  onDeviceTranslationSupported,
  preferredTranslateTarget,
  translateOnDevice,
} from './lib/translate';
export type { TranslateResult } from './lib/translate';
export { LevelsPanel, LevelBar } from './components/LevelsPanel';
export { GuildStatsPanel } from './components/GuildStatsPanel';
export { TournamentsPanel } from './components/TournamentsPanel';
export { ChallengesPanel } from './components/ChallengesPanel';
export { AnnotationLayer, AnnotationToolbar } from './components/AnnotationLayer';
export { CaptionsButton, CaptionsOverlay } from './components/Captions';
export { AutomodSettings } from './components/AutomodSettings';
export { GuildFaqSettings } from './components/GuildFaqSettings';
export { SessionsPanel } from './components/SessionsPanel';
export { PasskeysPanel } from './components/PasskeysPanel';
export { E2eeDmBar } from './components/E2eeDmBar';
export { buildSidebarCategories } from './lib/sidebar-channels';
export { useRemoteControl } from './lib/use-remote-control';
export { type RcRoomLike, sanitizeRcInput } from './lib/remote-control-rtc';
export type { RemoteControlUi } from './lib/use-remote-control';
export { E2eeDevicesPanel } from './components/E2eeDevicesPanel';
export type { E2eeDevicesClient } from './components/E2eeDevicesPanel';
export { browserE2eeManager, useE2eeDm } from './lib/use-e2ee-dm';
export type { E2eeDmClient, E2eeDmController } from './lib/use-e2ee-dm';
export type { PasskeysClient } from './components/PasskeysPanel';
export { loginWithPasskey, passkeySupported, registerPasskey } from './lib/passkey';
export type { PasskeyClient } from './lib/passkey';
export type { SessionsClient } from './components/SessionsPanel';
export type { GuildFaqClient } from './components/GuildFaqSettings';
export type { AutomodClient } from './components/AutomodSettings';
export { useVoiceCaptions } from './lib/use-voice-captions';
export type { CaptionLine, CaptionsClient, VoiceCaptionsController } from './lib/use-voice-captions';
export { useScreenAnnotations, strokeAlpha } from './lib/use-screen-annotations';
export type { AnnotationStroke, ScreenAnnotationController, AnnotationClient } from './lib/use-screen-annotations';
export type { ChallengesClient } from './components/ChallengesPanel';
export type { TournamentsClient } from './components/TournamentsPanel';
export { GuildPublicPageSettings } from './components/GuildPublicPageSettings';
export { GuildBadgeChip, ShowcasePicker, invalidateUserShowcase, useUserShowcase } from './components/GuildBadge';
export type { ShowcaseClient } from './components/GuildBadge';
export type { GuildPublicPageClient } from './components/GuildPublicPageSettings';
export type { GuildStatsClient } from './components/GuildStatsPanel';
export { VoiceMessagePlayer } from './components/VoiceMessagePlayer';
export { SoundboardButton } from './components/SoundboardButton';
export { CatchupButton } from './components/CatchupButton';
export { GameFrame } from './components/GameFrame';
export { AppGameRoom } from './components/AppGameRoom';
export { GamesLauncherButton } from './components/GamesLauncherButton';
export { useGameSessions } from './lib/use-game-sessions';
export type { GamesClient } from './lib/use-game-sessions';
export type { CatchupClient } from './components/CatchupButton';
export { summarizeOnDevice, summarizerSupported } from './lib/summarize';
export type { SoundboardManageClient } from './components/SoundboardButton';
export { useSoundboard, getSoundboardVolume, setSoundboardVolume } from './lib/use-soundboard';
export type { SoundboardClient } from './lib/use-soundboard';
export {
  useVoiceRecorder,
  sendVoiceMessage,
  voiceRecordingSupported,
  formatVoiceDuration,
} from './lib/use-voice-recorder';
export type { VoiceRecording, VoiceMessageClient } from './lib/use-voice-recorder';
export type { LevelsClient } from './components/LevelsPanel';
export {
  APP_TOUR_STEPS,
  APP_TOUR_STORAGE_KEY,
  APP_TOUR_STORAGE_KEY_LEGACY,
  APP_TOUR_STORAGE_KEY_LEGACY_DESKTOP,
  appTourTargetSelector,
  hasCompletedAppTour,
  markAppTourCompleted,
  parseAppTourCompleted,
  resetAppTour,
  serializeAppTourCompleted,
} from '@dracord/types';
export type { AppTourMood, AppTourStep } from '@dracord/types';

export { Logo } from './components/Logo';
export type { LogoProps } from './components/Logo';

export { Avatar } from './components/Avatar';
export type { AvatarProps } from './components/Avatar';

export { TitleBar } from './components/TitleBar';
export type { TitleBarProps, TitleBarNavId, TitleBarWindowControls } from './components/TitleBar';

export { ServerRail } from './components/ServerRail';
export type {
  ServerRailProps,
  ServerRailGuild,
  ServerRailGuildAction,
} from './components/ServerRail';

export { ChannelSidebar, UserPanel } from './components/ChannelSidebar';
export type {
  ChannelSidebarProps,
  SidebarCategory,
  SidebarChannelItem,
  SidebarChannelType,
  SidebarThreadItem,
  SidebarVoiceMember,
  SidebarVoiceMemberAction,
  UserPanelProps,
  UserPanelAudioDevice,
} from './components/ChannelSidebar';

export { MemberList } from './components/MemberList';
export type {
  MemberListProps,
  MemberListGroup,
  MemberListMember,
  MemberListAction,
} from './components/MemberList';

export { RoleBadge, ROLE_BADGE_STYLES } from './components/RoleBadge';
export type { RoleBadgeProps } from './components/RoleBadge';

export { UserProfileCard } from './components/UserProfileCard';
export type { UserProfileCardProps } from './components/UserProfileCard';

export { VideoStickerTrimmer } from './components/VideoStickerTrimmer';
export type { VideoStickerTrimmerProps } from './components/VideoStickerTrimmer';

export { UserHoverCard } from './components/UserHoverCard';
export type { UserHoverCardUser } from './components/UserHoverCard';

export { SocialLinksRow, SOCIAL_LINK_KEYS, socialEntries } from './components/SocialLinksRow';
export type { SocialLinkKey } from './components/SocialLinksRow';

export { MessageList, MessageItem } from './components/MessageList';
export type { MessageListProps, MessageItemProps, MessageItemActions } from './components/MessageList';

export { MessageEmbedView } from './components/MessageEmbedView';
export type { MessageEmbedViewProps } from './components/MessageEmbedView';

export { QuickSwitcher } from './components/QuickSwitcher';
export type { QuickSwitcherProps } from './components/QuickSwitcher';

export { SearchPanel } from './components/SearchPanel';
export type { SearchPanelProps, SearchScope } from './components/SearchPanel';

export { ChatInput } from './components/ChatInput';
export type {
  ChatInputProps,
  ChatMediaPayload,
  GifSearchResult,
  ChatMentionUser,
  ChatMentionChannel,
} from './components/ChatInput';

export { FriendsHub } from './components/FriendsHub';
export type { FriendsHubProps, FriendsTab, FriendRow } from './components/FriendsHub';

export { VoiceStage } from './components/VoiceStage';
export { ParticipantVideo } from './components/ParticipantVideo';
export { ChannelPasswordForm } from './components/ChannelPasswordForm';
export { PlatformAdminDialog, type PlatformAdminAction } from './components/PlatformAdminDialog';
export { RemoteControlSurface } from './components/RemoteControlSurface';
export type {
  RemoteControlPointerEvent,
  RemoteControlKeyEvent,
} from './components/RemoteControlSurface';
export type {
  VoiceStageProps,
  VoiceParticipant,
  VoiceStageScreenShare,
  VoiceStageScreenShareOption,
} from './components/VoiceStage';

export { VolumeSlider } from './components/VolumeSlider';
export type { VolumeSliderProps } from './components/VolumeSlider';

export { SettingsShell } from './components/SettingsShell';
export {
  SettingsPage,
  SettingsSection,
  SettingsToggle,
  SettingsSelect,
  SettingsNote,
  SettingsSlider,
} from './components/SettingsControls';
export type { SettingsShellProps, SettingsNavItem, SettingsNavSection } from './components/SettingsShell';

export { LoginScreen } from './components/LoginScreen';
export type { LoginScreenProps } from './components/LoginScreen';

export { Modal } from './components/Modal';
export type { ModalProps } from './components/Modal';

export {
  Skeleton,
  GuildNavSkeleton,
  ChatSkeleton,
  DiscoverSkeleton,
} from './components/Skeleton';
export type { SkeletonProps } from './components/Skeleton';

export { Tooltip } from './components/Tooltip';
export type { TooltipProps, TooltipSide } from './components/Tooltip';

export { ConfirmDialog } from './components/ConfirmDialog';
export type { ConfirmDialogProps } from './components/ConfirmDialog';

export { SearchableSelect, SearchableSelectField } from './components/SearchableSelect';
export type {
  SearchableSelectProps,
  SearchableSelectOption,
} from './components/SearchableSelect';

export { MessageAttachmentView, MediaLightbox } from './components/MessageAttachmentView';
export type {
  MessageAttachmentViewProps,
  MediaLightboxProps,
  ImageModerationProps,
} from './components/MessageAttachmentView';

export {
  addCustomSticker,
  applyStickerCloudState,
  dataUrlToFile,
  loadCustomStickers,
  loadFavoriteIds,
  loadRecentIds,
  pullStickersFromCloud,
  pushRecentId,
  readImageFileAsSticker,
  removeCustomSticker,
  setStickerCloudBridge,
  snapshotStickers,
  toggleFavoriteId,
} from './lib/sticker-store';
export type { StoredSticker, StickerKind, StickerCloudState } from './lib/sticker-store';
export {
  GAME_VOICE_BOOST,
  gameVoiceLevel,
  isGameFrameOpen,
  isVoiceActive,
  onGameFrameChange,
  onVoiceActivity,
  registerGameFrame,
  reportVoiceActivity,
  setSpatialGains,
  spatialGainFor,
} from './lib/game-audio';

// A8 — bas-konuş / ses kısayolları
export * from './lib/voice-input';
export { useVoiceInputSettings } from './lib/use-voice-input';
export { usePushToTalk } from './lib/use-push-to-talk';
export { KeybindCapture } from './components/KeybindCapture';
export { VoiceInputSettings } from './components/VoiceInputSettings';

// E5 — KVKK veri dökümü + bekleyen hesap silme
export { AccountDeletionBanner, DataExportSection, formatDeletionDate } from './components/AccountData';

// E4 — QR ile giriş
export { QrApproveCard, QrCodeSvg, QrLoginPanel, QR_LOGIN_WEB_BASE, qrLoginUrl } from './components/QrLogin';

// B5 — katılış ekranı + tepki rolleri
export {
  GuildOnboardingModal,
  GuildOnboardingSettings,
  ReactionRolesSettings,
  isSelfAssignableRole,
  parseMessageRef,
} from './components/GuildOnboarding';

// C5 — takım arama ilanları
export { LfgBoard } from './components/LfgBoard';

// B8 — yavaş mod + duyuru takibi
export { AnnouncementFollowButton, ChannelExtrasSettings, SLOW_MODE_OPTIONS, slowModeLabel } from './components/ChannelExtras';

// B9 — yıldız panosu
export { StarboardSettings } from './components/StarboardSettings';

// G1 — medya galerisi
export { MediaGalleryModal } from './components/MediaGallery';

// B7 — çekiliş + doğum günü
export { GiveawaysPanel, GuildBirthdaySettings, MyBirthdaySettings } from './components/Giveaways';

// B6 — destek talepleri
export { TicketSettings, TicketsPanel } from './components/Tickets';

// ses kanalına çağrı (sesli olmayan üyeyi sürükleyince)
export { VoiceSummonPrompt } from './components/VoiceSummonPrompt';

// sunucu kenar çubuğu araç satırı
export { GuildQuickActions, type GuildQuickAction } from './components/GuildQuickActions';
export { HeaderOverflowMenu, type HeaderOverflowItem } from './components/HeaderOverflowMenu';

// A9 — RNNoise gürültü engelleme
export { RnnoiseTrackProcessor, isRnnoiseSupported, loadNoiseEngine, saveNoiseEngine, NOISE_ENGINE_KEY, type NoiseEngine } from './lib/rnnoise-processor';
export { NoiseEngineSettings } from './components/NoiseEngineSettings';

// A10 — kamera arka planı
export * from './lib/camera-background';
export { useCameraBackground } from './lib/use-camera-background';
export { CameraBackgroundPicker } from './components/CameraBackgroundPicker';

// F1 — profil süsleri
export { ProfileDecorPicker } from './components/ProfileDecorPicker';
export { ensureProfileDecorStyles } from './lib/profile-decor';

// G3 — beyaz tahta
export { Whiteboard, type WhiteboardClient } from './components/Whiteboard';
export { SubscriptionsPanel, SubscriptionSettings } from './components/GuildSubscriptions';
export type { SubscriptionsClient } from './components/GuildSubscriptions';
export { StreamStatsOverlay } from './components/StreamStatsOverlay';
export { summarizeStats, type StreamStats } from './lib/stream-stats';
export { SHARE_CODECS, loadShareCodec, saveShareCodec, canSendCodec, shareCodecPublishOptions, resolveShareCodec, probeEncode, type ShareCodec, type ResolvedShareCodec, type EncodeProbe, type ShareCap } from './lib/share-codec';
export { ShareCodecSettings } from './components/ShareCodecSettings';
export { ActivityLobby } from './components/ActivityLobby';
export { YearRecap, recapSeasonYear } from './components/YearRecap';
export { renderRecapCard, shareRecapCard } from './lib/recap-card';
export { GuildBackupPanel, readBackupFile } from './components/GuildBackupPanel';
export { StreakCard } from './components/StreakCard';
export { streakTierIcon, STREAK_TIERS } from './lib/streak';
export { KanbanBoard, positionAt } from './components/KanbanBoard';
export { FocusTimer } from './components/FocusTimer';
export { StreamAlertsPanel } from './components/StreamAlertsPanel';
export { useSpatialVoice, MAHALLE_ASPECT, type SpatialVoice, type SpatialClient } from './lib/use-spatial-voice';
export { SpatialRoom, MahalleButton, type SpatialRoomPerson } from './components/SpatialRoom';
export { Draco, DracoEmpty, type DracoMood, type DracoProps, type DracoEmptyProps } from './components/Draco';
export { AppTour, type AppTourProps } from './components/AppTour';
export { GuildEventsModal, type GuildEventsClient } from './components/GuildEventsModal';
export { NotificationBell, type NotificationBellProps, type NotificationBellClient } from './components/NotificationBell';
export { useFriendIds } from './lib/use-friend-ids';
export { useGuildRolesVersion } from './lib/use-guild-roles-version';
