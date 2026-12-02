import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { AppError } from '../domain/errors.js';
import { serveStatic } from './static.js';

const random = () => randomBytes(32).toString('base64url');
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const validToken = value => typeof value === 'string' && /^[\w-]{43}$/.test(value);
function cookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').map(item => { const i = item.indexOf('='); return [item.slice(0, i).trim(), item.slice(i + 1)]; }));
}
async function readBody(req, limit) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new AppError(415, 'content_type', 'Envie JSON.');
  if (Number(req.headers['content-length']) > limit) throw new AppError(413, 'too_large', 'Ficha excede o limite de tamanho.');
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw new AppError(413, 'too_large', 'Ficha excede o limite de tamanho.'); chunks.push(chunk); }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error('Invalid body');
    return body;
  } catch { throw new AppError(400, 'invalid_json', 'JSON inválido.'); }
}
export function clientIp(req, trusted) {
  const peer = req.socket.remoteAddress || 'unknown';
  if (!trusted.includes(peer)) return peer;
  // The trusted ingress supplies the client IP as the final X-Forwarded-For entry.
  const forwarded = req.headers['x-forwarded-for']?.split(',').at(-1)?.trim();
  return forwarded && isIP(forwarded) ? forwarded : peer;
}
export function createHandler({ config, sheets, systems, campaigns, themes, events, auth, identity, limiter, hash, health, root = process.cwd(), logger = console }) {
  const sessionName = config.secure ? '__Host-hunter_session' : 'hunter_session';
  const flowName = config.secure ? '__Host-hunter_flow' : 'hunter_flow';
  const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${config.secure ? '; Secure' : ''}`;
  function json(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)); }
  function redirect(res, url) { res.writeHead(303, { Location: url }); res.end(); }
  async function consume(res, group, principal, limit) {
    const result = await limiter.consume(hash(`${group}:${principal}`), limit, 60);
    if (!result.allowed) { res.setHeader('Retry-After', result.retryAfter); throw new AppError(429, 'rate_limited', 'Muitas requisições. Aguarde e tente novamente.'); }
  }
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (config.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      if (!req.url.startsWith('/') || req.url.startsWith('//')) throw new AppError(400, 'invalid_url', 'URL inválida.');
      const url = new URL(req.url, config.publicUrl), route = url.pathname, ip = clientIp(req, config.trustedProxies);
      const jar = cookies(req), token = jar[sessionName];
      if (route === '/healthz' && req.method === 'GET') { await health(); return json(res, 200, { ok: true }); }
      if (route === '/auth/google' && req.method === 'GET') {
        await consume(res, 'auth-start', ip, config.limits.authStart);
        const flow = await identity.start(), flowToken = random();
        await auth.putFlow(hash(flowToken), { state: flow.state, nonce: flow.nonce, verifier: flow.verifier });
        res.setHeader('Set-Cookie', cookie(flowName, flowToken, 600)); return redirect(res, flow.url);
      }
      if (route === '/auth/google/callback' && req.method === 'GET') {
        await consume(res, 'auth-callback', ip, config.limits.authCallback);
        const flow = validToken(jar[flowName]) ? await auth.takeFlow(hash(jar[flowName])) : null;
        res.setHeader('Set-Cookie', cookie(flowName, '', 0));
        if (!flow) throw new AppError(401, 'invalid_login', 'Login inválido ou expirado. Tente novamente.');
        const person = await identity.finish(new URL(config.callbackUrl + url.search), flow);
        const nextToken = random(), csrf = random();
        if (validToken(token)) await auth.revokeSession(hash(token));
        await auth.createSession(hash(nextToken), csrf, person, config.sessionSeconds);
        res.setHeader('Set-Cookie', [cookie(flowName, '', 0), cookie(sessionName, nextToken, config.sessionSeconds)]);
        return redirect(res, '/?auth=complete');
      }
      if (route.startsWith('/api/')) {
        if (req.headers.origin && req.headers.origin !== config.publicUrl) throw new AppError(403, 'origin', 'Origem não permitida.');
        const group = req.method === 'GET' ? 'read' : req.method === 'PUT' ? 'save' : 'mutation';
        await consume(res, `${group}-ip`, ip, config.limits[group] * 5);
        const sharedThemeMatch = route.match(/^\/api\/shared-themes\/([A-Za-z0-9_-]{16,64})$/);
        if (themes && sharedThemeMatch && req.method === 'GET') {
          return json(res, 200, await themes.getShared(sharedThemeMatch[1]));
        }
        const session = validToken(token) ? await auth.getSession(hash(token)) : null;
        if (route === '/api/session' && req.method === 'GET') return json(res, 200, { enabled: true, user: session ? { id: session.id, name: session.name } : null, csrf: session?.csrf });
        if (!session) throw new AppError(401, 'session_expired', 'Entre com Google para continuar. Sua edição permanece na memória.');
        await consume(res, group, session.id, config.limits[group]);
        if ((req.headers['x-account-id'] && req.headers['x-account-id'] !== session.id)
          || (req.method !== 'GET' && req.headers['x-account-id'] !== session.id)) throw new AppError(409, 'account_changed', 'A conta mudou. A edição anterior não será enviada para outra conta.');
        if (req.method !== 'GET' && (req.headers.origin !== config.publicUrl || !equal(req.headers['x-csrf-token'], session.csrf))) throw new AppError(403, 'csrf', 'Sessão de edição inválida. Entre novamente.');
        if (route === '/api/events' && req.method === 'GET' && events) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
          res.flushHeaders?.();
          const unsubscribe = events.subscribe(session.id, res);
          let closed = false, checking = false;
          const cleanup = () => { if (closed) return; closed = true; clearInterval(heartbeat); unsubscribe(); };
          const heartbeat = setInterval(async () => {
            if (checking || closed) return;
            checking = true;
            try {
              const active = await auth.getSession(hash(token));
              if (!active || active.id !== session.id) { res.write('event: auth-expired\ndata: {}\n\n'); res.end(); }
              else res.write(': keep-alive\n\n');
            } catch { res.end(); }
            finally { checking = false; }
          }, 15000);
          heartbeat.unref?.();
          res.on('close', cleanup);
          return;
        }
        if (route === '/api/logout' && req.method === 'POST') {
          await auth.revokeSession(hash(token)); res.setHeader('Set-Cookie', cookie(sessionName, '', 0)); return json(res, 200, { ok: true });
        }
        if (route === '/api/systems' && req.method === 'GET') return json(res, 200, { systems: await systems.list(session.id) });
        if (route === '/api/systems' && req.method === 'POST') return json(res, 201, await systems.create(session.id, await readBody(req, config.bodyLimit)));
        const systemMatch = route.match(/^\/api\/systems\/([a-zA-Z0-9_-]{1,100})$/);
        if (systemMatch) {
          if (req.method === 'PUT') return json(res, 200, await systems.update(session.id, systemMatch[1], await readBody(req, config.bodyLimit)));
          if (req.method === 'DELETE') { await systems.remove(session.id, systemMatch[1], await readBody(req, config.bodyLimit)); return json(res, 200, { ok: true }); }
        }
        if (route === '/api/sheets' && req.method === 'GET') return json(res, 200, { sheets: await sheets.list(session.id) });
        if (route === '/api/sheets' && req.method === 'POST') return json(res, 201, await sheets.create(session.id, await readBody(req, config.bodyLimit)));
        if (themes && route === '/api/themes' && req.method === 'GET') return json(res, 200, await themes.list(session.id));
        if (themes && route === '/api/themes/preferences' && req.method === 'PUT') return json(res, 200, await themes.savePreferences(session.id, await readBody(req, config.bodyLimit)));
        if (themes && route === '/api/themes/share' && req.method === 'GET') return json(res, 200, { shares: await themes.listShared(session.id) });
        if (themes && route === '/api/themes/share' && req.method === 'POST') return json(res, 201, await themes.share(session.id, await readBody(req, config.bodyLimit)));
        const themeShareMatch = route.match(/^\/api\/themes\/share\/([A-Za-z0-9_-]{16,64})$/);
        if (themes && themeShareMatch && req.method === 'DELETE') {
          await readBody(req, config.bodyLimit);
          await themes.revokeShare(session.id, themeShareMatch[1]);
          return json(res, 200, { ok: true });
        }
        const themeMatch = route.match(/^\/api\/themes\/([a-zA-Z0-9_-]{1,100})$/);
        if (themes && themeMatch) {
          if (req.method === 'PUT') return json(res, 200, await themes.save(session.id, { ...(await readBody(req, config.bodyLimit)), id: themeMatch[1] }));
          if (req.method === 'DELETE') { await readBody(req, config.bodyLimit); await themes.remove(session.id, themeMatch[1]); return json(res, 200, { ok: true }); }
        }
        if (campaigns && route === '/api/campaigns' && req.method === 'GET') return json(res, 200, await campaigns.list(session.id));
        if (campaigns && route === '/api/campaigns' && req.method === 'POST') return json(res, 201, await campaigns.create(session.id, await readBody(req, config.bodyLimit)));
        const inviteRequest = route.match(/^\/api\/campaign-invites\/([A-Za-z0-9_-]{43})\/request$/);
        if (campaigns && inviteRequest && req.method === 'POST') {
          await readBody(req, config.bodyLimit);
          return json(res, 200, await campaigns.requestJoin(session.id, inviteRequest[1]));
        }
        const campaignMatch = route.match(/^\/api\/campaigns\/([a-f0-9-]{36})(?:\/(invite|requests\/[a-f0-9-]{36}|characters\/[a-f0-9-]{36}|members\/(?:me|[a-f0-9-]{36})))?$/i);
        if (campaigns && campaignMatch) {
          const [, campaignId, action] = campaignMatch;
          if (!action && req.method === 'GET') return json(res, 200, await campaigns.get(session.id, campaignId));
          if (!action && req.method === 'DELETE') { await campaigns.remove(session.id, campaignId); return json(res, 200, { ok: true }); }
          if (action === 'invite' && req.method === 'POST') {
            await readBody(req, config.bodyLimit);
            return json(res, 200, await campaigns.rotateInvite(session.id, campaignId));
          }
          if (action?.startsWith('requests/') && req.method === 'POST') {
            return json(res, 200, await campaigns.decideRequest(session.id, campaignId, action.slice('requests/'.length), (await readBody(req, config.bodyLimit)).decision));
          }
          if (action?.startsWith('characters/')) {
            const sheetId = action.slice('characters/'.length);
            if (req.method === 'POST') {
              await readBody(req, config.bodyLimit);
              return json(res, 200, await campaigns.linkCharacter(session.id, campaignId, sheetId));
            }
            if (req.method === 'DELETE') { await campaigns.unlinkCharacter(session.id, campaignId, sheetId); return json(res, 200, { ok: true }); }
          }
          if (action?.startsWith('members/') && req.method === 'DELETE') {
            const memberId = action.slice('members/'.length);
            if (memberId === 'me') { await campaigns.leave(session.id, campaignId); return json(res, 200, { ok: true }); }
            await campaigns.removeMember(session.id, campaignId, memberId); return json(res, 200, { ok: true });
          }
        }
        const portraitMatch = route.match(/^\/api\/sheets\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\/portrait$/i);
        if (portraitMatch && req.method === 'GET') {
          const photo = await sheets.portrait(session.id, portraitMatch[1]);
          if (!photo) { res.writeHead(204); return res.end(); }
          const image = photo.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
          if (!image) throw new AppError(404, 'not_found', 'Retrato não encontrado.');
          res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=60', 'Content-Length': Buffer.from(image[1], 'base64').length });
          return res.end(Buffer.from(image[1], 'base64'));
        }
        const match = route.match(/^\/api\/sheets\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i);
        if (match) {
          if (req.method === 'GET') return json(res, 200, await sheets.get(session.id, match[1]));
          if (req.method === 'PUT') return json(res, 200, await sheets.update(session.id, match[1], await readBody(req, config.bodyLimit)));
          if (req.method === 'DELETE') { await sheets.remove(session.id, match[1], await readBody(req, config.bodyLimit)); return json(res, 200, { ok: true }); }
        }
      } else if (await serveStatic(req, res, root, route)) return;
      throw new AppError(404, 'not_found', 'Recurso não encontrado.');
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
      const known = error instanceof AppError;
      if (known && error.code === 'invalid_login' && req.url.startsWith('/auth/google/callback')) return redirect(res, '/?auth=error');
if (!known) logger.error('request_failed', {
  code: 'unavailable',
  method: req.method,
  route: req.url.split('?')[0],
  name: error?.name,
  message: error?.message,
  stack: error?.stack,
});      json(res, known ? error.status : 503, { error: { code: known ? error.code : 'unavailable', message: known ? error.message : 'Serviço indisponível. Suas alterações não foram confirmadas.' } });
    }
  };
}
