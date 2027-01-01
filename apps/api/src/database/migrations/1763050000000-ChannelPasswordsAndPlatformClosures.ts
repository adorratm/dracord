import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Kanal şifresi kayıtları, platform yasağı ve kapatılan sunucular. Idempotent. */
export class ChannelPasswordsAndPlatformClosures1763050000000 implements MigrationInterface {
  name = 'ChannelPasswordsAndPlatformClosures1763050000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS channel_unlocks (
      "channelId" varchar NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      "userId" varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY ("channelId", "userId")
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_channel_unlocks_user" ON channel_unlocks ("userId")`);
    await q.query(`ALTER TABLE guilds ADD COLUMN IF NOT EXISTS "closedAt" timestamptz NULL`);
    await q.query(`ALTER TABLE guilds ADD COLUMN IF NOT EXISTS "closedReason" varchar(300) NULL`);
    await q.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS "bannedAt" timestamptz NULL`);
    await q.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS "banReason" varchar(300) NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS channel_unlocks`);
  }
}
