import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppError } from '../domain/errors.js';
import {
  APP_CONFIG,
  AUTH_REPOSITORY_PORT,
  RATE_LIMITER_PORT,
  type AuthRepositoryPort,
  type RateLimiterPort
} from '../domain/ports.js';
import type { AppConfig } from '../config/env.config.js';
import { hash } from '../infra/documents.js';
import {
  parseCookies,
  safeEqual,
  sessionCookieName,
  validToken,
  type RequestWithSession
} from './http-utils.js';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(AUTH_REPOSITORY_PORT) private readonly authRepo: AuthRepositoryPort,
    @Inject(RATE_LIMITER_PORT) private readonly limiter: RateLimiterPort
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithSession>();
    const res = http.getResponse<ServerResponse>();

    const jar = parseCookies(req);
    const token = jar[sessionCookieName(this.config.secure)];
    const session = validToken(token) ? await this.authRepo.getSession(hash(token)) : undefined;
    if (!session) {
      throw new AppError(
        401,
        'session_expired',
        'Entre com Google para continuar. Sua edição permanece na memória.'
      );
    }

    const group = req.method === 'GET' ? 'read' : req.method === 'PUT' ? 'save' : 'mutation';
    const limitResult = await this.limiter.consume(
      hash(`${group}:${session.id}`),
      this.config.limits[group],
      60
    );
    if (!limitResult.allowed) {
      res.setHeader('Retry-After', limitResult.retryAfter);
      throw new AppError(429, 'rate_limited', 'Muitas requisições. Aguarde e tente novamente.');
    }

    const accountHeader = req.headers['x-account-id'];
    if (
      (accountHeader && accountHeader !== session.id) ||
      (req.method !== 'GET' && accountHeader !== session.id)
    ) {
      throw new AppError(
        409,
        'account_changed',
        'A conta mudou. A edição anterior não será enviada para outra conta.'
      );
    }

    if (
      req.method !== 'GET' &&
      (req.headers.origin !== this.config.publicUrl ||
        !safeEqual(req.headers['x-csrf-token'], session.csrf))
    ) {
      throw new AppError(403, 'csrf', 'Sessão de edição inválida. Entre novamente.');
    }

    req.sessionUser = session;
    req.sessionToken = token;
    return true;
  }
}
