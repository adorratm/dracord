import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseFilters,
  UseGuards,
  Param,
  Patch,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { CurrentUser, type JwtPayloadUser } from '@/common/decorators/current-user.decorator';
import { SocketBroadcastService } from '@/gateway/socket-broadcast.service';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import { PasskeysService } from './passkeys.service';
import { QrLoginService } from './qr-login.service';
import { JwtAuthGuard } from '@/common/guards/jwt-auth.guard';
import { toPublicUser } from '@/common/user.mapper';
import { AuthService } from './auth.service';
import { AppleAuthDto } from '@/auth/dto/apple-auth.dto';
import { DevLoginDto } from '@/auth/dto/dev-login.dto';
import { PasswordLoginDto } from '@/auth/dto/password-login.dto';
import { RefreshTokenDto } from '@/auth/dto/refresh-token.dto';
import type { GoogleProfile } from '@/auth/strategies/google.strategy';
import { GoogleAuthGuard } from '@/auth/guards/google-auth.guard';
import { GoogleOAuthRedirectFilter } from '@/auth/filters/google-oauth-redirect.filter';
import { JwtRefreshAuthGuard } from '@/auth/guards/jwt-refresh-auth.guard';
import {
  isAdminEmail,
  isAdminOAuthIntent,
  isDesktopOAuthIntent,
} from '@/auth/admin-emails';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
    private readonly broadcast: SocketBroadcastService,
    private readonly passkeys: PasskeysService,
    private readonly qrLogin: QrLoginService,
  ) {}

  // ── E1: passkey ──
  @Get('passkeys')
  @UseGuards(JwtAuthGuard)
  listPasskeys(@CurrentUser() user: JwtPayloadUser) {
    return this.passkeys.list(user.sub);
  }

  @Post('passkeys/register/options')
  @UseGuards(JwtAuthGuard)
  passkeyRegisterOptions(@CurrentUser() user: JwtPayloadUser) {
    return this.passkeys.registrationOptions(user.sub);
  }

  @Post('passkeys/register/verify')
  @UseGuards(JwtAuthGuard)
  passkeyRegisterVerify(
    @CurrentUser() user: JwtPayloadUser,
    @Body() body: { state: string; response: RegistrationResponseJSON; name?: string },
  ) {
    return this.passkeys.registrationVerify(user.sub, body?.state ?? '', body?.response, body?.name);
  }

  @Patch('passkeys/:id')
  @UseGuards(JwtAuthGuard)
  renamePasskey(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string, @Body() body: { name: string }) {
    return this.passkeys.rename(user.sub, id, body?.name ?? '');
  }

  @Delete('passkeys/:id')
  @UseGuards(JwtAuthGuard)
  removePasskey(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.passkeys.remove(user.sub, id);
  }

  @Post('passkeys/login/options')
  passkeyLoginOptions() {
    return this.passkeys.loginOptions();
  }

  @Post('passkeys/login/verify')
  async passkeyLoginVerify(
    @Body() body: { state: string; response: AuthenticationResponseJSON },
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.passkeys.loginVerify(body?.state ?? '', body?.response);
    const tokens = await this.authService.issueTokensForUser(user);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { ...tokens, user: toPublicUser(user, { viewerId: user.id }) };
  }

  // ── E4: QR ile giriş ──
  /** the computer (not signed in) asks for a QR ticket */
  @Post('qr')
  createQr(@Req() req: Request, @Body() body: { platform?: string }) {
    const fwd = String(req.headers['cf-connecting-ip'] ?? req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim();
    return this.qrLogin.create({
      ip: fwd || req.ip || null,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      platform: typeof body?.platform === 'string' ? body.platform : null,
    });
  }

  /** the computer waits; once the phone approves, this returns the session (once) */
  @Post('qr/:id/poll')
  async pollQr(
    @Param('id') id: string,
    @Body() body: { pollToken?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.qrLogin.poll(id, body?.pollToken ?? '');
    if (r.status !== 'approved') return r;
    const user = await this.authService.getUserById(r.userId);
    const tokens = await this.authService.issueTokensForUser(user);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { status: 'approved' as const, ...tokens, user: toPublicUser(user, { viewerId: user.id }) };
  }

  /** the signed-in phone opened the QR: which computer is asking? */
  @Post('qr/:id/scan')
  @UseGuards(JwtAuthGuard)
  scanQr(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.qrLogin.scan(id, user.sub);
  }

  @Post('qr/:id/approve')
  @UseGuards(JwtAuthGuard)
  approveQr(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.qrLogin.decide(id, user.sub, true);
  }

  @Post('qr/:id/reject')
  @UseGuards(JwtAuthGuard)
  rejectQr(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    return this.qrLogin.decide(id, user.sub, false);
  }

  // ── E2: oturum / cihaz yönetimi ──
  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  listSessions(@CurrentUser() user: JwtPayloadUser) {
    return this.authService.listSessions(user.sub, user.sid);
  }

  @Delete('sessions/others')
  @UseGuards(JwtAuthGuard)
  async revokeOthers(@CurrentUser() user: JwtPayloadUser) {
    const ids = await this.authService.revokeOtherSessions(user.sub, user.sid);
    void this.broadcast.disconnectSessions(user.sub, ids);
    return { ok: true, revoked: ids.length };
  }

  /** Bu cihazdan çıkış: oturumu sunucuda da kapat */
  @Delete('sessions/current')
  @UseGuards(JwtAuthGuard)
  async revokeCurrent(@CurrentUser() user: JwtPayloadUser, @Res({ passthrough: true }) res: Response) {
    if (user.sid) {
      await this.authService.revokeSession(user.sub, user.sid).catch(() => undefined);
      void this.broadcast.disconnectSessions(user.sub, [user.sid]);
    }
    res.clearCookie('refreshToken');
    return { ok: true };
  }

  @Delete('sessions/:id')
  @UseGuards(JwtAuthGuard)
  async revokeOne(@CurrentUser() user: JwtPayloadUser, @Param('id') id: string) {
    const ids = await this.authService.revokeSession(user.sub, id);
    void this.broadcast.disconnectSessions(user.sub, ids);
    return { ok: true };
  }

  private assertDevLoginEnabled() {
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new NotFoundException();
    }
    if (this.config.get<string>('ENABLE_DEV_LOGIN') === 'false') {
      throw new NotFoundException();
    }
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: { sub: string }) {
    const row = await this.authService.getUserById(user.sub);
    return {
      ...toPublicUser(row, { viewerId: user.sub }),
      isPlatformAdmin: isAdminEmail(this.config, row.email),
    };
  }

  /** Admin paneli oturum doğrulama — yalnızca ADMIN_EMAILS allowlist */
  @Get('admin/me')
  @UseGuards(JwtAuthGuard)
  async adminMe(@CurrentUser() user: { sub: string }) {
    const row = await this.authService.assertAdminUser(user.sub);
    return {
      ...toPublicUser(row, { viewerId: user.sub }),
      isPlatformAdmin: true,
    };
  }

  /** Mağaza inceleme / demo hesabı — yalnız REVIEW_LOGIN_EMAILS (bkz. AuthService.passwordLogin) */
  @Post('password')
  async passwordLogin(
    @Body() dto: PasswordLoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.passwordLogin(dto.email, dto.password);
    if ('requires2fa' in result && result.requires2fa) {
      return { requires2fa: true, challengeToken: result.challengeToken };
    }
    this.setRefreshCookie(res, result.refreshToken);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: toPublicUser(result.user, { viewerId: result.user.id }),
    };
  }

  @Post('dev-login')
  async devLogin(
    @Body() dto: DevLoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertDevLoginEnabled();
    const result = await this.authService.devLogin(dto);
    if ('requires2fa' in result && result.requires2fa) {
      return {
        requires2fa: true,
        challengeToken: result.challengeToken,
      };
    }
    this.setRefreshCookie(res, result.refreshToken);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: toPublicUser(result.user, { viewerId: result.user.id }),
    };
  }

  @Post('apple')
  async apple(
    @Body() dto: AppleAuthDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.appleLogin(dto);
    if ('requires2fa' in result && result.requires2fa) {
      return {
        requires2fa: true,
        challengeToken: result.challengeToken,
      };
    }
    this.setRefreshCookie(res, result.refreshToken);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: toPublicUser(result.user, { viewerId: result.user.id }),
    };
  }

  @Get('google')
  @UseGuards(GoogleAuthGuard)
  @UseFilters(GoogleOAuthRedirectFilter)
  googleAuth() {
    return { message: 'Redirecting to Google OAuth' };
  }

  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  @UseFilters(GoogleOAuthRedirectFilter)
  async googleCallback(
    @Req() req: Request & { user: GoogleProfile },
    @Res() res: Response,
  ) {
    const adminIntent = isAdminOAuthIntent(req.query?.state);
    const desktopIntent = isDesktopOAuthIntent(req.query?.state);
    const appBase = adminIntent
      ? (this.config.get<string>('ADMIN_URL') ?? 'http://localhost:3001')
      : (this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000');
    try {
      const result = await this.authService.googleCallback(req.user, {
        admin: adminIntent,
      });
      if (desktopIntent) {
        // Tarayıcıda dracord:// doğrudan redirect → sekme loading’de kalır.
        // Önce web “desktop-done” sayfası; o deep link’i tetikler + sekmeyi kapatmayı söyler.
        const done = new URL('/auth/desktop-done', appBase);
        if ('requires2fa' in result && result.requires2fa) {
          done.searchParams.set('challengeToken', result.challengeToken);
          res.redirect(done.toString());
          return;
        }
        this.setRefreshCookie(res, result.refreshToken);
        done.searchParams.set('accessToken', result.accessToken);
        done.searchParams.set('refreshToken', result.refreshToken);
        res.redirect(done.toString());
        return;
      }
      const redirectUrl = new URL('/auth/callback', appBase);
      if ('requires2fa' in result && result.requires2fa) {
        redirectUrl.searchParams.set('challengeToken', result.challengeToken);
        res.redirect(redirectUrl.toString());
        return;
      }
      this.setRefreshCookie(res, result.refreshToken);
      redirectUrl.searchParams.set('accessToken', result.accessToken);
      redirectUrl.searchParams.set('refreshToken', result.refreshToken);
      res.redirect(redirectUrl.toString());
    } catch (err) {
      if (desktopIntent) {
        const done = new URL('/auth/desktop-done', appBase);
        done.searchParams.set('error', adminIntent ? 'admin_denied' : 'google_oauth');
        done.searchParams.set(
          'reason',
          err instanceof Error ? err.message.slice(0, 160) : 'callback_failed',
        );
        res.redirect(done.toString());
        return;
      }
      const url = new URL('/login', appBase);
      url.searchParams.set('error', adminIntent ? 'admin_denied' : 'google_oauth');
      url.searchParams.set(
        'reason',
        err instanceof Error ? err.message.slice(0, 160) : 'callback_failed',
      );
      res.redirect(url.toString());
    }
  }

  @Post('2fa/verify')
  async verify2fa(
    @Body() body: { challengeToken: string; code: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.verify2faChallenge(
      body?.challengeToken ?? '',
      body?.code ?? '',
    );
    this.setRefreshCookie(res, result.refreshToken);
    return {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: toPublicUser(result.user, { viewerId: result.user.id }),
    };
  }

  @Get('2fa/status')
  @UseGuards(JwtAuthGuard)
  twoFactorStatus(@CurrentUser() user: { sub: string }) {
    return this.authService.get2faStatus(user.sub);
  }

  @Post('2fa/setup')
  @UseGuards(JwtAuthGuard)
  begin2fa(@CurrentUser() user: { sub: string }) {
    return this.authService.begin2faSetup(user.sub);
  }

  @Post('2fa/confirm')
  @UseGuards(JwtAuthGuard)
  confirm2fa(
    @CurrentUser() user: { sub: string },
    @Body() body: { code: string },
  ) {
    return this.authService.confirm2faSetup(user.sub, body?.code ?? '');
  }

  @Post('2fa/recovery/regenerate')
  @UseGuards(JwtAuthGuard)
  regenerateRecovery(
    @CurrentUser() user: { sub: string },
    @Body() body: { code: string },
  ) {
    return this.authService.regenerateRecoveryCodes(user.sub, body?.code ?? '');
  }

  @Delete('2fa')
  @UseGuards(JwtAuthGuard)
  disable2fa(
    @CurrentUser() user: { sub: string },
    @Body() body: { code?: string; password?: string },
  ) {
    return this.authService.disable2fa(user.sub, {
      code: body?.code,
      password: body?.password,
    });
  }

  @Delete('2fa/setup')
  @UseGuards(JwtAuthGuard)
  cancel2faSetup(@CurrentUser() user: { sub: string }) {
    return this.authService.cancel2faSetup(user.sub);
  }

  @Post('refresh')
  @UseGuards(JwtRefreshAuthGuard)
  async refresh(
    @Req() req: { user: { sub: string; sessionId: string }; body: RefreshTokenDto },
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokenFromBody = req.body.refreshToken;
    const tokenFromCookie = (req as unknown as { cookies?: { refreshToken?: string } })
      .cookies?.refreshToken;
    const combined = tokenFromBody ?? tokenFromCookie;
    if (!combined) {
      throw new UnauthorizedException('Refresh token required');
    }
    const { signed, raw } = this.authService.parseRefreshToken(combined);
    void signed;
    const tokens = await this.authService.refreshTokens(req.user.sub, req.user.sessionId, raw);
    this.setRefreshCookie(res, tokens.refreshToken);
    return tokens;
  }

  private setRefreshCookie(res: Response, refreshToken: string) {
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get<string>('NODE_ENV') === 'production',
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
}
