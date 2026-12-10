import { randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { IncomingMessage } from 'node:http';
import { AppError } from '../domain/errors.js';
import type { SessionUser } from '../domain/ports.js';

export interface RequestWithSession extends IncomingMessage {
  url: string;
  originalUrl?: string;
  method: string;
  headers: IncomingMessage['headers'];
  sessionUser?: SessionUser;
  sessionToken?: string;
  correlationId?: string;
  clientIp?: string;
  params?: Record<string, string>;
  query?: Record<string, string | string[] | undefined>;
}

export const randomToken = (): string => randomBytes(32).toString('base64url');

export const safeEqual = (a: unknown, b: unknown): boolean =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const validToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{43}$/.test(value);

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of (req.headers.cookie || '').split(';')) {
    const idx = item.indexOf('=');
    if (idx < 0) continue;
    const key = item.slice(0, idx).trim();
    if (key) result[key] = item.slice(idx + 1);
  }
  return result;
}

export function formatCookie(name: string, value: string, seconds: number, secure: boolean): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`;
}

export function clientIp(req: IncomingMessage, trusted: readonly string[]): string {
  const peer = req.socket?.remoteAddress || 'unknown';
  if (!trusted.includes(peer)) return peer;
  const header = req.headers['x-forwarded-for'];
  const raw = Array.isArray(header) ? header[header.length - 1] : header;
  const forwarded = raw?.split(',').at(-1)?.trim();
  return forwarded && isIP(forwarded) ? forwarded : peer;
}

export async function readJsonBody(
  req: IncomingMessage,
  limit: number
): Promise<Record<string, unknown>> {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    throw new AppError(415, 'content_type', 'Envie JSON.');
  }
  if (Number(req.headers['content-length']) > limit) {
    throw new AppError(413, 'too_large', 'Ficha excede o limite de tamanho.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > limit) throw new AppError(413, 'too_large', 'Ficha excede o limite de tamanho.');
    chunks.push(buf);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Invalid body');
    }
    return body as Record<string, unknown>;
  } catch {
    throw new AppError(400, 'invalid_json', 'JSON inválido.');
  }
}

export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-hunter_session' : 'hunter_session';
}

export function flowCookieName(secure: boolean): string {
  return secure ? '__Host-hunter_flow' : 'hunter_flow';
}
