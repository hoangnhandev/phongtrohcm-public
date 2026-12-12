/* global process, console, Buffer, URL, fetch, AbortSignal */
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 8791);
const HOST = process.env.HOST ?? '127.0.0.1';
const SECRET = process.env.ZALO_RELAY_SECRET ?? '';

if (!SECRET || SECRET.length < 16) {
  console.error('ZALO_RELAY_SECRET must be set (at least 16 chars).');
  process.exit(1);
}

const secretBuf = Buffer.from(SECRET, 'utf8');

function isAuthorized(headerVal) {
  if (typeof headerVal !== 'string') return false;
  const candidate = Buffer.from(headerVal, 'utf8');
  if (candidate.length !== secretBuf.length) return false;
  return timingSafeEqual(candidate, secretBuf);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

const server = createServer(async (req, res) => {
  try {
    if (!isAuthorized(req.headers['x-zalo-relay-secret'])) {
      sendJson(res, 401, { error: 'UNAUTHORIZED' });
      return;
    }

    const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v2.0/me') {
      const accessToken = req.headers['access_token'];
      if (typeof accessToken !== 'string' || !accessToken.trim()) {
        sendJson(res, 400, { error: 'MISSING_ACCESS_TOKEN' });
        return;
      }

      const upstream = await fetch('https://graph.zalo.me/v2.0/me?fields=id,name,picture', {
        method: 'GET',
        headers: { access_token: accessToken },
        signal: AbortSignal.timeout(8000),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') ?? 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(text);
      return;
    }

    sendJson(res, 404, { error: 'NOT_FOUND' });
  } catch (err) {
    console.error('zalo-relay error:', err instanceof Error ? err.message : String(err));
    sendJson(res, 502, { error: 'UPSTREAM_ERROR' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`phongtrohcm zalo-relay listening on http://${HOST}:${PORT}`);
});
