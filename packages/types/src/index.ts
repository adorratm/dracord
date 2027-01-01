export type PresenceStatus = 'ONLINE' | 'IDLE' | 'DND' | 'OFFLINE';

export type ChannelType =
  | 'TEXT'
  | 'VOICE'
  | 'CATEGORY'
  | 'FORUM'
  | 'GAME'
  | 'WATCH_PARTY';

/** GAME kanalı alt türü (WATCH_PARTY ayrı ChannelType) */
export type GameChannelKind =
  | 'billiards'
  | 'okey'
  | 'bowling'
  | 'tavla'
  | 'blackjack'
  | 'trivia'
  | 'words'
  /** geliştirici portalındaki bir oyun (gameAppId) */
  | 'app';

/** API + istemciler için tek kaynak — GAME createChannel allowlist */
export const GAME_CHANNEL_KINDS: readonly GameChannelKind[] = [
  'billiards',
  'okey',
  'bowling',
  'tavla',
  'blackjack',
  'trivia',
  'words',
  'app',
] as const;

export interface SocialLinks {
  website?: string;
  twitter?: string;
  github?: string;
  discord?: string;
  youtube?: string;
  instagram?: string;
  twitch?: string;
  linkedin?: string;
  steam?: string;
  spotify?: string;
  tiktok?: string;
  facebook?: string;
}

export {
  DESKTOP_GAME_BY_APP_ID,
  desktopGameImageUrl,
  desktopGameName,
  desktopGameUrl,
} from './desktop-games';
export type { DesktopGameEntry } from './desktop-games';

export {
  toSpotifyAppUri,
  toSpotifyWebUrl,
  isSpotifyUrl,
} from './spotify-link';

/** Discord tarzı canlı aktivite (oyun / dinleme / izleme) */
export type UserActivityType = 'playing' | 'watching' | 'listening' | 'custom';
export type UserActivitySource = 'dracord' | 'spotify' | 'desktop' | 'manual';

export interface UserActivity {
  type: UserActivityType;
  name: string;
  details?: string | null;
  startedAt?: string | null;
  source: UserActivitySource;
  /** Kapak / ikon URL (Spotify albüm vb.) */
  imageUrl?: string | null;
  /** Spotify / harici deep link */
  url?: string | null;
  join?: {
    guildId: string;
    channelId: string;
    sessionId?: string;
  } | null;
  /** Masaüstü algılama için exe adı (gizli tutulabilir) */
  desktopAppId?: string | null;
  /** Bu aktivitenin geçerlilik sonu (ISO) — TTL */
  expiresAt?: string | null;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  status: PresenceStatus;
  customStatus?: string | null;
  /** Birincil canlı aktivite (öncelik: dracord > desktop > spotify) */
  activity?: UserActivity | null;
  /** Tüm canlı aktiviteler — oyun + Spotify aynı anda (alt alta) */
  activities?: UserActivity[] | null;
  usernameConfirmed?: boolean;
  bannerColor?: string | null;
  bannerUrl?: string | null;
  bio?: string | null;
  accentColor?: string | null;
  /** F1 — avatar süsü (AVATAR_DECORATIONS) */
  avatarDecoration?: AvatarDecorationId | null;
  /** F1 — profil kartı efekti (PROFILE_EFFECTS) */
  profileEffect?: ProfileEffectId | null;
  socialLinks?: SocialLinks | null;
  /** true ise link/medya önizlemeleri sansürlü (bulanık / gizli) gösterilir */
  censorLinkPreviews?: boolean;
  /** Sistem / müzik botu */
  isBot?: boolean;
  /** Yalnızca kendi profilinde: 2FA açık mı */
  twoFactorEnabled?: boolean;
  /** E5 — yalnız kendi hesabın: kalıcı silinme zamanı (ISO), iptal edilebilir */
  deletionScheduledAt?: string | null;
  /** Platform süper admin (ADMIN_EMAILS) */
  isPlatformAdmin?: boolean;
  /** Sunucu üyeliğinde dolu — rol rozetleri */
  roles?: MemberRoleSummary[];
}

/** Animasyonlu rol rozeti stilleri */
export type RoleBadgeKey =
  | 'none'
  | 'crown'
  | 'shield'
  | 'star'
  | 'fire'
  | 'sparkle'
  | 'diamond'
  | 'heart';

/** Profil kartı arka plan temaları */
export type RoleProfileBgKey =
  | 'none'
  | 'aurora'
  | 'ember'
  | 'ocean'
  | 'noir'
  | 'candy'
  | 'mint'
  | 'sunset';

export interface MemberRoleSummary {
  id: string;
  name: string;
  color: string;
  position: number;
  badgeKey?: RoleBadgeKey | null;
  profileBgKey?: RoleProfileBgKey | null;
  hoist?: boolean;
}

export interface FriendPendingLists {
  incoming: PublicUser[];
  outgoing: PublicUser[];
}

export interface VoiceMemberSummary {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  muted?: boolean;
  deafened?: boolean;
  isBot?: boolean;
  speaking?: boolean;
  /** Ekran paylaşımı aktif */
  screenSharing?: boolean;
  /** ISO timestamp — kanala katıldığı an (kişi başına süre için) */
  joinedAt?: string;
}

/** Müzik kuyruk parçası */
export const DRACORD_BOT_USER_ID = 'system-dracord-bot';

export interface MusicTrack {
  id: string;
  title: string;
  url: string;
  /** yt-dlp için nihai YouTube URL veya ytsearch ifadesi */
  source: string;
  requestedById: string;
  requestedByName: string;
  durationSec?: number | null;
  thumbnailUrl?: string | null;
}

export interface MusicQueueState {
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  nowPlaying: MusicTrack | null;
  queue: MusicTrack[];
  paused: boolean;
  volume: number;
}

export type MusicJobType =
  | 'ensure_session'
  | 'play_next'
  | 'skip'
  | 'pause'
  | 'resume'
  | 'stop'
  | 'set_volume';

export interface MusicJobPayload {
  type: MusicJobType;
  guildId: string;
  voiceChannelId: string;
  textChannelId?: string;
  volume?: number;
}

export type DiscoverCategory =
  | 'gaming'
  | 'music'
  | 'entertainment'
  | 'tech'
  | 'education';

export const DISCOVER_CATEGORIES: { id: DiscoverCategory; label: string }[] = [
  { id: 'gaming', label: 'Oyun' },
  { id: 'music', label: 'Müzik' },
  { id: 'entertainment', label: 'Eğlence' },
  { id: 'tech', label: 'Bilim ve Teknoloji' },
  { id: 'education', label: 'Eğitim' },
];

/** Keşfet → Uygulamalar (web / desktop / mobil ortak) */
export type DiscoverCuratedApp = {
  id: string;
  name: string;
  tagline: string;
  description: string;
  icon: string;
  kind: 'game' | 'utility';
  /** GAME kanalı gameKind eşlemesi */
  gameChannelHint?: string;
  /** Web / desktop kart gradient (Tailwind) */
  gradient: string;
  /** Mobil kart vurgu rengi */
  accent: string;
};

export const DISCOVER_CURATED_APPS: DiscoverCuratedApp[] = [
  {
    id: 'billiards',
    name: 'Bilardo',
    tagline: 'Masada rastgele oyun',
    description: 'Sunucundaki oyun kanalında bilardo masası aç ve arkadaşlarınla oyna.',
    icon: 'sports_bar',
    kind: 'game',
    gameChannelHint: 'billiards',
    gradient: 'from-emerald-700/80 via-teal-800/50 to-surface-container-high',
    accent: '#0d9488',
  },
  {
    id: 'okey',
    name: 'Okey',
    tagline: 'Klasik masa oyunu',
    description: 'Dört kişilik okey masası — oyun kanalından Başlat.',
    icon: 'grid_view',
    kind: 'game',
    gameChannelHint: 'okey',
    gradient: 'from-amber-700/70 via-orange-900/40 to-surface-container-high',
    accent: '#d97706',
  },
  {
    id: 'blackjack',
    name: '21 Blackjack',
    tagline: 'Kurpiyere karşı',
    description: '4 kişilik blackjack masası — kart al, dur, double.',
    icon: 'style',
    kind: 'game',
    gameChannelHint: 'blackjack',
    gradient: 'from-emerald-800/70 via-green-950/50 to-surface-container-high',
    accent: '#059669',
  },
  {
    id: 'bowling',
    name: 'Bowling',
    tagline: 'Şeritlerde skor',
    description: 'Oyun kanalında bowling — tur at, skor tut, arkadaşlarınla yarış.',
    icon: 'sports_martial_arts',
    kind: 'game',
    gameChannelHint: 'bowling',
    gradient: 'from-sky-700/70 via-cyan-900/40 to-surface-container-high',
    accent: '#0284c7',
  },
  {
    id: 'tavla',
    name: 'Tavla',
    tagline: 'Klasik ikili masa',
    description: 'İki kişilik tavla — oyun kanalından Başlat.',
    icon: 'casino',
    kind: 'game',
    gameChannelHint: 'tavla',
    gradient: 'from-rose-700/70 via-red-950/40 to-surface-container-high',
    accent: '#e11d48',
  },
  {
    id: 'watch',
    name: 'Watch Party',
    tagline: 'Birlikte izle',
    description: 'Watch Party kanalında video senkronu, ses ve sohbet.',
    icon: 'live_tv',
    kind: 'utility',
    gradient: 'from-indigo-700/70 via-violet-900/40 to-surface-container-high',
    accent: '#6366f1',
  },
  {
    id: 'trivia',
    name: 'Trivia',
    tagline: 'Bilgi yarışması',
    description: 'Çoktan seçmeli sorular — arkadaşlarınla puan kapışması.',
    icon: 'quiz',
    kind: 'game',
    gameChannelHint: 'trivia',
    gradient: 'from-fuchsia-700/70 via-purple-950/40 to-surface-container-high',
    accent: '#c026d3',
  },
  {
    id: 'words',
    name: 'Kelime',
    tagline: 'Harf tahmin',
    description: 'Gizli kelimeyi harf harf bul — adam asmaca tarzı.',
    icon: 'spellcheck',
    kind: 'game',
    gameChannelHint: 'words',
    gradient: 'from-lime-700/70 via-green-950/40 to-surface-container-high',
    accent: '#65a30d',
  },
];

export interface GuildSummary {
  id: string;
  name: string;
  iconUrl: string | null;
  bannerUrl?: string | null;
  ownerId: string;
  discoverable?: boolean;
  /** Keşfet kategorisi (varsayılan gaming) */
  discoverCategory?: DiscoverCategory;
  memberCount?: number;
  /** Keşfet’te platform admin pin */
  discoverPinned?: boolean;
  discoverPinOrder?: number | null;
  /** AFK ses kanalı */
  afkChannelId?: string | null;
  /** Konuşmadan sonra AFK’ya taşıma (dakika); 0 = kapalı */
  afkTimeoutMinutes?: number;
  /** Aktif takviye sayısı */
  boostCount?: number;
  /** 0–3 (eşikler: 2 / 7 / 14) */
  boostLevel?: number;
  /** Özel davet adresi: dracord.com.tr/s/<vanityCode> ve /invite/<vanityCode> */
  vanityCode?: string | null;
  /** Herkese açık tanıtım sayfası (B3) */
  publicPage?: boolean;
  publicDescription?: string | null;
  /** Sunucu rozeti (B4) — üyeler profilinde gösterebilir */
  badgeTag?: string | null;
  badgeEmoji?: string | null;
}

// ── Sunucu rozeti + profil vitrini (B4) ──
export const GUILD_BADGE_LIMITS = { tagMin: 2, tagMax: 5, emojiMax: 16 } as const;
const BADGE_RESERVED = new Set(['DRCD', 'DRACO', 'ADMIN', 'MOD', 'STAFF', 'RESMI', 'SYS']);
/** Büyük harf; A-Z, 0-9 ve Türkçe harfler. Geçersizse null. */
export function normalizeBadgeTag(raw: string): string | null {
  const t = String(raw ?? '').trim().toLocaleUpperCase('tr-TR').replace(/\s+/g, '');
  if (t.length < GUILD_BADGE_LIMITS.tagMin || t.length > GUILD_BADGE_LIMITS.tagMax) return null;
  if (!/^[A-Z0-9ÇĞİÖŞÜ]+$/.test(t)) return null;
  if (BADGE_RESERVED.has(t)) return null;
  return t;
}
/** Tek emoji (veya boş). Harf/rakam/URL içeremez. */
export function normalizeBadgeEmoji(raw: string | null | undefined): string | null {
  const e = String(raw ?? '').trim();
  if (!e) return null;
  if (e.length > GUILD_BADGE_LIMITS.emojiMax) return null;
  if (/[\p{L}\p{N}\s<>:/]/u.test(e.replace(/[\u200d\ufe0f]/g, ''))) return null;
  return e;
}

