import { Module } from '@nestjs/common';
import { THEME_REPOSITORY_PORT } from '../../shared/domain/ports.js';
import { PostgresThemesRepository } from './postgres-themes.repository.js';
import { ThemesService } from './themes.service.js';
import { ThemesController } from './themes.controller.js';

@Module({
  controllers: [ThemesController],
  providers: [
    PostgresThemesRepository,
    { provide: THEME_REPOSITORY_PORT, useExisting: PostgresThemesRepository },
    ThemesService
  ],
  exports: [THEME_REPOSITORY_PORT, ThemesService]
})
export class ThemesModule {}
