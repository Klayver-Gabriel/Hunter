import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

export async function serveStaticAsset(
  req: IncomingMessage,
  res: ServerResponse,
  webDistRoot: string,
  pathname: string
): Promise<boolean> {
  if (!req.method || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (decoded === '/') decoded = '/index.html';
  if (
    !/^\/(index\.html|manifest\.json|favicon\.ico|theme-bootstrap\.js|(?:assets|icons|fonts)\/[^\0]+)$/.test(decoded) ||
    decoded.split('/').some(part => part.startsWith('.'))
  ) {
    return false;
  }
  try {
    const resolvedRoot = await realpath(webDistRoot);
    const file = await realpath(path.resolve(resolvedRoot, `.${decoded}`));
    if (file !== resolvedRoot && !file.startsWith(resolvedRoot + path.sep)) return false;
    const body = await readFile(file);
    const contentType = MIME_TYPES[path.extname(file)] || 'application/octet-stream';
    const isBinary =
      contentType.startsWith('image/') ||
      contentType.startsWith('font/') ||
      contentType === 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': isBinary ? contentType : `${contentType}; charset=utf-8`,
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  } catch {
    return false;
  }
}
