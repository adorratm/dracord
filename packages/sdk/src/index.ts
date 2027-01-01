import { isNetworkFailure } from './retry';
import { io, Socket } from 'socket.io-client';
import type {
  GameAppDto,
  GameAppInput,
  GameAppStatus,
  GameLaunchDto,
  GameSessionDto,
  CatchupDto,
  GuildSoundDto,
  GuildStatsDto,
  GuildStatsRange,
  GuildLevelConfigDto,
  MemberLevelDto,
  ScheduledMessageDto,
  VoiceChannelStatusPayload,
  AuthTokens,
  CategoryDto,
  ChannelSummary,
  ClientSettings,
  GameChannelKind,
  GuildEventDto,
  GuildInviteDto,
  GuildSummary,
  MessageAttachment,
  MessageBookmarkDto,
  MessageDto,
  MessagePage,
  MessageReminderDto,
  PresignUploadResponse,
  PublicUser,
  SearchResponse,
  SocialLinks,
  VoiceStatePayload,
  VoiceTokenResponse,
  GifDto,
  TenorGifDto,
  RemoteControlInputPayload,
  RemoteControlRequestPayload,
  RemoteControlResponsePayload,
  RemoteControlRevokePayload,
  RemoteControlStatePayload,
} from '@dracord/types';
import { SocketEvents } from '@dracord/types';

function resolveDefaultBaseUrl(): string {
  const fromEnv = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.NEXT_PUBLIC_API_URL;
  return fromEnv || 'http://localhost:4000';
}

/** Kullanıcı bu kanalın şifresini henüz girmedi mi */
export function needsChannelPassword(ch: Pick<ChannelSummary, 'hasPassword' | 'unlocked'> | null | undefined): boolean {
  return Boolean(ch?.hasPassword) && ch?.unlocked === false;
}

/** Paylaşılabilir tam davet adresi; eski sunucular yalnız `/invite/KOD` döndürür */
export function absoluteInviteUrl(invite: Pick<GuildInviteDto, 'code' | 'url'>): string {
  return /^https?:\/\//i.test(invite.url ?? '') ? invite.url : `https://dracord.com.tr/invite/${invite.code}`;
}

const SESSION_EXPIRED = 'Oturum süresi dolmuş veya geçersiz. Tekrar giriş yap.';
/** Oturum denetiminin kendi iç metinleri; diğer 401'ler (şifre hatalı, 2FA kodu…) kendi nedenini söyler */
const INTERNAL_AUTH_MESSAGE = /^(unauthorized|invalid refresh|malformed refresh|refresh token required|jwt )/i;

