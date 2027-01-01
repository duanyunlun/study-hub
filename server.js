'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const firebaseConfig = require('./firebase-applet-config.json');

const ROOT = path.resolve(__dirname);
const DIST_ROOT = path.resolve(ROOT, 'dist');
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT) || 8080;

const OWNER_EMAIL = 'duanyunlun@gmail.com';
const AUTH_COOKIE_NAME = 'study_hub_id_token';
const MAX_JSON_BODY_BYTES = 8192;

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const BLOCKED_TOP_LEVEL = new Set([
  'server.js',
  'package.json',
  'package-lock.json',
  'bun.lock',
  'bun.lockb',
  'firestore.rules',
  'firebase-blueprint.json',
  'firebase-applet-config.json',
  'eslint.config.js',
  'tsconfig.json',
  'vite.config.ts',
  'login.html',
  'src',
  'web',
  'dist',
  'scripts',
  'node_modules'
]);

const PUBLIC_SHELL_ASSETS = new Set([
  'shared/theme.css',
  'shared/shell.js',
  'shared/auth-gate.js'
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
}

function sendText(res, status, message, method, extraHeaders) {
  setSecurityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(message);
}

function sendJson(res, status, payload, method, extraHeaders) {
  const body = JSON.stringify(payload);
  setSecurityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(body);
}

function parseCookies(header) {
  const out = Object.create(null);
  if (!header) return out;
  const parts = String(header).split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch (_) {
      out[key] = rawVal;
    }
  }
  return out;
}

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket && req.socket.encrypted);
}

function buildCookie(value, maxAgeSec, isHttps) {
  let c = `${AUTH_COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
  if (isHttps) c += '; Secure';
  return c;
}

function clearCookieHeader(isHttps) {
  let c = `${AUTH_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
  if (isHttps) c += '; Secure';
  return c;
}

function isAuthorizedOwner(decoded) {
  return Boolean(
    decoded &&
    decoded.email === OWNER_EMAIL &&
    decoded.email_verified === true
  );
}

async function verifyToken(token) {
  if (!token || typeof token !== 'string') {
    return { ok: false, forbidden: false };
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!isAuthorizedOwner(decoded)) {
      return { ok: false, forbidden: true };
    }
    return { ok: true, forbidden: false, decoded };
  } catch (_) {
    return { ok: false, forbidden: false };
  }
}

function getRequestToken(req) {
  const authHeader = String(req.headers.authorization || '').trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    return {
      token: authHeader.replace(/^Bearer\s+/i, '').trim(),
      fromCookie: false
    };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[AUTH_COOKIE_NAME] || '';
  return {
    token: cookieToken,
    fromCookie: Boolean(cookieToken)
  };
}

function isSameOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!host) return false;
  try {
    const u = new URL(String(origin));
    return u.host.toLowerCase() === String(host).split(',')[0].trim().toLowerCase();
  } catch (_) {
    return false;
  }
}

function safeNextPath(raw) {
  const val = String(raw || '').trim();
  if (!val || !val.startsWith('/') || val.startsWith('//')) return '/';
  if (val.includes('\\') || /[\r\n\0]/.test(val)) return '/';
  if (val === '/login' || val === '/login/' || val.startsWith('/login?')) return '/';
  return val;
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      size += chunk.length;
      if (size > maxBytes) {
        aborted = true;
        const err = new Error('Payload Too Large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(JSON.parse(text || '{}'));
      } catch (_) {
        const err = new Error('Invalid JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      if (aborted) return;
      const err = new Error('Bad Request');
      err.statusCode = 400;
      reject(err);
    });
  });
}

function isHtmlNavigation(req, pathname) {
  const accept = String(req.headers.accept || '').toLowerCase();
  const dest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  if (dest === 'script' || dest === 'style' || dest === 'image' || dest === 'font' || dest === 'empty') {
    return false;
  }
  const lower = pathname.toLowerCase();
  if (/\.(json|js|mjs|css|md|svg|png|jpg|jpeg|webp|gif|ico|txt|xml|woff|woff2|ttf)$/.test(lower)) {
    return false;
  }
  return accept.includes('text/html');
}

function isBlockedRelativePath(relPosix) {
  if (!relPosix) return false;
  const segs = relPosix.split('/').filter(Boolean);
  if (segs.length === 0) return false;
  if (segs.some((seg) => seg.startsWith('.') || seg === '..')) {
    return true;
  }
  return BLOCKED_TOP_LEVEL.has(segs[0]);
}

