import { CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { Channel } from './channel.entity';
import type { User } from './user.entity';

/** Kanal şifresini bir kez doğru giren üye; şifre değişince silinir, böylece tekrar sorulur */
@Entity('channel_unlocks')
export class ChannelUnlock {
  @PrimaryColumn({ type: 'varchar' })
  channelId!: string;

  @Index('IDX_channel_unlocks_user')
  @PrimaryColumn({ type: 'varchar' })
  userId!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @ManyToOne('Channel', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'channelId' })
  channel!: Channel;

  @ManyToOne('User', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;
}
