import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { APP_CONFIG } from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import { readJsonBody, type RequestWithSession } from '../../shared/http/http-utils.js';
import { CampaignsService } from './campaigns.service.js';

@Controller('api')
@UseGuards(SessionGuard)
export class CampaignsController {
  constructor(
    @Inject(CampaignsService) private readonly campaigns: CampaignsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  @Get('campaigns')
  list(@Req() req: RequestWithSession): Promise<unknown> {
    return this.campaigns.list(req.sessionUser!.id);
  }

  @Post('campaigns')
  @HttpCode(201)
  async create(@Req() req: RequestWithSession): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.campaigns.create(req.sessionUser!.id, body);
  }

  @Post('campaign-invites/:token/request')
  @HttpCode(200)
  async requestJoin(@Req() req: RequestWithSession, @Param('token') token: string): Promise<unknown> {
    await readJsonBody(req, this.config.bodyLimit);
    return this.campaigns.requestJoin(req.sessionUser!.id, token);
  }

  @Get('campaigns/:id')
  get(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    return this.campaigns.get(req.sessionUser!.id, id);
  }

  @Delete('campaigns/:id')
  remove(@Req() req: RequestWithSession, @Param('id') id: string): Promise<{ ok: true }> {
    return this.campaigns.remove(req.sessionUser!.id, id);
  }

  @Post('campaigns/:id/invite')
  @HttpCode(200)
  async rotateInvite(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    await readJsonBody(req, this.config.bodyLimit);
    return this.campaigns.rotateInvite(req.sessionUser!.id, id);
  }

  @Post('campaigns/:id/requests/:requestId')
  @HttpCode(200)
  async decideRequest(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('requestId') requestId: string
  ): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.campaigns.decideRequest(req.sessionUser!.id, id, requestId, body.decision);
  }

  @Post('campaigns/:id/characters/:sheetId')
  @HttpCode(200)
  async linkCharacter(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('sheetId') sheetId: string
  ): Promise<{ ok: true }> {
    await readJsonBody(req, this.config.bodyLimit);
    return this.campaigns.linkCharacter(req.sessionUser!.id, id, sheetId);
  }

  @Delete('campaigns/:id/characters/:sheetId')
  unlinkCharacter(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('sheetId') sheetId: string
  ): Promise<{ ok: true }> {
    return this.campaigns.unlinkCharacter(req.sessionUser!.id, id, sheetId);
  }

  @Delete('campaigns/:id/members/:memberId')
  removeMember(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('memberId') memberId: string
  ): Promise<{ ok: true }> {
    if (memberId === 'me') return this.campaigns.leave(req.sessionUser!.id, id);
    return this.campaigns.removeMember(req.sessionUser!.id, id, memberId);
  }
}