export interface GuildBadgeDto {
  guildId: string;
  name: string;
  iconUrl: string | null;
  tag: string;
  emoji: string | null;
  /** Tanıtım sayfası açıksa */
  vanityCode: string | null;
}

export interface UserShowcaseDto {
  userId: string;
  badge: GuildBadgeDto | null;
  /** O sunucudaki seviye (varsa) */
  level: number | null;
  /** Oyun istatistikleri (en çok oynanan önce) */
  /** harici oyunlarda `name` (oyun adı) ve `best` (en iyi puan) da gelir */
  games?: Array<{ kind: string; played: number; wins: number; name?: string; best?: number }>;
  /** Kazanılan turnuva sayısı */
  tournamentWins?: number;
  /** Günlük seri rozeti */
  streak?: { current: number; best: number; tier: number | null } | null;
}

// ── Sunucu tanıtım sayfası + özel URL (B3) ──
export const VANITY_LIMITS = { min: 3, max: 32, descMax: 1000 } as const;
/** Ürün yolları / marka ile çakışmasın */
export const VANITY_RESERVED = new Set([
  'admin', 'api', 'app', 'auth', 'channels', 'dracord', 'destek', 'discover', 'download', 'embed', 'help',
  'invite', 'kesfet', 'legal', 'login', 'logout', 'me', 'oauth', 'official', 'resmi', 'settings', 'support',
  'status', 'staff', 'team', 'www', 'yardim', 'moderator', 'mod', 'system', 'sistem', 'everyone', 'here',
]);
/** Küçük harf, a-z 0-9 ve tire; baş/son tire yok. Geçersizse null. */
export function normalizeVanityCode(raw: string): string | null {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\u0307/g, '')
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/\s+/g, '-');
  if (v.length < VANITY_LIMITS.min || v.length > VANITY_LIMITS.max) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(v) || v.includes('--')) return null;
  if (VANITY_RESERVED.has(v)) return null;
  return v;
}

export interface GuildPublicPageDto {
  id: string;
  name: string;
  vanityCode: string;
  iconUrl: string | null;
  bannerUrl: string | null;
  description: string | null;
  category: DiscoverCategory;
  memberCount: number;
  /** Şu an ses kanallarında olan kişi */
  inVoiceCount: number;
  boostLevel: number;
  createdAt: string;
  /** Herkese açık metin kanalı adları (en fazla 8) */
  channels: string[];
}

export function guildBoostLevel(boostCount: number): number {
  if (boostCount >= 14) return 3;
  if (boostCount >= 7) return 2;
  if (boostCount >= 2) return 1;
  return 0;
}

export interface CategoryDto {
  id: string;
  guildId: string;
  name: string;
  position: number;
}

export interface ChannelSummary {
  id: string;
  guildId: string | null;
  name: string;
  type: ChannelType;
  /** GAME kanalları için */
  gameKind?: GameChannelKind | null;
  /** gameKind 'app' ise: geliştirici portalındaki oyunun kimliği */
  gameAppId?: string | null;
  categoryId: string | null;
  position: number;
  topic?: string | null;
  /** B8 — yavaş mod (sn) */
  slowModeSec?: number;
  /** B8 — duyuru kanalı (takip edilebilir) */
  isAnnouncement?: boolean;
  voiceMembers?: VoiceMemberSummary[];
  /** Ses kanalı durum metni (istemci tarafında birleştirilir; VOICE_CHANNEL_STATUS) */
  voiceStatus?: string | null;
  /** Görüntüleyen için okunmamış mesaj var mı */
  unread?: boolean;
  /** Okunmamış mesaj sayısı (TEXT / DM) */
  unreadCount?: number;
  lastReadMessageId?: string | null;
  /** Self-DM (notlar) kanalı */
  selfNotes?: boolean;
  /** DM kanalı kimliği (guild dışı) */
  dmChannelId?: string | null;
  /** DM karşı taraf */
  peerUserId?: string | null;
  peerAvatarUrl?: string | null;
  peerStatus?: PresenceStatus | null;
  peerActivity?: UserActivity | null;
  peerActivities?: UserActivity[] | null;
  /** Kanal kilitli mi */
  locked?: boolean;
  /** Şifre var mı (hash asla gönderilmez) */
  hasPassword?: boolean;
  /** Görüntüleyen girebilir mi: şifre yok, yetkili ya da şifreyi daha önce girmiş */
  unlocked?: boolean;
  /** Odaya girmesi engellenen kullanıcı id’leri (yalnızca yetkiliye) */
  deniedUserIds?: string[];
  /** Kanal izin overwrite’ları */
  permissionOverwrites?: Array<{
    id: string;
    type: 'role' | 'member';
    allow: string[];
    deny: string[];
  }>;
}

export interface MessageAttachment {
  id: string;
  url: string;
  filename: string;
  contentType: string;
  size: number;
  /** Sesli mesaj (A1) — oynatıcı dalga formu ile gösterilir */
  voice?: boolean;
  /** Ses süresi (sn) */
  durationSec?: number;
  /** 0–255 genlik örnekleri (≤ VOICE_WAVEFORM_POINTS) */
  waveform?: number[];
}

export const VOICE_MESSAGE_MAX_SEC = 300;
export const VOICE_WAVEFORM_POINTS = 48;

/** Sesli mesaj ek alanlarını güvenli aralığa çek (sunucu + istemci) */
export function sanitizeVoiceAttachment<T extends MessageAttachment>(a: T): T {
  if (!a.voice && a.durationSec === undefined && a.waveform === undefined) return a;
  const out = { ...a } as T;
  const isAudio = typeof a.contentType === 'string' && a.contentType.startsWith('audio/');
  out.voice = Boolean(a.voice) && isAudio;
  if (a.durationSec !== undefined) {
    const d = Number(a.durationSec);
    out.durationSec = Number.isFinite(d) ? Math.min(VOICE_MESSAGE_MAX_SEC, Math.max(0, Math.round(d * 10) / 10)) : undefined;
  }
  if (a.waveform !== undefined) {
    out.waveform = Array.isArray(a.waveform)
      ? a.waveform
          .slice(0, VOICE_WAVEFORM_POINTS)
          .map((v) => Math.min(255, Math.max(0, Math.round(Number(v) || 0))))
      : undefined;
  }
  return out;
}

export interface MessageEmbedAction {
  id: string;
  label: string;
  /** Harici link (YouTube vb.) */
  url?: string | null;
  /** Uygulama içi eylem: replay | lyrics */
  action?: 'replay' | 'lyrics' | 'open' | null;
}

export interface MessageEmbed {
  url: string;
  title?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  siteName?: string | null;
  /** Müzik / bot butonları */
  actions?: MessageEmbedAction[];
}

export interface MessageReactionUserDto {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
}

export interface MessageReactionDto {
  emoji: string;
  count: number;
  me: boolean;
  /** Tepki bırakanlar (hover popover) */
  users?: MessageReactionUserDto[];
}

export interface MessagePollOptionDto {
  id: string;
  text: string;
  voteCount: number;
  voted: boolean;
  /** Son oy verenler (avatar strip) */
  voters?: MessageReactionUserDto[];
}

export interface MessagePollDto {
  question: string;
  options: MessagePollOptionDto[];
  multi: boolean;
  totalVotes: number;
  closed: boolean;
}

export type MessageViewerHide = 'hidden' | 'suppressed' | null;

export type MessageType = 'default' | 'heading';

export interface MessageReplyRef {
  id: string;
  authorId: string;
  authorName: string;
  contentPreview: string;
}

export interface MessageForwardedFrom {
  messageId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  contentPreview: string;
  createdAt: string;
}

