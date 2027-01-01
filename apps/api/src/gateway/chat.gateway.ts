import { Logger, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import {
  SocketEvents,
  normalizeVoiceChannelStatus,
  sanitizeAnnotation,
  sanitizeCaption,
  sanitizeSpatial,
  type DmCallPayload,
  type RemoteControlInputPayload,
  type RemoteControlRequestPayload,
  type RemoteControlResponsePayload,
  type RemoteControlRevokePayload,
  type SoundboardPlayPayload,
  type VoiceChannelStatusPayload,
  type VoiceStatePayload,
  type VoiceSyncPayload,
} from '@dracord/types';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { ChannelsService } from '@/channels/channels.service';
import { UserStatus } from '@/database/enums';
import { MessagesService } from '@/messages/messages.service';
import { MessagesRealtimeService } from '@/messages/messages-realtime.service';
import { NotificationsRealtimeService } from '@/notifications/notifications-realtime.service';
import { PresenceService } from '@/presence/presence.service';
import { RemoteControlService } from '@/voice/remote-control.service';
import { VoicePresenceService } from '@/voice/voice-presence.service';
import { LevelsService } from '@/levels/levels.service';
import { GuildStatsService } from '@/guild-stats/guild-stats.service';
import { SessionStatusService } from '@/auth/session-status.service';
import { SoundboardService } from '@/soundboard/soundboard.service';
import { GamesService } from '@/games/games.service';
import { WsJwtGuard } from './ws-jwt.guard';
import { GatewayMetricsService } from './gateway-metrics.service';
import { SocketAdapterStateService } from './socket-adapter-state.service';
import { SocketBroadcastService } from './socket-broadcast.service';
import {
  guildBelongsToShard,
  guildShardIndex,
  readInstanceShard,
} from '@/platform/gateway-shard';

interface WsUser {
  sub: string;
  email: string;
  username: string;
  sid?: string;
}

const OFFLINE_GRACE_MS = 25_000;
/** Ses kanalında görünüp soketi olmayan hayalet üye temizliği (TTL ile hizalı). 0 = kapalı */
const VOICE_ORPHAN_GRACE_MS = 90_000;

@WebSocketGateway({
  cors: {
    origin: [
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:5173',
      'https://dracord.com.tr',
      'https://www.dracord.com.tr',
      'https://admin.dracord.com.tr',
    ],
    credentials: true,
  },
})
export class ChatGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatGateway.name);
  private readonly socketsByUser = new Map<string, Set<string>>();
  private readonly offlineTimers = new Map<string, NodeJS.Timeout>();
  private readonly voiceOrphanTimers = new Map<string, NodeJS.Timeout>();

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly messages: MessagesService,
    private readonly presence: PresenceService,
    private readonly voicePresence: VoicePresenceService,
    private readonly remoteControl: RemoteControlService,
    private readonly levels: LevelsService,
    private readonly guildStats: GuildStatsService,
    private readonly sessionStatus: SessionStatusService,
    private readonly soundboard: SoundboardService,
    private readonly games: GamesService,
    private readonly channels: ChannelsService,
    private readonly notificationsRealtime: NotificationsRealtimeService,
    private readonly messagesRealtime: MessagesRealtimeService,
    private readonly broadcast: SocketBroadcastService,
    private readonly adapterState: SocketAdapterStateService,
    private readonly gatewayMetrics: GatewayMetricsService,
  ) {}

  afterInit(server: Server) {
    this.notificationsRealtime.setServer(server);
    this.messagesRealtime.setServer(server);
    this.broadcast.setServer(server);
    this.broadcast.setVoiceLeaveHook((p) => {
      if (!p.guildId || !p.channelId) return;
      // Harici oyun oturumundan düş
      void this.games.onVoiceLeave(p.guildId, p.channelId, p.user.id).catch(() => undefined);
      // Ses XP (oturum süresi)
      if (!p.user.isBot) {
        void this.levels
          .onVoiceSession(p.guildId, p.channelId, p.user.id, p.user.joinedAt)
          .catch(() => undefined);
        void this.guildStats.onVoiceSession(p.guildId, p.user.joinedAt).catch(() => undefined);
      }
      void this.voicePresence
        .clearStatusIfEmpty(p.guildId, p.channelId)
        .then((cleared) => {
          if (cleared) this.broadcast.broadcastVoiceChannelStatus(cleared);
        })
        .catch(() => undefined);
    });
    const redisUrl = this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379';
    const redisRequired =
      this.config.get<string>('SOCKET_REDIS_REQUIRED') === 'true';
    try {
      const pubClient = new Redis(redisUrl, {
        maxRetriesPerRequest: null,
        lazyConnect: true,
      });
      const subClient = pubClient.duplicate();
      void Promise.all([pubClient.connect(), subClient.connect()])
        .then(() => {
          server.adapter(createAdapter(pubClient, subClient));
          this.adapterState.markEnabled();
          this.logger.log('Socket.io Redis adapter enabled');
        })
        .catch((err: Error) => {
          this.adapterState.markFailed(err.message);
          if (redisRequired) {
            this.logger.error(
              `Redis adapter required but failed: ${err.message}`,
            );
          } else {
            this.logger.warn(`Redis adapter skipped: ${err.message}`);
          }
        });
    } catch (err) {
      const msg = (err as Error).message;
      this.adapterState.markFailed(msg);
      if (redisRequired) {
        this.logger.error(`Redis adapter required but failed: ${msg}`);
      } else {
        this.logger.warn(`Redis adapter skipped: ${msg}`);
      }
    }
  }

  async handleConnection(client: Socket) {
    try {
      const token =
        (client.handshake.auth as { token?: string }).token ??
        client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (!token) {
        client.disconnect(true);
        return;
      }
      const user = this.jwt.verify<WsUser>(token, {
        secret: this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      // E2 — kapatılmış oturumla bağlanılamaz
      if (user.sid && !(await this.sessionStatus.isActive(user.sid, user.sub))) {
        client.emit('session:revoked', { sessionId: user.sid });
        client.disconnect(true);
        return;
      }
      client.data.user = user;
      void client.join(`user:${user.sub}`);

      const pending = this.offlineTimers.get(user.sub);
      if (pending) {
        clearTimeout(pending);
        this.offlineTimers.delete(user.sub);
        this.gatewayMetrics.recordGraceCancelled();
      }
      const orphanPending = this.voiceOrphanTimers.get(user.sub);
      if (orphanPending) {
        clearTimeout(orphanPending);
        this.voiceOrphanTimers.delete(user.sub);
        this.gatewayMetrics.recordGraceCancelled();
      }

      let set = this.socketsByUser.get(user.sub);
      if (!set) {
        set = new Set();
        this.socketsByUser.set(user.sub, set);
      }
      set.add(client.id);
      this.gatewayMetrics.recordConnect();

      const pub = await this.presence.markConnected(user.sub);
      this.server.emit(SocketEvents.PRESENCE_UPDATE, {
        userId: user.sub,
        status: pub.status,
        customStatus: pub.customStatus ?? null,
        activity: pub.activity ?? null,
        activities: pub.activities ?? null,
      });
    } catch {
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket) {
    const user = client.data?.user as WsUser | undefined;
    if (!user?.sub) return;
    try {
      this.gatewayMetrics.recordDisconnect();
      const set = this.socketsByUser.get(user.sub);
      set?.delete(client.id);
      if (set && set.size > 0) return;
      this.socketsByUser.delete(user.sub);

      const existing = this.offlineTimers.get(user.sub);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(() => {
        this.offlineTimers.delete(user.sub);
        void (async () => {
          // Hâlâ soket yoksa çevrimdışı işaretle — diğer API kopyalarına da bak
          if (await this.userHasSocketAnywhere(user.sub)) return;
          // Ses kanalındaysa kısa süre online tut; ardından hayalet roster temizle
          try {
            const locs = await this.voicePresence.getUserVoiceLocations(user.sub);
            if (locs.length > 0) {
              const pub = await this.presence.markConnected(user.sub);
              this.server.emit(SocketEvents.PRESENCE_UPDATE, {
                userId: user.sub,
                status: pub.status,
                customStatus: pub.customStatus ?? null,
                activity: pub.activity ?? null,
                activities: pub.activities ?? null,
              });
              this.scheduleVoiceOrphanCleanup(user.sub);
              return;
            }
          } catch (err) {
            this.logger.warn(
              `Voice check on disconnect failed: ${(err as Error).message}`,
            );
          }
          const pub = await this.presence.markDisconnected(user.sub);
          this.gatewayMetrics.recordOffline();
          this.server.emit(SocketEvents.PRESENCE_UPDATE, {
            userId: user.sub,
            status: pub.status,
            customStatus: pub.customStatus ?? null,
            activity: pub.activity ?? null,
            activities: pub.activities ?? null,
          });
        })().catch((err: Error) => {
          this.logger.warn(`Disconnect cleanup failed: ${err.message}`);
        });
      }, OFFLINE_GRACE_MS);
      this.offlineTimers.set(user.sub, timer);
    } catch (err) {
      this.logger.warn(`Disconnect cleanup failed: ${(err as Error).message}`);
    }
  }

  /**
   * Kullanıcının herhangi bir API kopyasında açık soketi var mı?
   * socketsByUser yalnızca BU kopyanın belleği. API birden fazla kopyayla (round-robin)
   * çalışıyor: bağlantısı kısa kopup diğer kopyaya bağlanan kullanıcı burada "yok" görünür
   * ve 90 sn sonra ses odasından atılıyordu. Redis adapter üzerinden tüm kopyalara sor;
   * cevap alınamazsa kullanıcıyı atma (yanlış atmak, hayalet bırakmaktan kötü).
   */
  private async userHasSocketAnywhere(userId: string): Promise<boolean> {
    if (this.socketsByUser.has(userId)) return true;
    try {
      const sockets = await this.server.in(`user:${userId}`).fetchSockets();
      return sockets.length > 0;
    } catch (err) {
      this.logger.warn(`Cross-instance socket check failed: ${(err as Error).message}`);
      return true;
    }
  }

  /** Soketsiz ses presence → leaveEverywhere + offline */
  private scheduleVoiceOrphanCleanup(userId: string) {
    if (this.config.get<string>('VOICE_ORPHAN_CLEANUP') === 'false') return;
    const prev = this.voiceOrphanTimers.get(userId);
    if (prev) clearTimeout(prev);
    const timer = setTimeout(() => {
      this.voiceOrphanTimers.delete(userId);
      void (async () => {
        if (await this.userHasSocketAnywhere(userId)) return;
        const left = await this.voicePresence.leaveEverywhere(userId);
        if (left.length > 0) {
          this.gatewayMetrics.recordVoiceOrphanClear(left.length);
          for (const payload of left) {
            this.broadcast.broadcastVoiceState(payload);
          }
          this.logger.log(
            `Voice orphan cleaned user=${userId} channels=${left.length}`,
          );
        }
        if (await this.userHasSocketAnywhere(userId)) return;
        const pub = await this.presence.markDisconnected(userId);
        this.gatewayMetrics.recordOffline();
        this.server.emit(SocketEvents.PRESENCE_UPDATE, {
          userId,
          status: pub.status,
          customStatus: pub.customStatus ?? null,
          activity: pub.activity ?? null,
          activities: pub.activities ?? null,
        });
      })().catch((err: Error) => {
        this.logger.warn(`Voice orphan cleanup failed: ${err.message}`);
      });
    }, VOICE_ORPHAN_GRACE_MS);
    this.voiceOrphanTimers.set(userId, timer);
  }

  /** Canlılık yoklaması: istemci uyandığında bağlantının gerçekten açık olduğunu doğrular */
  @SubscribeMessage(SocketEvents.CLIENT_PING)
  handleClientPing() {
    return { ok: true, t: Date.now() };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.CHANNEL_JOIN)
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { channelId: string },
  ) {
    const user = client.data.user as WsUser;
    if (!body?.channelId) throw new WsException('channelId gerekli');
    try {
      await this.channels.assertChannelAccess(body.channelId, user.sub);
    } catch (err) {
      throw new WsException((err as Error).message || 'Forbidden');
    }
    void client.join(this.channelRoom(body.channelId));
    return { ok: true, channelId: body.channelId };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.CHANNEL_LEAVE)
  handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { channelId: string },
  ) {
    if (!body?.channelId) throw new WsException('channelId gerekli');
    void client.leave(this.channelRoom(body.channelId));
    return { ok: true, channelId: body.channelId };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.TYPING_START)
  async handleTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { channelId: string },
  ) {
    const user = client.data.user as WsUser;
    if (!body?.channelId) throw new WsException('channelId gerekli');
    try {
      await this.channels.assertChannelAccess(body.channelId, user.sub);
    } catch (err) {
      throw new WsException((err as Error).message || 'Forbidden');
    }
    client.to(this.channelRoom(body.channelId)).emit(SocketEvents.TYPING_START, {
      channelId: body.channelId,
      userId: user.sub,
      username: user.username,
    });
    return { ok: true };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage('message:create')
  async handleMessageCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      channelId: string;
      content: string;
      attachments?: Array<{
        id: string;
        url: string;
        filename: string;
        contentType: string;
        size: number;
      }>;
    },
  ) {
    const user = client.data.user as WsUser;
    const { message } = await this.messages.createMessage(
      body.channelId,
      user.sub,
      body.content,
      body.attachments,
    );
    // createMessage zaten realtime emit ediyor
    return message;
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage('presence:update')
  async handlePresence(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { status: 'ONLINE' | 'IDLE' | 'DND' | 'OFFLINE'; customStatus?: string | null },
  ) {
    const user = client.data.user as WsUser;
    const pub = await this.presence.updateStatus(
      user.sub,
      body.status as UserStatus,
      { customStatus: body.customStatus, manual: true },
    );
    this.server.emit(SocketEvents.PRESENCE_UPDATE, {
      userId: user.sub,
      status: pub.status,
      customStatus: pub.customStatus ?? null,
      activity: pub.activity ?? null,
      activities: pub.activities ?? null,
    });
    return { ok: true, user: pub };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.VOICE_SYNC)
  async handleVoiceSync(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { guildId: string },
  ): Promise<VoiceSyncPayload> {
    const user = client.data.user as WsUser;
    if (!body?.guildId) throw new WsException('guildId gerekli');
    const { shardId, shardCount } = readInstanceShard(this.config);
    if (!guildBelongsToShard(body.guildId, shardId, shardCount)) {
      throw new WsException({
        code: 'WRONG_SHARD',
        message: 'guild bu instance shard diliminde değil',
        shard_id: shardId,
        shard_count: shardCount,
        guild_shard: guildShardIndex(body.guildId, shardCount),
      });
    }
    try {
      // Üyelik + VIEW_CHANNEL filtresi (yan etki: roster erişim kontrolü)
      await this.channels.listGuildChannels(body.guildId, user.sub);
    } catch (err) {
      throw new WsException((err as Error).message || 'Forbidden');
    }
    void client.join(this.guildRoom(body.guildId));
    const membersByChannel = await this.voicePresence.listGuildVoice(body.guildId);
    const statusByChannel = await this.voicePresence
      .listGuildStatuses(body.guildId, Object.keys(membersByChannel))
      .catch(() => ({}));
    const payload: VoiceSyncPayload = { guildId: body.guildId, membersByChannel, statusByChannel };
    this.gatewayMetrics.recordVoiceSync();
    client.emit(SocketEvents.VOICE_SYNC, payload);
    return payload;
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.VOICE_STATE)
  async handleVoiceState(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      guildId: string;
      channelId: string | null;
      muted?: boolean;
      deafened?: boolean;
    },
  ) {
    const user = client.data.user as WsUser;
    let payload: VoiceStatePayload | null = null;

    if (body.channelId) {
      try {
        const ch = await this.channels.assertVoiceAccess(body.channelId, user.sub);
        if (ch.guildId && ch.guildId !== body.guildId) throw new Error('Kanal bu sunucuya ait değil');
      } catch (err) {
        throw new WsException((err as Error).message || 'Forbidden');
      }
      const result = await this.voicePresence.join(
        body.guildId,
        body.channelId,
        user.sub,
        { muted: body.muted, deafened: body.deafened },
      );
      for (const left of result.left) {
        this.broadcast.broadcastVoiceState(left);
      }
      payload = result.joined;
      void client.join(this.guildRoom(body.guildId));
    } else {
      const map = await this.voicePresence.listGuildVoice(body.guildId);
      for (const [chId, members] of Object.entries(map)) {
        if (members.some((m) => m.id === user.sub)) {
          payload = await this.voicePresence.leave(body.guildId, chId, user.sub);
        }
      }
    }

    if (payload) {
      this.broadcast.broadcastVoiceState(payload);
    }
    // Ses kanalı değişince uzak kontrol oturumlarını temizle
    if (!body.channelId) {
      for (const cleared of this.remoteControl.clearControllerEverywhere(user.sub)) {
        this.emitRemoteControlState(cleared.guildId, cleared, 'left_voice');
      }
    }
    return payload;
  }

  /** Soundboard: kanaldaki üye çalar → aynı guild odasına (istemci kanal filtresi) */
  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.SOUNDBOARD_PLAY)
  async handleSoundboardPlay(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: SoundboardPlayPayload,
  ): Promise<{ ok: boolean; error?: string }> {
    const user = client.data.user as WsUser;
    if (!body?.guildId || !body?.channelId || !body?.soundId) return { ok: false, error: 'bad_request' };
    const members = await this.voicePresence.listChannel(body.guildId, body.channelId);
    const me = members.find((m) => m.id === user.sub);
    if (!me) return { ok: false, error: 'not_in_channel' };
    if (me.deafened) return { ok: false, error: 'deafened' };
    try {
      const sound = await this.soundboard.resolvePlay(body.guildId, body.soundId, user.sub);
      const payload: SoundboardPlayPayload = {
        guildId: body.guildId,
        channelId: body.channelId,
        soundId: sound.id,
        userId: user.sub,
        userName: me.displayName ?? null,
        url: sound.url,
        volume: sound.volume,
        name: sound.name,
        emoji: sound.emoji,
      };
      this.broadcast.emitToGuild(body.guildId, SocketEvents.SOUNDBOARD_PLAY, payload);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'error' };
    }
  }

  /** A4: ekran paylaşımına çizim — yalnız aynı ses kanalındakilere (üyelik 5 sn önbellek) */
  private readonly annotateMembers = new Map<string, { at: number; ids: string[]; me: string | null }>();
  private readonly annotateRate = new Map<string, { sec: number; n: number }>();

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.SCREEN_ANNOTATE)
  async handleScreenAnnotate(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<{ ok: boolean; error?: string }> {
    const user = client.data.user as WsUser;
    const p = sanitizeAnnotation(body);
    if (!p) return { ok: false, error: 'bad_request' };
    // Saniyede en fazla 40 mesaj
    const sec = Math.floor(Date.now() / 1000);
    const rate = this.annotateRate.get(user.sub);
    if (rate && rate.sec === sec) {
      if (++rate.n > 40) return { ok: false, error: 'rate_limited' };
    } else this.annotateRate.set(user.sub, { sec, n: 1 });
    if (this.annotateRate.size > 5000) this.annotateRate.clear();

    const key = `${p.guildId}:${p.channelId}:${user.sub}`;
    let cached = this.annotateMembers.get(key);
    if (!cached || Date.now() - cached.at > 5000) {
      const members = await this.voicePresence.listChannel(p.guildId, p.channelId);
      const me = members.find((m) => m.id === user.sub);
      cached = { at: Date.now(), ids: members.map((m) => m.id), me: me ? (me.displayName ?? '') : null };
      this.annotateMembers.set(key, cached);
      if (this.annotateMembers.size > 5000) this.annotateMembers.clear();
    }
    if (cached.me === null) return { ok: false, error: 'not_in_channel' };
    if (!cached.ids.includes(p.sharerId)) return { ok: false, error: 'sharer_not_here' };
    const out = { ...p, userId: user.sub, userName: cached.me || null };
    const rooms = cached.ids.filter((id) => id !== user.sub).map((id) => `user:${id}`);
    if (rooms.length) this.server.to(rooms).emit(SocketEvents.SCREEN_ANNOTATE, out);
    return { ok: true };
  }

  /** A7: canlı altyazı metni — yalnız aynı ses kanalındakilere; sunucuda saklanmaz */
  private readonly captionRate = new Map<string, { sec: number; n: number }>();

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.VOICE_CAPTION)
  async handleVoiceCaption(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<{ ok: boolean; error?: string }> {
    const user = client.data.user as WsUser;
    const p = sanitizeCaption(body);
    if (!p) return { ok: false, error: 'bad_request' };
    const sec = Math.floor(Date.now() / 1000);
    const rate = this.captionRate.get(user.sub);
    if (rate && rate.sec === sec) {
      if (++rate.n > 8) return { ok: false, error: 'rate_limited' };
    } else this.captionRate.set(user.sub, { sec, n: 1 });
    if (this.captionRate.size > 5000) this.captionRate.clear();
    const key = `${p.guildId}:${p.channelId}:${user.sub}`;
    let cached = this.annotateMembers.get(key);
    if (!cached || Date.now() - cached.at > 5000) {
      const members = await this.voicePresence.listChannel(p.guildId, p.channelId);
      const me = members.find((m) => m.id === user.sub);
      cached = { at: Date.now(), ids: members.map((m) => m.id), me: me ? (me.displayName ?? '') : null };
      this.annotateMembers.set(key, cached);
    }
    if (cached.me === null) return { ok: false, error: 'not_in_channel' };
    const rooms = cached.ids.filter((id) => id !== user.sub).map((id) => `user:${id}`);
    if (rooms.length) this.server.to(rooms).emit(SocketEvents.VOICE_CAPTION, { ...p, userId: user.sub, userName: cached.me || null });
    return { ok: true };
  }

  /** D3: Mahalle konumu — yalnız aynı ses kanalındakilere; saklanmaz */
  private readonly spatialRate = new Map<string, { sec: number; n: number }>();

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.VOICE_SPATIAL)
  async handleVoiceSpatial(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<{ ok: boolean; error?: string }> {
    const user = client.data.user as WsUser;
    const p = sanitizeSpatial(body);
    if (!p) return { ok: false, error: 'bad_request' };
    const sec = Math.floor(Date.now() / 1000);
    const rate = this.spatialRate.get(user.sub);
    if (rate && rate.sec === sec) {
      if (++rate.n > 15) return { ok: false, error: 'rate_limited' };
    } else this.spatialRate.set(user.sub, { sec, n: 1 });
    if (this.spatialRate.size > 5000) this.spatialRate.clear();
    const key = `${p.guildId}:${p.channelId}:${user.sub}`;
    let cached = this.annotateMembers.get(key);
    if (!cached || Date.now() - cached.at > 5000) {
      const members = await this.voicePresence.listChannel(p.guildId, p.channelId);
      const me = members.find((m) => m.id === user.sub);
      cached = { at: Date.now(), ids: members.map((m) => m.id), me: me ? (me.displayName ?? '') : null };
      this.annotateMembers.set(key, cached);
      if (this.annotateMembers.size > 5000) this.annotateMembers.clear();
    }
    if (cached.me === null) return { ok: false, error: 'not_in_channel' };
    const rooms = cached.ids.filter((id) => id !== user.sub).map((id) => `user:${id}`);
    if (rooms.length) this.server.to(rooms).volatile.emit(SocketEvents.VOICE_SPATIAL, { ...p, userId: user.sub });
    return { ok: true };
  }

  /** Ses kanalı durum metni — yalnız o kanalda olan üye ayarlar/temizler */
  private readonly voiceStatusRate = new Map<string, number>();

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.VOICE_CHANNEL_STATUS)
  async handleVoiceChannelStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { guildId: string; channelId: string; status: string | null },
  ): Promise<{ ok: boolean; error?: string; status?: VoiceChannelStatusPayload }> {
    const user = client.data.user as WsUser;
    if (!body?.guildId || !body?.channelId) return { ok: false, error: 'bad_request' };
    const now = Date.now();
    const last = this.voiceStatusRate.get(user.sub) ?? 0;
    if (now - last < 1500) return { ok: false, error: 'rate_limited' };
    this.voiceStatusRate.set(user.sub, now);
    if (this.voiceStatusRate.size > 5000) this.voiceStatusRate.clear();

    const members = await this.voicePresence.listChannel(body.guildId, body.channelId);
    const me = members.find((m) => m.id === user.sub);
    if (!me) return { ok: false, error: 'not_in_channel' };
    const payload: VoiceChannelStatusPayload = {
      guildId: body.guildId,
      channelId: body.channelId,
      status: normalizeVoiceChannelStatus(body.status),
      setById: user.sub,
      setByName: me.displayName ?? null,
      updatedAt: new Date().toISOString(),
    };
    await this.voicePresence.setChannelStatus(payload);
    this.broadcast.broadcastVoiceChannelStatus(payload);
    return { ok: true, status: payload };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.REMOTE_CONTROL_REQUEST)
  handleRemoteControlRequest(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: RemoteControlRequestPayload,
  ) {
    const user = client.data.user as WsUser;
    if (!body?.guildId || !body?.channelId || !body?.sharerId) {
      throw new WsException('geçersiz istek');
    }
    const result = this.remoteControl.request({
      guildId: body.guildId,
      channelId: body.channelId,
      sharerId: body.sharerId,
      controllerId: user.sub,
      controllerName: user.username || user.sub,
    });
    if (!result.ok) {
      const payload = result.session
        ? this.remoteControl.toPayload(result.session, result.error)
        : {
            guildId: body.guildId,
            channelId: body.channelId,
            sharerId: body.sharerId,
            status: 'idle' as const,
            controllerId: null,
            reason: result.error,
          };
      client.emit(SocketEvents.REMOTE_CONTROL_STATE, payload);
      return { ok: false, error: result.error };
    }
    const state = this.remoteControl.toPayload(result.session);
    this.emitRemoteControlState(body.guildId, result.session);
    // Paylaşana doğrudan da bildir (pending UI)
    this.server.to(`user:${body.sharerId}`).emit(SocketEvents.REMOTE_CONTROL_REQUEST, {
      ...body,
      controllerId: user.sub,
      controllerName: user.username || user.sub,
    });
    return { ok: true, state };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.REMOTE_CONTROL_RESPONSE)
  handleRemoteControlResponse(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: RemoteControlResponsePayload,
  ) {
    const user = client.data.user as WsUser;
    if (!body?.channelId || !body?.sharerId || !body?.controllerId) {
      throw new WsException('geçersiz yanıt');
    }
    const result = this.remoteControl.respond({
      channelId: body.channelId,
      sharerId: body.sharerId,
      controllerId: body.controllerId,
      accept: Boolean(body.accept),
      actorId: user.sub,
    });
    if (!result.ok) {
      throw new WsException(result.error);
    }
    this.emitRemoteControlState(
      body.guildId || result.session.guildId,
      result.session,
      body.accept ? 'accepted' : 'rejected',
    );
    return { ok: true };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.REMOTE_CONTROL_REVOKE)
  handleRemoteControlRevoke(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: RemoteControlRevokePayload,
  ) {
    const user = client.data.user as WsUser;
    if (!body?.channelId || !body?.sharerId) {
      throw new WsException('geçersiz iptal');
    }
    const result = this.remoteControl.revoke({
      channelId: body.channelId,
      sharerId: body.sharerId,
      actorId: user.sub,
    });
    if (!result.ok) {
      throw new WsException(result.error);
    }
    this.emitRemoteControlState(
      body.guildId || result.session.guildId,
      result.session,
      body.reason || 'revoked',
    );
    return { ok: true };
  }

  @UseGuards(WsJwtGuard)
  @SubscribeMessage(SocketEvents.REMOTE_CONTROL_INPUT)
  handleRemoteControlInput(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: RemoteControlInputPayload,
  ) {
    const user = client.data.user as WsUser;
    if (!body?.channelId || !body?.sharerId || !body?.type) return { ok: false };
    if (
      !this.remoteControl.canInject({
        channelId: body.channelId,
        sharerId: body.sharerId,
        controllerId: user.sub,
      })
    ) {
      return { ok: false, error: 'not_controller' };
    }
    // Yalnızca paylaşanın soketlerine (düşük gecikme, tek hedef)
    this.server.to(`user:${body.sharerId}`).emit(SocketEvents.REMOTE_CONTROL_INPUT, {
      ...body,
      controllerId: user.sub,
    });
    return { ok: true };
  }

  private emitRemoteControlState(
    guildId: string,
    session: {
      guildId: string;
      channelId: string;
      sharerId: string;
      status: 'idle' | 'pending' | 'active';
      controllerId: string | null;
      controllerName: string | null;
      sharerName: string | null;
    },
    reason?: string | null,
  ) {
    const payload = this.remoteControl.toPayload(
      { ...session, updatedAt: Date.now() },
      reason,
    );
    this.server.to(this.guildRoom(guildId)).emit(SocketEvents.REMOTE_CONTROL_STATE, payload);
    this.server
      .to(`user:${session.sharerId}`)
      .emit(SocketEvents.REMOTE_CONTROL_STATE, payload);
    if (session.controllerId) {
      this.server
        .to(`user:${session.controllerId}`)
        .emit(SocketEvents.REMOTE_CONTROL_STATE, payload);
    }
  }

  broadcastVoiceState(payload: VoiceStatePayload) {
    this.broadcast.broadcastVoiceState(payload);
  }

  emitToUser(userId: string, payload: DmCallPayload) {
    this.broadcast.emitDmCallToUser(userId, payload);
  }

  async emitDmCallToChannel(channelId: string, payload: DmCallPayload) {
    this.broadcast.emitDmCallToChannel(channelId, payload);
  }

  broadcastPresence(payload: {
    userId: string;
    status: string;
    customStatus?: string | null;
  }) {
    this.broadcast.broadcastPresence(payload);
  }

  private channelRoom(channelId: string) {
    return `channel:${channelId}`;
  }

  private guildRoom(guildId: string) {
    return `guild:${guildId}`;
  }
}
