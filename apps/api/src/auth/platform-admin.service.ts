import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EntityManager, In } from 'typeorm';
import { isAdminEmail, parseAdminEmails } from '@/auth/admin-emails';
import { User } from '@/database/entities/user.entity';

/** Platform admin (ADMIN_EMAILS) — tüm sunucularda God-mode. */
@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly em: EntityManager,
    private readonly config: ConfigService,
  ) {}

  isPlatformAdminByEmail(email: string | null | undefined): boolean {
    return isAdminEmail(this.config, email);
  }

  async isPlatformAdmin(userId: string | null | undefined): Promise<boolean> {
    if (!userId) return false;
    const user = await this.em.findOne(User, {
      where: { id: userId },
      select: { id: true, email: true },
    });
    return this.isPlatformAdminByEmail(user?.email);
  }

  async listAdminIds(): Promise<string[]> {
    const emails = parseAdminEmails(this.config);
    if (!emails.length) return [];
    const rows = await this.em.find(User, { where: { email: In(emails) }, select: { id: true } });
    return rows.map((u) => u.id);
  }

  async assertIsPlatformAdmin(userId: string): Promise<void> {
    if (!(await this.isPlatformAdmin(userId))) {
      throw new UnauthorizedException('Platform admin yetkisi gerekli');
    }
  }

  /** Kick/ban/timeout/rol hedefi platform admin olamaz. */
  async assertNotPlatformAdminTarget(userId: string): Promise<void> {
    if (await this.isPlatformAdmin(userId)) {
      throw new BadRequestException(
        'Platform admin atılamaz, yasaklanamaz, timeout verilemez veya rolleri değiştirilemez',
      );
    }
  }
}