function apiMessage(body: unknown): string | null {
  const message = body && typeof body === 'object' ? (body as { message?: unknown }).message : null;
  if (Array.isArray(message)) return message.join(', ');
  return typeof message === 'string' && message ? message : null;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function formatApiError(status: number, text: string, body?: unknown): string {
  const message = apiMessage(body) ?? apiMessage(parseJson(text));
  if (message) return INTERNAL_AUTH_MESSAGE.test(message) ? SESSION_EXPIRED : message;
  if (status === 401) return SESSION_EXPIRED;
  // Ara sunucu (Cloudflare/nginx) hata sayfası: kullanıcıya HTML gösterme
  if (status >= 502) return `Dracord sunucusuna şu an ulaşılamıyor, birazdan tekrar dene (${status}).`;
  if (/^\s*<(!doctype|html)/i.test(text)) return `Beklenmeyen sunucu yanıtı (HTTP ${status})`;
  return text || `HTTP ${status}`;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export function getActivityConflictSession(
  err: unknown,
): import('@dracord/types').ActivitySessionDto | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const body = err.body as {
    session?: import('@dracord/types').ActivitySessionDto;
    message?: { session?: import('@dracord/types').ActivitySessionDto };
  } | null;
  if (body?.session?.id) return body.session;
  // Nest bazen object message gömer
  if (body?.message && typeof body.message === 'object' && body.message.session?.id) {
    return body.message.session;
  }
  return null;
}

const VOICE_CLIENT_STORAGE_KEY = 'dracord.voiceClientId';

function createVoiceClientId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `vc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class DracordClient {
  private baseUrl: string;
  private accessToken: string | null = null;
  private refreshInFlight: Promise<string | null> | null = null;
  private onTokensUpdated:
    | ((tokens: AuthTokens) => void)
    | null = null;
  private getRefreshToken: (() => string | null) | null = null;
  /** Tek aktif ses oturumu — web/desktop/mobil */
  private voiceClientId: string | null = null;
  private voicePlatform: string | null = null;
  public socket: Socket | null = null;
  private reconnectHandlers = new Set<() => void>();
  /** Yeniden bağlanınca tekrar katılınacak kanal odaları (sunucu odaları yeni sokete taşımaz) */
  private joinedChannels = new Set<string>();
  private socketEverConnected = false;
  private sessionRevoked = false;
  private lifecycleAttached = false;

  /** API kökü (oyun SDK'sı verify için) */
  get apiBaseUrl(): string {
    return this.baseUrl;
  }

  constructor(baseUrl = resolveDefaultBaseUrl()) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  /** Socket.IO yeniden bağlanınca (kanal re-join / VOICE_SYNC için) */
  onSocketReconnect(handler: () => void): () => void {
    this.reconnectHandlers.add(handler);
    return () => {
      this.reconnectHandlers.delete(handler);
    };
  }

  setToken(token: string | null) {
    this.accessToken = token;
    if (!token) this.joinedChannels.clear(); // çıkış — başka hesapla eski odalara katılma
  }

  /**
   * Ses istemci kimliği (kalıcı). Platform: 'web' | 'desktop' | 'mobile'
   * Aynı kullanıcıda yalnızca bir istemci LiveKit yayınlar.
   */
  setVoiceClient(clientId: string, platform?: string) {
    this.voiceClientId = clientId;
    this.voicePlatform = platform ?? this.voicePlatform;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VOICE_CLIENT_STORAGE_KEY, clientId);
      }
    } catch {
      /* ignore */
    }
  }

  getVoiceClientId(): string {
    if (this.voiceClientId) return this.voiceClientId;
    try {
      if (typeof localStorage !== 'undefined') {
        const existing = localStorage.getItem(VOICE_CLIENT_STORAGE_KEY);
        if (existing) {
          this.voiceClientId = existing;
          return existing;
        }
        const created = createVoiceClientId();
        localStorage.setItem(VOICE_CLIENT_STORAGE_KEY, created);
        this.voiceClientId = created;
        return created;
      }
    } catch {
      /* ignore */
    }
    this.voiceClientId = createVoiceClientId();
    return this.voiceClientId;
  }

  /** Body DTO’ya eklenmez — eski API forbidNonWhitelisted kırılmaz */
  private voiceClientHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'X-Dracord-Voice-Client': this.getVoiceClientId(),
    };
    if (this.voicePlatform) {
      headers['X-Dracord-Voice-Platform'] = this.voicePlatform;
    }
    return headers;
  }

  configureAuth(options: {
    getRefreshToken: () => string | null;
    onTokensUpdated?: (tokens: AuthTokens) => void;
  }) {
    this.getRefreshToken = options.getRefreshToken;
    this.onTokensUpdated = options.onTokensUpdated ?? null;
  }

  private async refreshAccessToken(): Promise<string | null> {
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = (async () => {
      const refreshToken = this.getRefreshToken?.();
      if (!refreshToken) return null;
      try {
        const tokens = await this.refresh(refreshToken);
        this.setToken(tokens.accessToken);
        this.onTokensUpdated?.(tokens);
        if (this.socket) {
          this.socket.auth = { token: tokens.accessToken };
          // Eski JWT ile bağlı soketi yenile — aksi halde presence kopar
          this.socket.disconnect();
          this.socket.connect();
        }
        return tokens.accessToken;
      } catch (err) {
        // Ağ kopuksa oturum geçersiz değildir: 401 gibi davranıp kullanıcıyı çıkışa atma
        if (isNetworkFailure(err)) throw err;
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();
    return this.refreshInFlight;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    retried = false,
  ): Promise<T> {
    const headers = new Headers(init.headers);
    if (!(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    if (this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: 'include',
      // Browser HTTP cache can surface bare 304 (res.ok=false, empty body) for
      // credentialed GETs — that breaks guild/channel loads after join.
      cache: init.cache ?? 'no-store',
    });

    if (res.status === 401 && !retried && path !== '/auth/refresh') {
      const next = await this.refreshAccessToken();
      if (next) {
        return this.request<T>(path, init, true);
      }
    }

    if (!res.ok) {
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text.trim() ? JSON.parse(text) : null;
      } catch {
        body = null;
      }
      throw new ApiError(res.status, formatApiError(res.status, text, body), body);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    // Nest null / boş gövde → "Unexpected end of JSON input" olmasın
    if (!text.trim()) return null as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error('Geçersiz sunucu yanıtı');
    }
  }

  async getMe(): Promise<PublicUser> {
    return this.request('/auth/me');
  }

  async updatePresence(data: {
    status: PublicUser['status'];
    customStatus?: string | null;
  }): Promise<PublicUser> {
    return this.request('/presence/me', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async checkUsernameAvailable(username: string): Promise<{ username: string; available: boolean }> {
    return this.request(
      `/users/username/available?username=${encodeURIComponent(username)}`,
    );
  }

  async confirmUsername(username: string): Promise<PublicUser> {
    return this.request('/users/me/username', {
      method: 'POST',
      body: JSON.stringify({ username }),
    });
  }

  async updateProfile(data: {
    displayName?: string;
    bio?: string | null;
    avatarUrl?: string | null;
    bannerUrl?: string | null;
    bannerColor?: string | null;
    accentColor?: string | null;
    socialLinks?: SocialLinks | null;
    censorLinkPreviews?: boolean;
    avatarDecoration?: PublicUser['avatarDecoration'];
    profileEffect?: PublicUser['profileEffect'];
  }): Promise<PublicUser> {
    return this.request('/users/me', { method: 'PATCH', body: JSON.stringify(data) });
  }

  async getClientSettings(): Promise<ClientSettings> {
    return this.request('/users/me/settings');
  }

  async updateClientSettings(
    patch: Partial<ClientSettings>,
  ): Promise<ClientSettings> {
    return this.request('/users/me/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<{ ok: true }> {
    return this.request('/users/me/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  /**
   * E5 — hesap silme talebi: hemen silinmez, 14 gün sonra kalıcı silinir; tüm cihazlardan çıkış yapılır.
   * Süre dolmadan tekrar giriş yapıp `cancelAccountDeletion()` ile iptal edilebilir.
   */
  async deleteAccount(opts: {
    password?: string;
    confirm: string;
  }): Promise<{ ok: true; deletionScheduledAt?: string }> {
    return this.request('/users/me', {
      method: 'DELETE',
      body: JSON.stringify(opts),
    });
  }

  /** E5 — bekleyen hesap silme talebini iptal et */
  async cancelAccountDeletion(): Promise<{ ok: true }> {
    return this.request('/users/me/deletion/cancel', { method: 'POST' });
  }

  /** E5 — KVKK/GDPR veri dökümü (JSON metni). 10 dakikada bir alınabilir. */
  async exportMyData(): Promise<{ filename: string; text: string }> {
    const go = async (retried: boolean): Promise<{ filename: string; text: string }> => {
      const headers = new Headers();
      if (this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);
      const res = await fetch(`${this.baseUrl}/users/me/export`, { headers, credentials: 'include', cache: 'no-store' });
      if (res.status === 401 && !retried && (await this.refreshAccessToken())) return go(true);
      const text = await res.text();
      if (!res.ok) {
        let body: unknown = null;
        try {
          body = text.trim() ? JSON.parse(text) : null;
        } catch {
          body = null;
        }
        throw new ApiError(res.status, formatApiError(res.status, text, body), body);
      }
      const cd = res.headers.get('Content-Disposition') ?? '';
      const filename = /filename="([^"]+)"/.exec(cd)?.[1] ?? 'dracord-verilerim.json';
      return { filename, text };
    };
    return go(false);
  }

  async deactivateAccount(password?: string): Promise<{ ok: true }> {
    return this.request('/users/me/deactivate', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  }

  async loginDev(
    username?: string,
  ): Promise<
    | (AuthTokens & { user: PublicUser })
    | { requires2fa: true; challengeToken: string }
  > {
    const name = username || 'VampireDev';
    const slug = name.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'vampiredev';
    return this.request('/auth/dev-login', {
      method: 'POST',
      body: JSON.stringify({
        username: slug,
        displayName: name,
        email: `${slug}@dracord.local`,
      }),
    });
  }

  async verifyTwoFactor(
    challengeToken: string,
    code: string,
  ): Promise<AuthTokens & { user: PublicUser }> {
    return this.request('/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ challengeToken, code }),
    });
  }

  async getTwoFactorStatus(): Promise<{ enabled: boolean; recoveryRemaining: number }> {
    return this.request('/auth/2fa/status');
  }

  async beginTwoFactorSetup(): Promise<{ secret: string; otpauthUrl: string }> {
    return this.request('/auth/2fa/setup', { method: 'POST', body: '{}' });
  }

  async confirmTwoFactorSetup(
    code: string,
  ): Promise<{ enabled: true; recoveryCodes: string[] }> {
    return this.request('/auth/2fa/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  }

  async regenerateTwoFactorRecovery(
    code: string,
  ): Promise<{ recoveryCodes: string[] }> {
    return this.request('/auth/2fa/recovery/regenerate', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  }

  async disableTwoFactor(opts: {
    code?: string;
    password?: string;
  }): Promise<{ enabled: false }> {
    return this.request('/auth/2fa', {
      method: 'DELETE',
      body: JSON.stringify(opts),
    });
  }

  async cancelTwoFactorSetup(): Promise<{ ok: true }> {
    return this.request('/auth/2fa/setup', { method: 'DELETE' });
  }

  /** Şifreyle giriş — yalnız sunucuda izin verilen demo/inceleme hesapları */
  async loginWithPassword(email: string, password: string) {
    return this.request('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }) as Promise<{
      accessToken: string;
      refreshToken: string;
      user: PublicUser;
      requires2fa?: boolean;
      challengeToken?: string;
    }>;
  }

  async loginWithApple(data: {
    idToken: string;
    email?: string;
    displayName?: string;
  }) {
    return this.request('/auth/apple', {
      method: 'POST',
      body: JSON.stringify(data),
    }) as Promise<{
      accessToken: string;
      refreshToken: string;
      user: PublicUser;
      requires2fa?: boolean;
      challengeToken?: string;
    }>;
  }

  getGoogleLoginUrl(intent: 'web' | 'admin' | 'desktop' | 'mobile' = 'web') {
    const url = new URL(`${this.baseUrl}/auth/google`);

    // mobile → aynı dracord:// deep link (desktop intent)
    const resolved = intent === 'mobile' ? 'desktop' : intent;
    if (resolved === 'admin' || resolved === 'desktop') {
      url.searchParams.set('intent', resolved);
    }
    return url.toString();
  }

  async getAdminMe(): Promise<PublicUser> {
    return this.request('/auth/admin/me');
  }

  async listBotCommands(guildId?: string): Promise<{
    commands: Array<{
      id?: string;
      name: string;
      aliases?: string[];
      description: string;
      usage: string;
      botId?: string;
      botName?: string;
      custom?: boolean;
    }>;
  }> {
    const q = guildId ? `?guildId=${encodeURIComponent(guildId)}` : '';
    return this.request(`/bots/commands${q}`);
  }

  async listGuildSlashCommands(guildId: string): Promise<
    Array<{
      id: string;
      name: string;
      aliases: string[];
      description: string;
      usage: string;
      botUserId: string | null;
      botName: string | null;
      createdById: string;
      createdAt: string;
    }>
  > {
    return this.request(`/guilds/${guildId}/slash-commands`);
  }

  async registerGuildSlashCommand(
    guildId: string,
    body: {
      name: string;
      description: string;
      usage?: string;
      aliases?: string[];
      botName?: string;
      responseTemplate?: string;
    },
  ): Promise<{
    id: string;
    name: string;
    aliases: string[];
    description: string;
    usage: string;
    responseTemplate?: string | null;
    botUserId: string | null;
    botName: string | null;
    createdById: string;
    createdAt: string;
  }> {
    return this.request(`/guilds/${guildId}/slash-commands`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async deleteGuildSlashCommand(guildId: string, commandId: string): Promise<void> {
    await this.request(`/guilds/${guildId}/slash-commands/${commandId}`, {
      method: 'DELETE',
    });
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const headers = new Headers({ 'Content-Type': 'application/json' });
    const res = await fetch(`${this.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new ApiError(res.status, formatApiError(res.status, text));
    }
    return res.json() as Promise<AuthTokens>;
  }

  async listGuilds(): Promise<GuildSummary[]> {
    return this.request('/guilds');
  }

  async discoverGuilds(query?: string, category?: string): Promise<GuildSummary[]> {
    const params = new URLSearchParams();
    const q = query?.trim();
    if (q) params.set('q', q);
    if (category && category !== 'all') params.set('category', category);
    const qs = params.toString();
    return this.request(qs ? `/guilds/discover?${qs}` : '/guilds/discover');
  }

  async createGuild(data: {
    name: string;
    iconUrl?: string | null;
    discoverable?: boolean;
    discoverCategory?: string;
  }): Promise<GuildSummary> {
    return this.request('/guilds', { method: 'POST', body: JSON.stringify(data) });
  }

  async getGuild(guildId: string): Promise<GuildSummary> {
    return this.request(`/guilds/${guildId}`);
  }

  async getGuildSafetyPolicy(guildId: string): Promise<{
    trusted: boolean;
    nsfwThreshold: number;
    gamblingThreshold: number;
    scanScreenShare: boolean;
    scanAttachments: boolean;
    scanText: boolean;
    copyrightHeuristics: boolean;
    clientNsfwOffAllowed: boolean;
  }> {
    return this.request(`/guilds/${guildId}/safety-policy`);
  }

  async reportGuildScreenSignal(
    guildId: string,
    data: { windowTitle: string; channelId?: string },
  ): Promise<{ ok: boolean; queued: boolean }> {
    return this.request(`/guilds/${guildId}/safety/screen-signal`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateGuild(
    guildId: string,
    data: {
      name?: string;
      iconUrl?: string | null;
      bannerUrl?: string | null;
      discoverable?: boolean;
      discoverCategory?: string;
      afkChannelId?: string | null;
      afkTimeoutMinutes?: number;
      vanityCode?: string | null;
      publicPage?: boolean;
      publicDescription?: string | null;
      badgeTag?: string | null;
      badgeEmoji?: string | null;
    },
  ): Promise<GuildSummary> {
    return this.request(`/guilds/${guildId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteGuild(guildId: string): Promise<void> {
    await this.request(`/guilds/${guildId}`, { method: 'DELETE' });
  }

  async createInvite(
    guildId: string,
    opts?: { maxUses?: number | null; expiresInHours?: number | null },
  ): Promise<GuildInviteDto> {
    const invite = await this.request<GuildInviteDto>(`/guilds/${guildId}/invites`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
    return { ...invite, url: absoluteInviteUrl(invite) };
  }

  async joinInvite(code: string): Promise<GuildSummary> {
    return this.request(`/invites/${code}/join`, { method: 'POST', body: '{}' });
  }

  async joinDiscoverableGuild(guildId: string): Promise<GuildSummary> {
    return this.request(`/guilds/${guildId}/join`, { method: 'POST', body: '{}' });
  }

  async leaveGuild(guildId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/leave`, { method: 'POST', body: '{}' });
  }

  async boostGuild(guildId: string): Promise<GuildSummary> {
    return this.request(`/guilds/${guildId}/boosts`, { method: 'POST', body: '{}' });
  }

  async unboostGuild(guildId: string): Promise<GuildSummary> {
    return this.request(`/guilds/${guildId}/boosts`, { method: 'DELETE' });
  }

  async listGuildEvents(guildId: string): Promise<GuildEventDto[]> {
    return this.request(`/guilds/${guildId}/events`);
  }

  async createGuildEvent(
    guildId: string,
    data: {
      title: string;
      description?: string | null;
      startsAt: string;
      endsAt?: string | null;
      location?: string | null;
      coverUrl?: string | null;
      channelId?: string | null;
      isStage?: boolean;
    },
  ): Promise<GuildEventDto> {
    return this.request(`/guilds/${guildId}/events`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateGuildEvent(
    guildId: string,
    eventId: string,
    data: {
      title?: string;
      description?: string | null;
      startsAt?: string;
      endsAt?: string | null;
      location?: string | null;
      coverUrl?: string | null;
      channelId?: string | null;
      status?: 'scheduled' | 'cancelled' | 'ended';
    },
  ): Promise<GuildEventDto> {
    return this.request(`/guilds/${guildId}/events/${eventId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteGuildEvent(guildId: string, eventId: string): Promise<void> {
    await this.request(`/guilds/${guildId}/events/${eventId}`, { method: 'DELETE' });
  }

  async getGuildChannels(guildId: string): Promise<ChannelSummary[]> {
    return this.request(`/guilds/${guildId}/channels`);
  }

  async getGuildMembers(guildId: string): Promise<PublicUser[]> {
    return this.request(`/guilds/${guildId}/members`);
  }

  async createChannel(
    guildId: string,
    data: {
      name: string;
      type: 'TEXT' | 'VOICE' | 'FORUM' | 'GAME' | 'WATCH_PARTY';
      categoryId?: string | null;
      topic?: string | null;
      gameKind?: GameChannelKind | null;
      /** gameKind 'app' için zorunlu */
      gameAppId?: string | null;
      password?: string | null;
    },
  ): Promise<ChannelSummary> {
    return this.request(`/guilds/${guildId}/channels`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Kanal şifresini gir; bir kez doğru girilince şifre değişene dek tekrar sorulmaz */
  async unlockChannel(channelId: string, password: string): Promise<ChannelSummary> {
    return this.request(`/channels/${channelId}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  }

  /** Platform yöneticisi: hesabı yasakla (bütün cihazlardan düşer, yeniden giremez) */
  async adminBanUser(userId: string, reason?: string): Promise<void> {
    await this.request(`/platform-admin/users/${userId}/disable`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || null }),
    });
  }

  /** Platform yöneticisi: hesabı kalıcı sil; sahip olduğu sunucular sana geçer */
  async adminDeleteUser(userId: string): Promise<{ ok: true; transferredGuilds: number }> {
    return this.request(`/platform-admin/users/${userId}`, { method: 'DELETE' });
  }

  /** Platform yöneticisi: sunucuyu kapat (yönetim panelinden yeniden açılabilir) */
  async adminCloseGuild(guildId: string, reason?: string): Promise<void> {
    await this.request(`/platform-admin/guilds/${guildId}/close`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || null }),
    });
  }

  async adminDeleteGuild(guildId: string): Promise<void> {
    await this.request(`/platform-admin/guilds/${guildId}`, { method: 'DELETE' });
  }

  async updateChannel(
    channelId: string,
    data: {
      name?: string;
      topic?: string | null;
      categoryId?: string | null;
      position?: number;
      locked?: boolean;
      password?: string | null;
      deniedUserIds?: string[];
      slowModeSec?: number;
      isAnnouncement?: boolean;
      permissionOverwrites?: Array<{
        id: string;
        type: 'role' | 'member';
        allow: string[];
        deny: string[];
      }> | null;
    },
  ): Promise<ChannelSummary> {
    return this.request(`/channels/${channelId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async reorderGuildChannels(
    guildId: string,
    items: Array<{ id: string; position: number; categoryId?: string | null }>,
  ): Promise<ChannelSummary[]> {
    return this.request(`/guilds/${guildId}/channels/reorder`, {
      method: 'PATCH',
      body: JSON.stringify({ items }),
    });
  }

  async listGuildCategories(guildId: string): Promise<CategoryDto[]> {
    return this.request(`/guilds/${guildId}/categories`);
  }

  async createGuildCategory(guildId: string, name: string): Promise<CategoryDto> {
    return this.request(`/guilds/${guildId}/categories`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  }

  async updateGuildCategory(
    guildId: string,
    categoryId: string,
    data: { name?: string; position?: number },
  ): Promise<CategoryDto> {
    return this.request(`/guilds/${guildId}/categories/${categoryId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteGuildCategory(guildId: string, categoryId: string): Promise<void> {
    await this.request(`/guilds/${guildId}/categories/${categoryId}`, {
      method: 'DELETE',
    });
  }

  async deleteChannel(channelId: string): Promise<void> {
    return this.request(`/channels/${channelId}`, { method: 'DELETE' });
  }

  async getMessages(
    channelId: string,
    opts: number | { limit?: number; before?: string; around?: string } = 50,
  ): Promise<MessagePage> {
    const q =
      typeof opts === 'number'
        ? { limit: opts }
        : { limit: opts.limit ?? 50, before: opts.before, around: opts.around };
    const params = new URLSearchParams();
    params.set('limit', String(q.limit ?? 50));
    if (q.before) params.set('before', q.before);
    if (q.around) params.set('around', q.around);
    const raw = await this.request<MessagePage | MessageDto[]>(
      `/channels/${channelId}/messages?${params.toString()}`,
    );
    if (Array.isArray(raw)) {
      return { items: raw, hasMore: raw.length >= (q.limit ?? 50) };
    }
    return raw;
  }

  async search(opts: {
    q: string;
    types?: string[];
    guildId?: string;
    channelId?: string;
    limit?: number;
  }): Promise<SearchResponse> {
    const params = new URLSearchParams();
    params.set('q', opts.q);
    if (opts.types?.length) params.set('types', opts.types.join(','));
    if (opts.guildId) params.set('guildId', opts.guildId);
    if (opts.channelId) params.set('channelId', opts.channelId);
    if (opts.limit) params.set('limit', String(opts.limit));
    return this.request(`/search?${params.toString()}`);
  }

  async openDm(userId: string): Promise<ChannelSummary> {
    return this.request(`/dm/${userId}`, { method: 'POST' });
  }

  async listDms(): Promise<ChannelSummary[]> {
    return this.request('/dm');
  }

  /** DM’i kendi listesinden gizle (karşı taraf etkilenmez) */
  async closeDm(channelId: string): Promise<{ ok: true }> {
    return this.request(`/dm/channels/${channelId}/close`, { method: 'POST' });
  }

  async listDmMembers(channelId: string): Promise<PublicUser[]> {
    return this.request(`/dm/channels/${channelId}/members`);
  }

  async addDmMember(channelId: string, userId: string): Promise<PublicUser[]> {
    return this.request(`/dm/channels/${channelId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  async removeDmMember(channelId: string, userId: string): Promise<PublicUser[]> {
    return this.request(`/dm/channels/${channelId}/members/${userId}`, {
      method: 'DELETE',
    });
  }

  async getDmCall(channelId: string): Promise<{
    active: boolean;
    mode: 'audio' | 'video';
    startedBy: string | null;
    participants: Array<{
      id: string;
      displayName: string;
      avatarUrl?: string | null;
      muted?: boolean;
      deafened?: boolean;
    }>;
  }> {
    return this.request(`/dm/channels/${channelId}/calls`);
  }

  async startDmCall(
    channelId: string,
    mode: 'audio' | 'video' = 'audio',
  ): Promise<{ ok: true; mode: 'audio' | 'video' }> {
    return this.request(`/dm/channels/${channelId}/calls`, {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
  }

  async inviteToDmCall(channelId: string, userId: string): Promise<{ ok: true }> {
    return this.request(`/dm/channels/${channelId}/calls/invite`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  async removeFromDmCall(channelId: string, userId: string): Promise<{ ok: true }> {
    return this.request(`/dm/channels/${channelId}/calls/remove`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  async declineDmCall(channelId: string): Promise<{ ok: true }> {
    return this.request(`/dm/channels/${channelId}/calls/decline`, {
      method: 'POST',
      body: '{}',
    });
  }

  async sendMessage(
    channelId: string,
    content: string,
    attachments?: MessageAttachment[],
    poll?: { question: string; options: string[]; multi?: boolean },
    opts?: {
      replyToId?: string;
      threadRootId?: string;
      type?: 'default' | 'heading';
    },
  ): Promise<MessageDto> {
    return this.request(`/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        attachments,
        poll,
        replyToId: opts?.replyToId,
        threadRootId: opts?.threadRootId,
        type: opts?.type,
      }),
    });
  }

  async getMessageThread(messageId: string, limit = 100): Promise<MessagePage> {
    return this.request(`/messages/${messageId}/thread?limit=${limit}`);
  }

  async listChannelThreads(channelId: string, limit = 5): Promise<MessagePage> {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    return this.request(`/channels/${channelId}/threads?${params.toString()}`);
  }

  async updateMessage(messageId: string, content: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    });
  }

  async deleteMessage(messageId: string): Promise<{ id: string; channelId: string }> {
    return this.request(`/messages/${messageId}`, { method: 'DELETE' });
  }

  async toggleReaction(messageId: string, emoji: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  }

  async votePoll(messageId: string, optionId: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/poll/vote`, {
      method: 'POST',
      body: JSON.stringify({ optionId }),
    });
  }

  async pinMessage(messageId: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/pin`, { method: 'POST' });
  }

  async unpinMessage(messageId: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/pin`, { method: 'DELETE' });
  }

  async bookmarkMessage(messageId: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/bookmark`, { method: 'POST' });
  }

  async unbookmarkMessage(messageId: string): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/bookmark`, { method: 'DELETE' });
  }

  async listBookmarks(limit = 50): Promise<MessageBookmarkDto[]> {
    return this.request(`/users/me/bookmarks?limit=${limit}`);
  }

  /** "Ne kaçırdım?" — son okumadan bu yana kanal özeti */
  async getChannelCatchup(
    channelId: string,
    opts?: { since?: string; afterMessageId?: string | null; lastN?: number; until?: string },
  ): Promise<CatchupDto> {
    const q = new URLSearchParams();
    if (opts?.lastN) q.set('lastN', String(opts.lastN));
    if (opts?.until) q.set('until', opts.until);
    if (opts?.since) q.set('since', opts.since);
    if (opts?.afterMessageId) q.set('after', opts.afterMessageId);
    const qs = q.toString();
    return this.request(`/channels/${channelId}/catchup${qs ? `?${qs}` : ''}`);
  }

  // ── Oyun platformu ──
  async getGameCatalog(): Promise<Array<GameAppDto & { testMode: boolean }>> {
    return this.request('/games/catalog');
  }
  async listMyGames(): Promise<GameAppDto[]> {
    return this.request('/games/mine');
  }
  async createGame(input: GameAppInput): Promise<{ game: GameAppDto; secret: string }> {
    return this.request('/games', { method: 'POST', body: JSON.stringify(input) });
  }
  async updateGame(id: string, input: GameAppInput): Promise<GameAppDto> {
    return this.request(`/games/${id}`, { method: 'PATCH', body: JSON.stringify(input) });
  }
  async deleteGame(id: string): Promise<{ ok: true }> {
    return this.request(`/games/${id}`, { method: 'DELETE' });
  }
  async submitGame(id: string): Promise<GameAppDto> {
    return this.request(`/games/${id}/submit`, { method: 'POST' });
  }
  async rotateGameSecret(id: string): Promise<{ secret: string; secretLast4: string }> {
    return this.request(`/games/${id}/secret`, { method: 'POST' });
  }
  async setGameTesters(id: string, usernames: string[]): Promise<GameAppDto> {
    return this.request(`/games/${id}/testers`, { method: 'POST', body: JSON.stringify({ usernames }) });
  }
  async listGameSessions(guildId: string, channelId: string): Promise<GameSessionDto[]> {
    return this.request(`/games/sessions?guildId=${encodeURIComponent(guildId)}&channelId=${encodeURIComponent(channelId)}`);
  }
  async startGameSession(gameId: string, guildId: string, channelId: string): Promise<GameSessionDto> {
    return this.request(`/games/${gameId}/sessions`, { method: 'POST', body: JSON.stringify({ guildId, channelId }) });
  }
  async joinGameSession(sessionId: string): Promise<GameSessionDto> {
    return this.request(`/games/sessions/${sessionId}/join`, { method: 'POST' });
  }
  async leaveGameSession(sessionId: string): Promise<{ ok: true }> {
    return this.request(`/games/sessions/${sessionId}/leave`, { method: 'POST' });
  }
  async launchGameSession(sessionId: string): Promise<GameLaunchDto> {
    return this.request(`/games/sessions/${sessionId}/launch`, { method: 'POST' });
  }
  /** Platform admin */
  async adminListGames(status?: GameAppStatus): Promise<GameAppDto[]> {
    return this.request(`/games/admin/list${status ? `?status=${status}` : ''}`);
  }
  async adminReviewGame(
    id: string,
    action: 'approve' | 'reject' | 'suspend' | 'unsuspend',
    note?: string,
  ): Promise<GameAppDto> {
    return this.request(`/games/admin/${id}/review`, { method: 'POST', body: JSON.stringify({ action, note }) });
  }

  // ── Draco SSS (D4) ──
  async getGuildFaq(guildId: string): Promise<import('@dracord/types').GuildFaqConfigDto> {
    return this.request(`/guilds/${guildId}/faq`);
  }

  async updateGuildFaq(
    guildId: string,
    patch: Partial<Omit<import('@dracord/types').GuildFaqConfigDto, 'guildId'>>,
  ): Promise<import('@dracord/types').GuildFaqConfigDto> {
    return this.request(`/guilds/${guildId}/faq`, { method: 'PATCH', body: JSON.stringify(patch) });
  }

  // ── Otomatik moderasyon kuralları (D2, MANAGE_GUILD) ──
  async getAutomodConfig(guildId: string): Promise<import('@dracord/types').GuildAutomodConfigDto> {
    return this.request(`/guilds/${guildId}/automod`);
  }

  async updateAutomodConfig(
    guildId: string,
    patch: Partial<Omit<import('@dracord/types').GuildAutomodConfigDto, 'guildId'>>,
  ): Promise<import('@dracord/types').GuildAutomodConfigDto> {
    return this.request(`/guilds/${guildId}/automod`, { method: 'PATCH', body: JSON.stringify(patch) });
  }

  async listAutomodEvents(guildId: string, limit = 100): Promise<import('@dracord/types').AutomodEventDto[]> {
    return this.request(`/guilds/${guildId}/automod/events?limit=${limit}`);
  }

  // ── Haftalık görevler + sezon (C3) ──
  async getChallenges(guildId: string): Promise<import('@dracord/types').ChallengesDto> {
    return this.request(`/guilds/${guildId}/challenges`);
  }

  async claimChallenge(guildId: string, challengeId: string): Promise<import('@dracord/types').ChallengesDto> {
    return this.request(`/guilds/${guildId}/challenges/${encodeURIComponent(challengeId)}/claim`, { method: 'POST', body: '{}' });
  }

  // ── Turnuvalar (C2) ──
  // ── F2 sunucu abonelikleri ──
  async getGuildSubscriptions(guildId: string): Promise<import('@dracord/types').GuildSubscriptionsOverview> {
    return this.request(`/guilds/${guildId}/subscriptions`);
  }

  async createSubscriptionTier(
    guildId: string,
    input: Partial<Pick<import('@dracord/types').GuildSubscriptionTierDto, 'name' | 'perks' | 'priceText' | 'roleId' | 'paymentUrl' | 'color' | 'position'>>,
  ): Promise<import('@dracord/types').GuildSubscriptionTierDto> {
    return this.request(`/guilds/${guildId}/subscriptions/tiers`, { method: 'POST', body: JSON.stringify(input) });
  }

  async updateSubscriptionTier(
    guildId: string,
    tierId: string,
    input: Partial<Pick<import('@dracord/types').GuildSubscriptionTierDto, 'name' | 'perks' | 'priceText' | 'roleId' | 'paymentUrl' | 'color' | 'position'>>,
  ): Promise<import('@dracord/types').GuildSubscriptionTierDto> {
    return this.request(`/guilds/${guildId}/subscriptions/tiers/${tierId}`, { method: 'PATCH', body: JSON.stringify(input) });
  }

  async deleteSubscriptionTier(guildId: string, tierId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/subscriptions/tiers/${tierId}`, { method: 'DELETE' });
  }

  async listGuildSubscribers(guildId: string): Promise<import('@dracord/types').GuildSubscriptionDto[]> {
    return this.request(`/guilds/${guildId}/subscriptions/members`);
  }

  async grantGuildSubscription(guildId: string, input: { userId: string; tierId: string; days: number | null }): Promise<import('@dracord/types').GuildSubscriptionDto> {
    return this.request(`/guilds/${guildId}/subscriptions/members`, { method: 'POST', body: JSON.stringify(input) });
  }

  async revokeGuildSubscription(guildId: string, subId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/subscriptions/members/${subId}`, { method: 'DELETE' });
  }

  async listSubscriptionCodes(guildId: string): Promise<import('@dracord/types').GuildSubscriptionCodeDto[]> {
    return this.request(`/guilds/${guildId}/subscriptions/codes`);
  }

  async createSubscriptionCodes(
    guildId: string,
    input: { tierId: string; days: number | null; count: number; maxUses: number },
  ): Promise<import('@dracord/types').GuildSubscriptionCodeDto[]> {
    return this.request(`/guilds/${guildId}/subscriptions/codes`, { method: 'POST', body: JSON.stringify(input) });
  }

  async deleteSubscriptionCode(guildId: string, codeId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/subscriptions/codes/${codeId}`, { method: 'DELETE' });
  }

  async redeemSubscriptionCode(guildId: string, code: string): Promise<import('@dracord/types').GuildSubscriptionDto> {
    return this.request(`/guilds/${guildId}/subscriptions/redeem`, { method: 'POST', body: JSON.stringify({ code }) });
  }

  async listTournaments(guildId: string): Promise<import('@dracord/types').TournamentDto[]> {
    return this.request(`/guilds/${guildId}/tournaments`);
  }

  async createTournament(
    guildId: string,
    input: {
      name: string;
      description?: string | null;
      game: import('@dracord/types').TournamentGame;
      format?: import('@dracord/types').TournamentFormat;
      externalGameName?: string | null;
      maxPlayers?: number;
      startsAt?: string | null;
    },
  ): Promise<import('@dracord/types').TournamentDto> {
    return this.request(`/guilds/${guildId}/tournaments`, { method: 'POST', body: JSON.stringify(input) });
  }

  async getTournament(id: string): Promise<import('@dracord/types').TournamentDto> {
    return this.request(`/tournaments/${id}`);
  }

  async tournamentAction(
    id: string,
    action: 'join' | 'leave' | 'start' | 'cancel',
  ): Promise<import('@dracord/types').TournamentDto> {
    return this.request(`/tournaments/${id}/${action}`, { method: 'POST', body: '{}' });
  }

  async kickFromTournament(id: string, userId: string): Promise<import('@dracord/types').TournamentDto> {
    return this.request(`/tournaments/${id}/kick`, { method: 'POST', body: JSON.stringify({ userId }) });
  }

  async reportTournamentMatch(
    id: string,
    matchId: string,
    winnerId: string,
    force = false,
  ): Promise<import('@dracord/types').TournamentDto> {
    return this.request(`/tournaments/${id}/matches/${matchId}/report`, {
      method: 'POST',
      body: JSON.stringify({ winnerId, force }),
    });
  }

  // ── Profil vitrini (B4) ──
  async getShowcaseOptions(): Promise<{
    featuredGuildId: string | null;
    options: import('@dracord/types').GuildBadgeDto[];
  }> {
    return this.request('/showcase/options');
  }

  async setShowcaseGuild(guildId: string | null): Promise<import('@dracord/types').UserShowcaseDto> {
    return this.request('/showcase', { method: 'PUT', body: JSON.stringify({ guildId }) });
  }

  async getUserShowcase(userId: string): Promise<import('@dracord/types').UserShowcaseDto> {
    return this.request(`/showcase/users/${encodeURIComponent(userId)}`);
  }

  /** Herkese açık tanıtım sayfası (giriş gerekmez) */
  async getPublicGuildPage(slug: string): Promise<import('@dracord/types').GuildPublicPageDto> {
    return this.request(`/public/guilds/${encodeURIComponent(slug)}`);
  }

  // ── Sunucu yedeği / şablonu ──
  async exportGuildBackup(guildId: string): Promise<import('@dracord/types').GuildBackupV1> {
    return this.request(`/guilds/${guildId}/backup`);
  }

  async restoreGuildBackup(guildId: string, backup: unknown): Promise<import('@dracord/types').GuildBackupRestoreResult> {
    return this.request(`/guilds/${guildId}/backup/restore`, { method: 'POST', body: JSON.stringify({ backup }) });
  }

  async createGuildFromBackup(backup: unknown, name?: string): Promise<import('@dracord/types').GuildBackupRestoreResult> {
    return this.request(`/guilds/from-backup`, { method: 'POST', body: JSON.stringify({ backup, name }) });
  }

  // ── Yıl özeti (Dracord Wrapped) ──
  async getMyStreak(): Promise<import('@dracord/types').UserStreakDto> {
    return this.request('/users/me/streak');
  }

  async getYearRecap(year?: number): Promise<import('@dracord/types').YearRecapDto> {
    return this.request(`/users/me/recap${year ? `?year=${year}` : ''}`);
  }

  // ── Sunucu istatistikleri (B2, MANAGE_GUILD) ──
  async getGuildStats(guildId: string, days: GuildStatsRange = 30): Promise<GuildStatsDto> {
    return this.request(`/guilds/${guildId}/stats?days=${days}`);
  }

  // ── Soundboard ──
  async listGuildSounds(guildId: string): Promise<GuildSoundDto[]> {
    return this.request(`/guilds/${guildId}/sounds`);
  }

  async createGuildSound(
    guildId: string,
    input: { name: string; emoji?: string | null; url: string; contentType: string; durationSec: number; volume?: number },
  ): Promise<GuildSoundDto> {
    return this.request(`/guilds/${guildId}/sounds`, { method: 'POST', body: JSON.stringify(input) });
  }

  async updateGuildSound(
    guildId: string,
    soundId: string,
    patch: { name?: string; emoji?: string | null; volume?: number },
  ): Promise<GuildSoundDto> {
    return this.request(`/guilds/${guildId}/sounds/${soundId}`, { method: 'PATCH', body: JSON.stringify(patch) });
  }

  async deleteGuildSound(guildId: string, soundId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/sounds/${soundId}`, { method: 'DELETE' });
  }

  /** Ses kanalında soundboard çal (ack) */
  playSound(payload: { guildId: string; channelId: string; soundId: string }): Promise<{ ok: boolean; error?: string }> {
    const sock = this.socket;
    if (!sock) return Promise.resolve({ ok: false, error: 'offline' });
    return new Promise((resolve) => {
      sock.timeout(6000).emit(SocketEvents.SOUNDBOARD_PLAY, payload, (err: unknown, res: { ok: boolean; error?: string }) =>
        resolve(err ? { ok: false, error: 'timeout' } : res ?? { ok: false }),
      );
    });
  }

  // ── Seviye / XP ──
  async getLevelLeaderboard(guildId: string, opts?: { limit?: number; offset?: number }): Promise<MemberLevelDto[]> {
    const q = new URLSearchParams();
    if (opts?.limit) q.set('limit', String(opts.limit));
    if (opts?.offset) q.set('offset', String(opts.offset));
    const qs = q.toString();
    return this.request(`/guilds/${guildId}/levels/leaderboard${qs ? `?${qs}` : ''}`);
  }

  async getMyLevel(guildId: string): Promise<MemberLevelDto> {
    return this.request(`/guilds/${guildId}/levels/me`);
  }

  async getMemberLevel(guildId: string, userId: string): Promise<MemberLevelDto> {
    return this.request(`/guilds/${guildId}/levels/members/${userId}`);
  }

  async getLevelConfig(guildId: string): Promise<GuildLevelConfigDto> {
    return this.request(`/guilds/${guildId}/levels/config`);
  }

  async updateLevelConfig(
    guildId: string,
    patch: Partial<Omit<GuildLevelConfigDto, 'guildId'>>,
  ): Promise<GuildLevelConfigDto> {
    return this.request(`/guilds/${guildId}/levels/config`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async resyncLevelRewards(guildId: string): Promise<{ updated: number }> {
    return this.request(`/guilds/${guildId}/levels/config/resync-rewards`, { method: 'POST' });
  }

  /** Zamanlanmış mesaj (sendAt ISO; ≥1 dk, ≤30 gün) */
  async createScheduledMessage(
    channelId: string,
    input: {
      content?: string;
      sendAt: string;
      attachments?: MessageAttachment[];
      replyToId?: string;
    },
  ): Promise<ScheduledMessageDto> {
    return this.request(`/channels/${channelId}/scheduled-messages`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async listScheduledMessages(channelId?: string): Promise<ScheduledMessageDto[]> {
    return this.request(
      channelId ? `/channels/${channelId}/scheduled-messages` : '/users/me/scheduled-messages',
    );
  }

  async updateScheduledMessage(
    id: string,
    patch: { content?: string; sendAt?: string },
  ): Promise<ScheduledMessageDto> {
    return this.request(`/users/me/scheduled-messages/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async sendScheduledMessageNow(id: string): Promise<ScheduledMessageDto> {
    return this.request(`/users/me/scheduled-messages/${id}/send-now`, { method: 'POST' });
  }

  async cancelScheduledMessage(id: string): Promise<{ ok: true }> {
    return this.request(`/users/me/scheduled-messages/${id}`, { method: 'DELETE' });
  }

  async createReminder(messageId: string, remindAt: string): Promise<MessageReminderDto> {
    return this.request(`/messages/${messageId}/remind`, {
      method: 'POST',
      body: JSON.stringify({ remindAt }),
    });
  }

  async listReminders(opts?: {
    status?: string;
    limit?: number;
  }): Promise<MessageReminderDto[]> {
    const q = new URLSearchParams();
    if (opts?.status) q.set('status', opts.status);
    if (opts?.limit) q.set('limit', String(opts.limit));
    const qs = q.toString();
    return this.request(`/users/me/reminders${qs ? `?${qs}` : ''}`);
  }

  async updateReminder(
    reminderId: string,
    patch: { remindAt?: string; snoozeMinutes?: number; cancel?: boolean },
  ): Promise<MessageReminderDto> {
    return this.request(`/users/me/reminders/${reminderId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  async cancelReminder(reminderId: string): Promise<{ ok: true }> {
    return this.request(`/users/me/reminders/${reminderId}`, { method: 'DELETE' });
  }

  async putUserActivity(body: {
    type?: string;
    name?: string;
    details?: string | null;
    source?: string;
    imageUrl?: string | null;
    url?: string | null;
    desktopAppId?: string | null;
    expiresInSec?: number;
    clear?: boolean;
  }): Promise<PublicUser> {
    return this.request(`/users/me/activity`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  }

  async clearUserActivity(source?: string): Promise<PublicUser> {
    const q = source ? `?source=${encodeURIComponent(source)}` : '';
    return this.request(`/users/me/activity${q}`, { method: 'DELETE' });
  }

  async getSpotifyStatus(): Promise<{
    configured: boolean;
    connected: boolean;
    authorizeUrl: string | null;
  }> {
    return this.request(`/oauth/spotify/status`);
  }

  async startSpotifyOAuth(): Promise<{ url: string | null; configured: boolean }> {
    return this.request(`/oauth/spotify/start`);
  }

  async disconnectSpotify(): Promise<{ ok: true }> {
    return this.request(`/oauth/spotify`, { method: 'DELETE' });
  }

  async listPinnedMessages(channelId: string): Promise<MessageDto[]> {
    return this.request(`/channels/${channelId}/pins`);
  }

  async forwardMessage(
    messageId: string,
    targetChannelId: string,
    content?: string,
  ): Promise<MessageDto> {
    return this.request(`/messages/${messageId}/forward`, {
      method: 'POST',
      body: JSON.stringify({ targetChannelId, content }),
    });
  }

  async markChannelRead(
    channelId: string,
    opts?: { messageId?: string; unreadFrom?: boolean },
  ): Promise<{ lastReadMessageId: string | null }> {
    return this.request(`/channels/${channelId}/read`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
  }

  async getChannelReadState(
    channelId: string,
  ): Promise<{ lastReadMessageId: string | null; unread: boolean }> {
    return this.request(`/channels/${channelId}/read-state`);
  }

  async hideMessage(messageId: string, permanent = false): Promise<{ ok: true }> {
    return this.request(`/messages/${messageId}/hide`, {
      method: 'POST',
      body: JSON.stringify({ permanent }),
    });
  }

  async unhideMessage(messageId: string): Promise<{ ok: true }> {
    return this.request(`/messages/${messageId}/hide`, { method: 'DELETE' });
  }

  async getGuildPermissions(guildId: string): Promise<import('@dracord/types').GuildPermissionsDto> {
    return this.request(`/guilds/${guildId}/permissions`);
  }

  async kickGuildMember(guildId: string, userId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/members/${userId}/kick`, {
      method: 'POST',
      body: '{}',
    });
  }

  async banGuildMember(
    guildId: string,
    userId: string,
    reason?: string,
  ): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/members/${userId}/ban`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async unbanGuildMember(guildId: string, userId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/bans/${userId}`, { method: 'DELETE' });
  }

  async listGuildBans(
    guildId: string,
  ): Promise<
    Array<{ userId: string; reason: string | null; bannedById: string; createdAt: string }>
  > {
    return this.request(`/guilds/${guildId}/bans`);
  }

  async timeoutGuildMember(
    guildId: string,
    userId: string,
    minutes: number,
  ): Promise<{ ok: true; timeoutUntil: string | null }> {
    return this.request(`/guilds/${guildId}/members/${userId}/timeout`, {
      method: 'POST',
      body: JSON.stringify({ minutes }),
    });
  }

  async listGuildAuditLogs(guildId: string): Promise<
    Array<{
      id: string;
      actorId: string;
      action: string;
      targetId: string | null;
      targetType: string | null;
      meta: Record<string, unknown> | null;
      createdAt: string;
    }>
  > {
    return this.request(`/guilds/${guildId}/audit-logs`);
  }

  async blockUser(userId: string): Promise<{ ok: true }> {
    return this.request(`/users/${userId}/block`, { method: 'POST', body: '{}' });
  }

  async unblockUser(userId: string): Promise<{ ok: true }> {
    return this.request(`/users/${userId}/block`, { method: 'DELETE' });
  }

  async listBlocked(): Promise<PublicUser[]> {
    return this.request('/users/blocked');
  }

  async getPendingFriends(): Promise<import('@dracord/types').FriendPendingLists> {
    return this.request('/users/friends/pending');
  }

  async sendFriendRequest(userId: string): Promise<{ ok: true; status: string }> {
    return this.request(`/users/${userId}/friend-request`, {
      method: 'POST',
      body: '{}',
    });
  }

  async acceptFriendRequest(userId: string): Promise<{ ok: true }> {
    return this.request(`/users/${userId}/friend-request/accept`, {
      method: 'POST',
      body: '{}',
    });
  }

  async declineFriendRequest(userId: string): Promise<{ ok: true }> {
    return this.request(`/users/${userId}/friend-request`, { method: 'DELETE' });
  }

  async listGuildRoles(guildId: string): Promise<import('@dracord/types').RoleDto[]> {
    return this.request(`/guilds/${guildId}/roles`);
  }

  async createGuildRole(
    guildId: string,
    body: {
      name: string;
      color?: string;
      permissions?: string[];
      badgeKey?: string | null;
      profileBgKey?: string | null;
      hoist?: boolean;
    },
  ): Promise<import('@dracord/types').RoleDto> {
    return this.request(`/guilds/${guildId}/roles`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async updateGuildRole(
    guildId: string,
    roleId: string,
    body: Record<string, unknown>,
  ): Promise<import('@dracord/types').RoleDto> {
    return this.request(`/guilds/${guildId}/roles/${roleId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  async deleteGuildRole(guildId: string, roleId: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/roles/${roleId}`, { method: 'DELETE' });
  }

  async addMemberRole(
    guildId: string,
    userId: string,
    roleId: string,
  ): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/roles/members/${userId}/${roleId}`, {
      method: 'POST',
      body: '{}',
    });
  }

  async removeMemberRole(
    guildId: string,
    userId: string,
    roleId: string,
  ): Promise<{ ok: true }> {
    return this.request(`/guilds/${guildId}/roles/members/${userId}/${roleId}`, {
      method: 'DELETE',
    });
  }

  async setMemberRoles(
    guildId: string,
    userId: string,
    roleIds: string[],
  ): Promise<{ ok: true; roleIds: string[] }> {
    return this.request(`/guilds/${guildId}/roles/members/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ roleIds }),
    });
  }

  async getVoiceToken(
    channelId: string,
    password?: string,
  ): Promise<VoiceTokenResponse> {
    return this.request('/voice/token', {
      method: 'POST',
      headers: this.voiceClientHeaders(),
      body: JSON.stringify({ channelId, password }),
    });
  }

  async joinVoiceState(
    channelId: string,
    flags?: { muted?: boolean; deafened?: boolean; password?: string },
  ): Promise<VoiceStatePayload> {
    return this.request('/voice/state', {
      method: 'POST',
      headers: this.voiceClientHeaders(),
      body: JSON.stringify({ channelId, ...flags }),
    });
  }

  /** Presence bozmadan LiveKit liderliğini bu istemciye alır */
  async claimVoiceClient(channelId: string): Promise<{ ok: boolean }> {
    return this.request('/voice/claim', {
      method: 'POST',
      headers: this.voiceClientHeaders(),
      body: JSON.stringify({ channelId }),
    });
  }

  async updateVoiceState(
    channelId: string,
    flags: { muted?: boolean; deafened?: boolean; screenSharing?: boolean },
  ): Promise<VoiceStatePayload | null> {
    return this.request('/voice/state', {
      method: 'PATCH',
      body: JSON.stringify({ channelId, ...flags }),
    });
  }

  async leaveVoiceState(channelId: string): Promise<VoiceStatePayload | null> {
    const q = new URLSearchParams({ clientId: this.getVoiceClientId() });
    return this.request(`/voice/state/${channelId}?${q.toString()}`, {
      method: 'DELETE',
    });
  }

  async denyVoiceUser(channelId: string, userId: string): Promise<ChannelSummary> {
    return this.request(`/voice/channels/${channelId}/deny`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  async allowVoiceUser(channelId: string, userId: string): Promise<ChannelSummary> {
    return this.request(`/voice/channels/${channelId}/allow`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  async disconnectVoiceUser(channelId: string, userId: string): Promise<{ ok: boolean }> {
    return this.request(`/voice/channels/${channelId}/disconnect`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  }

  async moveVoiceUser(
    userId: string,
    targetChannelId: string,
  ): Promise<{ ok: true; targetChannelId: string; summoned?: boolean }> {
    return this.request('/voice/move', {
      method: 'POST',
      body: JSON.stringify({ userId, targetChannelId }),
    });
  }

  async voiceHeartbeat(
    channelId: string,
  ): Promise<{ ok: boolean; active?: boolean }> {
    return this.request('/voice/heartbeat', {
      method: 'POST',
      headers: this.voiceClientHeaders(),
      body: JSON.stringify({ channelId }),
    });
  }

  /** Sidebar: kanala girmeden sunucu ses roster’ı */
  async getGuildVoiceRoster(guildId: string): Promise<{
    guildId: string;
    membersByChannel: Record<string, import('@dracord/types').VoiceMemberSummary[]>;
  }> {
    return this.request(`/voice/guilds/${guildId}/roster`);
  }

  async getMusicState(
    guildId: string,
    voiceChannelId: string,
  ): Promise<import('@dracord/types').MusicQueueState | { empty: true }> {
    const q = new URLSearchParams({ guildId, voiceChannelId });
    return this.request(`/music/state?${q.toString()}`);
  }

  async controlMusic(body: {
    guildId: string;
    voiceChannelId: string;
    textChannelId?: string;
    action: 'pause' | 'resume' | 'skip' | 'stop' | 'volume';
    volume?: number;
  }): Promise<{
    ok: boolean;
    state?: import('@dracord/types').MusicQueueState | null;
    reason?: string;
  }> {
    return this.request('/music/control', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async presignUpload(input: {
    filename: string;
    contentType: string;
    folder?: string;
  }): Promise<PresignUploadResponse> {
    return this.request('/uploads/presign', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async uploadFile(file: File, folder = 'attachments'): Promise<MessageAttachment> {
    const { ensureWebpUpload } = await import('./to-webp');
    const payload = await ensureWebpUpload(file);
    const contentType = payload.type || 'application/octet-stream';
    const presign = await this.presignUpload({
      filename: payload.name,
      contentType,
      folder,
    });
    const put = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: payload,
    });
    if (!put.ok) {
      throw new Error(`Yükleme başarısız (${put.status})`);
    }
    return {
      id: presign.key,
      url: presign.publicUrl,
      filename: payload.name,
      contentType,
      size: payload.size,
    };
  }

  async searchGifs(query: string): Promise<GifDto[]> {
    const q = encodeURIComponent(query.trim());
    return this.request(`/media/gifs/search?q=${q}`);
  }

  async featuredGifs(): Promise<GifDto[]> {
    return this.request('/media/gifs/featured');
  }

  async gifProviderStatus(): Promise<{ configured: boolean; provider?: string }> {
    return this.request('/media/gifs/status');
  }

  /** @deprecated Use searchGifs */
  async searchTenorGifs(query: string): Promise<TenorGifDto[]> {
    return this.searchGifs(query);
  }

  /** @deprecated Use featuredGifs */
  async featuredTenorGifs(): Promise<TenorGifDto[]> {
    return this.featuredGifs();
  }

  /** Kullanıcı içerik şikayeti → T&S kuyruğu */
  async createContentReport(data: {
    category?: string;
    guildId?: string | null;
    channelId?: string | null;
    messageId?: string | null;
    targetUserId?: string | null;
    reason?: string;
  }): Promise<{ id: string; status: string; category: string }> {
    return this.request('/reports', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** @deprecated Use gifProviderStatus */
  async tenorStatus(): Promise<{ configured: boolean }> {
    return this.gifProviderStatus();
  }

  async getFriends(): Promise<PublicUser[]> {
    return this.request('/users/friends');
  }

  async searchUsers(query: string): Promise<PublicUser[]> {
    const q = encodeURIComponent(query.trim());
    return this.request(`/users/search?q=${q}`);
  }

  async listNotifications(opts?: {
    unreadOnly?: boolean;
    limit?: number;
  }): Promise<import('@dracord/types').NotificationDto[]> {
    const params = new URLSearchParams();
    if (opts?.unreadOnly) params.set('unreadOnly', '1');
    if (opts?.limit) params.set('limit', String(opts.limit));
    const q = params.toString();
    return this.request(`/notifications${q ? `?${q}` : ''}`);
  }

  async notificationsUnreadCount(): Promise<{ count: number }> {
    return this.request('/notifications/unread-count');
  }

  async markNotificationRead(id: string): Promise<import('@dracord/types').NotificationDto> {
    return this.request(`/notifications/${id}/read`, { method: 'PATCH' });
  }

  async markAllNotificationsRead(): Promise<{ updated: number }> {
    return this.request('/notifications/read-all', { method: 'POST', body: '{}' });
  }

  async getPushVapidPublicKey(): Promise<{ publicKey: string | null; enabled: boolean }> {
    return this.request('/notifications/push/vapid-public-key');
  }

  /** Mağaza / OTA sürüm kontrolü (auth gerekmez) */
  async getClientVersions(): Promise<{
    android: string;
    ios: string;
    desktop: string;
    minAndroid: string | null;
    minIos: string | null;
    storeUrlAndroid: string | null;
    storeUrlIos: string | null;
  }> {
    return this.request('/client/versions');
  }

  async subscribePush(data: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
  }): Promise<{ ok: true }> {
    return this.request('/notifications/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async unsubscribePush(endpoint: string): Promise<{ ok: true }> {
    return this.request('/notifications/push/subscribe', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
    });
  }

  private readonly sessionRevokedHandlers = new Set<() => void>();

  /** E2 — oturum kapatıldığında (ör. "diğer cihazlardan çıkış") */
  onSessionRevoked(handler: () => void): () => void {
    this.sessionRevokedHandlers.add(handler);
    return () => this.sessionRevokedHandlers.delete(handler);
  }

  // ── E3: uçtan uca şifreli DM ──
  async listE2eeDevices(): Promise<import('@dracord/types').E2eeDeviceDto[]> {
    return this.request('/e2ee/devices');
  }

  async registerE2eeDevice(input: { publicKey: string; name: string; platform: string }): Promise<import('@dracord/types').E2eeDeviceDto> {
    return this.request('/e2ee/devices', { method: 'POST', body: JSON.stringify(input) });
  }

  async deleteE2eeDevice(id: string): Promise<import('@dracord/types').E2eeDeviceDto[]> {
    return this.request(`/e2ee/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async getChannelE2ee(channelId: string): Promise<import('@dracord/types').ChannelE2eeDto> {
    return this.request(`/e2ee/channels/${channelId}`);
  }

  async setChannelE2ee(channelId: string, enabled: boolean): Promise<import('@dracord/types').ChannelE2eeDto> {
    return this.request(`/e2ee/channels/${channelId}`, { method: 'POST', body: JSON.stringify({ enabled }) });
  }

  /** Şifreli mesaj gönder (içerik boş, zarf e2ee'de) */
  async sendEncryptedMessage(
    channelId: string,
    payload: import('@dracord/types').E2eePayload,
    opts?: { replyToId?: string; threadRootId?: string },
  ): Promise<MessageDto> {
    return this.request(`/channels/${channelId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content: '',
        e2ee: payload,
        replyToId: opts?.replyToId,
        threadRootId: opts?.threadRootId,
      }),
    });
  }

  onDmE2eeUpdate(handler: (p: { channelId: string; enabled?: boolean; by?: string; devicesChangedBy?: string }) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.DM_E2EE_UPDATE, handler);
    return () => sock.off(SocketEvents.DM_E2EE_UPDATE, handler);
  }

  // ── E1: passkey (WebAuthn) ──
  async listPasskeys(): Promise<Array<{ id: string; name: string; synced: boolean; createdAt: string; lastUsedAt: string | null }>> {
    return this.request('/auth/passkeys');
  }

  async passkeyRegisterOptions(): Promise<{ options: Record<string, unknown>; state: string }> {
    return this.request('/auth/passkeys/register/options', { method: 'POST', body: '{}' });
  }

  async passkeyRegisterVerify(state: string, response: unknown, name?: string) {
    return this.request<Array<{ id: string; name: string; synced: boolean; createdAt: string; lastUsedAt: string | null }>>(
      '/auth/passkeys/register/verify',
      { method: 'POST', body: JSON.stringify({ state, response, name }) },
    );
  }

  async renamePasskey(id: string, name: string) {
    return this.request(`/auth/passkeys/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ name }) });
  }

  async deletePasskey(id: string) {
    return this.request(`/auth/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async passkeyLoginOptions(): Promise<{ options: Record<string, unknown>; state: string }> {
    return this.request('/auth/passkeys/login/options', { method: 'POST', body: '{}' });
  }

  async passkeyLoginVerify(state: string, response: unknown): Promise<AuthTokens & { user: PublicUser }> {
    return this.request('/auth/passkeys/login/verify', { method: 'POST', body: JSON.stringify({ state, response }) });
  }

  // ── G3: beyaz tahta ──
  // ── D7: canlı yayın bildirimleri ──
  async listStreamAlerts(guildId: string): Promise<import('@dracord/types').StreamAlertsListDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/stream-alerts`);
  }

  async createStreamAlert(
    guildId: string,
    input: { platform: import('@dracord/types').StreamPlatform; handle: string; channelId: string; message?: string | null },
  ): Promise<import('@dracord/types').StreamAlertDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/stream-alerts`, { method: 'POST', body: JSON.stringify(input) });
  }

  async updateStreamAlert(guildId: string, id: string, input: { channelId?: string; message?: string | null }): Promise<import('@dracord/types').StreamAlertDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/stream-alerts/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
  }

  async deleteStreamAlert(guildId: string, id: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/stream-alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async testStreamAlert(guildId: string, id: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/stream-alerts/${encodeURIComponent(id)}/test`, { method: 'POST' });
  }

  // ── D6: ortak odak zamanlayıcısı ──
  async getFocus(channelId: string): Promise<import('@dracord/types').FocusSessionDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/focus`);
  }

  async startFocus(
    channelId: string,
    cfg: { focusMin?: number; breakMin?: number; longBreakMin?: number; longEvery?: number },
  ): Promise<import('@dracord/types').FocusSessionDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/focus`, { method: 'POST', body: JSON.stringify(cfg) });
  }

  async stopFocus(channelId: string): Promise<import('@dracord/types').FocusSessionDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/focus`, { method: 'DELETE' });
  }

  onFocusEvent(handler: (e: import('@dracord/types').FocusSessionDto) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.FOCUS_EVENT, handler);
    return () => sock.off(SocketEvents.FOCUS_EVENT, handler);
  }

  // ── D5: kanal panosu ──
  async getKanban(channelId: string): Promise<import('@dracord/types').KanbanBoardDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/kanban`);
  }

  async createKanbanCard(channelId: string, input: import('@dracord/types').KanbanCardInput): Promise<import('@dracord/types').KanbanCardDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/kanban/cards`, { method: 'POST', body: JSON.stringify(input) });
  }

  async updateKanbanCard(channelId: string, cardId: string, input: import('@dracord/types').KanbanCardInput): Promise<import('@dracord/types').KanbanCardDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/kanban/cards/${encodeURIComponent(cardId)}`, { method: 'PATCH', body: JSON.stringify(input) });
  }

  async deleteKanbanCard(channelId: string, cardId: string): Promise<{ ok: true }> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/kanban/cards/${encodeURIComponent(cardId)}`, { method: 'DELETE' });
  }

  async saveKanbanColumn(
    channelId: string,
    input: { id?: string; name?: string; color?: string | null; position?: number },
  ): Promise<import('@dracord/types').KanbanColumnDto> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/kanban/columns`, { method: 'POST', body: JSON.stringify(input) });
  }

  async deleteKanbanColumn(channelId: string, columnId: string): Promise<{ ok: true; movedTo: string | null }> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/kanban/columns/${encodeURIComponent(columnId)}`, { method: 'DELETE' });
  }

  onKanbanEvent(handler: (e: import('@dracord/types').KanbanEvent) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.KANBAN_EVENT, handler);
    return () => sock.off(SocketEvents.KANBAN_EVENT, handler);
  }

  async getWhiteboard(channelId: string): Promise<import('@dracord/types').WhiteboardStroke[]> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/whiteboard`);
  }

  async addWhiteboardStroke(
    channelId: string,
    stroke: Pick<import('@dracord/types').WhiteboardStroke, 'tool' | 'color' | 'width' | 'points'>,
  ): Promise<import('@dracord/types').WhiteboardStroke> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/whiteboard/strokes`, { method: 'POST', body: JSON.stringify(stroke) });
  }

  async removeWhiteboardStrokes(channelId: string, ids: string[]): Promise<{ ok: true; removed: number }> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/whiteboard/remove`, { method: 'POST', body: JSON.stringify({ ids }) });
  }

  async clearWhiteboard(channelId: string): Promise<{ ok: true }> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/whiteboard`, { method: 'DELETE' });
  }

  onWhiteboardEvent(handler: (e: import('@dracord/types').WhiteboardEvent) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.WHITEBOARD_EVENT, handler);
    return () => sock.off(SocketEvents.WHITEBOARD_EVENT, handler);
  }

  // ── B6: destek talepleri ──
  async getTicketConfig(guildId: string): Promise<import('@dracord/types').GuildTicketConfig> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/tickets/config`);
  }

  async updateTicketConfig(
    guildId: string,
    cfg: import('@dracord/types').GuildTicketConfig,
  ): Promise<import('@dracord/types').GuildTicketConfig> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/tickets/config`, { method: 'PUT', body: JSON.stringify(cfg) });
  }

  async listTickets(guildId: string): Promise<import('@dracord/types').TicketDto[]> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/tickets`);
  }

  async openTicket(guildId: string, subject: string): Promise<import('@dracord/types').TicketDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/tickets`, { method: 'POST', body: JSON.stringify({ subject }) });
  }

  async closeTicket(id: string): Promise<import('@dracord/types').TicketDto> {
    return this.request(`/tickets/${encodeURIComponent(id)}/close`, { method: 'POST' });
  }

  async reopenTicket(id: string): Promise<import('@dracord/types').TicketDto> {
    return this.request(`/tickets/${encodeURIComponent(id)}/reopen`, { method: 'POST' });
  }

  // ── B7: çekiliş + doğum günü ──
  async listGiveaways(guildId: string): Promise<import('@dracord/types').GiveawayDto[]> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/giveaways`);
  }

  async createGiveaway(guildId: string, input: import('@dracord/types').CreateGiveawayInput): Promise<import('@dracord/types').GiveawayDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/giveaways`, { method: 'POST', body: JSON.stringify(input) });
  }

  async toggleGiveawayEntry(id: string): Promise<import('@dracord/types').GiveawayDto> {
    return this.request(`/giveaways/${encodeURIComponent(id)}/enter`, { method: 'POST' });
  }

  async endGiveaway(id: string): Promise<import('@dracord/types').GiveawayDto> {
    return this.request(`/giveaways/${encodeURIComponent(id)}/end`, { method: 'POST' });
  }

  async rerollGiveaway(id: string): Promise<import('@dracord/types').GiveawayDto> {
    return this.request(`/giveaways/${encodeURIComponent(id)}/reroll`, { method: 'POST' });
  }

  onGiveawayUpdate(handler: (g: import('@dracord/types').GiveawayDto) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.GIVEAWAY_UPDATE, handler);
    return () => sock.off(SocketEvents.GIVEAWAY_UPDATE, handler);
  }

  async getMyBirthday(): Promise<import('@dracord/types').MyBirthdayDto> {
    return this.request('/users/me/birthday');
  }

  async setMyBirthday(input: import('@dracord/types').MyBirthdayDto): Promise<import('@dracord/types').MyBirthdayDto> {
    return this.request('/users/me/birthday', { method: 'PUT', body: JSON.stringify(input) });
  }

  async getGuildBirthdays(guildId: string): Promise<import('@dracord/types').GuildBirthdayConfig> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/birthdays`);
  }

  async updateGuildBirthdays(
    guildId: string,
    cfg: import('@dracord/types').GuildBirthdayConfig,
  ): Promise<import('@dracord/types').GuildBirthdayConfig> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/birthdays`, { method: 'PUT', body: JSON.stringify(cfg) });
  }

  // ── G1: medya galerisi ──
  async listChannelMedia(
    channelId: string,
    kind: import('@dracord/types').MediaGalleryKind,
    before?: string | null,
  ): Promise<import('@dracord/types').MediaGalleryPage> {
    const q = new URLSearchParams({ kind });
    if (before) q.set('before', before);
    return this.request(`/channels/${encodeURIComponent(channelId)}/media?${q.toString()}`);
  }

  // ── B9: yıldız panosu ──
  async getStarboard(guildId: string): Promise<import('@dracord/types').GuildStarboardConfig> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/starboard`);
  }

  async updateStarboard(
    guildId: string,
    cfg: import('@dracord/types').GuildStarboardConfig,
  ): Promise<import('@dracord/types').GuildStarboardConfig> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/starboard`, { method: 'PUT', body: JSON.stringify(cfg) });
  }

  // ── B8: duyuru takibi ──
  async listChannelFollowers(channelId: string): Promise<import('@dracord/types').ChannelFollowDto[]> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/followers`);
  }

  async listChannelFollowing(channelId: string): Promise<import('@dracord/types').ChannelFollowDto[]> {
    return this.request(`/channels/${encodeURIComponent(channelId)}/following`);
  }

  async followChannel(sourceChannelId: string, targetChannelId: string): Promise<import('@dracord/types').ChannelFollowDto> {
    return this.request(`/channels/${encodeURIComponent(sourceChannelId)}/followers`, {
      method: 'POST',
      body: JSON.stringify({ targetChannelId }),
    });
  }

  async unfollowChannel(followId: string): Promise<{ ok: true }> {
    return this.request(`/channel-follows/${encodeURIComponent(followId)}`, { method: 'DELETE' });
  }

  // ── C5: takım arama ilanları ──
  async listLfg(guildId: string): Promise<import('@dracord/types').LfgListingDto[]> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/lfg`);
  }

  async createLfg(guildId: string, input: import('@dracord/types').CreateLfgInput): Promise<import('@dracord/types').LfgListingDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/lfg`, { method: 'POST', body: JSON.stringify(input) });
  }

  async joinLfg(id: string): Promise<import('@dracord/types').LfgListingDto> {
    return this.request(`/lfg/${encodeURIComponent(id)}/join`, { method: 'POST' });
  }

  async leaveLfg(id: string): Promise<import('@dracord/types').LfgListingDto> {
    return this.request(`/lfg/${encodeURIComponent(id)}/leave`, { method: 'POST' });
  }

  async closeLfg(id: string): Promise<import('@dracord/types').LfgListingDto> {
    return this.request(`/lfg/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── B5: katılış ekranı + tepki rolleri ──
  async getGuildOnboarding(guildId: string): Promise<import('@dracord/types').GuildOnboardingDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/onboarding`);
  }

  async updateGuildOnboarding(
    guildId: string,
    cfg: import('@dracord/types').GuildOnboardingConfig,
  ): Promise<import('@dracord/types').GuildOnboardingDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/onboarding`, { method: 'PUT', body: JSON.stringify(cfg) });
  }

  async completeGuildOnboarding(
    guildId: string,
    body: { acceptRules: boolean; answers: Record<string, string[]> },
  ): Promise<import('@dracord/types').GuildOnboardingCompleteResult> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/onboarding/complete`, { method: 'POST', body: JSON.stringify(body) });
  }

  async listReactionRoles(guildId: string): Promise<import('@dracord/types').ReactionRoleDto[]> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/reaction-roles`);
  }

  async addReactionRole(
    guildId: string,
    body: { messageId: string; emoji: string; roleId: string },
  ): Promise<import('@dracord/types').ReactionRoleDto> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/reaction-roles`, { method: 'POST', body: JSON.stringify(body) });
  }

  async removeReactionRole(guildId: string, id: string): Promise<{ ok: true }> {
    return this.request(`/guilds/${encodeURIComponent(guildId)}/reaction-roles/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── E4: QR ile giriş ──
  /** the computer (signed out) asks for a ticket; show `qrLoginUrl(ticketId)` as a QR */
  async createQrLogin(platform?: string): Promise<{ ticketId: string; pollToken: string; expiresAt: string }> {
    return this.request('/auth/qr', { method: 'POST', body: JSON.stringify({ platform }) });
  }

  async pollQrLogin(
    ticketId: string,
    pollToken: string,
  ): Promise<
    | { status: 'pending' | 'rejected' | 'expired' }
    | { status: 'scanned'; user: { displayName: string; avatarUrl: string | null } }
    | ({ status: 'approved'; user: PublicUser } & AuthTokens)
  > {
    return this.request(`/auth/qr/${encodeURIComponent(ticketId)}/poll`, {
      method: 'POST',
      body: JSON.stringify({ pollToken }),
    });
  }

  /** the signed-in phone: which computer is asking? */
  async scanQrLogin(ticketId: string): Promise<{
    device: string | null;
    platform: string | null;
    ip: string | null;
    createdAt: string;
    expiresAt: string;
  }> {
    return this.request(`/auth/qr/${encodeURIComponent(ticketId)}/scan`, { method: 'POST' });
  }

  async decideQrLogin(ticketId: string, approve: boolean): Promise<{ ok: true }> {
    return this.request(`/auth/qr/${encodeURIComponent(ticketId)}/${approve ? 'approve' : 'reject'}`, { method: 'POST' });
  }

  // ── E2: oturum / cihaz yönetimi ──
  async listSessions(): Promise<import('@dracord/types').SessionDeviceDto[]> {
    return this.request('/auth/sessions');
  }

  async revokeSession(id: string): Promise<{ ok: true }> {
    return this.request(`/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async revokeOtherSessions(): Promise<{ ok: true; revoked: number }> {
    return this.request('/auth/sessions/others', { method: 'DELETE' });
  }

  /** Çıkışta sunucudaki oturumu da kapat (hata yutulur) */
  async logoutServer(): Promise<void> {
    if (!this.accessToken) return;
    try {
      await this.request('/auth/sessions/current', { method: 'DELETE' });
    } catch {
      /* çevrimdışı / eski API */
    }
  }

  connectSocket() {
    if (this.socket) {
      this.socket.auth = { token: this.accessToken };
      if (!this.socket.connected) this.socket.connect();
      return this.socket;
    }
    this.socket = io(this.baseUrl, {
      auth: { token: this.accessToken },
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 8_000,
    });
    this.socketEverConnected = false;
    this.sessionRevoked = false;
    // E2 — bu oturum başka cihazdan kapatıldı
    this.socket.on('session:revoked', () => {
      this.sessionRevoked = true;
      for (const h of this.sessionRevokedHandlers) {
        try {
          h();
        } catch {
          /* ignore */
        }
      }
    });
    // Not: socket.io-client v4'te 'reconnect' olayı Socket'te değil Manager'da (socket.io) yayılır.
    // Her bağlantıda (ilki hariç) kanal odalarına yeniden katıl ve dinleyicileri tetikle.
    this.socket.on('connect', () => {
      if (!this.socketEverConnected) {
        // İlk bağlantı: bağlanmadan önceki joinChannel çağrıları socket.io tamponundan zaten gider
        this.socketEverConnected = true;
        return;
      }
      for (const id of this.joinedChannels) this.socket?.emit(SocketEvents.CHANNEL_JOIN, { channelId: id });
      for (const h of this.reconnectHandlers) {
        try {
          h();
        } catch {
          /* ignore handler errors */
        }
      }
    });
    this.socket.io.on('reconnect_attempt', () => {
      if (this.socket) this.socket.auth = { token: this.accessToken };
    });
    // Sunucu bağlantıyı kendisi kestiyse (ör. süresi dolmuş belirteç) socket.io yeniden denemez:
    // belirteci yenileyip tekrar bağlan. Oturum iptal edildiyse bağlanma.
    this.socket.on('disconnect', (reason) => {
      if (reason !== 'io server disconnect' || this.sessionRevoked) return;
      void this.recoverSocketAuth();
    });
    this.socket.on('connect_error', (err) => {
      if (this.sessionRevoked) return;
      if (/unauthori|jwt|token|auth/i.test(err?.message ?? '')) void this.recoverSocketAuth();
    });
    this.attachLifecycle();
    return this.socket;
  }

  private recoverInFlight = false;
  private async recoverSocketAuth() {
    if (this.recoverInFlight) return;
    this.recoverInFlight = true;
    try {
      const token = await this.refreshAccessToken();
      if (!token || !this.socket || this.sessionRevoked) return;
      this.socket.auth = { token };
      if (!this.socket.connected) this.socket.connect();
    } catch {
      // ağ yok: uygulama öne gelince ya da bağlantı dönünce yeniden denenir
    } finally {
      this.recoverInFlight = false;
    }
  }

  /**
   * Uyku / ağ değişimi / arka plandan dönüş: geri çekilme süresini beklemeden hemen yeniden bağlan.
   * Tarayıcı ve Electron'da otomatik bağlanır; React Native'de AppState 'active' olunca çağır.
   */
  nudgeReconnect() {
    const sock = this.socket;
    if (!sock || sock.connected || this.sessionRevoked || !this.accessToken) return;
    sock.auth = { token: this.accessToken };
    sock.connect();
  }

  /**
   * Sunucu gidiş-dönüş süresi (ms), açık soket üzerinden ölçülür — ayrı HTTP isteği yok.
   * Soket bağlı değilse veya yanıt gelmezse null.
   */
  pingServer(timeoutMs = 4000): Promise<number | null> {
    const sock = this.socket;
    if (!sock?.connected) return Promise.resolve(null);
    const clock = typeof performance !== 'undefined' ? performance : Date;
    const t0 = clock.now();
    return new Promise((resolve) => {
      sock.timeout(timeoutMs).emit(SocketEvents.CLIENT_PING, {}, (err: unknown) => {
        resolve(err ? null : Math.max(1, Math.round(clock.now() - t0)));
      });
    });
  }

  /**
   * Bağlı görünen ama aslında ölü (uyku / ağ değişimi sonrası yarı açık) bağlantıyı yakala:
   * 4 sn içinde yanıt gelmezse taşımayı kapat → socket.io hemen yeniden bağlanır.
   */
  private livenessInFlight = false;
  checkSocketLiveness(timeoutMs = 4000) {
    const sock = this.socket;
    if (!sock || this.sessionRevoked) return;
    if (!sock.connected) {
      this.nudgeReconnect();
      return;
    }
    if (this.livenessInFlight) return;
    this.livenessInFlight = true;
    sock.timeout(timeoutMs).emit(SocketEvents.CLIENT_PING, {}, (err: unknown) => {
      this.livenessInFlight = false;
      if (!err || sock !== this.socket) return;
      try {
        (sock.io as unknown as { engine?: { close(): void } }).engine?.close();
      } catch {
        /* ignore */
      }
    });
  }

  private attachLifecycle() {
    if (this.lifecycleAttached) return;
    const w = typeof window !== 'undefined' ? (window as unknown as {
      addEventListener?: (t: string, h: () => void) => void;
    }) : null;
    const d = typeof document !== 'undefined' ? (document as unknown as {
      addEventListener?: (t: string, h: () => void) => void;
      visibilityState?: string;
    }) : null;
    if (!w?.addEventListener || !d?.addEventListener) return; // React Native
    this.lifecycleAttached = true;
    let hiddenAt = 0;
    w.addEventListener('online', () => this.checkSocketLiveness());
    w.addEventListener('focus', () => this.nudgeReconnect());
    d.addEventListener('visibilitychange', () => {
      if (d.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        return;
      }
      // Uzun süre gizli kaldıysa (uyku olabilir) bağlantıyı yokla, kısa süreyse yalnız bağlan
      if (hiddenAt && Date.now() - hiddenAt > 20_000) this.checkSocketLiveness();
      else this.nudgeReconnect();
    });
    // Uyku algılama: zamanlayıcı beklenenden çok geç çalıştıysa makine uyumuştur
    let last = Date.now();
    const iv = setInterval(() => {
      const now = Date.now();
      if (now - last > 30_000) this.checkSocketLiveness();
      last = now;
    }, 10_000);
    (iv as unknown as { unref?: () => void }).unref?.();
  }

  joinChannel(channelId: string) {
    this.joinedChannels.delete(channelId);
    this.joinedChannels.add(channelId);
    // Sınırsız büyümesin — en eski katılımları unut
    while (this.joinedChannels.size > 200) {
      const first = this.joinedChannels.values().next().value;
      if (first === undefined) break;
      this.joinedChannels.delete(first);
    }
    this.socket?.emit(SocketEvents.CHANNEL_JOIN, { channelId });
  }

  leaveChannel(channelId: string) {
    this.joinedChannels.delete(channelId);
    this.socket?.emit(SocketEvents.CHANNEL_LEAVE, { channelId });
  }

  emitVoiceState(payload: {
    guildId: string;
    channelId: string | null;
    muted?: boolean;
    deafened?: boolean;
    screenSharing?: boolean;
  }) {
    this.socket?.emit(SocketEvents.VOICE_STATE, payload);
  }

  /** Guild ses roster snapshot iste (sunucu VOICE_SYNC ile yanıtlar) */
  requestVoiceSync(guildId: string) {
    this.socket?.emit(SocketEvents.VOICE_SYNC, { guildId });
  }

  /** Ses kanalı durum metni ayarla / temizle (status=null). Yalnız kanaldaki üye. */
  setVoiceChannelStatus(payload: {
    guildId: string;
    channelId: string;
    status: string | null;
  }): Promise<{ ok: boolean; error?: string; status?: VoiceChannelStatusPayload }> {
    const sock = this.socket;
    if (!sock) return Promise.resolve({ ok: false, error: 'offline' });
    return new Promise((resolve) => {
      sock
        .timeout(8000)
        .emit(
          SocketEvents.VOICE_CHANNEL_STATUS,
          payload,
          (err: unknown, res: { ok: boolean; error?: string; status?: VoiceChannelStatusPayload }) => {
            if (err) resolve({ ok: false, error: 'timeout' });
            else resolve(res ?? { ok: false });
          },
        );
    });
  }

  onVoiceChannelStatus(handler: (payload: VoiceChannelStatusPayload) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.VOICE_CHANNEL_STATUS, handler);
    return () => sock.off(SocketEvents.VOICE_CHANNEL_STATUS, handler);
  }

  /** A7: canlı altyazı gönder (ara sonuçlar volatile) */
  sendVoiceCaption(payload: import('@dracord/types').VoiceCaptionPayload) {
    if (payload.final) this.socket?.emit(SocketEvents.VOICE_CAPTION, payload);
    else this.socket?.volatile.emit(SocketEvents.VOICE_CAPTION, payload);
  }

  onVoiceCaption(handler: (p: import('@dracord/types').VoiceCaptionPayload) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.VOICE_CAPTION, handler);
    return () => sock.off(SocketEvents.VOICE_CAPTION, handler);
  }

  /** D3: Mahalle konumu (kayıp tolere edilir → volatile) */
  sendVoiceSpatial(payload: import('@dracord/types').VoiceSpatialPayload) {
    if (payload.x === null) this.socket?.emit(SocketEvents.VOICE_SPATIAL, payload);
    else this.socket?.volatile.emit(SocketEvents.VOICE_SPATIAL, payload);
  }

  onVoiceSpatial(handler: (p: import('@dracord/types').VoiceSpatialPayload) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.VOICE_SPATIAL, handler);
    return () => sock.off(SocketEvents.VOICE_SPATIAL, handler);
  }

  /** A4: ekran paylaşımına çizim (kayıp tolere edilir → volatile) */
  sendScreenAnnotation(payload: import('@dracord/types').ScreenAnnotationPayload) {
    // Ara noktalar düşebilir; bitiş/temizle düşmemeli
    if (payload.end || payload.clear) this.socket?.emit(SocketEvents.SCREEN_ANNOTATE, payload);
    else this.socket?.volatile.emit(SocketEvents.SCREEN_ANNOTATE, payload);
  }

  onScreenAnnotation(handler: (p: import('@dracord/types').ScreenAnnotationPayload) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.SCREEN_ANNOTATE, handler);
    return () => sock.off(SocketEvents.SCREEN_ANNOTATE, handler);
  }

  /** a moderator invites me (not in voice) to a voice room */
  onVoiceSummon(handler: (p: import('@dracord/types').VoiceSummonPayload) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.VOICE_SUMMON, handler);
    return () => sock.off(SocketEvents.VOICE_SUMMON, handler);
  }

  /** Sunucuda rol / yetki değişti */
  onGuildRolesUpdate(
    handler: (p: import('@dracord/types').GuildRolesUpdatePayload) => void,
  ): () => void {
    const sock = this.connectSocket();
    sock.on(SocketEvents.GUILD_ROLES_UPDATE, handler);
    return () => {
      sock.off(SocketEvents.GUILD_ROLES_UPDATE, handler);
    };
  }

  /** Üyesi olduğum sunucu yönetimce kapatıldı / açıldı / silindi */
  onGuildAccess(handler: (p: import('@dracord/types').GuildAccessPayload) => void): () => void {
    const sock = this.connectSocket();
    sock.on(SocketEvents.GUILD_ACCESS, handler);
    return () => {
      sock.off(SocketEvents.GUILD_ACCESS, handler);
    };
  }

  /** Bir kanala şifre kondu, değişti ya da kaldırıldı */
  onChannelAccess(handler: (p: import('@dracord/types').ChannelAccessPayload) => void): () => void {
    const sock = this.connectSocket();
    sock.on(SocketEvents.CHANNEL_ACCESS, handler);
    return () => {
      sock.off(SocketEvents.CHANNEL_ACCESS, handler);
    };
  }

  /** C5 — takım arama ilanı canlı güncellemesi */
  onLfgUpdate(handler: (l: import('@dracord/types').LfgListingDto) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.LFG_UPDATE, handler);
    return () => sock.off(SocketEvents.LFG_UPDATE, handler);
  }

  /** Turnuva canlı güncellemesi (C2) */
  onTournamentUpdate(handler: (t: import('@dracord/types').TournamentDto) => void): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.TOURNAMENT_UPDATE, handler);
    return () => sock.off(SocketEvents.TOURNAMENT_UPDATE, handler);
  }

  requestRemoteControl(payload: RemoteControlRequestPayload) {
    this.socket?.emit(SocketEvents.REMOTE_CONTROL_REQUEST, payload);
  }

  respondRemoteControl(payload: RemoteControlResponsePayload) {
    this.socket?.emit(SocketEvents.REMOTE_CONTROL_RESPONSE, payload);
  }

  revokeRemoteControl(payload: RemoteControlRevokePayload) {
    this.socket?.emit(SocketEvents.REMOTE_CONTROL_REVOKE, payload);
  }

  sendRemoteControlInput(payload: RemoteControlInputPayload) {
    const sock = this.socket;
    if (!sock) return;
    // Fare hareketi: volatile — bağlantı tıkanınca eski hareketler birikmesin (gecikme kuyruğu yok).
    // Tık / tuş / tekerlek: normal (kaybolmamalı).
    if (payload.type === 'move') sock.volatile.emit(SocketEvents.REMOTE_CONTROL_INPUT, payload);
    else sock.emit(SocketEvents.REMOTE_CONTROL_INPUT, payload);
  }

  onRemoteControlState(
    handler: (payload: RemoteControlStatePayload) => void,
  ): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.REMOTE_CONTROL_STATE, handler);
    return () => sock.off(SocketEvents.REMOTE_CONTROL_STATE, handler);
  }

  onRemoteControlRequest(
    handler: (
      payload: RemoteControlRequestPayload & {
        controllerId: string;
        controllerName?: string;
      },
    ) => void,
  ): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.REMOTE_CONTROL_REQUEST, handler);
    return () => sock.off(SocketEvents.REMOTE_CONTROL_REQUEST, handler);
  }

  onRemoteControlInput(
    handler: (
      payload: RemoteControlInputPayload & { controllerId?: string },
    ) => void,
  ): () => void {
    const sock = this.socket;
    if (!sock) return () => undefined;
    sock.on(SocketEvents.REMOTE_CONTROL_INPUT, handler);
    return () => sock.off(SocketEvents.REMOTE_CONTROL_INPUT, handler);
  }

  startTyping(channelId: string) {
    this.socket?.emit(SocketEvents.TYPING_START, { channelId });
  }

  async getChannelActivity(
    guildId: string,
    channelId: string,
  ): Promise<import('@dracord/types').ActivitySessionDto | null> {
    const q = new URLSearchParams({ guildId, channelId });
    return this.request(`/activities/channel?${q.toString()}`);
  }

  async startActivity(data: {
    guildId: string;
    channelId: string;
  }): Promise<import('@dracord/types').ActivitySessionDto> {
    return this.request('/activities', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Oyun odası lobisi: hazırım / değilim */
  async setActivityReady(sessionId: string, ready: boolean): Promise<import('@dracord/types').ActivitySessionDto> {
    return this.request(`/activities/${sessionId}/ready`, { method: 'POST', body: JSON.stringify({ ready }) });
  }

  /** Lobi (host): herkes hazır olana kadar bekle */
  async setActivityLobbyMode(sessionId: string, waitForReady: boolean): Promise<import('@dracord/types').ActivitySessionDto> {
    return this.request(`/activities/${sessionId}/lobby`, { method: 'POST', body: JSON.stringify({ waitForReady }) });
  }

  /** Lobi (host): oyunu başlat */
  async startActivityFromLobby(sessionId: string): Promise<import('@dracord/types').ActivitySessionDto> {
    return this.request(`/activities/${sessionId}/start`, { method: 'POST' });
  }

  async joinActivity(
    id: string,
    spectator = false,
  ): Promise<import('@dracord/types').ActivitySessionDto> {
    return this.request(`/activities/${id}/join`, {
      method: 'POST',
      body: JSON.stringify({ spectator }),
    });
  }

  async leaveActivity(
    id: string,
  ): Promise<import('@dracord/types').ActivitySessionDto | null> {
    return this.request(`/activities/${id}/leave`, { method: 'POST' });
  }

  async patchActivityState(
    id: string,
    state: Record<string, unknown>,
    opts?: { expectedVersion?: number },
  ): Promise<import('@dracord/types').ActivitySessionDto> {
    const body: Record<string, unknown> = { ...state };
    if (opts?.expectedVersion != null && Number.isFinite(opts.expectedVersion)) {
      body.expectedVersion = opts.expectedVersion;
    }
    return this.request(`/activities/${id}/state`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  async endActivity(
    id: string,
  ): Promise<import('@dracord/types').ActivitySessionDto> {
    return this.request(`/activities/${id}/end`, { method: 'POST' });
  }

  async platformHealth(): Promise<{
    ok: boolean;
    platformApi: boolean;
    platformOauth: boolean;
  }> {
    return this.request('/v1/health');
  }

  async listPlatformApplications(): Promise<
    Array<{
      id: string;
      name: string;
      botUserId: string | null;
      botTokenLast4: string | null;
      webhookUrl: string | null;
      botToken?: string;
    }>
  > {
    return this.request('/platform/applications');
  }

  async createPlatformApplication(data: {
    name: string;
    description?: string;
    withBot?: boolean;
  }) {
    return this.request('/platform/applications', {
      method: 'POST',
      body: JSON.stringify(data),
    }) as Promise<{
      id: string;
      name: string;
      botUserId: string | null;
      botTokenLast4: string | null;
      webhookUrl: string | null;
      botToken?: string;
    }>;
  }

  async resetPlatformBotToken(id: string) {
    return this.request(`/platform/applications/${id}/reset-token`, {
      method: 'POST',
    }) as Promise<{ botToken?: string; botTokenLast4: string | null }>;
  }

  async deletePlatformApplication(id: string) {
    return this.request(`/platform/applications/${id}`, { method: 'DELETE' });
  }

  async setPlatformWebhook(id: string, url: string | null) {
    return this.request(`/platform/applications/${id}/webhook`, {
      method: 'PUT',
      body: JSON.stringify({ url }),
    }) as Promise<{ id: string; webhookUrl: string | null }>;
  }

  async syncPlatformCommands(
    applicationId: string,
    data: {
      guildId: string;
      commands: Array<{
        name: string;
        description: string;
        usage?: string;
        aliases?: string[];
        responseTemplate?: string;
      }>;
    },
    botToken: string,
  ) {
    const headers = new Headers({ Authorization: `Bot ${botToken}` });
    const res = await fetch(
      `${this.baseUrl}/v1/applications/${applicationId}/commands`,
      {
        method: 'PUT',
        headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      },
    );
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }
    return res.json() as Promise<{
      applicationId: string;
      guildId: string;
      commands: Array<{ id: string; name: string }>;
    }>;
  }

  async getOauthApplication(clientId: string) {
    const res = await fetch(
      `${this.baseUrl}/oauth2/application/${encodeURIComponent(clientId)}`,
    );
    if (!res.ok) {
      throw new Error(`OAuth uygulama bilgisi alınamadı (${res.status})`);
    }
    return res.json() as Promise<{
      id: string;
      name: string;
      description: string;
      scopes: string[];
    }>;
  }

  async oauthAuthorize(opts: {
    clientId: string;
    redirectUri: string;
    responseType?: string;
    state?: string;
    scope?: string | string[];
  }) {
    const scope = Array.isArray(opts.scope)
      ? opts.scope.join(' ')
      : opts.scope;
    return this.request('/oauth2/authorize', {
      method: 'POST',
      body: JSON.stringify({
        client_id: opts.clientId,
        redirect_uri: opts.redirectUri,
        response_type: opts.responseType ?? 'code',
        state: opts.state,
        scope,
      }),
    }) as Promise<{
      code?: string;
      redirect: string;
      redirect_uri?: string;
      state?: string | null;
      scope?: string;
      error?: string;
    }>;
  }

  async oauthToken(opts: {
    grantType: 'authorization_code' | 'refresh_token';
    clientId: string;
    code?: string;
    redirectUri?: string;
    refreshToken?: string;
  }) {
    const res = await fetch(`${this.baseUrl}/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grant_type: opts.grantType,
        client_id: opts.clientId,
        code: opts.code,
        redirect_uri: opts.redirectUri,
        refresh_token: opts.refreshToken,
      }),
    });
    return res.json() as Promise<{
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      refresh_token?: string;
      scope?: string;
      error?: string;
    }>;
  }

  async requestBillingMe(): Promise<{
    billing: import('@dracord/types').ClientSettings['billing'];
    paymentsEnabled: boolean;
  }> {
    return this.request('/billing/me');
  }

  async subscribeNitro(plan: 'basic' | 'nitro', paytrToken?: string) {
    return this.request('/billing/nitro/subscribe', {
      method: 'POST',
      body: JSON.stringify({ plan, paytrToken }),
    }) as Promise<{ billing: import('@dracord/types').ClientSettings['billing'] }>;
  }

  async cancelNitro() {
    return this.request('/billing/nitro/cancel', { method: 'POST' }) as Promise<{
      billing: import('@dracord/types').ClientSettings['billing'];
    }>;
  }

  async listGuildTemplates() {
    return this.request('/guilds/templates') as Promise<
      Array<{ id: string; name: string; description: string; channels: string[] }>
    >;
  }

  async createGuildFromTemplate(templateId: string, name?: string) {
    return this.request('/guilds/from-template', {
      method: 'POST',
      body: JSON.stringify({ templateId, name }),
    });
  }

  async checkoutNitro(plan: 'basic' | 'nitro') {
    return this.request('/billing/nitro/checkout', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    }) as Promise<{
      mode: 'demo' | 'paytr';
      plan: string;
      iframeUrl?: string | null;
      iframeToken?: string | null;
      message?: string;
    }>;
  }

  async listGifts() {
    return this.request('/billing/gifts') as Promise<{
      gifts: Array<{
        id: string;
        kind: 'nitro' | 'boost';
        label: string;
        code: string;
        redeemed: boolean;
        createdAt: string;
      }>;
    }>;
  }

  async createGift(kind: 'nitro' | 'boost') {
    return this.request('/billing/gifts', {
      method: 'POST',
      body: JSON.stringify({ kind }),
    }) as Promise<{
      gift: {
        id: string;
        kind: 'nitro' | 'boost';
        label: string;
        code: string;
        redeemed: boolean;
        createdAt: string;
      };
    }>;
  }

  async redeemGift(code: string) {
    return this.request('/billing/gifts/redeem', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }) as Promise<{
      billing: import('@dracord/types').ClientSettings['billing'];
      kind: 'nitro' | 'boost';
    }>;
  }

  async listStickerMarketplace() {
    return this.request('/stickers/marketplace') as Promise<
      Array<{
        id: string;
        name: string;
        description: string;
        nitroOnly: boolean;
        count: number;
        preview: string[];
      }>
    >;
  }

  async installStickerPack(packId: string) {
    return this.request(`/stickers/marketplace/${packId}/install`, {
      method: 'POST',
    }) as Promise<{
      stickers: import('@dracord/types').ClientSettings['stickers'];
      installed: string;
    }>;
  }

  async trackFunnel(
    event: string,
    meta?: Record<string, string>,
  ): Promise<{ ok: true }> {
    return this.request('/metrics/funnel', {
      method: 'POST',
      body: JSON.stringify({ event, meta }),
    });
  }

  async rsvpGuildEvent(
    guildId: string,
    eventId: string,
    interested = true,
  ): Promise<GuildEventDto> {
    return this.request(`/guilds/${guildId}/events/${eventId}/rsvp`, {
      method: 'POST',
      body: JSON.stringify({ interested }),
    });
  }
}

export { SocketEvents };
export {
  E2eeManager,
  type E2eeApi,
  type E2eeStorage,
} from './e2ee-manager';
export { e2eeAvailable, e2eeSafetyNumber, setE2eeRandomSource, type E2eeDecryptResult, type E2eeIdentity } from './e2ee';
export * from './voice-connect';
export * from './camera-health';
export * from './retry';
export * from '@dracord/types';
export * from './error-reporter';
