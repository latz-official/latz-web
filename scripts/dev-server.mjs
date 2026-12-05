// 로컬 개발 서버: 정적 파일 + /api/* 서버 함수 (Vercel 웹 표준 핸들러를 그대로 부름).
// 배포에는 쓰이지 않는다. 사용:
//   supabase start
//   eval "$(supabase status -o env | grep -E '^(API_URL|SECRET_KEY)=')"
//   SUPABASE_URL=$API_URL SUPABASE_SECRET_KEY=$SECRET_KEY node scripts/dev-server.mjs
// 브라우저에서 로컬 Supabase 를 쓰려면 http://localhost:3000/?dev_supabase=local 로 한 번 열면 된다
// (assets/js/config.js 가 localhost 에서만 받아들임). 값은 /__dev/supabase 가 알려 줌(로컬 공개 키만).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml' };

async function serveApi(req, res, pathname) {
  const file = join(ROOT, normalize(pathname).replace(/^\/+/, '') + '.js');
  if (!file.startsWith(join(ROOT, 'api')) || /\/_/.test(pathname)) { res.writeHead(404).end(); return; }
  let mod;
  try { mod = await import(pathToFileURL(file).href + `?t=${(await stat(file)).mtimeMs}`); } catch { res.writeHead(404).end(); return; }
  const fn = mod[req.method];
  if (typeof fn !== 'function') { res.writeHead(405).end(); return; }
  const chunks = []; for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  headers.set('x-forwarded-for', req.socket.remoteAddress || '127.0.0.1');
  const request = new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  const out = await fn(request);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}

// 점 파일(.env.local 등)·사이트로 서비스하지 않는 폴더는 로컬에서도 내주지 않는다 (.vercelignore 와 같은 기준)
const HIDDEN = /(^|\/)\.|^\/(supabase|tests|tools|scripts|node_modules)(\/|$)/;

async function serveStatic(res, pathname) {
  let dec; try { dec = decodeURIComponent(pathname); } catch { res.writeHead(400).end(); return; }
  if (HIDDEN.test(normalize(dec).replace(/\\/g, '/').toLowerCase())) { res.writeHead(404, { 'content-type': 'text/plain' }).end('404'); return; }
  let p = join(ROOT, normalize(decodeURIComponent(pathname)));
  if (!p.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    let s = await stat(p);
    if (s.isDirectory()) { p = join(p, 'index.html'); s = await stat(p); }
  } catch {
    try { p = join(p, 'index.html'); await stat(p); } catch { res.writeHead(404, { 'content-type': 'text/plain' }).end('404'); return; }
  }
  res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(await readFile(p));
}

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (pathname === '/__dev/supabase') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ url: process.env.SUPABASE_URL || null, key: process.env.SUPABASE_PUBLISHABLE_KEY || null }));
      return;
    }
    if (pathname.startsWith('/api/')) return await serveApi(req, res, pathname);
    return await serveStatic(res, pathname);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`dev server http://localhost:${PORT}`));
