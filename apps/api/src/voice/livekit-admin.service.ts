import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RoomServiceClient } from 'livekit-server-sdk';

/**
 * Ses sunucusunda doğrudan işlem: kapatılan odayı ve yasaklanan kişiyi gerçekten düşürür.
 * Sohbet soketi kesilse bile LiveKit bağlantısı ayrıdır ve kendi başına sürer.
 */
@Injectable()
export class LivekitAdminService {
  private readonly log = new Logger(LivekitAdminService.name);
  private readonly client: RoomServiceClient | null;

  constructor(config: ConfigService) {
    const url = config.get<string>('LIVEKIT_URL') ?? config.get<string>('LIVEKIT_PUBLIC_URL');
    const key = config.get<string>('LIVEKIT_API_KEY');
    const secret = config.get<string>('LIVEKIT_API_SECRET');
    this.client = url && key && secret ? new RoomServiceClient(url.replace(/^ws/i, 'http'), key, secret) : null;
  }

  async closeChannelRooms(channelIds: string[]): Promise<void> {
    await Promise.all(channelIds.map((id) => this.run(`oda ${id}`, (c) => c.deleteRoom(`dracord-voice-${id}`))));
  }

  /** Kişiyi bulunduğu bütün odalardan çıkar (DM aramaları dahil) */
  async removeUser(userId: string): Promise<void> {
    await this.run(`kullanıcı ${userId}`, async (c) => {
      for (const room of await c.listRooms()) {
        const people = await c.listParticipants(room.name);
        if (people.some((p) => p.identity === userId)) await c.removeParticipant(room.name, userId);
      }
    });
  }

  private async run(what: string, fn: (c: RoomServiceClient) => Promise<unknown>): Promise<void> {
    if (!this.client) return;
    try {
      await fn(this.client);
    } catch (err) {
      // Oda zaten yoksa da buraya düşer
      this.log.debug(`LiveKit ${what}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
