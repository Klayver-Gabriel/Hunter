import { Controller, Get, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppError } from '../../shared/domain/errors.js';
import {
  APP_CONFIG,
  AUTH_REPOSITORY_PORT,
  IDENTITY_PROVIDER_PORT,
  RATE_LIMITER_PORT,
  type AuthRepositoryPort,
  type IdentityProviderPort,
  type RateLimiterPort
} from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';
import { hash } from '../../shared/infra/documents.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import {
  flowCookieName,
  formatCookie,
  parseCookies,
  randomToken,
  sessionCookieName,
  validToken,
  type RequestWithSession
} from '../../shared/http/http-utils.js';

@Controller()
export class AuthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AUTH_REPOSITORY_PORT) private readonly authRepo: AuthRepositoryPort,
    @Inject(IDENTITY_PROVIDER_PORT) private readonly identity: IdentityProviderPort,
    @Inject(RATE_LIMITER_PORT) private readonly limiter: RateLimiterPort
  ) {}

  private async consumeLimit(
    res: ServerResponse,
    group: string,
    principal: string,
    limit: number
  ): Promise<void> {
    const result = await this.limiter.consume(hash(`${group}:${principal}`), limit, 60);
    if (!result.allowed) {
      res.setHeader('Retry-After', result.retryAfter);
      throw new AppError(429, 'rate_limited', 'Muitas requisições. Aguarde e tente novamente.');
    }
  }

  @Get('auth/google')
  async startGoogle(@Req() req: RequestWithSession, @Res() res: ServerResponse): Promise<void> {
    await this.consumeLimit(res, 'auth-start', req.clientIp || 'unknown', this.config.limits.authStart);
    const flow = await this.identity.start();
    const flowToken = randomToken();
    await this.authRepo.putFlow(hash(flowToken), {
      state: flow.state,
      nonce: flow.nonce,
      verifier: flow.verifier
    });
    res.setHeader('Set-Cookie', formatCookie(flowCookieName(this.config.secure), flowToken, 600, this.config.secure));
    res.writeHead(303, { Location: flow.url });
    res.end();
  }

  @Get('auth/google/callback')
  async finishGoogle(@Req() req: RequestWithSession, @Res() res: ServerResponse): Promise<void> {
    await this.consumeLimit(
      res,
      'auth-callback',
      req.clientIp || 'unknown',
      this.config.limits.authCallback
    );
    const jar = parseCookies(req);
    const fName = flowCookieName(this.config.secure);
    const sName = sessionCookieName(this.config.secure);
    const flowToken = jar[fName];
    const currentSessionToken = jar[sName];

    const flow = validToken(flowToken) ? await this.authRepo.takeFlow(hash(flowToken)) : undefined;
    res.setHeader('Set-Cookie', formatCookie(fName, '', 0, this.config.secure));
    if (!flow) {
      throw new AppError(401, 'invalid_login', 'Login inválido ou expirado. Tente novamente.');
    }
    const url = new URL(req.url, this.config.publicUrl);
    const person = await this.identity.finish(new URL(this.config.callbackUrl + url.search), flow);
    const nextToken = randomToken();
    const csrf = randomToken();
    if (validToken(currentSessionToken)) {
      await this.authRepo.revokeSession(hash(currentSessionToken));
    }
    await this.authRepo.createSession(hash(nextToken), csrf, person, this.config.sessionSeconds);
    res.setHeader('Set-Cookie', [
      formatCookie(fName, '', 0, this.config.secure),
      formatCookie(sName, nextToken, this.config.sessionSeconds, this.config.secure)
    ]);
    res.writeHead(303, { Location: '/?auth=complete' });
    res.end();
  }

  @Get('api/session')
  async getSession(@Req() req: RequestWithSession): Promise<{
    enabled: true;
    user: { id: string; name: string } | null;
    csrf?: string;
  }> {
    const jar = parseCookies(req);
    const token = jar[sessionCookieName(this.config.secure)];
    const session = validToken(token) ? await this.authRepo.getSession(hash(token)) : undefined;
    return {
      enabled: true,
      user: session ? { id: session.id, name: session.name } : null,
      csrf: session?.csrf
    };
  }

  @Post('api/logout')
  @UseGuards(SessionGuard)
  async logout(@Req() req: RequestWithSession, @Res() res: ServerResponse): Promise<void> {
    if (req.sessionToken) {
      await this.authRepo.revokeSession(hash(req.sessionToken));
    }
    res.setHeader(
      'Set-Cookie',
      formatCookie(sessionCookieName(this.config.secure), '', 0, this.config.secure)
    );
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
  }
}
