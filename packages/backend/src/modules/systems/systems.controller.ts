import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { APP_CONFIG } from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import { readJsonBody, type RequestWithSession } from '../../shared/http/http-utils.js';
import { SystemsService } from './systems.service.js';

@Controller('api/systems')
@UseGuards(SessionGuard)
export class SystemsController {
  constructor(
    @Inject(SystemsService) private readonly systems: SystemsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  @Get()
  async list(@Req() req: RequestWithSession): Promise<{ systems: unknown[] }> {
    return { systems: await this.systems.list(req.sessionUser!.id) };
  }

  @Post()
  @HttpCode(201)
  async create(@Req() req: RequestWithSession): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.systems.create(req.sessionUser!.id, body);
  }

  @Put(':id')
  async update(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.systems.update(req.sessionUser!.id, id, body);
  }

  @Delete(':id')
  async remove(@Req() req: RequestWithSession, @Param('id') id: string): Promise<{ ok: true }> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    await this.systems.remove(req.sessionUser!.id, id, body);
    return { ok: true };
  }
}