export interface MessageDto {
  id: string;
  channelId: string;
  author: PublicUser;
  content: string;
  type?: MessageType;
  replyTo?: MessageReplyRef | null;
  pinnedAt?: string | null;
  /** Thread kökü (yanıtlar bu id altında) */
  threadRootId?: string | null;
  /** Ana akışta: bu mesaja bağlı thread yanıt sayısı */
  threadReplyCount?: number;
  forwardedFrom?: MessageForwardedFrom | null;
  attachments?: MessageAttachment[];
  embeds?: MessageEmbed[];
  reactions?: MessageReactionDto[];
  poll?: MessagePollDto | null;
  /** Görüntüleyen bu mesajı gizlediyse */
  viewerHide?: MessageViewerHide;
  /** Görüntüleyen yer imine eklediyse */
  bookmarked?: boolean;
  /** Görüntüleyen için bekleyen hatırlatma varsa */
  reminderAt?: string | null;
  /** E3 — uçtan uca şifreli içerik (content boştur; istemci çözer) */
  e2ee?: E2eePayload | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface MessageBookmarkDto {
  id: string;
  messageId: string;
  channelId: string;
  channelName: string | null;
  guildId: string | null;
  createdAt: string;
  message: MessageDto;
}

export type MessageReminderStatus = 'pending' | 'fired' | 'cancelled' | 'snoozed';

/** Zamanlanmış mesaj — sendAt zamanı gelince yazar adına normal mesaj olarak gönderilir */
export type ScheduledMessageStatus = 'pending' | 'sent' | 'failed' | 'cancelled';

export interface ScheduledMessageDto {
  id: string;
  channelId: string;
  guildId: string | null;
  channelName: string | null;
  content: string;
  attachments: MessageAttachment[];
  replyToId: string | null;
  sendAt: string;
  status: ScheduledMessageStatus;
  /** Gönderilince oluşan mesaj */
  sentMessageId: string | null;
  error: string | null;
  createdAt: string;
}

export const SCHEDULED_MESSAGE_LIMITS = {
  /** En erken (ms) */
  minDelayMs: 60_000,
  /** En geç (ms) — 30 gün */
  maxDelayMs: 30 * 24 * 60 * 60 * 1000,
  /** Kullanıcı başına bekleyen */
  maxPendingPerUser: 25,
} as const;

export interface MessageReminderDto {
  id: string;
  messageId: string;
  channelId: string | null;
  channelName: string | null;
  guildId: string | null;
  remindAt: string;
  status: MessageReminderStatus;
  snoozedUntil: string | null;
  createdAt: string;
  message: MessageDto | null;
}

export type GuildPermission =
  | 'ADMINISTRATOR'
  | 'MANAGE_GUILD'
  | 'MANAGE_CHANNELS'
  | 'MANAGE_MESSAGES'
  | 'MANAGE_ROLES'
  | 'KICK_MEMBERS'
  | 'BAN_MEMBERS'
  | 'MOVE_MEMBERS'
  | 'MODERATE_MEMBERS'
  | 'VIEW_CHANNELS'
  | 'SEND_MESSAGES'
  | 'CREATE_POLLS'
  | 'ADD_REACTIONS';

export interface GuildPermissionsDto {
  guildId: string;
  owner: boolean;
  permissions: GuildPermission[];
  /** Platform süper admin — tüm yetkiler */
  platformAdmin?: boolean;
}

export interface MessagePage {
  items: MessageDto[];
  hasMore: boolean;
}

export interface SearchHitGuild {
  type: 'guild';
  id: string;
  name: string;
  iconUrl: string | null;
  discoverable?: boolean;
}

export interface SearchHitChannel {
  type: 'channel';
  id: string;
  guildId: string | null;
  name: string;
  channelType: ChannelType;
}

export interface SearchHitUser {
  type: 'user';
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface SearchHitMessage {
  type: 'message';
  id: string;
  channelId: string;
  guildId: string | null;
  dmChannelId: string | null;
  authorId: string;
  authorName: string;
  content: string;
  snippet: string;
  createdAt: string;
  /** Thread içi mesajlarda kök mesaj id; kökte null */
  threadRootId?: string | null;
}

export type SearchHit =
  | SearchHitGuild
  | SearchHitChannel
  | SearchHitUser
  | SearchHitMessage;

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
}

export interface RoleDto {
  id: string;
  guildId: string;
  name: string;
  color: string;
  position: number;
  permissions: string[];
  badgeKey?: RoleBadgeKey | null;
  profileBgKey?: RoleProfileBgKey | null;
  hoist?: boolean;
}

export interface GuildInviteDto {
  code: string;
  guildId: string;
  guildName: string;
  url: string;
  maxUses: number | null;
  uses: number;
  expiresAt: string | null;
}

export interface PresignUploadResponse {
  uploadUrl: string;
  publicUrl: string;
  key: string;
  expiresIn: number;
}

export interface VoiceStatePayload {
  guildId: string;
  channelId: string | null;
  user: VoiceMemberSummary;
  action: 'join' | 'leave' | 'update' | 'move';
  /** action=move iken hedef ses kanalı */
  targetChannelId?: string | null;
}

/** Sunucu ses roster snapshot — kanala girmeden sidebar için */
export interface VoiceSyncPayload {
  guildId: string;
  /** channelId → odadaki üyeler (boş kanallar genelde yok) */
  membersByChannel: Record<string, VoiceMemberSummary[]>;
  /** channelId → ses kanalı durum metni (yalnız dolu kanallar) */
  statusByChannel?: Record<string, VoiceChannelStatusPayload>;
}

/** Ses kanalı durum metni — en fazla VOICE_CHANNEL_STATUS_MAX karakter */
export const VOICE_CHANNEL_STATUS_MAX = 100;

export interface VoiceChannelStatusPayload {
  guildId: string;
  channelId: string;
  /** null = temizlendi */
  status: string | null;
  setById?: string | null;
  setByName?: string | null;
  updatedAt: string;
}

/** Durum metnini normalize et (istemci + sunucu aynı kural) */
export function normalizeVoiceChannelStatus(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return [...t].slice(0, VOICE_CHANNEL_STATUS_MAX).join('');
}

export type NotificationType =
  | 'MENTION'
  | 'ANNOUNCEMENT'
  | 'SYSTEM'
  | 'FRIEND'
  | 'DM'
  | 'REMINDER';

export interface NotificationDto {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  actorId: string | null;
  guildId: string | null;
  channelId: string | null;
  messageId: string | null;
  readAt: string | null;
  createdAt: string;
}

export const SocketEvents = {
  MESSAGE_CREATE: 'message:create',
  MESSAGE_UPDATE: 'message:update',
  MESSAGE_DELETE: 'message:delete',
  TYPING_START: 'typing:start',
  PRESENCE_UPDATE: 'presence:update',
  /** Profil / avatar / banner / displayName anlık güncelleme */
  USER_UPDATE: 'user:update',
  CHANNEL_JOIN: 'channel:join',
  /** İstemci canlılık yoklaması (ack) — uyku sonrası ölü bağlantıyı yakalamak için */
  CLIENT_PING: 'client:ping',
  CHANNEL_LEAVE: 'channel:leave',
  VOICE_STATE: 'voice:state',
  /** İstemci ister / sunucu guild roster snapshot gönderir */
  VOICE_SYNC: 'voice:sync',
  /** Ses kanalı durum metni (ör. "Valorant ranked") — kanaldakiler ayarlar, kanal boşalınca silinir */
  VOICE_CHANNEL_STATUS: 'voice:channel-status',
  /** Seviye atlama (guild odası) */
  LEVEL_UP: 'level:up',
  /** Soundboard çal (istemci → sunucu → aynı ses kanalı) */
  SOUNDBOARD_PLAY: 'soundboard:play',
  /** Harici oyun oturumu (ses kanalı) güncellendi */
  GAME_SESSION_UPDATE: 'game:session',
  /** C2 turnuva oluşturuldu / güncellendi (guild odası) */
  TOURNAMENT_UPDATE: 'tournament:update',
  /** C5 takım arama ilanı oluşturuldu / güncellendi / kapandı (guild odası) */
  LFG_UPDATE: 'lfg:update',
  /** Sunucuda rol / yetki değişti (guild odası) — istemciler yetkilerini yeniler */
  GUILD_ROLES_UPDATE: 'guild:roles',
  /** Sunucu platform yöneticisince kapatıldı / açıldı / silindi (üyelere) */
  GUILD_ACCESS: 'guild:access',
  /** Kanalın şifresi değişti (sunucudaki herkese) — istemci kanal listesini yeniler */
  CHANNEL_ACCESS: 'channel:access',
  /** B7 çekiliş oluşturuldu / güncellendi / bitti (guild odası) */
  GIVEAWAY_UPDATE: 'giveaway:update',
  /** sesli olmayan üyeyi yönetici ses kanalına çağırdı (hedef kullanıcıya) */
  VOICE_SUMMON: 'voice:summon',
  /** G3 beyaz tahta: çizgi eklendi / silindi / temizlendi (kanal odası) */
  WHITEBOARD_EVENT: 'whiteboard:event',
  KANBAN_EVENT: 'kanban:event',
  FOCUS_EVENT: 'focus:event',
  /** A4 ekran paylaşımı üzerine çizim (ses kanalındakilere) */
  SCREEN_ANNOTATE: 'screen:annotate',
  /** A7 canlı altyazı (konuşanın cihazında üretilir, yalnız metin) */
  VOICE_CAPTION: 'voice:caption',
  VOICE_SPATIAL: 'voice:spatial',
  /** E3 — DM şifreleme durumu / cihaz listesi değişti */
  DM_E2EE_UPDATE: 'dm:e2ee',
  /**
   * Aynı kullanıcının başka istemcisi (web/desktop/mobil/sekme) sesi aldı.
   * Eski istemci LiveKit’i bırakır; presence kanalda kalır.
   */
  VOICE_TAKEOVER: 'voice:takeover',
  /** DM / grup DM ses-görüntü araması */
  DM_CALL: 'dm:call',
  /** Ekran paylaşımı uzak kontrol (tek controller) */
  REMOTE_CONTROL_REQUEST: 'remote-control:request',
  REMOTE_CONTROL_RESPONSE: 'remote-control:response',
  REMOTE_CONTROL_REVOKE: 'remote-control:revoke',
  REMOTE_CONTROL_STATE: 'remote-control:state',
  REMOTE_CONTROL_INPUT: 'remote-control:input',
  NOTIFICATION_CREATE: 'notification:create',
  REACTION_UPDATE: 'reaction:update',
  ACTIVITY_UPSERT: 'activity:upsert',
  ACTIVITY_STATE: 'activity:state',
  ACTIVITY_LEAVE: 'activity:leave',
} as const;

/** Soket `guild:access` */
export interface GuildAccessPayload {
  guildId: string;
  state: 'closed' | 'open' | 'deleted';
  guildName: string;
  reason?: string | null;
}

/** Soket `channel:access` */
export interface ChannelAccessPayload {
  guildId: string;
  channelId: string;
  hasPassword: boolean;
}

/** Şifreli kanala şifresiz istek atılınca 403 gövdesindeki `code` */
export const CHANNEL_PASSWORD_REQUIRED = 'CHANNEL_PASSWORD_REQUIRED';

/** Soket `guild:roles` */
export interface GuildRolesUpdatePayload {
  guildId: string;
  /** Yalnız bu üyenin rolleri değişti; null = rolün kendisi değişti (herkesi etkileyebilir) */
  userId: string | null;
}

/** Uzak kontrol oturumu — kanal + paylaşan başına en fazla 1 controller */
export type RemoteControlStatus = 'idle' | 'pending' | 'active';

export interface RemoteControlStatePayload {
  guildId: string;
  channelId: string;
  /** Ekranı paylaşan kullanıcı */
  sharerId: string;
  status: RemoteControlStatus;
  /** İstek atan / aktif controller */
  controllerId: string | null;
  controllerName?: string | null;
  sharerName?: string | null;
  reason?: string | null;
}

export interface RemoteControlRequestPayload {
  guildId: string;
  channelId: string;
  sharerId: string;
}

export interface RemoteControlResponsePayload {
  guildId: string;
  channelId: string;
  sharerId: string;
  controllerId: string;
  accept: boolean;
}

export interface RemoteControlRevokePayload {
  guildId: string;
  channelId: string;
  sharerId: string;
  reason?: string;
}

/** Normalize edilmiş video koordinatları (0–1, object-contain içerik kutusu) */
export interface RemoteControlInputPayload {
  guildId: string;
  channelId: string;
  sharerId: string;
  type: 'move' | 'down' | 'up' | 'wheel' | 'key';
  nx?: number;
  ny?: number;
  button?: number;
  deltaY?: number;
  key?: string;
  code?: string;
  /** keydown | keyup */
  keyAction?: 'down' | 'up';
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
}

/** Soket `user:update` — profil alanları (kısmi) */
export interface UserUpdatePayload {
  userId: string;
  avatarDecoration?: AvatarDecorationId | null;
  profileEffect?: ProfileEffectId | null;
  displayName?: string;
  username?: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  bannerColor?: string | null;
  accentColor?: string | null;
  bio?: string | null;
  socialLinks?: SocialLinks | null;
}

/** Aktif ses istemcisi değişimi — yalnızca hedef kullanıcının soketlerine gider */
export interface VoiceTakeoverPayload {
  /** Yeni lider istemci kimliği */
  clientId: string;
  channelId: string;
  guildId: string;
  platform?: string | null;
}

export type ActivityKind =
  | 'billiards'
  | 'okey'
  | 'bowling'
  | 'tavla'
  | 'blackjack'
  | 'trivia'
  | 'words'
  | 'watch_party';

export type ActivityStatus = 'lobby' | 'playing' | 'ended';

export interface ActivitySessionDto {
  id: string;
  guildId: string;
  /** GAME veya WATCH_PARTY kanal id */
  channelId: string;
  kind: ActivityKind;
  hostUserId: string;
  minPlayers: number;
  maxPlayers: number;
  status: ActivityStatus;
  playerIds: string[];
  spectatorIds: string[];
  /** Lobi: hazır olan oyuncular */
  readyIds?: string[];
  /** Lobi: oyun herkes hazır olana / host başlatana kadar bekler */
  waitForReady?: boolean;
  state: Record<string, unknown>;
  /** Optimistic concurrency — her başarılı state patch’te +1 (eski istemciler yok sayabilir) */
  stateVersion?: number;
  createdAt: string;
  updatedAt: string;
}

/** PATCH /activities/:id/state → 409 gövdesi */
export interface ActivityStateConflictBody {
  code: 'ACTIVITY_STATE_CONFLICT';
  message: string;
  session: ActivitySessionDto;
}

/** DM aramalarında presence için sentetik guild id */
export const DM_CALL_GUILD_ID = '__dm__';

export type DmCallMode = 'audio' | 'video';

export interface DmCallPayload {
  action: 'ring' | 'join' | 'leave' | 'ended' | 'invite' | 'decline';
  channelId: string;
  mode: DmCallMode;
  fromUserId: string;
  fromDisplayName?: string;
  targetUserId?: string | null;
}

export type SocketEventName = (typeof SocketEvents)[keyof typeof SocketEvents];

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthTwoFactorChallenge {
  requires2fa: true;
  challengeToken: string;
}

/** Kullanıcı istemci ayarları (Discord tarzı tercihler) */
export type DmPrivacyLevel = 'everyone' | 'friends' | 'nobody';

export interface ClientSettings {
  privacy: {
    dmFilter: DmPrivacyLevel;
    allowFriendRequests: boolean;
    shareActivityStatus: boolean;
    dataCollection: boolean;
    personalizeAds: boolean;
    /** Profil alan görünürlüğü (başkalarına) — varsayılan true */
    showBio?: boolean;
    showSocialLinks?: boolean;
    showBanner?: boolean;
    showCustomStatus?: boolean;
  };
  messaging: {
    whoCanDm: DmPrivacyLevel;
    filterExplicit: boolean;
    autoEmbed: boolean;
    spellcheck: boolean;
  };
  notifications: {
    desktopEnabled: boolean;
    /** Sekme kapalıyken Web Push */
    pushEnabled?: boolean;
    soundEnabled: boolean;
    /** Ses kanalı katılma/ayrılma UI tonları (0–1) */
    uiToneVolume?: number;
    unreadBadge: boolean;
    mentionsOnly: boolean;
    quietHours: boolean;
    /** Sessize alınan kullanıcı / kanal / sunucu id’leri */
    mutedUserIds?: string[];
    mutedChannelIds?: string[];
    mutedGuildIds?: string[];
  };
  accessibility: {
    reducedMotion: boolean;
    highContrast: boolean;
    messageGrouping: boolean;
    underlineLinks: boolean;
    roleColors: boolean;
  };
  appearance: {
    theme: 'dark' | 'light';
    /** Tema pack: default | midnight | rose | forest | nitro-aurora */
    themePack?: string;
    messageDensity: 'cozy' | 'compact';
    /** Sol rail favori sunucu id’leri (üstte) */
    favoriteGuildIds: string[];
    /** Sol rail özel sıra (favoriler + diğerleri) */
    guildOrderIds: string[];
    /** Yalnızca bu kullanıcıda görünen sunucu skin’leri */
    guildSkins: Record<
      string,
      {
        accent?: string;
        sidebarTint?: string;
        density?: 'compact' | 'comfy';
      }
    >;
  };
  system: {
    openOnStartup: boolean;
    hardwareAcceleration: boolean;
    minimizeToTray: boolean;
    autoUpdate: boolean;
  };
  /** Masaüstü oyun overlay (Electron) */
  overlay: {
    enabled: boolean;
    /** Electron accelerator, örn. Control+Shift+` */
    hotkey: string;
    followDisplay: boolean;
    showMembers: boolean;
    showQuickChat: boolean;
    /** 0.4–1 */
    opacity: number;
    /** Watch Party session reklam ağı filtresi */
    watchPartyAdblock: boolean;
    /** Konuşan HUD (overlay kapalıyken de görünür, tıklanamaz) */
    hudEnabled: boolean;
    hudPosition: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    /** Aynı anda gösterilen konuşan sayısı (1–6) */
    hudMax: number;
    /** HUD altında CPU / RAM / saat */
    perfHud: boolean;
    /** HUD'da oyunun FPS'i (Windows, PresentMon) */
    fpsHud: boolean;
  };
  language: {
    locale: 'tr' | 'en';
    hour24: boolean;
  };
  activity: {
    displayActivity: boolean;
    shareGames: boolean;
    allowJoinRequests: boolean;
    /** Spotify dinleme durumunu profilde göster */
    shareSpotify?: boolean;
    /** Masaüstü oyun algılamayı paylaş */
    shareDesktopActivity?: boolean;
  };
  developer: {
    developerMode: boolean;
    experimental: boolean;
  };
  family: {
    activitySummary: boolean;
    parentalControls: boolean;
    members: Array<{ id: string; displayName: string; role: 'parent' | 'teen' }>;
    inviteCode: string | null;
  };
  security: {
    twoFactorEnabled: boolean;
    twoFactorSecret: string | null;
    recoveryCodes: string[];
  };
  billing: {
    nitroPlan: 'none' | 'basic' | 'nitro';
    nitroExpiresAt: string | null;
    boostCredits: number;
    boostAssignments: Array<{ guildId: string; guildName: string }>;
    gifts: Array<{
      id: string;
      kind: 'nitro' | 'boost';
      label: string;
      code: string;
      redeemed: boolean;
    }>;
    paymentMethods: Array<{ id: string; brand: string; last4: string }>;
    invoices: Array<{ id: string; label: string; amount: string; at: string }>;
  };
  connections: {
    apps: Array<{ id: string; name: string; connectedAt: string }>;
  };
  /** 3D lounge / watch party karakteri */
  avatar3d: {
    color: string;
    xp: number;
    speed: number;
    x: number;
    z: number;
  };
  /** Özel sticker kütüphanesi (cihazlar arası senkron) */
  stickers: {
    custom: Array<{
      id: string;
      kind: 'emoji' | 'image';
      value: string;
      label: string;
      contentType?: string;
      createdAt: number;
    }>;
    favoriteIds: string[];
    recentIds: string[];
  };
}

export interface GuildEventDto {
  id: string;
  guildId: string;
  channelId: string | null;
  creatorId: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string | null;
  location: string | null;
  coverUrl: string | null;
  status: 'scheduled' | 'cancelled' | 'ended';
  createdAt: string;
  /** RSVP sayısı */
  interestedCount?: number;
  /** Bu kullanıcı ilgileniyor mu */
  interestedByMe?: boolean;
  /** Sahne / stage etkinliği */
  isStage?: boolean;
}

export interface VoiceTokenResponse {
  token: string;
  url: string;
  /** the same voice server under other addresses, tried in order if `url` cannot be reached */
  fallbackUrls?: string[];
  roomName: string;
}

export interface GifDto {
  id: string;
  url: string;
  previewUrl: string;
  label: string;
}

/** @deprecated Use GifDto — Tenor API kapatıldı, Klipy kullanılıyor */
export type TenorGifDto = GifDto;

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
} from './app-tour';
export type { AppTourMood, AppTourStep } from './app-tour';


