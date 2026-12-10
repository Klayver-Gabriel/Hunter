import { Global, Module } from '@nestjs/common';
import { EVENT_BUS_PORT } from '../../shared/domain/ports.js';
import { PostgresEventsService } from './postgres-events.service.js';
import { EventsController } from './events.controller.js';

@Global()
@Module({
  controllers: [EventsController],
  providers: [
    PostgresEventsService,
    { provide: EVENT_BUS_PORT, useExisting: PostgresEventsService }
  ],
  exports: [EVENT_BUS_PORT, PostgresEventsService]
})
export class EventsModule {}
