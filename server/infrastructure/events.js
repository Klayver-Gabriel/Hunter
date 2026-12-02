const CHANNEL = 'hunter_events';

export function createPostgresEvents(db, { reconnectDelay = 1000 } = {}) {
  const subscribers = new Map();
  let client = null, stopped = false, reconnectTimer = null;

  function dispatch(message) {
    let event;
    try { event = JSON.parse(message.payload); } catch { return; }
    const targets = subscribers.get(event.userId);
    if (!targets) return;
    const data = `event: update\ndata: ${JSON.stringify({ type: event.type, id: event.id, revision: event.revision })}\n\n`;
    for (const response of targets) if (!response.destroyed && !response.writableEnded) response.write(data);
  }

  function scheduleReconnect() {
    if (!stopped && !reconnectTimer) reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, reconnectDelay);
    reconnectTimer?.unref?.();
  }

  async function connect() {
    if (stopped || client) return;
    let next;
    try {
      next = await db.connect();
      await next.query(`LISTEN ${CHANNEL}`);
      client = next;
      next.on('notification', dispatch);
      next.on('error', () => {
        if (client !== next) return;
        client = null;
        next.release(true);
        scheduleReconnect();
      });
    } catch {
      next?.release(true);
      scheduleReconnect();
    }
  }

  return {
    start: connect,
    subscribe(userId, response) {
      const targets = subscribers.get(userId) || new Set();
      targets.add(response); subscribers.set(userId, targets);
      response.write('event: sync\ndata: {}\n\n');
      return () => {
        targets.delete(response);
        if (!targets.size) subscribers.delete(userId);
      };
    },
    async publishSheet(sheetId, revision, type = 'sheet.updated') {
      const { rows } = await db.query(`SELECT DISTINCT audience.user_id AS "userId" FROM (
          SELECT s.owner_id AS user_id FROM hunter_sheets s WHERE s.id=$1
          UNION
          SELECT c.owner_id FROM hunter_campaign_characters cc JOIN hunter_campaigns c ON c.id=cc.campaign_id
            JOIN hunter_sheets s ON s.id=cc.sheet_id WHERE s.id=$1
          UNION
          SELECT m.user_id FROM hunter_campaign_characters cc JOIN hunter_campaign_members m ON m.campaign_id=cc.campaign_id
            JOIN hunter_sheets s ON s.id=cc.sheet_id WHERE s.id=$1
        ) audience`, [sheetId]);
      for (const row of rows) {
        await db.query('SELECT pg_notify($1, $2)', [CHANNEL, JSON.stringify({ userId: row.userId, type, id: sheetId, revision })]);
      }
    },
    async close() {
      stopped = true;
      clearTimeout(reconnectTimer);
      if (client) { const active = client; client = null; await active.query(`UNLISTEN ${CHANNEL}`).catch(() => {}); active.release(); }
      for (const targets of subscribers.values()) for (const response of targets) response.end();
      subscribers.clear();
    }
  };
}
