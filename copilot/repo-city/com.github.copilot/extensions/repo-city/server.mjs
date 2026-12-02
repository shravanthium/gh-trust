// Local web server for one Repo City canvas. Bound to 127.0.0.1, guarded by a per-instance token,
// a Host check (against DNS rebinding) and a strict Content-Security-Policy.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {join, normalize, dirname, extname} from 'node:path';
import {fileURLToPath} from 'node:url';

const UI_DIR = join(dirname(fileURLToPath(import.meta.url)), 'ui');
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8'};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'";

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
const sendJson = (res, status, body) => { res.writeHead(status, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}); res.end(JSON.stringify(body)); };

export async function startServer({getModel, onRefresh}) {
  const token = randomBytes(24).toString('hex');
  const clients = new Set();
  let port = 0;
  const server = createServer(async (req, res) => {
    try {
      const host = `127.0.0.1:${port}`;
      if (req.headers.host !== host) return sendJson(res, 421, {error: 'Invalid host'});
      const url = new URL(req.url, `http://${host}`), path = url.pathname;
      if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
        const html = (await readFile(join(UI_DIR, 'index.html'), 'utf8')).replace('__CANVAS_TOKEN__', token);
        res.writeHead(200, {'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store', 'Content-Security-Policy': CSP, 'Referrer-Policy': 'no-referrer'});
        return res.end(html);
      }
      if (req.method === 'GET' && !path.startsWith('/api/') && path !== '/events') {
        const rel = normalize(path).replace(/^([/\\])+/, '');
        if (rel.includes('..') || !TYPES[extname(rel)]) return sendJson(res, 404, {error: 'Not found'});
        res.writeHead(200, {'Content-Type': TYPES[extname(rel)], 'Cache-Control': 'no-store'});
        return res.end(await readFile(join(UI_DIR, rel)));
      }
      const presented = path === '/events' ? url.searchParams.get('token') : req.headers['x-canvas-token'];
      if (!safeEqual(presented, token)) return sendJson(res, 403, {error: 'Forbidden'});
      if (req.method === 'POST' && req.headers.origin && req.headers.origin !== `http://${host}`) return sendJson(res, 403, {error: 'Bad origin'});
      if (req.method === 'GET' && path === '/events') {
        res.writeHead(200, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive'});
        res.write(': connected\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
      }
      if (req.method === 'GET' && path === '/api/model') {
        try { return sendJson(res, 200, await getModel()); } catch (e) { return sendJson(res, 502, {error: e.message}); }
      }
      if (req.method === 'POST' && path === '/api/refresh') { onRefresh(); return sendJson(res, 200, {ok: true}); }
      return sendJson(res, 404, {error: 'Not found'});
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, {error: e.message}); else res.end();
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const heartbeat = setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25_000);
  heartbeat.unref?.();
  return {
    url: `http://127.0.0.1:${port}/`,
    send(event, data) { for (const c of clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); },
    async close() { clearInterval(heartbeat); for (const c of clients) c.end(); clients.clear(); await new Promise(r => server.close(() => r())); },
  };
}