// ─── Seviye / XP (B1) ───────────────────────────────────────────────

/** n → n+1 için gereken XP (MEE6 benzeri eğri) */
export function xpForLevelUp(level: number): number {
  const n = Math.max(0, Math.floor(level));
  return 5 * n * n + 50 * n + 100;
}

/** Toplam XP → seviye + seviye içi ilerleme */
export function levelFromXp(totalXp: number): {
  level: number;
  xpIntoLevel: number;
  xpForNext: number;
} {
  let xp = Math.max(0, Math.floor(totalXp));
  let level = 0;
  while (level < 1000) {
    const need = xpForLevelUp(level);
    if (xp < need) return { level, xpIntoLevel: xp, xpForNext: need };
    xp -= need;
    level += 1;
  }
  return { level, xpIntoLevel: 0, xpForNext: xpForLevelUp(level) };
}

export interface MemberLevelDto {
  guildId: string;
  userId: string;
  displayName?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNext: number;
  messageCount: number;
  voiceMinutes: number;
  /** Lider tablosundaki sıra (1 tabanlı) */
  rank?: number | null;
}

export interface LevelRoleReward {
  level: number;
  roleId: string;
}

export interface GuildLevelConfigDto {
  guildId: string;
  enabled: boolean;
  /** Seviye atlayınca: bildirim gönder / sessiz */
  announce: 'notification' | 'off';
  /** Mesaj XP aralığı (cooldown başına) */
  messageXpMin: number;
  messageXpMax: number;
  /** Ses dakikası başına XP (AFK kanalı hariç) */
  voiceXpPerMinute: number;
  roleRewards: LevelRoleReward[];
  /** XP kazanılmayan kanallar */
  noXpChannelIds: string[];
}

export interface LevelUpPayload {
  guildId: string;
  userId: string;
  level: number;
  grantedRoleIds: string[];
}


// ─── Soundboard (A2) ────────────────────────────────────────────────

// ── Uçtan uca şifreli DM (E3) ──
export const E2EE_LIMITS = { devicesPerUser: 10, payloadBytes: 64 * 1024, recipientsMax: 64, textMax: 4000 } as const;

/**
 * Şifreli mesaj zarfı (v1): içerik rastgele mesaj anahtarıyla XSalsa20-Poly1305 (secretbox);
 * mesaj anahtarı her alıcı cihaz için X25519 box ile sarılır. Tüm alanlar base64.
 */
export interface E2eePayload {
  v: 1;
  /** Gönderen cihaz kimliği */
  sd: string;
  /** Gönderen cihaz açık anahtarı (alıcı kayıtlı anahtarla karşılaştırır) */
  sk: string;
  /** İçerik nonce + şifreli metin */
  n: string;
  c: string;
  /** alıcı cihaz kimliği → [nonce, sarılı anahtar] */
  k: Record<string, [string, string]>;
}

export interface E2eeDeviceDto {
  id: string;
  userId: string;
  publicKey: string;
  name: string;
  platform: string | null;
  createdAt: string;
  lastSeenAt: string | null;
}

export interface ChannelE2eeDto {
  channelId: string;
  enabled: boolean;
  enabledById: string | null;
  enabledAt: string | null;
  /** Katılımcı → cihazları */
  members: Array<{ userId: string; devices: Array<Pick<E2eeDeviceDto, 'id' | 'publicKey' | 'name' | 'createdAt'>> }>;
}

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Sunucu: zarfın şeklini ve boyutunu doğrula (içeriği okuyamaz) */
export function validateE2eePayload(raw: unknown): E2eePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.v !== 1) return null;
  const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
  if (!str(r.sd, 64) || !str(r.sk, 64) || !B64.test(r.sk as string)) return null;
  if (!str(r.n, 64) || !B64.test(r.n as string) || !str(r.c, 32_000) || !B64.test(r.c as string)) return null;
  if (!r.k || typeof r.k !== 'object' || Array.isArray(r.k)) return null;
  const k = r.k as Record<string, unknown>;
  const ids = Object.keys(k);
  if (!ids.length || ids.length > E2EE_LIMITS.recipientsMax) return null;
  for (const id of ids) {
    const v = k[id];
    if (id.length > 64 || !Array.isArray(v) || v.length !== 2 || !str(v[0], 64) || !str(v[1], 128) || !B64.test(v[0]) || !B64.test(v[1])) return null;
  }
  if (JSON.stringify(r).length > E2EE_LIMITS.payloadBytes) return null;
  return { v: 1, sd: r.sd as string, sk: r.sk as string, n: r.n as string, c: r.c as string, k: k as E2eePayload['k'] };
}

// ── Oturum / cihaz yönetimi (E2) ──
export interface SessionDeviceDto {
  id: string;
  /** Bu istekteki oturum */
  current: boolean;
  platform: 'web' | 'desktop' | 'mobile' | null;
  userAgent: string | null;
  /** Son kısmı gizli */
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
}

