import { Controller, Get, Inject, Req, Res, UseGuards } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import {
  AUTH_REPOSITORY_PORT,
  EVENT_BUS_PORT,
  type AuthRepositoryPort,
  type EventBusPort
} from '../../shared/domain/ports.js';
import { hash } from '../../shared/infra/documents.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import type { RequestWithSession } from '../../shared/http/http-utils.js';

@Controller('api/events')
export class EventsController {
  constructor(
    @Inject(EVENT_BUS_PORT) private readonly events: EventBusPort,
    @Inject(AUTH_REPOSITORY_PORT) private readonly authRepo: AuthRepositoryPort
  ) {}

  @Get()
  @UseGuards(SessionGuard)
  stream(@Req() req: RequestWithSession, @Res() res: ServerResponse): void {
    const session = req.sessionUser!;
    const token = req.sessionToken!;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders?.();
    const unsubscribe = this.events.subscribe(session.id, res);
    let closed = false;
    let checking = false;
    const cleanup = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
    };
    const heartbeat = setInterval(() => {
      if (checking || closed) return;
      checking = true;
      void (async () => {
        try {
          const active = await this.authRepo.getSession(hash(token));
          if (!active || active.id !== session.id) {
            res.write('event: auth-expired\ndata: {}\n\n');
            res.end();
          } else {
            res.write(': keep-alive\n\n');
          }
        } catch {
          res.end();
        } finally {
          checking = false;
        }
      })();
    }, 15000);
    heartbeat.unref?.();
    res.on('close', cleanup);
  }
}
