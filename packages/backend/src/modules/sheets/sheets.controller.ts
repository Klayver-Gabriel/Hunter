import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppError } from '../../shared/domain/errors.js';
import { APP_CONFIG } from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import { readJsonBody, type RequestWithSession } from '../../shared/http/http-utils.js';
import { SheetsService } from './sheets.service.js';

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function assertUuid(id: string): string {
  if (!UUID_PATTERN.test(id)) throw new AppError(404, 'not_found', 'Recurso não encontrado.');
  return id;
}

@Controller('api/sheets')
@UseGuards(SessionGuard)
export class SheetsController {
  constructor(
    @Inject(SheetsService) private readonly sheets: SheetsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  @Get()
  async list(@Req() req: RequestWithSession): Promise<{ sheets: unknown[] }> {
    return { sheets: await this.sheets.list(req.sessionUser!.id) };
  }

  @Get('shared')
  async listShared(@Req() req: RequestWithSession): Promise<{ sheets: unknown[] }> {
    return { sheets: await this.sheets.listShared(req.sessionUser!.id) };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: RequestWithSession): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.sheets.create(req.sessionUser!.id, body, req.correlationId);
  }

  @Get(':id/portrait')
  async portrait(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Res() res: ServerResponse
  ): Promise<void> {
    assertUuid(id);
    const photo = await this.sheets.portrait(req.sessionUser!.id, id);
    if (!photo) {
      res.writeHead(204);
      res.end();
      return;
    }
    const image = photo.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!image) throw new AppError(404, 'not_found', 'Retrato não encontrado.');
    const buf = Buffer.from(image[1]!, 'base64');
    res.writeHead(200, {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'private, max-age=60',
      'Content-Length': buf.length
    });
    res.end(buf);
  }

  @Get(':id')
  async get(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    return this.sheets.get(req.sessionUser!.id, assertUuid(id));
  }

  @Put(':id')
  async update(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.sheets.update(req.sessionUser!.id, assertUuid(id), body, req.correlationId);
  }

  @Post(':id/rolls')
  @HttpCode(201)
  async broadcastRoll(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.sheets.broadcastRoll(req.sessionUser!, assertUuid(id), body);
  }

  @Delete(':id')
  async remove(@Req() req: RequestWithSession, @Param('id') id: string): Promise<{ ok: true }> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    await this.sheets.remove(req.sessionUser!.id, assertUuid(id), body, req.correlationId);
    return { ok: true };
  }
}
