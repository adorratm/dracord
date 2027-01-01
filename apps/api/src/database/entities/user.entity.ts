import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  UpdateDateColumn,
} from 'typeorm';
import { UserStatus } from '@/database/enums';
import { CuidEntity } from './cuid-base.entity';
import type { Account } from './account.entity';
import type { Session } from './session.entity';
import type { Guild } from './guild.entity';
import type { GuildMember } from './guild-member.entity';
import type { Message } from './message.entity';
import type { Reaction } from './reaction.entity';
import type { Friendship } from './friendship.entity';
import type { DMChannelMember } from './dm-channel-member.entity';

@Entity('users')
export class User extends CuidEntity {
  @Column({ type: 'varchar', unique: true })
  email!: string;

  @Column({ type: 'varchar', unique: true })
  username!: string;

  @Column({ type: 'varchar' })
  displayName!: string;

  @Column({ type: 'varchar', nullable: true })
  passwordHash!: string | null;

  @Column({ type: 'varchar', nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'varchar', nullable: true })
  bannerColor!: string | null;

  @Column({ type: 'varchar', nullable: true })
  bannerUrl!: string | null;

  @Column({ type: 'text', nullable: true })
  bio!: string | null;

  @Column({ type: 'varchar', nullable: true })
  accentColor!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  socialLinks!: Record<string, string> | null;

  /** Profil vitrini: rozeti gösterilen sunucu (B4) */
  @Column({ type: 'varchar', nullable: true })
  featuredGuildId!: string | null;

  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.OFFLINE })
  status!: UserStatus;

  /** Kullanıcının seçtiği durum (IDLE/DND); bağlantı kesilince OFFLINE görünür, reconnect'te geri yüklenir. */
  @Column({ type: 'varchar', nullable: true, default: null })
  preferredStatus!: UserStatus | null;

  @Column({ type: 'varchar', length: 128, nullable: true })
  customStatus!: string | null;

  /** OAuth sonrası kullanıcı adı onayı; false ise onboarding gerekir. */
  @Column({ type: 'boolean', default: true })
  usernameConfirmed!: boolean;

  /** Link/medya önizlemelerini sansürle (bulanık / tıklayınca aç). */
  @Column({ type: 'boolean', default: false })
  censorLinkPreviews!: boolean;

  /** Discord tarzı istemci tercihleri */
  @Column({ type: 'jsonb', nullable: true })
  clientSettings!: Record<string, unknown> | null;

  /**
   * Canlı aktivite (oyun / dinleme / izleme).
   * Kaynak: dracord activity, spotify, desktop process, manual.
   */
  @Column({ type: 'jsonb', nullable: true })
  liveActivity!: Record<string, unknown> | null;

  /** Hesap devre dışı (giriş engeli) */
  @Column({ type: 'timestamptz', nullable: true })
  disabledAt!: Date | null;

  /** Platform yasağı (yönetici); kendi kapattığı hesaptan farklı olarak kullanıcı geri açamaz */
  @Column({ type: 'timestamptz', nullable: true })
  bannedAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  banReason!: string | null;

  /** F1 — avatar süsü */
  @Column({ type: 'varchar', length: 24, nullable: true })
  avatarDecoration!: string | null;

  /** F1 — profil kartı efekti */
  @Column({ type: 'varchar', length: 24, nullable: true })
  profileEffect!: string | null;

  /** B7 — doğum günü "MM-DD" (yıl tutulmaz) */
  @Column({ type: 'varchar', length: 5, nullable: true })
  birthday!: string | null;

  /** B7 — doğum günü sunucularda kutlansın mı */
  @Column({ type: 'boolean', default: false })
  shareBirthday!: boolean;

  /** E5 — hesap silme talebi: bu tarihte kalıcı silinir; o zamana dek giriş yapınca iptal edilebilir */
  @Column({ type: 'timestamptz', nullable: true })
  deletionScheduledAt!: Date | null;

  /** Sistem botu (Dracord-Bot vb.) */
  @Column({ type: 'boolean', default: false })
  isBot!: boolean;

  /** TOTP 2FA gizli anahtarı (base32); istemciye asla gönderilmez */
  @Column({ type: 'varchar', nullable: true })
  totpSecret!: string | null;

  /** 2FA etkin mi */
  @Column({ type: 'boolean', default: false })
  totpEnabled!: boolean;

  /** bcrypt’lenmiş kurtarma kodları (tek kullanımlık) */
  @Column({ type: 'simple-json', nullable: true })
  totpRecoveryHashes!: string[] | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;

  @OneToMany('Account', 'user')
  accounts!: Account[];

  @OneToMany('Session', 'user')
  sessions!: Session[];

  @OneToMany('Guild', 'owner')
  ownedGuilds!: Guild[];

  @OneToMany('GuildMember', 'user')
  guildMembers!: GuildMember[];

  @OneToMany('Message', 'author')
  messages!: Message[];

  @OneToMany('Reaction', 'user')
  reactions!: Reaction[];

  @OneToMany('Friendship', 'user')
  friendshipsSent!: Friendship[];

  @OneToMany('Friendship', 'friend')
  friendshipsRecv!: Friendship[];

  @OneToMany('DMChannelMember', 'user')
  dmMembers!: DMChannelMember[];
}
