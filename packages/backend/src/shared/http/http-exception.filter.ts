import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Inject
} from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppError } from '../domain/errors.js';
import { STRUCTURED_LOGGER, type StructuredLoggerPort } from '../domain/ports.js';
import type { RequestWithSession } from './http-utils.js';

@Catch()
export class AppExceptionFilter implements ExceptionFilter {
  constructor(
    @Inject(STRUCTURED_LOGGER) private readonly logger: StructuredLoggerPort
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<RequestWithSession>();
    const res = ctx.getResponse<ServerResponse>();

    if (res.destroyed || res.writableEnded) return;

    const requestUrl = req.originalUrl || req.url || '';
    if (exception instanceof AppError) {
      if (exception.code === 'invalid_login' && requestUrl.startsWith('/auth/google/callback')) {
        res.writeHead(303, { Location: '/?auth=error' });
        res.end();
        return;
      }
      res.writeHead(exception.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code: exception.code, message: exception.message } }));
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = status === 404 ? 'not_found' : 'http_error';
      const message = status === 404 ? 'Recurso não encontrado.' : exception.message;
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: { code, message } }));
      return;
    }

    const err = exception instanceof Error ? exception : new Error(String(exception));
    this.logger.error('request_failed', {
      correlationId: req.correlationId,
      code: 'unavailable',
      method: req.method,
      route: requestUrl.split('?')[0],
      name: err.name,
      message: err.message,
      stack: err.stack
    });
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: {
          code: 'unavailable',
          message: 'Serviço indisponível. Suas alterações não foram confirmadas.'
        }
      })
    );
  }
}