function resolveUnderBase(baseDir, rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch (_) {
    return { errorStatus: 400, errorMsg: 'Bad Request' };
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { errorStatus: 400, errorMsg: 'Bad Request' };
  }

  const normalized = path.posix.normalize(decoded);
  if (!normalized.startsWith('/') || normalized.includes('..')) {
    return { errorStatus: 404, errorMsg: 'Not Found' };
  }

  const relPosix = normalized.replace(/^\/+/, '');
  if (baseDir === ROOT && isBlockedRelativePath(relPosix)) {
    return { errorStatus: 404, errorMsg: 'Not Found' };
  }
  if (relPosix.split('/').some((seg) => seg.startsWith('.') || seg === '..')) {
    return { errorStatus: 404, errorMsg: 'Not Found' };
  }

  const absPath = path.resolve(baseDir, relPosix);
  if (absPath !== baseDir && !absPath.startsWith(baseDir + path.sep)) {
    return { errorStatus: 404, errorMsg: 'Not Found' };
  }

  return { normalized, relPosix, absPath };
}

const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.md',
  '.txt',
  '.svg',
  '.xml'
]);
const MIN_COMPRESS_BYTES = 1024;
const MAX_CACHEABLE_RAW_BYTES = 4 * 1024 * 1024;
const MAX_CACHE_ENTRIES = 256;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;

const compressedCache = new Map();
let compressedCacheBytes = 0;

function pickEncoding(req, ext, size) {
  if (!COMPRESSIBLE_EXTS.has(ext) || size < MIN_COMPRESS_BYTES) return '';
  const ae = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (/\bbr\b/.test(ae)) return 'br';
  if (/\bgzip\b/.test(ae)) return 'gzip';
  return '';
}

function getCompressedBuffer(cacheKey, absPath, encoding, callback) {
  const cached = compressedCache.get(cacheKey);
  if (cached) {
    // Refresh insertion order for simple LRU behavior
    compressedCache.delete(cacheKey);
    compressedCache.set(cacheKey, cached);
    callback(null, cached);
    return;
  }

  fs.readFile(absPath, (readErr, rawBuf) => {
    if (readErr) {
      callback(readErr);
      return;
    }
    try {
      const outBuf =
        encoding === 'br'
          ? zlib.brotliCompressSync(rawBuf, {
              params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 }
            })
          : zlib.gzipSync(rawBuf, { level: 6 });

      if (rawBuf.length <= MAX_CACHEABLE_RAW_BYTES && outBuf.length <= MAX_CACHE_BYTES) {
        while (
          compressedCache.size >= MAX_CACHE_ENTRIES ||
          compressedCacheBytes + outBuf.length > MAX_CACHE_BYTES
        ) {
          const oldestKey = compressedCache.keys().next().value;
          if (!oldestKey) break;
          const oldest = compressedCache.get(oldestKey);
          compressedCache.delete(oldestKey);
          compressedCacheBytes -= oldest ? oldest.length : 0;
        }
        compressedCache.set(cacheKey, outBuf);
        compressedCacheBytes += outBuf.length;
      }
      callback(null, outBuf);
    } catch (compErr) {
      callback(compErr);
    }
  });
}

