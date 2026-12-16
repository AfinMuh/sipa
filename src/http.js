'use strict';
// Router HTTP kecil tanpa dependensi
const { esc } = require('./util');

const MAX_BODY = 3 * 1024 * 1024; // 3 MB (logo kop sebagai data URL)

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function compile(pattern) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/\/:([a-zA-Z_]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '/?$');
  return { re, keys };
}

function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* abaikan */ }
    }
  }
  return out;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Data terlalu besar.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function clientIp(req) {
  return String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

const SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function createApp({ onError } = {}) {
  const routes = [];
  const before = [];
  const add = (method, pattern, handler) => routes.push({ method, ...compile(pattern), handler });

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const outHeaders = { ...SECURITY_HEADERS };
    const setCookies = [];
    const ctx = {
      req, res, method: req.method, path: decodeURIComponent(url.pathname), query: url.searchParams,
      params: {}, cookies: parseCookies(req.headers.cookie), body: new URLSearchParams(), ip: clientIp(req),
      user: null, flash: null,
      setCookie(name, value, { maxAge, httpOnly = true } = {}) {
        let c = `${name}=${encodeURIComponent(value)}; Path=/; SameSite=Strict`;
        if (httpOnly) c += '; HttpOnly';
        if (maxAge != null) c += `; Max-Age=${maxAge}`;
        setCookies.push(c);
      },
      setFlash(message, type = 'ok') {
        ctx.setCookie('flash', Buffer.from(JSON.stringify({ message, type })).toString('base64url'), { maxAge: 60 });
      },
      send(status, body, type = 'text/html; charset=utf-8', extra = {}) {
        if (setCookies.length) outHeaders['Set-Cookie'] = setCookies;
        res.writeHead(status, { ...outHeaders, 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
        res.end(body);
      },
      html(body, status = 200) { ctx.send(status, body); },
      redirect(to, msg, type) {
        if (msg) ctx.setFlash(msg, type);
        if (setCookies.length) outHeaders['Set-Cookie'] = setCookies;
        res.writeHead(303, { ...outHeaders, Location: to });
        res.end();
      },
      json(obj, status = 200) { ctx.send(status, JSON.stringify(obj), 'application/json; charset=utf-8'); },
    };

    // Flash satu kali
    if (ctx.cookies.flash) {
      try { ctx.flash = JSON.parse(Buffer.from(ctx.cookies.flash, 'base64url').toString('utf8')); } catch { /* abaikan */ }
      ctx.setCookie('flash', '', { maxAge: 0 });
    }

    try {
      if (req.method === 'POST') {
        // Lindungi dari CSRF: asal permintaan harus host yang sama
        const origin = req.headers.origin || req.headers.referer;
        if (origin) {
          let host = null;
          try { host = new URL(origin).host; } catch { /* abaikan */ }
          if (host !== req.headers.host) throw new HttpError(403, 'Permintaan ditolak (asal tidak sesuai).');
        }
        const type = String(req.headers['content-type'] || '');
        const raw = await readBody(req);
        if (type.includes('application/x-www-form-urlencoded')) ctx.body = new URLSearchParams(raw);
        else if (type.includes('application/json')) { try { ctx.json_body = JSON.parse(raw || '{}'); } catch { ctx.json_body = {}; } }
      }

      for (const fn of before) {
        const stop = await fn(ctx);
        if (stop) return;
      }

      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = ctx.path.match(r.re);
        if (!m) continue;
        r.keys.forEach((k, i) => { ctx.params[k] = m[i + 1]; });
        await r.handler(ctx);
        return;
      }
      throw new HttpError(404, 'Halaman tidak ditemukan.');
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      const status = e.status || 500;
      if (status >= 500 && onError) onError(e, ctx);
      const msg = status >= 500 ? 'Terjadi kesalahan di server. Detail tercatat di log.' : e.message;
      ctx.send(status, errorPage(status, msg));
    }
  }

  return {
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    use: (fn) => before.push(fn),
    handle,
  };
}

function errorPage(status, msg) {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${status}</title><link rel="stylesheet" href="/assets/app.css"></head>
<body class="center-page"><div class="card narrow"><h1>${status === 404 ? 'Tidak ditemukan' : 'Gagal'}</h1>
<p>${esc(msg)}</p><p><a class="btn" href="/">Kembali</a></p></div></body></html>`;
}

module.exports = { createApp, HttpError };
