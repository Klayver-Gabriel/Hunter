import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { APP_CONFIG } from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import { readJsonBody, type RequestWithSession } from '../../shared/http/http-utils.js';
import { ThemesService } from './themes.service.js';

@Controller('api')
export class ThemesController {
  constructor(
    @Inject(ThemesService) private readonly themes: ThemesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  @Get('shared-themes/:shareId')
  getShared(@Param('shareId') shareId: string): Promise<unknown> {
    return this.themes.getShared(shareId);
  }

  @Get('themes')
  @UseGuards(SessionGuard)
  list(@Req() req: RequestWithSession): Promise<unknown> {
    return this.themes.list(req.sessionUser!.id);
  }

  @Put('themes/preferences')
  @UseGuards(SessionGuard)
  async savePreferences(@Req() req: RequestWithSession): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.themes.savePreferences(req.sessionUser!.id, body);
  }

  @Get('themes/share')
  @UseGuards(SessionGuard)
  async listShared(@Req() req: RequestWithSession): Promise<{ shares: unknown[] }> {
    return { shares: await this.themes.listShared(req.sessionUser!.id) };
  }

  @Post('themes/share')
  @HttpCode(201)
  @UseGuards(SessionGuard)
  async share(@Req() req: RequestWithSession): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.themes.share(req.sessionUser!.id, body);
  }

  @Delete('themes/share/:shareId')
  @UseGuards(SessionGuard)
  async revokeShare(
    @Req() req: RequestWithSession,
    @Param('shareId') shareId: string
  ): Promise<{ ok: true }> {
    await readJsonBody(req, this.config.bodyLimit);
    return this.themes.revokeShare(req.sessionUser!.id, shareId);
  }

  @Put('themes/:id')
  @UseGuards(SessionGuard)
  async save(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.themes.save(req.sessionUser!.id, { ...body, id });
  }

  @Delete('themes/:id')
  @UseGuards(SessionGuard)
  async remove(@Req() req: RequestWithSession, @Param('id') id: string): Promise<{ ok: true }> {
    await readJsonBody(req, this.config.bodyLimit);
    return this.themes.remove(req.sessionUser!.id, id);
  }
}