function serveFile(req, res, absPath, options) {
  const opts = options || {};
  fs.stat(absPath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      sendText(res, 404, 'Not Found', req.method);
      return;
    }
    const ext = path.extname(absPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheControl = opts.cacheControl || 'private, no-store';
    const varyHeader = opts.isPublicShell ? 'Accept-Encoding' : 'Cookie, Accept-Encoding';
    const etag = opts.noEtag ? '' : `W/"${stats.size}-${Math.floor(stats.mtimeMs)}"`;

    if (etag && req.headers['if-none-match'] === etag) {
      setSecurityHeaders(res);
      res.writeHead(304, {
        ETag: etag,
        'Cache-Control': cacheControl,
        Vary: varyHeader
      });
      res.end();
      return;
    }

    const encoding = pickEncoding(req, ext, stats.size);
    const baseHeaders = {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      Vary: varyHeader
    };
    if (etag) baseHeaders.ETag = etag;

    if (encoding) {
      const cacheKey = `${absPath}:${stats.mtimeMs}:${stats.size}:${encoding}`;
      getCompressedBuffer(cacheKey, absPath, encoding, (compErr, outBuf) => {
        if (compErr || !outBuf) {
          // Graceful fallback to uncompressed stream
          setSecurityHeaders(res);
          res.writeHead(200, { ...baseHeaders, 'Content-Length': stats.size });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          fs.createReadStream(absPath).pipe(res);
          return;
        }
        setSecurityHeaders(res);
        res.writeHead(200, {
          ...baseHeaders,
          'Content-Encoding': encoding,
          'Content-Length': outBuf.length
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        res.end(outBuf);
      });
      return;
    }

    setSecurityHeaders(res);
    res.writeHead(200, { ...baseHeaders, 'Content-Length': stats.size });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(absPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendText(res, 500, 'Internal Server Error', req.method);
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
}

function isSpaRoute(pathname) {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/yuwen' || clean === '/notes' || clean === '/read' || clean === '/docs' || clean === '/kb') {
    return true;
  }
  if (clean.startsWith('/docs/') || clean.startsWith('/kb/')) {
    return !/\.[A-Za-z0-9]{1,8}$/.test(clean);
  }
  return false;
}

async function handleRequest(req, res) {
  const method = req.method || 'GET';
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', 'http://localhost');
  } catch (_) {
    sendText(res, 400, 'Bad Request', method);
    return;
  }

  const pathname = parsedUrl.pathname;

  // Auth API endpoints
  if (pathname === '/api/auth/session') {
    if (method !== 'POST') {
      sendText(res, 405, 'Method Not Allowed', method, { Allow: 'POST' });
      return;
    }
    if (!isSameOriginAllowed(req)) {
      sendJson(res, 403, { ok: false, error: 'Invalid Origin' }, method);
      return;
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: err.message || 'Bad Request' }, method);
      return;
    }
    const idToken = body && typeof body.idToken === 'string' ? body.idToken.trim() : '';
    if (!idToken) {
      sendJson(res, 400, { ok: false, error: '缺少登录凭证' }, method);
      return;
    }

    const https = isHttpsRequest(req);
    const result = await verifyToken(idToken);
    if (result.ok) {
      const nowSec = Math.floor(Date.now() / 1000);
      const expSec = Number(result.decoded && result.decoded.exp) || (nowSec + 3600);
      const maxAge = Math.max(60, Math.min(3600, expSec - nowSec - 30));
      sendJson(res, 200, { ok: true, email: OWNER_EMAIL }, method, {
        'Set-Cookie': buildCookie(idToken, maxAge, https)
      });
      return;
    }
    if (result.forbidden) {
      sendJson(res, 403, { ok: false, error: '仅限本人 Google 账号访问' }, method, {
        'Set-Cookie': clearCookieHeader(https)
      });
      return;
    }
    sendJson(res, 401, { ok: false, error: '登录凭证无效或已过期' }, method, {
      'Set-Cookie': clearCookieHeader(https)
    });
    return;
  }

  if (pathname === '/api/auth/logout') {
    if (method !== 'POST') {
      sendText(res, 405, 'Method Not Allowed', method, { Allow: 'POST' });
      return;
    }
    if (!isSameOriginAllowed(req)) {
      sendJson(res, 403, { ok: false, error: 'Invalid Origin' }, method);
      return;
    }
    sendJson(res, 200, { ok: true }, method, {
      'Set-Cookie': clearCookieHeader(isHttpsRequest(req))
    });
    return;
  }

  if (pathname === '/api/auth/me') {
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', method, { Allow: 'GET, HEAD' });
      return;
    }
    const { token } = getRequestToken(req);
    const result = await verifyToken(token);
    if (result.ok) {
      sendJson(res, 200, { authenticated: true, email: result.decoded.email }, method);
      return;
    }
    sendJson(res, 401, { authenticated: false }, method);
    return;
  }

  // Only GET/HEAD beyond auth API endpoints
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', method, { Allow: 'GET, HEAD' });
    return;
  }

  // Public health check & robots.txt
  if (pathname === '/healthz') {
    sendJson(res, 200, { ok: true }, method);
    return;
  }

  if (pathname === '/robots.txt') {
    serveFile(req, res, path.join(ROOT, 'robots.txt'), {
      isPublicShell: true,
      cacheControl: 'no-cache'
    });
    return;
  }

  // Public login page
  if (pathname === '/login/') {
    setSecurityHeaders(res);
    res.writeHead(301, { Location: '/login' + parsedUrl.search, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  if (pathname === '/login') {
    const { token } = getRequestToken(req);
    if (token) {
      const result = await verifyToken(token);
      if (result.ok) {
        const dest = safeNextPath(parsedUrl.searchParams.get('next'));
        setSecurityHeaders(res);
        res.writeHead(302, { Location: dest, 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
    }
    serveFile(req, res, path.join(ROOT, 'login.html'), {
      isPublicShell: true,
      cacheControl: 'no-store'
    });
    return;
  }

  // Resolve and block sensitive/internal paths before auth check (always 404)
  const resolvedRoot = resolveUnderBase(ROOT, pathname);
  if (resolvedRoot.errorStatus) {
    sendText(res, resolvedRoot.errorStatus, resolvedRoot.errorMsg, method);
    return;
  }

  // Exact minimal public shell assets needed to render /login
  if (PUBLIC_SHELL_ASSETS.has(resolvedRoot.relPosix)) {
    serveFile(req, res, resolvedRoot.absPath, {
      isPublicShell: true,
      cacheControl: 'no-cache'
    });
    return;
  }

  // Everything else requires verified owner Google ID token
  const { token, fromCookie } = getRequestToken(req);
  const authResult = token ? await verifyToken(token) : { ok: false, forbidden: false };
  if (!authResult.ok) {
    const extraHeaders = fromCookie ? { 'Set-Cookie': clearCookieHeader(isHttpsRequest(req)) } : {};
    if (isHtmlNavigation(req, pathname)) {
      const next = encodeURIComponent(pathname + parsedUrl.search);
      const reason = authResult.forbidden ? '&reason=unauthorized' : '';
      setSecurityHeaders(res);
      res.writeHead(302, {
        Location: `/login?next=${next}${reason}`,
        'Cache-Control': 'no-store',
        ...extraHeaders
      });
      res.end();
      return;
    }
    sendJson(res, 401, { error: 'Authentication required' }, method, extraHeaders);
    return;
  }

  // Legacy deep-link redirects for existing bookmarks
  const norm = resolvedRoot.normalized;
  if (norm === '/lib/gd-yuwen' || norm === '/lib/gd-yuwen/' || norm === '/lib/gd-yuwen/index.html') {
    setSecurityHeaders(res);
    res.writeHead(302, { Location: '/kb/gd-yuwen' + parsedUrl.search, 'Cache-Control': 'private, no-store', Vary: 'Cookie' });
    res.end();
    return;
  }
  if (norm === '/viewers/md' || norm === '/viewers/md/' || norm === '/viewers/md/index.html') {
    setSecurityHeaders(res);
    res.writeHead(302, { Location: '/read' + parsedUrl.search, 'Cache-Control': 'private, no-store', Vary: 'Cookie' });
    res.end();
    return;
  }

  // Vite built static assets from dist/assets/*
  if (norm.startsWith('/assets/')) {
    const resolvedDist = resolveUnderBase(DIST_ROOT, pathname);
    if (resolvedDist.errorStatus) {
      sendText(res, resolvedDist.errorStatus, resolvedDist.errorMsg, method);
      return;
    }
    serveFile(req, res, resolvedDist.absPath, {
      cacheControl: 'private, max-age=31536000, immutable'
    });
    return;
  }

  // Catalog, LICENSE, authenticated embed bridge, and static corpus files under /lib/*
  if (norm === '/catalog.json' || norm === '/LICENSE') {
    serveFile(req, res, resolvedRoot.absPath, { cacheControl: 'private, no-store' });
    return;
  }

  if (norm === '/shared/embed-bridge.js') {
    serveFile(req, res, resolvedRoot.absPath, { cacheControl: 'private, no-cache' });
    return;
  }

  if (norm.startsWith('/lib/')) {
    const isJson = norm.toLowerCase().endsWith('.json');
    serveFile(req, res, resolvedRoot.absPath, {
      cacheControl: isJson ? 'private, no-cache' : 'private, max-age=86400'
    });
    return;
  }

  // SPA routes -> serve dist/index.html
  if (isSpaRoute(norm)) {
    serveFile(req, res, path.join(DIST_ROOT, 'index.html'), {
      cacheControl: 'private, no-store'
    });
    return;
  }

  sendText(res, 404, 'Not Found', method);
}

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch(() => {
    if (!res.headersSent) {
      sendText(res, 500, 'Internal Server Error', req.method || 'GET');
    } else {
      res.destroy();
    }
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Study Hub listening on http://localhost:${PORT}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