/** User-Agent → okunur cihaz adı (ör. "Chrome · Windows") */
export function describeUserAgent(ua: string | null | undefined, platform?: string | null): string {
  const u = String(ua ?? '');
  const os = /Windows/.test(u) ? 'Windows' : /Android/.test(u) ? 'Android' : /iPhone|iPad|iOS|CFNetwork/.test(u) ? 'iOS' : /Mac OS X|Macintosh/.test(u) ? 'macOS' : /Linux/.test(u) ? 'Linux' : '';
  let app = '';
  if (platform === 'desktop' || /Electron\//.test(u)) app = 'Dracord masaüstü';
  else if (platform === 'mobile' || /okhttp|CFNetwork|Expo/.test(u)) app = 'Dracord mobil';
  else if (/Edg\//.test(u)) app = 'Edge';
  else if (/OPR\//.test(u)) app = 'Opera';
  else if (/Firefox\//.test(u)) app = 'Firefox';
  else if (/Chrome\//.test(u)) app = 'Chrome';
  else if (/Safari\//.test(u)) app = 'Safari';
  const parts = [app, os].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Bilinmeyen cihaz';
}

// ── Draco yardımcı bot + sunucu SSS (D4) — kural tabanlı ──
export const FAQ_LIMITS = { entries: 60, questionMax: 120, answerMax: 1500, keywords: 12, autoChannels: 20 } as const;

export interface GuildFaqEntry {
  id: string;
  question: string;
  /** Ek anahtar kelimeler (eşleşmeyi güçlendirir) */
  keywords: string[];
  answer: string;
}

export interface GuildFaqConfigDto {
  guildId: string;
  entries: GuildFaqEntry[];
  /** "?" ile biten mesajlara güçlü eşleşmede otomatik yanıt */
  autoAnswer: boolean;
  /** Boşsa tüm metin kanalları */
  autoChannelIds: string[];
}

const FAQ_STOP = new Set(
  'bir bu şu o ve ile mi mı mu mü de da ne nasıl neden niye için ama veya ya ki çok daha en gibi var yok ben sen biz siz onlar nedir nerede nereden hangi kim istiyorum isterim olur yapılır yapabilir miyim misin mısın edebilir lazım acaba bana beni the a an is are how what why where to of in on for and or can i you'.split(' '),
);

/** Basit Türkçe kök: yaygın ekleri kırp (kural tabanlı eşleşme için yeterli) */
function faqStem(w: string): string {
  const suffixes = ['larının', 'lerinin', 'ların', 'lerin', 'ları', 'leri', 'lar', 'ler', 'yı', 'yi', 'yu', 'yü', 'ya', 'ye', 'ını', 'ini', 'unu', 'ünü', 'ında', 'inde', 'ımı', 'imi', 'mak', 'mek', 'yor', 'dır', 'dir', 'nın', 'nin', 'ın', 'in', 'un', 'ün', 'da', 'de', 'ta', 'te', 'ı', 'i', 'u', 'ü', 'a', 'e'];
  // İki tur: "altyazıyı" → "altyazı" → "altyaz"
  for (let pass = 0; pass < 2; pass++) {
    const s = suffixes.find((x) => w.length - x.length >= 4 && w.endsWith(x));
    if (!s) break;
    w = w.slice(0, -s.length);
  }
  return w;
}

export function faqTokens(text: string): string[] {
  return String(text ?? '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^a-zçğıöşü0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !FAQ_STOP.has(w))
    .map(faqStem);
}

/** 0–1 arası benzerlik: sorgu kelimelerinin girdide kapsanma oranı (anahtar kelime ağırlıklı) */
export function faqScore(query: string, entry: Pick<GuildFaqEntry, 'question' | 'keywords'>): number {
  const q = [...new Set(faqTokens(query))];
  if (!q.length) return 0;
  const qs = new Set(faqTokens(entry.question));
  const ks = new Set(entry.keywords.flatMap((k) => faqTokens(k)));
  let hit = 0;
  for (const t of q) {
    if (ks.has(t)) hit += 1.25;
    else if (qs.has(t)) hit += 1;
    else if ([...qs, ...ks].some((x) => x.length >= 4 && t.length >= 4 && (x.startsWith(t) || t.startsWith(x)))) hit += 0.6;
  }
  return Math.min(1, hit / Math.max(2, q.length));
}

export function faqBestMatch<T extends Pick<GuildFaqEntry, 'question' | 'keywords'>>(query: string, entries: T[]): { entry: T; score: number } | null {
  let best: { entry: T; score: number } | null = null;
  for (const e of entries) {
    const score = faqScore(query, e);
    if (!best || score > best.score) best = { entry: e, score };
  }
  return best && best.score > 0 ? best : null;
}

// ── Otomatik moderasyon kuralları (D2) — model yok, kural + sezgisel ──
export const AUTOMOD_LIMITS = { rules: 100, patternMax: 120, exempt: 50, eventsKept: 500 } as const;

export interface AutomodRule {
  id: string;
  /** word = kelime/ifade (normalize edilerek), regex = düzenli ifade */
  kind: 'word' | 'regex';
  pattern: string;
}

export interface GuildAutomodConfigDto {
  guildId: string;
  enabled: boolean;
  rules: AutomodRule[];
  /** Spam sezgileri */
  spam: {
    enabled: boolean;
    /** 10 sn içinde en fazla mesaj */
    maxPerTenSeconds: number;
    /** 30 sn içinde aynı mesaj tekrarı */
    maxDuplicates: number;
    maxMentions: number;
    maxLinks: number;
    /** Büyük harf oranı sınırı (0–1, 12+ harfli mesajlarda) */
    capsRatio: number;
    blockInvites: boolean;
    blockZalgo: boolean;
  };
  /** Kısa sürede tekrarlayan ihlalde zaman aşımı */
  timeout: { enabled: boolean; violations: number; windowMinutes: number; minutes: number };
  exemptRoleIds: string[];
  exemptChannelIds: string[];
}

export const AUTOMOD_DEFAULTS: Omit<GuildAutomodConfigDto, 'guildId'> = {
  enabled: false,
  rules: [],
  spam: {
    enabled: true,
    maxPerTenSeconds: 8,
    maxDuplicates: 3,
    maxMentions: 6,
    maxLinks: 5,
    capsRatio: 0.85,
    blockInvites: false,
    blockZalgo: true,
  },
  timeout: { enabled: false, violations: 3, windowMinutes: 10, minutes: 10 },
  exemptRoleIds: [],
  exemptChannelIds: [],
};

export type AutomodReason =
  | 'word'
  | 'regex'
  | 'rate'
  | 'duplicate'
  | 'mentions'
  | 'links'
  | 'caps'
  | 'invite'
  | 'zalgo';

export const AUTOMOD_REASON_TR: Record<AutomodReason, string> = {
  word: 'Yasaklı kelime',
  regex: 'Yasaklı kalıp',
  rate: 'Çok hızlı mesaj',
  duplicate: 'Tekrarlanan mesaj',
  mentions: 'Çok fazla etiket',
  links: 'Çok fazla bağlantı',
  caps: 'Aşırı büyük harf',
  invite: 'Başka sunucu daveti',
  zalgo: 'Bozuk (zalgo) metin',
};

export interface AutomodEventDto {
  id: string;
  guildId: string;
  userId: string;
  userName: string;
  channelId: string | null;
  reason: AutomodReason;
  detail: string | null;
  preview: string;
  action: 'blocked' | 'timeout';
  createdAt: string;
}

/**
 * Eşleştirme için normalize: Türkçe küçük harf, aksan/leet dönüşümü,
 * ayırıcıları sil (s.p.a.m), tekrar harfleri tekle (spaaam → spam).
 */
export function automodNormalize(text: string): string {
  return String(text ?? '')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[0@4]/g, (c) => (c === '0' ? 'o' : 'a'))
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/(.)\1+/g, '$1');
}

/** Felaket geri izleme (ReDoS) riski taşıyan kalıpları reddet */
export function isSafeAutomodRegex(pattern: string): boolean {
  if (!pattern || pattern.length > AUTOMOD_LIMITS.patternMax) return false;
  // İç içe nicelik: (a+)+, (a*)*, (a|aa)+ vb.
  if (/\([^)]*[+*{][^)]*\)\s*[+*{]/.test(pattern)) return false;
  if (/\([^)]*\|[^)]*\)\s*[+*{]/.test(pattern)) return false;
  // Geri başvurular
  if (/\\[1-9]/.test(pattern)) return false;
  try {
    new RegExp(pattern, 'iu');
    return true;
  } catch {
    return false;
  }
}

const URL_RE = /\bhttps?:\/\/[^\s<]+|\bwww\.[^\s<]+/gi;
const INVITE_RE = /\b(?:dracord\.com\.tr\/(?:invite|s)\/|discord(?:\.gg|(?:app)?\.com\/invite)\/)[A-Za-z0-9-]+/i;
const ZALGO_RE = /[̀-ͯ҃-҉᷀-᷿⃐-⃿︠-︯]{3,}/;

/** İçerik bazlı kontroller (durum gerektirmeyen). İhlal yoksa null. */
export function automodCheckContent(
  content: string,
  cfg: Pick<GuildAutomodConfigDto, 'rules' | 'spam'>,
  opts?: { ownInvitePrefix?: string | null },
): { reason: AutomodReason; detail: string | null } | null {
  const text = String(content ?? '');
  if (!text.trim()) return null;
  if (cfg.rules.length) {
    const norm = automodNormalize(text);
    // "s a l a k" gibi aralıklı yazımı birleştir (yalnız tek harfli parça dizileri)
    const joined = norm.replace(/(?:^|\s)((?:[a-z0-9]\s+){2,}[a-z0-9])(?=\s|$)/g, (m, run: string) => ` ${run.replace(/\s+/g, '')}`);
    for (const r of cfg.rules) {
      if (r.kind === 'word') {
        const w = automodNormalize(r.pattern).trim();
        if (!w) continue;
        // Tek kelime: sınırlı eşleşme (ör. "ass" → "class" yakalanmasın); ayrık harflerle yazılmışsa da yakala
        const re = new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}($|\\s)`);
        if (re.test(norm) || re.test(joined)) return { reason: 'word', detail: r.pattern };
      } else if (isSafeAutomodRegex(r.pattern)) {
        if (new RegExp(r.pattern, 'iu').test(text.slice(0, 4000))) return { reason: 'regex', detail: r.pattern };
      }
    }
  }
  const sp = cfg.spam;
  if (!sp.enabled) return null;
  if (sp.blockZalgo && ZALGO_RE.test(text)) return { reason: 'zalgo', detail: null };
  const mentions = (text.match(/<@[!&]?[A-Za-z0-9]+>|@everyone|@here/g) ?? []).length;
  if (sp.maxMentions > 0 && mentions > sp.maxMentions) return { reason: 'mentions', detail: String(mentions) };
  const links = text.match(URL_RE) ?? [];
  if (sp.maxLinks > 0 && links.length > sp.maxLinks) return { reason: 'links', detail: String(links.length) };
  if (sp.blockInvites) {
    const m = INVITE_RE.exec(text);
    if (m && !(opts?.ownInvitePrefix && m[0].toLowerCase().includes(opts.ownInvitePrefix.toLowerCase()))) {
      return { reason: 'invite', detail: m[0] };
    }
  }
  const letters = text.replace(/[^A-Za-zÇĞİÖŞÜçğıöşü]/g, '');
  if (sp.capsRatio < 1 && letters.length >= 12) {
    const upper = letters.replace(/[^A-ZÇĞİÖŞÜ]/g, '').length;
    if (upper / letters.length > sp.capsRatio) return { reason: 'caps', detail: null };
  }
  return null;
}

// ── Canlı altyazı (A7) ──
export const CAPTION_LIMITS = { textMax: 300, holdMs: 6000 } as const;
export interface VoiceCaptionPayload {
  guildId: string;
  channelId: string;
  /** Konuşma parçası kimliği (ara sonuç aynı id ile güncellenir) */
  id: string;
  text: string;
  /** false = ara sonuç (Web Speech), true = kesin */
  final: boolean;
  /** BCP-47 kısa kod (tr, en…) */
  lang?: string | null;
  /** Sunucu doldurur */
  userId?: string;
  userName?: string | null;
}

export function sanitizeCaption(raw: unknown): VoiceCaptionPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const s = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  const guildId = s(r.guildId, 64);
  const channelId = s(r.channelId, 64);
  const id = s(r.id, 32);
  if (!guildId || !channelId || !id || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const text = typeof r.text === 'string' ? r.text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CAPTION_LIMITS.textMax) : '';
  if (!text) return null;
  const lang = typeof r.lang === 'string' && /^[a-z]{2,3}$/.test(r.lang) ? r.lang : null;
  return { guildId, channelId, id, text, final: r.final !== false, lang };
}

// ── Ekran paylaşımına çizim (A4) ──
export const ANNOTATION_COLORS = ['#ff5555', '#f1fa8c', '#50fa7b', '#8be9fd', '#ff79c6', '#ffffff'] as const;
export const ANNOTATION_LIMITS = { pointsPerMessage: 48, strokeIdMax: 24, holdMs: 3500, fadeMs: 900 } as const;

export interface ScreenAnnotationPayload {
  guildId: string;
  channelId: string;
  /** Hangi paylaşımın üzerine (paylaşanın kullanıcı id'si) */
  sharerId: string;
  strokeId: string;
  /** ANNOTATION_COLORS indeksi */
  color: number;
  /** Normalize [x, y] (0–1, paylaşılan görüntüye göre) */
  points: Array<[number, number]>;
  /** Çizgi bitti */
  end?: boolean;
  /** Bu kullanıcının bu paylaşımdaki tüm çizgilerini sil */
  clear?: boolean;
  /** Sunucu doldurur */
  userId?: string;
  userName?: string | null;
}

/** İstemciden gelen çizim mesajını güvenli hale getir (sunucu + istemci) */
export function sanitizeAnnotation(raw: unknown): ScreenAnnotationPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
  const guildId = str(r.guildId, 64);
  const channelId = str(r.channelId, 64);
  const sharerId = str(r.sharerId, 64);
  const strokeId = str(r.strokeId, ANNOTATION_LIMITS.strokeIdMax);
  if (!guildId || !channelId || !sharerId || !strokeId || !/^[A-Za-z0-9_-]+$/.test(strokeId)) return null;
  const color = Math.max(0, Math.min(ANNOTATION_COLORS.length - 1, Math.floor(Number(r.color) || 0)));
  const pts: Array<[number, number]> = [];
  if (Array.isArray(r.points)) {
    for (const p of r.points.slice(0, ANNOTATION_LIMITS.pointsPerMessage)) {
      if (!Array.isArray(p)) continue;
      const x = Number(p[0]);
      const y = Number(p[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push([Math.round(Math.min(1, Math.max(0, x)) * 10000) / 10000, Math.round(Math.min(1, Math.max(0, y)) * 10000) / 10000]);
    }
  }
  const clear = r.clear === true;
  if (!clear && pts.length === 0 && r.end !== true) return null;
  return { guildId, channelId, sharerId, strokeId, color, points: pts, end: r.end === true, clear };
}

// ── Turnuva modu (C2) — tek eleme, 1v1 ──
export const TOURNAMENT_GAMES = ['tavla', 'billiards', 'bowling', 'okey', 'words', 'trivia', 'external'] as const;
export type TournamentGame = (typeof TOURNAMENT_GAMES)[number];
export const TOURNAMENT_GAME_LABEL: Record<TournamentGame, string> = {
  tavla: 'Tavla',
  billiards: 'Bilardo',
  bowling: 'Bowling',
  okey: 'Okey',
  words: 'Kelime',
  trivia: 'Bilgi yarışması',
  external: 'Harici oyun',
};
/** Oyundan sonucu kendiliğinden alınabilen oyunlar (C6) */
export const TOURNAMENT_AUTO_RESULT_GAMES: readonly TournamentGame[] = ['tavla', 'billiards', 'bowling', 'okey'];
export const TOURNAMENT_FORMATS = ['single', 'double', 'round_robin', 'table4'] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];
export const TOURNAMENT_FORMAT_LABEL: Record<TournamentFormat, string> = {
  single: 'Tek eleme',
  double: 'Çift eleme (iki yenilgide elenir)',
  round_robin: 'Lig (herkes herkesle)',
  table4: '4\'lü masa (kazanan üst tura)',
};
export const TOURNAMENT_LIMITS = {
  nameMax: 60,
  descMax: 500,
  minPlayers: 3,
  maxPlayers: 64,
  roundRobinMax: 12,
  activePerGuild: 5,
} as const;
export type TournamentStatus = 'registration' | 'running' | 'finished' | 'cancelled';
export type TournamentMatchStatus = 'waiting' | 'ready' | 'disputed' | 'done';

export interface TournamentMatch {
  id: string;
  /** 1 = ilk tur */
  round: number;
  index: number;
  p1: string | null;
  p2: string | null;
  winnerId: string | null;
  status: TournamentMatchStatus;
  /** oyuncuId → bildirdiği kazanan */
  reports: Record<string, string>;
  /** Rakipsiz geçiş */
  bye?: boolean;
  /** Masa formatı (table4): masadaki oyuncular; 1v1 maçlarda yok (p1/p2 kullanılır) */
  players?: string[];
  /** Masa formatı: bu masaya kaç oyuncu gelecek */
  slots?: number;
  /** Sonuç oyundan kendiliğinden alındı */
  source?: 'game';
  /** Çift eleme: üst (W) / alt (L) kol, büyük final (GF1) ve rövanş (GF2) */
  bracket?: 'W' | 'L' | 'GF1' | 'GF2';
  /** Çift eleme: kazanan / kaybeden nereye gider */
  winTo?: { id: string; slot: 1 | 2 } | null;
  loseTo?: { id: string; slot: 1 | 2 } | null;
  /** Çift eleme: dolan yuva sayısı (rakipsiz geçiş dahil) */
  fills?: number;
}

export interface TournamentParticipant {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface TournamentDto {
  id: string;
  guildId: string;
  name: string;
  description: string | null;
  game: TournamentGame;
  format: TournamentFormat;
  /** game = external iken oyun adı */
  externalGameName: string | null;
  status: TournamentStatus;
  maxPlayers: number;
  creatorId: string;
  participants: TournamentParticipant[];
  matches: TournamentMatch[];
  rounds: number;
  winnerId: string | null;
  startsAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/** Tek eleme sıralaması: 1. ve 2. tohum ancak finalde karşılaşır */
export function bracketSeedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/**
 * Tohumlanmış oyunculardan (sıralı) tek eleme ağacı. Boşluklar (bye) üst tohumlara düşer
 * ve otomatik ilerletilir; iki boş aynı maçta asla olmaz.
 */
export function buildSingleElimination(seeded: string[]): { matches: TournamentMatch[]; rounds: number } {
  const n = seeded.length;
  let size = 2;
  while (size < n) size *= 2;
  const rounds = Math.log2(size);
  const order = bracketSeedOrder(size);
  const matches: TournamentMatch[] = [];
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let i = 0; i < count; i++) {
      matches.push({ id: `r${r}m${i}`, round: r, index: i, p1: null, p2: null, winnerId: null, status: 'waiting', reports: {} });
    }
  }
  for (let i = 0; i < size / 2; i++) {
    const m = matches[i]!;
    m.p1 = seeded[order[2 * i]! - 1] ?? null;
    m.p2 = seeded[order[2 * i + 1]! - 1] ?? null;
  }
  for (let i = 0; i < size / 2; i++) {
    const m = matches[i]!;
    if (m.p1 && m.p2) m.status = 'ready';
    else {
      m.bye = true;
      advanceTournament(matches, m.id, (m.p1 ?? m.p2)!);
    }
  }
  return { matches, rounds };
}

/** Maçı bitir, kazananı sonraki tura taşı. Final bittiyse şampiyonu döndürür. */
export function advanceTournament(matches: TournamentMatch[], matchId: string, winnerId: string): string | null {
  const m = matches.find((x) => x.id === matchId);
  if (!m) throw new Error('match_not_found');
  m.winnerId = winnerId;
  m.status = 'done';
  const next = matches.find((x) => x.round === m.round + 1 && x.index === Math.floor(m.index / 2));
  if (!next) return winnerId;
  if (m.index % 2 === 0) next.p1 = winnerId;
  else next.p2 = winnerId;
  if (next.p1 && next.p2 && next.status === 'waiting') next.status = 'ready';
  return null;
}

/** Maçtaki oyuncular (1v1 ya da masa) */
export function tournamentMatchPlayers(m: TournamentMatch): string[] {
  if (m.players) return m.players;
  return [m.p1, m.p2].filter((x): x is string => !!x);
}

/** Lig (round-robin, çember yöntemi): her tur herkes bir maç; tek sayıda oyuncuda biri dinlenir */
export function buildRoundRobin(players: string[]): { matches: TournamentMatch[]; rounds: number } {
  const list: Array<string | null> = [...players];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rounds = n - 1;
  const matches: TournamentMatch[] = [];
  for (let r = 0; r < rounds; r++) {
    let idx = 0;
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) {
        matches.push({ id: `r${r + 1}m${idx}`, round: r + 1, index: idx, p1: a, p2: b, winnerId: null, status: 'ready', reports: {} });
        idx++;
      }
    }
    // ilk sabit, gerisi döner
    list.splice(1, 0, list.pop()!);
  }
  return { matches, rounds };
}

export interface TournamentStanding {
  userId: string;
  wins: number;
  played: number;
}

/** Lig puan durumu: galibiyet; eşitlikte ikili averaj (kendi aralarındaki galibiyet), sonra tohum sırası */
export function roundRobinStandings(matches: TournamentMatch[], seeded: string[]): TournamentStanding[] {
  const st = new Map(seeded.map((id) => [id, { userId: id, wins: 0, played: 0 }]));
  for (const m of matches) {
    if (m.status !== 'done' || !m.winnerId) continue;
    for (const p of tournamentMatchPlayers(m)) {
      const row = st.get(p);
      if (row) row.played++;
    }
    const w = st.get(m.winnerId);
    if (w) w.wins++;
  }
  const h2h = (a: string, b: string) => {
    let x = 0;
    for (const m of matches) {
      if (m.status !== 'done') continue;
      const ps = tournamentMatchPlayers(m);
      if (ps.includes(a) && ps.includes(b)) x += m.winnerId === a ? 1 : m.winnerId === b ? -1 : 0;
    }
    return x;
  };
  const order = new Map(seeded.map((id, i) => [id, i]));
  return [...st.values()].sort(
    (a, b) => b.wins - a.wins || -h2h(a.userId, b.userId) || order.get(a.userId)! - order.get(b.userId)!,
  );
}

/**
 * 4'lü masa: oyuncular masalara dağıtılır (her masada 2–4), masanın kazananı üst tura çıkar;
 * tek masa kalana kadar sürer. Üst tur masası j, önceki turun i % sayı === j masalarından beslenir.
 */
export function buildTables(players: string[]): { matches: TournamentMatch[]; rounds: number } {
  const matches: TournamentMatch[] = [];
  let count = Math.ceil(players.length / 4);
  const first: string[][] = Array.from({ length: count }, () => []);
  players.forEach((p, i) => first[i % count]!.push(p));
  first.forEach((ps, i) =>
    matches.push({ id: `r1m${i}`, round: 1, index: i, p1: null, p2: null, players: ps, slots: ps.length, winnerId: null, status: 'ready', reports: {} }),
  );
  let round = 1;
  while (count > 1) {
    const next = Math.ceil(count / 4);
    round++;
    for (let j = 0; j < next; j++) {
      let feeders = 0;
      for (let i = 0; i < count; i++) if (i % next === j) feeders++;
      matches.push({ id: `r${round}m${j}`, round, index: j, p1: null, p2: null, players: [], slots: feeders, winnerId: null, status: 'waiting', reports: {} });
    }
    count = next;
  }
  return { matches, rounds: round };
}

function advanceTables(matches: TournamentMatch[], m: TournamentMatch, winnerId: string): string | null {
  m.winnerId = winnerId;
  m.status = 'done';
  const nextRound = matches.filter((x) => x.round === m.round + 1);
  if (!nextRound.length) return winnerId;
  const next = nextRound.find((x) => x.index === m.index % nextRound.length)!;
  next.players = [...(next.players ?? []), winnerId];
  if (next.players.length >= (next.slots ?? 2)) {
    if (next.players.length === 1) {
      next.bye = true;
      return advanceTables(matches, next, winnerId);
    }
    next.status = 'ready';
  }
  return null;
}

/**
 * Çift eleme: üst kolda kaybeden alt kola düşer, ikinci yenilgide elenir. Büyük finali alt koldan
 * gelen kazanırsa rövanş (GF2) oynanır. Rakipsiz yuvalar kendiliğinden geçer.
 */
export function buildDoubleElimination(seeded: string[]): { matches: TournamentMatch[]; rounds: number } {
  const n = seeded.length;
  let size = 4;
  while (size < n) size *= 2;
  const k = Math.log2(size);
  const order = bracketSeedOrder(size);
  const matches: TournamentMatch[] = [];
  const mk = (id: string, round: number, index: number, bracket: TournamentMatch['bracket']): TournamentMatch => {
    const m: TournamentMatch = { id, round, index, p1: null, p2: null, winnerId: null, status: 'waiting', reports: {}, bracket, winTo: null, loseTo: null, fills: 0 };
    matches.push(m);
    return m;
  };
  const W: TournamentMatch[][] = [];
  for (let r = 1; r <= k; r++) W.push(Array.from({ length: size / 2 ** r }, (_, i) => mk(`w${r}m${i}`, r, i, 'W')));
  const lbRounds = 2 * (k - 1);
  const L: TournamentMatch[][] = [];
  for (let j = 1; j <= lbRounds; j++) {
    const count = size / 2 ** (Math.floor((j + 1) / 2) + 1);
    L.push(Array.from({ length: count }, (_, i) => mk(`l${j}m${i}`, k + j, i, 'L')));
  }
  const gf1 = mk('gf1', k + lbRounds + 1, 0, 'GF1');
  const gf2 = mk('gf2', k + lbRounds + 2, 0, 'GF2');
  // üst kol bağlantıları
  for (let r = 0; r < k; r++) {
    W[r]!.forEach((m, i) => {
      m.winTo = r < k - 1 ? { id: W[r + 1]![Math.floor(i / 2)]!.id, slot: i % 2 === 0 ? 1 : 2 } : { id: gf1.id, slot: 1 };
      if (r === 0) m.loseTo = { id: L[0]![Math.floor(i / 2)]!.id, slot: i % 2 === 0 ? 1 : 2 };
      else {
        // üst kolun r+1. turunda kaybeden alt kolun 2r. turuna (ters sırayla — rövanşı geciktirir)
        const target = L[2 * r - 1]!;
        m.loseTo = { id: target[target.length - 1 - i]!.id, slot: 2 };
      }
    });
  }
  // alt kol bağlantıları
  for (let j = 0; j < lbRounds; j++) {
    L[j]!.forEach((m, i) => {
      if (j === lbRounds - 1) m.winTo = { id: gf1.id, slot: 2 };
      else if (j % 2 === 0) m.winTo = { id: L[j + 1]![i]!.id, slot: 1 }; // tek tur → çift tur (aynı sıra)
      else m.winTo = { id: L[j + 1]![Math.floor(i / 2)]!.id, slot: i % 2 === 0 ? 1 : 2 };
    });
  }
  gf1.winTo = null;
  // ilk tur
  W[0]!.forEach((m, i) => {
    m.p1 = seeded[order[2 * i]! - 1] ?? null;
    m.p2 = seeded[order[2 * i + 1]! - 1] ?? null;
    m.fills = 2;
  });
  for (const m of W[0]!) {
    if (m.p1 && m.p2) m.status = 'ready';
    else {
      m.bye = true;
      finishDouble(matches, m, m.p1 ?? m.p2);
    }
  }
  return { matches, rounds: k + lbRounds + 2 };
}

function placeDouble(matches: TournamentMatch[], to: { id: string; slot: 1 | 2 } | null | undefined, who: string | null): string | null {
  if (!to) return null;
  const t = matches.find((x) => x.id === to.id);
  if (!t) return null;
  if (to.slot === 1) t.p1 = who;
  else t.p2 = who;
  t.fills = (t.fills ?? 0) + 1;
  if (t.fills < 2) return null;
  if (t.p1 && t.p2) {
    t.status = 'ready';
    return null;
  }
  t.bye = true;
  return finishDouble(matches, t, t.p1 ?? t.p2);
}

/** Çift eleme maçını bitir; şampiyon belli olduysa döndürür */
function finishDouble(matches: TournamentMatch[], m: TournamentMatch, winnerId: string | null): string | null {
  m.winnerId = winnerId;
  m.status = 'done';
  const players = [m.p1, m.p2];
  const loser = winnerId ? (players.find((p) => p && p !== winnerId) ?? null) : null;
  if (m.bracket === 'GF1') {
    const gf2 = matches.find((x) => x.bracket === 'GF2');
    if (!winnerId) return null;
    if (winnerId === m.p1 || !gf2) {
      if (gf2) {
        gf2.status = 'done';
        gf2.bye = true;
      }
      return winnerId; // üst kol şampiyonu ilk yenilgisini almadı
    }
    gf2.p1 = m.p1;
    gf2.p2 = m.p2;
    gf2.fills = 2;
    gf2.status = 'ready';
    return null;
  }
  if (m.bracket === 'GF2') return winnerId;
  const a = placeDouble(matches, m.winTo, winnerId);
  const b = placeDouble(matches, m.loseTo, loser);
  return a ?? b;
}

/** Biçime göre maçı bitir; turnuva bittiyse şampiyonu döndürür */
export function tournamentAdvance(
  format: TournamentFormat,
  matches: TournamentMatch[],
  matchId: string,
  winnerId: string,
  seeded: string[],
): string | null {
  if (format === 'single') return advanceTournament(matches, matchId, winnerId);
  const m = matches.find((x) => x.id === matchId);
  if (!m) throw new Error('match_not_found');
  if (format === 'double') return finishDouble(matches, m, winnerId);
  if (format === 'table4') return advanceTables(matches, m, winnerId);
  m.winnerId = winnerId;
  m.status = 'done';
  if (matches.some((x) => x.status !== 'done')) return null;
  return roundRobinStandings(matches, seeded)[0]?.userId ?? null;
}

// ── Haftalık görevler + sezon (C3) ──
export type ChallengeKind = 'messages' | 'voice' | 'xp';
export interface ChallengeDef {
  id: string;
  kind: ChallengeKind;
  target: number;
  rewardXp: number;
}
/** Kademeli havuz — her hafta her türden biri seçilir */
export const CHALLENGE_POOL: Record<ChallengeKind, Array<{ target: number; rewardXp: number }>> = {
  messages: [
    { target: 25, rewardXp: 150 },
    { target: 50, rewardXp: 300 },
    { target: 100, rewardXp: 550 },
  ],
  voice: [
    { target: 30, rewardXp: 150 },
    { target: 90, rewardXp: 350 },
    { target: 180, rewardXp: 600 },
  ],
  xp: [
    { target: 500, rewardXp: 200 },
    { target: 1200, rewardXp: 400 },
    { target: 2500, rewardXp: 700 },
  ],
};

/** Sunucu + hafta için belirlenimli görev seti (istemci ve sunucu aynı sonucu üretir) */
export function weeklyChallenges(guildId: string, week: string): ChallengeDef[] {
  let h = 2166136261;
  for (const ch of `${guildId}:${week}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (['messages', 'voice', 'xp'] as const).map((kind, i) => {
    const tiers = CHALLENGE_POOL[kind];
    const tier = tiers[((h >>> (i * 5)) & 31) % tiers.length]!;
    return { id: `${week}:${kind}`, kind, target: tier.target, rewardXp: tier.rewardXp };
  });
}

export function challengeLabel(c: Pick<ChallengeDef, 'kind' | 'target'>): string {
  return c.kind === 'messages'
    ? `${c.target} mesaj yaz`
    : c.kind === 'voice'
      ? `${c.target} dakika seste kal`
      : `${c.target} XP kazan`;
}

export interface ChallengeProgressDto extends ChallengeDef {
  label: string;
  progress: number;
  done: boolean;
  claimed: boolean;
}

export interface SeasonEntryDto {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  score: number;
  rank: number;
}

export interface ChallengesDto {
  guildId: string;
  /** Haftanın pazartesisi (YYYY-MM-DD, Europe/Istanbul) */
  week: string;
  weekEndsAt: string;
  /** YYYY-MM — sezon = takvim ayı */
  season: string;
  seasonEndsAt: string;
  enabled: boolean;
  challenges: ChallengeProgressDto[];
  weekly: SeasonEntryDto[];
  seasonBoard: SeasonEntryDto[];
  me: { weekScore: number; weekRank: number | null; seasonScore: number; seasonRank: number | null };
  /** Geçen sezonun ilk üçü */
  lastSeasonTop: SeasonEntryDto[];
}

// ── Sunucu istatistikleri (B2) ──
export const GUILD_STATS_RANGES = [7, 30, 90] as const;
export type GuildStatsRange = (typeof GUILD_STATS_RANGES)[number];

export interface GuildStatsDay {
  /** YYYY-MM-DD (Europe/Istanbul) */
  day: string;
  messages: number;
  /** O gün mesaj yazan farklı üye */
  activeMembers: number;
  joins: number;
  leaves: number;
  voiceMinutes: number;
}

export interface GuildStatsDto {
  guildId: string;
  days: GuildStatsRange;
  generatedAt: string;
  memberCount: number;
  totals: {
    messages: number;
    activeMembers: number;
    joins: number;
    leaves: number;
    voiceMinutes: number;
  };
  /** Önceki eşit dönem (yüzde değişim için) */
  previous: { messages: number; activeMembers: number; joins: number };
  daily: GuildStatsDay[];
  topChannels: Array<{ channelId: string; name: string; messages: number }>;
  topMembers: Array<{ userId: string; displayName: string; avatarUrl: string | null; messages: number }>;
  /** Saat başına mesaj (0–23, Europe/Istanbul) */
  hourly: number[];
  /** Ayrılan/ses sayaçlarının tutulmaya başladığı gün (öncesi 0 görünür) */
  trackingSince: string | null;
}

export const SOUNDBOARD_LIMITS = {
  maxSoundsPerGuild: 24,
  maxDurationSec: 5.5,
  maxBytes: 512 * 1024,
  nameMax: 32,
  /** Kullanıcı başına çalma aralığı (ms) */
  playCooldownMs: 2000,
} as const;

export interface GuildSoundDto {
  id: string;
  guildId: string;
  name: string;
  emoji: string | null;
  url: string;
  contentType: string;
  durationSec: number;
  /** 0–1 */
  volume: number;
  createdById: string;
  createdAt: string;
}

export interface SoundboardPlayPayload {
  guildId: string;
  channelId: string;
  soundId: string;
  /** sunucu doldurur */
  userId?: string;
  userName?: string | null;
  url?: string;
  volume?: number;
  name?: string;
  emoji?: string | null;
}


// ─── "Ne kaçırdım?" (D1) — yapay zekâsız kanal özeti ───────────────

export interface CatchupMessageRef {
  id: string;
  authorId: string;
  authorName: string;
  avatarUrl?: string | null;
  contentPreview: string;
  createdAt: string;
  reactionCount?: number;
}

export interface CatchupDto {
  channelId: string;
  /** Bu zamandan sonrası özetlendi */
  since: string;
  totalNew: number;
  /** Sana bahsedenler */
  mentions: CatchupMessageRef[];
  /** En çok tepki alanlar */
  topReacted: CatchupMessageRef[];
  pinned: CatchupMessageRef[];
  polls: CatchupMessageRef[];
  links: Array<{ url: string; messageId: string; authorName: string }>;
  participants: Array<{ userId: string; name: string; avatarUrl?: string | null; count: number }>;
  /** Cihaz üstü özetleyici için ("Ad: mesaj" satırları, en yeni sonda) */
  transcript: string[];
}


// ─── Oyun platformu (C1) — herkes geliştirir, yayın admin onaylı ─────

export type GameAppStatus = 'draft' | 'in_review' | 'approved' | 'rejected' | 'suspended';
export type GamePlatform = 'web' | 'desktop' | 'mobile';

export interface GameAppDto {
  id: string;
  slug: string;
  name: string;
  shortDescription: string;
  description: string;
  iconUrl: string | null;
  coverUrl: string | null;
  /** Oyunun yüklendiği https adresi (iframe / WebView) */
  entryUrl: string;
  minPlayers: number;
  maxPlayers: number;
  orientation: 'any' | 'landscape' | 'portrait';
  platforms: GamePlatform[];
  status: GameAppStatus;
  /** Admin notu (red / askı gerekçesi) */
  reviewNote: string | null;
  ownerUserId: string;
  ownerName?: string | null;
  /** Yalnız sahibine */
  testerUserIds?: string[];
  secretLast4?: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GameAppInput {
  name?: string;
  slug?: string;
  shortDescription?: string;
  description?: string;
  iconUrl?: string | null;
  coverUrl?: string | null;
  entryUrl?: string;
  minPlayers?: number;
  maxPlayers?: number;
  orientation?: 'any' | 'landscape' | 'portrait';
  platforms?: GamePlatform[];
}

export interface GameSessionDto {
  id: string;
  gameId: string;
  game: Pick<GameAppDto, 'id' | 'name' | 'slug' | 'iconUrl' | 'entryUrl' | 'orientation' | 'maxPlayers' | 'status'>;
  guildId: string;
  channelId: string;
  hostUserId: string;
  participantIds: string[];
  status: 'active' | 'ended';
  createdAt: string;
}

/** Oyun iframe'ine verilen kısa ömürlü kimlik (10 dk) */
export interface GameLaunchDto {
  token: string;
  expiresAt: string;
  session: GameSessionDto;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
}

/** Oyun sunucusunun POST /v1/games/verify yanıtı */
export interface GameTokenClaims {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  gameId: string;
  sessionId: string;
  guildId: string;
  channelId: string;
  participantIds: string[];
  /** Test modunda (onaysız oyun, sahip/testçi) */
  testMode: boolean;
  exp: number;
}

export const GAME_LIMITS = {
  maxGamesPerDeveloper: 10,
  maxTesters: 25,
  nameMax: 40,
  shortMax: 120,
  descMax: 4000,
} as const;

/**
 * Oyun gömme protokolü (host tarafı). Kaynak: packages/embedded-sdk/src/protocol.ts — DEĞİŞTİRİRKEN İKİSİNİ BİRLİKTE.
 */
export const GAME_EMBED = {
  version: 1,
  embedSource: 'dracord-embed',
  hostSource: 'dracord-host',
  nativeOrigin: 'dracord-native',
} as const;

/**
 * Yeniden bağlanınca alınan son mesaj sayfasını mevcut listeye kat:
 * aynı id'liler güncellenir, eksikler eklenir, liste eskiden yeniye sıralanır.
 * `newestFirst` true ise sonuç yeniden eskiye döner (mobil ters liste).
 */
export function mergeLatestMessages<T extends { id: string; createdAt: string; bookmarked?: boolean }>(
  prev: T[],
  latest: T[],
  newestFirst = false,
): T[] {
  if (!latest.length) return prev;
  const byId = new Map(latest.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const out: T[] = [];
  for (const m of prev) {
    seen.add(m.id);
    const fresh = byId.get(m.id);
    out.push(fresh ? { ...fresh, bookmarked: fresh.bookmarked ?? m.bookmarked } : m);
  }
  for (const m of latest) if (!seen.has(m.id)) out.push(m);
  const t = (m: T) => new Date(m.createdAt).getTime();
  return out.sort((a, b) => (newestFirst ? t(b) - t(a) : t(a) - t(b)));
}

// ── B5: sunucuya katılış ekranı + tepki rolleri ──
export interface GuildOnboardingOption {
  id: string;
  label: string;
  emoji?: string | null;
  /** seçenek seçilince verilen roller (yalnız temel izinli roller) */
  roleIds: string[];
  /** seçenek seçilince önerilen kanallar */
  channelIds: string[];
}

export interface GuildOnboardingQuestion {
  id: string;
  title: string;
  multi: boolean;
  required: boolean;
  options: GuildOnboardingOption[];
}

export interface GuildOnboardingConfig {
  enabled: boolean;
  /** kısa kurallar — kabul edilmeden devam edilemez */
  rules: string[];
  questions: GuildOnboardingQuestion[];
  /** her yeni üyeye önerilen kanallar */
  defaultChannelIds: string[];
}

export interface GuildOnboardingDto extends GuildOnboardingConfig {
  guildId: string;
  /** bu üye ekranı tamamladı mı */
  completed: boolean;
}

export interface GuildOnboardingCompleteResult {
  ok: true;
  grantedRoleIds: string[];
  suggestedChannelIds: string[];
}

export interface ReactionRoleDto {
  id: string;
  guildId: string;
  channelId: string;
  messageId: string;
  emoji: string;
  roleId: string;
}

// ── C5: takım arkadaşı arama ilanları ──
export interface LfgListingDto {
  id: string;
  guildId: string;
  authorId: string;
  game: string;
  /** toplam kişi (ilan sahibi dahil) */
  slots: number;
  /** katılanlar (ilan sahibi ilk) */
  memberIds: string[];
  rank: string | null;
  note: string | null;
  /** sesli oynanacak mı; doluysa bu kanal */
  voice: boolean;
  voiceChannelId: string | null;
  expiresAt: string;
  createdAt: string;
  /** kapandıysa (süre doldu / sahibi kapattı) */
  closed: boolean;
}

export interface CreateLfgInput {
  game: string;
  slots: number;
  rank?: string | null;
  note?: string | null;
  voice?: boolean;
  voiceChannelId?: string | null;
  /** 15–480 dk, varsayılan 120 */
  durationMin?: number;
}

// ── B8: duyuru takibi ──
export interface ChannelFollowDto {
  id: string;
  sourceChannelId: string;
  sourceChannelName: string;
  sourceGuildName: string;
  targetChannelId: string;
  targetChannelName: string;
  targetGuildId: string;
  targetGuildName: string;
  createdAt: string;
}

// ── B9: yıldız panosu ──
export interface GuildStarboardConfig {
  enabled: boolean;
  channelId: string | null;
  emoji: string;
  /** panoya düşmek için gereken tepki sayısı (1–50) */
  threshold: number;
  ignoredChannelIds: string[];
}

// ── G1: medya galerisi ──
export type MediaGalleryKind = 'image' | 'video' | 'file';

export interface MediaGalleryItem {
  messageId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  attachment: MessageAttachment;
}

export interface MediaGalleryPage {
  items: MediaGalleryItem[];
  /** bir sonraki sayfa için `before` */
  nextCursor: string | null;
}

// ── B7: çekiliş + doğum günü ──
export interface GiveawayDto {
  id: string;
  guildId: string;
  channelId: string;
  hostId: string;
  prize: string;
  description: string | null;
  winnersCount: number;
  endsAt: string;
  endedAt: string | null;
  /** katılımcı sayısı (liste yalnız düzenleyene) */
  entrantCount: number;
  /** ben katıldım mı */
  entered: boolean;
  winnerIds: string[];
  /** katılmak için gereken rol */
  requiredRoleId: string | null;
}

export interface CreateGiveawayInput {
  channelId: string;
  prize: string;
  description?: string | null;
  winnersCount: number;
  /** 1 dk – 30 gün */
  durationMin: number;
  requiredRoleId?: string | null;
}

export interface GuildBirthdayConfig {
  enabled: boolean;
  channelId: string | null;
  /** doğum günü olanlara o gün verilen rol */
  roleId: string | null;
}

/** "MM-DD" (yıl tutulmaz) */
export interface MyBirthdayDto {
  birthday: string | null;
  /** sunucularda kutlansın mı */
  share: boolean;
}

// ── B6: destek talepleri ──
export interface GuildTicketConfig {
  enabled: boolean;
  /** talep kanallarının açılacağı kategori */
  categoryId: string | null;
  /** talepleri görecek roller */
  staffRoleIds: string[];
  /** yeni talepler buraya duyurulur (yalnız ekip görsün) */
  logChannelId: string | null;
  /** talep kanalının başına yazılan karşılama */
  greeting: string;
}

export interface TicketDto {
  id: string;
  guildId: string;
  channelId: string;
  number: number;
  openerId: string;
  subject: string;
  status: 'open' | 'closed';
  createdAt: string;
  closedAt: string | null;
}

/** Sesli kanala çağrı: hedef ses kanalında değilken sürükle-bırak / Taşı yapıldı */
export interface VoiceSummonPayload {
  guildId: string;
  guildName: string;
  channelId: string;
  channelName: string;
  from: { id: string; displayName: string; avatarUrl: string | null };
}

// ── F1: profil süsleri (ücretsiz, CSS ile çizilir — dosya yok) ──
export const AVATAR_DECORATIONS = [
  { id: 'neon', label: 'Neon' },
  { id: 'dracula', label: 'Dracula' },
  { id: 'fire', label: 'Alev' },
  { id: 'ice', label: 'Buz' },
  { id: 'sakura', label: 'Sakura' },
  { id: 'galaxy', label: 'Galaksi' },
  { id: 'gold', label: 'Altın' },
  { id: 'rainbow', label: 'Gökkuşağı' },
] as const;
export type AvatarDecorationId = (typeof AVATAR_DECORATIONS)[number]['id'];

export const PROFILE_EFFECTS = [
  { id: 'sparkles', label: 'Işıltı' },
  { id: 'snow', label: 'Kar' },
  { id: 'hearts', label: 'Kalpler' },
  { id: 'embers', label: 'Kıvılcım' },
  { id: 'bubbles', label: 'Baloncuk' },
] as const;
export type ProfileEffectId = (typeof PROFILE_EFFECTS)[number]['id'];

export const isAvatarDecoration = (v: unknown): v is AvatarDecorationId =>
  typeof v === 'string' && AVATAR_DECORATIONS.some((d) => d.id === v);
export const isProfileEffect = (v: unknown): v is ProfileEffectId =>
  typeof v === 'string' && PROFILE_EFFECTS.some((d) => d.id === v);

// ── G3: beyaz tahta ──
export type WhiteboardTool = 'pen' | 'marker' | 'eraser';

export interface WhiteboardStroke {
  id: string;
  userId: string;
  tool: WhiteboardTool;
  color: string;
  /** çizgi kalınlığı, tahta genişliğinin binde biri */
  width: number;
  /** [x0, y0, x1, y1, …] — 0..1 normalize */
  points: number[];
  createdAt: string;
}

export type WhiteboardEvent =
  | { channelId: string; kind: 'add'; stroke: WhiteboardStroke }
  | { channelId: string; kind: 'remove'; strokeIds: string[] }
  | { channelId: string; kind: 'clear' };

// ── F2 Sunucu abonelikleri (para Dracord'dan geçmez: sahip kendi ödeme bağlantısını verir, üyeliği elle ya da kodla tanımlar) ──
export const SUBSCRIPTION_LIMITS = {
  tiersPerGuild: 6,
  nameMax: 40,
  perksMax: 800,
  priceMax: 40,
  codesPerBatch: 50,
  maxDays: 3650,
} as const;

export interface GuildSubscriptionTierDto {
  id: string;
  guildId: string;
  name: string;
  /** Avantajlar (serbest metin) */
  perks: string;
  /** Gösterim için fiyat metni, ör. "₺50 / ay" */
  priceText: string;
  /** Üyeye verilen rol */
  roleId: string | null;
  /** Sahibin kendi ödeme sayfası (https) */
  paymentUrl: string | null;
  color: string | null;
  position: number;
  subscriberCount?: number;
}

export interface GuildSubscriptionDto {
  id: string;
  guildId: string;
  tierId: string;
  userId: string;
  displayName?: string;
  avatarUrl?: string | null;
  source: 'manual' | 'code';
  grantedById: string | null;
  /** null = süresiz */
  expiresAt: string | null;
  createdAt: string;
}

export interface GuildSubscriptionCodeDto {
  id: string;
  tierId: string;
  code: string;
  days: number | null;
  maxUses: number;
  uses: number;
  createdAt: string;
}

export interface GuildSubscriptionsOverview {
  tiers: GuildSubscriptionTierDto[];
  /** benim aktif aboneliklerim */
  mine: GuildSubscriptionDto[];
  canManage: boolean;
}

// ── Yıl özeti (Dracord Wrapped) ──
export interface YearRecapPerson {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  messages: number;
}
export interface YearRecapPlace {
  id: string;
  name: string;
  iconUrl?: string | null;
  guildName?: string;
  messages: number;
}
export interface YearRecapDto {
  year: number;
  generatedAt: string;
  messages: number;
  /** günlük mesaj sayısı (aylık, 12 eleman) */
  byMonth: number[];
  activeDays: number;
  longestStreak: number;
  voiceMinutes: number;
  reactionsGiven: number;
  firstMessageAt: string | null;
  busiestDay: { day: string; messages: number } | null;
  /** 0–23, İstanbul saati */
  busiestHour: number | null;
  topGuilds: YearRecapPlace[];
  topChannels: YearRecapPlace[];
  topFriends: YearRecapPerson[];
  topEmojis: { emoji: string; count: number }[];
  games: { played: number; won: number; topKind: string | null };
  tournamentsWon: number;
  persona: { id: string; title: string; desc: string; emoji: string };
}

// ── Sunucu yedeği / şablonu ──
export interface GuildBackupV1 {
  kind: 'dracord-guild-backup';
  version: 1;
  exportedAt: string;
  guild: { name: string; publicDescription?: string | null; afkTimeoutMinutes?: number };
  roles: Array<{ key: string; name: string; color: string; position: number; hoist: boolean; permissions: string[] }>;
  categories: Array<{ key: string; name: string; position: number }>;
  channels: Array<{
    name: string;
    type: string;
    categoryKey: string | null;
    position: number;
    topic: string | null;
    slowModeSec: number;
    isAnnouncement: boolean;
    gameKind: string | null;
    /** yalnız rol overwrite'ları (üye overwrite'ları yedeğe girmez) */
    overwrites: Array<{ roleKey: string; allow: string[]; deny: string[] }>;
  }>;
}
export interface GuildBackupRestoreResult {
  guildId: string;
  roles: number;
  categories: number;
  channels: number;
  skipped: number;
}

/** Günlük seri (D2) — mesaj veya ses ile her gün aktif olunca artar */
export interface UserStreakDto {
  current: number;
  best: number;
  activeToday: boolean;
  /** kaçırılan günü kurtaran dondurucu */
  freezes: number;
  maxFreezes: number;
  freezesUsed: number;
  nextMilestone: number | null;
  /** ulaşılan en yüksek eşik (3, 7, 14, 30, 50, 100, 200, 365) */
  tier: number | null;
  /** İstanbul günü YYYY-MM-DD */
  day: string;
}

/** Kanal panosu (D5) — her metin kanalında "Pano" sekmesi */
export interface KanbanColumnDto {
  id: string;
  name: string;
  position: number;
  color: string | null;
}

export interface KanbanCardDto {
  id: string;
  columnId: string;
  title: string;
  description: string | null;
  assigneeIds: string[];
  labels: string[];
  dueAt: string | null;
  position: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface KanbanBoardDto {
  channelId: string;
  columns: KanbanColumnDto[];
  cards: KanbanCardDto[];
  /** sütun ekleme/silme (Kanalları yönet) */
  canManage: boolean;
}

export type KanbanEvent =
  | { channelId: string; kind: 'card'; card: KanbanCardDto }
  | { channelId: string; kind: 'cardRemoved'; id: string }
  | { channelId: string; kind: 'column'; column: KanbanColumnDto }
  | { channelId: string; kind: 'columnRemoved'; id: string };

export interface KanbanCardInput {
  columnId?: string;
  title?: string;
  description?: string | null;
  assigneeIds?: string[];
  labels?: string[];
  dueAt?: string | null;
  position?: number;
}

export * from './focus';

/** D7 — Twitch / YouTube canlı yayın bildirimi */
export type StreamPlatform = 'twitch' | 'youtube' | 'kick';

export interface StreamAlertDto {
  id: string;
  guildId: string;
  channelId: string;
  platform: StreamPlatform;
  handle: string;
  displayName: string;
  message: string | null;
  isLive: boolean;
  lastNotifiedAt: string | null;
  lastError: string | null;
}

export interface StreamAlertsListDto {
  alerts: StreamAlertDto[];
  /** Twitch için sunucuda TWITCH_CLIENT_ID/SECRET tanımlı mı */
  twitchEnabled: boolean;
  /** Kick için sunucuda KICK_CLIENT_ID/SECRET tanımlı mı */
  kickEnabled: boolean;
  max: number;
}

// ── Mahalle: konumlu ses (D3) ──
export interface VoiceSpatialPayload {
  guildId: string;
  channelId: string;
  /** 0..1 harita koordinatı; null = mahalleden çıktı */
  x: number | null;
  y: number | null;
  /** Sunucu doldurur */
  userId?: string;
}

export function sanitizeSpatial(raw: unknown): VoiceSpatialPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);
  const guildId = s(r.guildId);
  const channelId = s(r.channelId);
  if (!guildId || !channelId) return null;
  if (r.x === null || r.y === null) return { guildId, channelId, x: null, y: null };
  const x = Number(r.x);
  const y = Number(r.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  return { guildId, channelId, x: c(x), y: c(y) };
}

/** konuşma mesafesi: bu yarıçap içinde tam ses, SPATIAL_FAR ötesinde sessiz */
export const SPATIAL_NEAR = 0.12;
export const SPATIAL_FAR = 0.45;

/** iki konum arası ses kazancı (0..1), yumuşak düşüş */
export function spatialGain(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (d <= SPATIAL_NEAR) return 1;
  if (d >= SPATIAL_FAR) return 0;
  const t = (d - SPATIAL_NEAR) / (SPATIAL_FAR - SPATIAL_NEAR);
  return Math.round((1 - t * t * (3 - 2 * t)) * 100) / 100;
}
