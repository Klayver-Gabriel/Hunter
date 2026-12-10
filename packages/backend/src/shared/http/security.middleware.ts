import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type NestMiddleware } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppError } from '../domain/errors.js';
import { APP_CONFIG, RATE_LIMITER_PORT, type RateLimiterPort } from '../domain/ports.js';
import type { AppConfig } from '../config/env.config.js';
import { hash } from '../infra/documents.js';
import { clientIp, type RequestWithSession } from './http-utils.js';

@Injectable()
export class SecurityMiddleware implements NestMiddleware {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(RATE_LIMITER_PORT) private readonly limiter: RateLimiterPort
  ) {}

  async use(req: RequestWithSession, res: ServerResponse, next: (err?: unknown) => void): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    );
    if (this.config.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    }

    try {
      const headerCorr = req.headers['x-correlation-id'];
      req.correlationId =
        typeof headerCorr === 'string' && /^[a-zA-Z0-9._-]{8,128}$/.test(headerCorr)
          ? headerCorr
          : randomUUID();
      res.setHeader('X-Correlation-Id', req.correlationId);

      const requestUrl = req.originalUrl || req.url;
      if (!requestUrl || !requestUrl.startsWith('/') || requestUrl.startsWith('//')) {
        throw new AppError(400, 'invalid_url', 'URL inválida.');
      }

      const ip = clientIp(req, this.config.trustedProxies);
      req.clientIp = ip;

      const pathname = new URL(requestUrl, this.config.publicUrl).pathname;
      if (pathname.startsWith('/api/')) {
        if (req.headers.origin && req.headers.origin !== this.config.publicUrl) {
          throw new AppError(403, 'origin', 'Origem não permitida.');
        }
        const group = req.method === 'GET' ? 'read' : req.method === 'PUT' ? 'save' : 'mutation';
        const limitResult = await this.limiter.consume(
          hash(`${group}-ip:${ip}`),
          this.config.limits[group] * 5,
          60
        );
        if (!limitResult.allowed) {
          res.setHeader('Retry-After', limitResult.retryAfter);
          throw new AppError(429, 'rate_limited', 'Muitas requisições. Aguarde e tente novamente.');
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  }
}
