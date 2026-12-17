import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
  Res,
  UseGuards
} from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppError } from '../../shared/domain/errors.js';
import {
  APP_CONFIG,
  AUTH_REPOSITORY_PORT,
  type AuthRepositoryPort
} from '../../shared/domain/ports.js';
import type { AppConfig } from '../../shared/config/env.config.js';
import { hash } from '../../shared/infra/documents.js';
import { SessionGuard } from '../../shared/http/session.guard.js';
import {
  parseCookies,
  readJsonBody,
  sessionCookieName,
  validToken,
  type RequestWithSession
} from '../../shared/http/http-utils.js';
import { SheetSharesService } from './sheet-shares.service.js';

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function assertUuid(id: string): string {
  if (!UUID_PATTERN.test(id)) throw new AppError(404, 'not_found', 'Recurso não encontrado.');
  return id;
}

@Controller()
export class SheetSharesController {
  constructor(
    @Inject(SheetSharesService) private readonly shares: SheetSharesService,
    @Inject(AUTH_REPOSITORY_PORT) private readonly authRepo: AuthRepositoryPort,
    @Inject(APP_CONFIG) private readonly config: AppConfig
  ) {}

  private async hasActiveSession(req: RequestWithSession): Promise<boolean> {
    const jar = parseCookies(req);
    const token = jar[sessionCookieName(this.config.secure)];
    if (!validToken(token)) return false;
    const session = await this.authRepo.getSession(hash(token));
    return Boolean(session);
  }

  @Get('api/sheets/:id/shares')
  @UseGuards(SessionGuard)
  async getOverview(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    return this.shares.getOverview(req.sessionUser!.id, assertUuid(id));
  }

  @Put('api/sheets/:id/shares')
  @UseGuards(SessionGuard)
  async upsertCampaignShare(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.shares.upsertCampaignShare(req.sessionUser!.id, assertUuid(id), body);
  }

  @Delete('api/sheets/:id/shares/:shareId')
  @UseGuards(SessionGuard)
  async revokeCampaignShare(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('shareId') shareId: string
  ): Promise<{ ok: true }> {
    await this.shares.revokeCampaignShare(req.sessionUser!.id, assertUuid(id), assertUuid(shareId));
    return { ok: true };
  }

  @Post('api/sheets/:id/share-links')
  @UseGuards(SessionGuard)
  @HttpCode(201)
  async createLink(@Req() req: RequestWithSession, @Param('id') id: string): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.shares.createLink(req.sessionUser!.id, assertUuid(id), body);
  }

  @Patch('api/sheets/:id/share-links/:linkId')
  @UseGuards(SessionGuard)
  async updateLink(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('linkId') linkId: string
  ): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.shares.updateLink(req.sessionUser!.id, assertUuid(id), assertUuid(linkId), body);
  }

  @Delete('api/sheets/:id/share-links/:linkId')
  @UseGuards(SessionGuard)
  async revokeLink(
    @Req() req: RequestWithSession,
    @Param('id') id: string,
    @Param('linkId') linkId: string
  ): Promise<{ ok: true }> {
    await this.shares.revokeLink(req.sessionUser!.id, assertUuid(id), assertUuid(linkId));
    return { ok: true };
  }

  @Get('api/shared-sheets/:token')
  async getSharedByToken(
    @Req() req: RequestWithSession,
    @Param('token') token: string
  ): Promise<unknown> {
    const authenticated = await this.hasActiveSession(req);
    return this.shares.getSharedByToken(token, authenticated);
  }

  @Get('api/shared-sheets/:token/portrait')
  async getSharedPortraitByToken(
    @Req() req: RequestWithSession,
    @Param('token') token: string,
    @Res() res: ServerResponse
  ): Promise<void> {
    const authenticated = await this.hasActiveSession(req);
    const photo = await this.shares.getSharedPortraitByToken(token, authenticated);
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

  @Put('api/shared-sheets/:token')
  @UseGuards(SessionGuard)
  async updateSharedByToken(
    @Req() req: RequestWithSession,
    @Param('token') token: string
  ): Promise<unknown> {
    const body = await readJsonBody(req, this.config.bodyLimit);
    return this.shares.updateSharedByToken(token, body);
  }
}
