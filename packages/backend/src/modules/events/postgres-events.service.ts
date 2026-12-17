import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import type pg from 'pg';
import { PG_POOL, type EventBusPort } from '../../shared/domain/ports.js';

const CHANNEL = 'hunter_events';

@Injectable()
export class PostgresEventsService implements EventBusPort, OnApplicationShutdown {
  private readonly subscribers = new Map<string, Set<ServerResponse>>();
  private client: pg.PoolClient | null = null;
  private stopped = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly reconnectDelay = 1000;

  constructor(@Inject(PG_POOL) private readonly db: pg.Pool) {}

  private dispatch = (message: pg.Notification): void => {
    if (!message.payload) return;
    let event: { userId?: string; type?: string; id?: string; revision?: number };
    try {
      event = JSON.parse(message.payload) as typeof event;
    } catch {
      return;
    }
    if (!event.userId) return;
    const targets = this.subscribers.get(event.userId);
    if (!targets) return;
    const data = `event: update\ndata: ${JSON.stringify({
      type: event.type,
      id: event.id,
      revision: event.revision
    })}\n\n`;
    for (const response of targets) {
      if (!response.destroyed && !response.writableEnded) response.write(data);
    }
  };

  private scheduleReconnect(): void {
    if (!this.stopped && !this.reconnectTimer) {
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        void this.start();
      }, this.reconnectDelay);
      this.reconnectTimer.unref?.();
    }
  }

  async start(): Promise<void> {
    if (this.stopped || this.client) return;
    let next: pg.PoolClient | undefined;
    try {
      next = await this.db.connect();
      await next.query(`LISTEN ${CHANNEL}`);
      this.client = next;
      next.on('notification', this.dispatch);
      next.on('error', () => {
        if (this.client !== next) return;
        this.client = null;
        next?.release(true);
        this.scheduleReconnect();
      });
    } catch {
      next?.release(true);
      this.scheduleReconnect();
    }
  }

  subscribe(userId: string, response: ServerResponse): () => void {
    const targets = this.subscribers.get(userId) || new Set<ServerResponse>();
    targets.add(response);
    this.subscribers.set(userId, targets);
    response.write('event: sync\ndata: {}\n\n');
    return () => {
      targets.delete(response);
      if (!targets.size) this.subscribers.delete(userId);
    };
  }

  async publishSheet(sheetId: string, revision: number, type = 'sheet.updated'): Promise<void> {
    const { rows } = await this.db.query(
      `SELECT DISTINCT audience.user_id AS "userId" FROM (
          SELECT s.owner_id AS user_id FROM hunter_sheets s WHERE s.id=$1
          UNION
          SELECT c.owner_id FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
            JOIN hunter_sheets s ON s.id=cc.sheet_id WHERE s.id=$1
          UNION
          SELECT m.user_id FROM hunter_campaign_characters cc JOIN hunter_campaign_members m ON m.campaign_id=cc.campaign_id
            JOIN hunter_sheets s ON s.id=cc.sheet_id WHERE s.id=$1
          UNION
          SELECT sh.target_user_id FROM hunter_sheet_shares sh WHERE sh.sheet_id=$1
        ) audience`,
      [sheetId]
    );
    for (const row of rows as Array<{ userId: string }>) {
      await this.db.query('SELECT pg_notify($1, $2)', [
        CHANNEL,
        JSON.stringify({ userId: row.userId, type, id: sheetId, revision })
      ]);
    }
  }

  async publishUser(userId: string, type: string, id: string, revision?: number): Promise<void> {
    await this.db.query('SELECT pg_notify($1, $2)', [
      CHANNEL,
      JSON.stringify({ userId, type, id, revision })
    ]);
  }

  async close(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.client) {
      const active = this.client;
      this.client = null;
      await active.query(`UNLISTEN ${CHANNEL}`).catch(() => {});
      active.release();
    }
    for (const targets of this.subscribers.values()) {
      for (const response of targets) response.end();
    }
    this.subscribers.clear();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.close();
  }
}
