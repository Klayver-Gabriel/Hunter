import path from 'node:path';
import {
  Module,
  type DynamicModule,
  type MiddlewareConsumer,
  type NestModule
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { ServerResponse } from 'node:http';
import { CoreInfraModule, type CoreInfraModuleOptions } from './shared/infra/infra.module.js';
import { SecurityMiddleware } from './shared/http/security.middleware.js';
import { AppExceptionFilter } from './shared/http/http-exception.filter.js';
import { serveStaticAsset } from './shared/http/static-assets.middleware.js';
import type { RequestWithSession } from './shared/http/http-utils.js';
import { AuthModule, type AuthModuleOptions } from './modules/auth/auth.module.js';
import { EventsModule } from './modules/events/events.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { SystemsModule } from './modules/systems/systems.module.js';
import { SheetsModule } from './modules/sheets/sheets.module.js';
import { CampaignsModule } from './modules/campaigns/campaigns.module.js';
import { ThemesModule } from './modules/themes/themes.module.js';
import { SheetSharesModule } from './modules/sheet-shares/sheet-shares.module.js';

export interface AppModuleOptions extends CoreInfraModuleOptions, AuthModuleOptions {
  webDistRoot?: string;
}

@Module({})
export class AppModule implements NestModule {
  private static webDistRoot = path.resolve(process.cwd(), 'packages/web/dist');

  static forRoot(options: AppModuleOptions): DynamicModule {
    AppModule.webDistRoot =
      options.webDistRoot ?? path.resolve(process.cwd(), 'packages/web/dist');

    return {
      module: AppModule,
      imports: [
        CoreInfraModule.forRoot(options),
        AuthModule.forRoot({
          identity: options.identity,
          authRepository: options.authRepository
        }),
        EventsModule,
        HealthModule,
        SystemsModule,
        SheetsModule,
        CampaignsModule,
        ThemesModule,
        SheetSharesModule
      ],
      providers: [
        SecurityMiddleware,
        { provide: APP_FILTER, useClass: AppExceptionFilter }
      ]
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(SecurityMiddleware).forRoutes('*');
    consumer
      .apply((req: RequestWithSession, res: ServerResponse, next: (err?: unknown) => void) => {
        const pathname = ((req.originalUrl || req.url || '/').split('?')[0]) || '/';
        if (
          pathname.startsWith('/api/') ||
          pathname.startsWith('/auth/') ||
          pathname === '/healthz'
        ) {
          next();
          return;
        }
        void serveStaticAsset(req, res, AppModule.webDistRoot, pathname)
          .then(served => {
            if (!served) next();
          })
          .catch(next);
      })
      .forRoutes('*');
  }
}
