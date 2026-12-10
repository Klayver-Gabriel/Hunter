import { Module } from '@nestjs/common';
import { CAMPAIGN_REPOSITORY_PORT } from '../../shared/domain/ports.js';
import { PostgresCampaignsRepository } from './postgres-campaigns.repository.js';
import { CampaignsService } from './campaigns.service.js';
import { CampaignsController } from './campaigns.controller.js';

@Module({
  controllers: [CampaignsController],
  providers: [
    PostgresCampaignsRepository,
    { provide: CAMPAIGN_REPOSITORY_PORT, useExisting: PostgresCampaignsRepository },
    CampaignsService
  ],
  exports: [CAMPAIGN_REPOSITORY_PORT, CampaignsService]
})
export class CampaignsModule {}
