/* colector — servidor (Node 22.5+, sem dependências): contas, sessões, banco SQLite e arquivos do site.
   Rodar:  node server/server.js      (PORT=3000, DATA_DIR=./data)                                      */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const SESSION_DAYS = 30;
const MAX_BODY = 25 * 1024 * 1024; // photocards guardam a foto dentro do JSON

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'colector.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    pass_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,                 -- sha256 do token (o token em si nunca é gravado)
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_meta (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    rev INTEGER NOT NULL DEFAULT 0,      -- sobe a cada gravação; outros dispositivos usam para saber que há novidade
    meta TEXT NOT NULL DEFAULT '{}'
  );
  CREATE TABLE IF NOT EXISTS idols (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  CREATE TABLE IF NOT EXISTS cards (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL, idol_id TEXT, data TEXT NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  CREATE TABLE IF NOT EXISTS cegs (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
`);
const TABLES = ['idols', 'cards', 'cegs'];

/* ---------- Senhas e sessões ---------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return 'scrypt$' + salt.toString('hex') + '$' + key.toString('hex');
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, keyHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const want = Buffer.from(keyHex, 'hex');
  return want.length === key.length && crypto.timingSafeEqual(key, want);
}
const DUMMY_HASH = hashPassword('dummy-password'); // evita revelar se o e-mail existe pelo tempo de resposta
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .run(sha(token), userId, Date.now() + SESSION_DAYS * 86400000);
  return token;
}
function sessionUser(req) {
  const m = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
  if (!m) return null;
  const row = db.prepare(
    'SELECT u.id, u.email, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?'
  ).get(sha(m[1]));
  if (!row) return null;
  if (row.expires_at < Date.now()) { db.prepare('DELETE FROM sessions WHERE id = ?').run(sha(m[1])); return null; }
  return { id: row.id, email: row.email, sid: sha(m[1]) };
}
function cookie(req, token, maxAgeSec) {
  const secure = process.env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https';
  return 'sid=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + maxAgeSec + (secure ? '; Secure' : '');
}

/* Limite simples de tentativas de login (em memória) */
const attempts = new Map();
function tooMany(key) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60000);
  attempts.set(key, a);
  return a.length >= 10;
}
const noteAttempt = (key) => attempts.set(key, [...(attempts.get(key) || []), Date.now()]);
setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  attempts.clear();
}, 3600000).unref();

/* ---------- Dados do usuário ---------- */
function ensureMeta(uid) {
  db.prepare('INSERT OR IGNORE INTO user_meta (user_id, rev, meta) VALUES (?, 0, ?)').run(uid, '{}');
}
function readState(uid) {
  ensureMeta(uid);
  const m = db.prepare('SELECT rev, meta FROM user_meta WHERE user_id = ?').get(uid);
  const rows = (t) => db.prepare('SELECT data FROM ' + t + ' WHERE user_id = ?').all(uid).map((r) => JSON.parse(r.data));
  return { rev: m.rev, meta: JSON.parse(m.meta), idols: rows('idols'), cards: rows('cards'), cegs: rows('cegs') };
}
function inTx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/* Aplica só o que mudou (inclusões, alterações e remoções) e devolve a nova revisão. */
function applyChanges(uid, body) {
  ensureMeta(uid);
  return inTx(() => {
    for (const t of TABLES) {
      const up = body.upsert && Array.isArray(body.upsert[t]) ? body.upsert[t] : [];
      const rm = body.remove && Array.isArray(body.remove[t]) ? body.remove[t] : [];
      for (const item of up) {
        if (!item || typeof item.id !== 'string' || item.id.length > 80) throw httpError(400, 'Registro inválido.');
        if (t === 'cards') {
          db.prepare('INSERT OR REPLACE INTO cards (user_id, id, idol_id, data) VALUES (?, ?, ?, ?)')
            .run(uid, item.id, String(item.idolId || ''), JSON.stringify(item));
        } else {
          db.prepare('INSERT OR REPLACE INTO ' + t + ' (user_id, id, data) VALUES (?, ?, ?)').run(uid, item.id, JSON.stringify(item));
        }
      }
      for (const id of rm) db.prepare('DELETE FROM ' + t + ' WHERE user_id = ? AND id = ?').run(uid, String(id));
    }
    if (body.meta && typeof body.meta === 'object') {
      db.prepare('UPDATE user_meta SET meta = ? WHERE user_id = ?').run(JSON.stringify(body.meta), uid);
    }
    db.prepare('UPDATE user_meta SET rev = rev + 1 WHERE user_id = ?').run(uid);
    return db.prepare('SELECT rev FROM user_meta WHERE user_id = ?').get(uid).rev;
  });
}

/* ---------- HTTP ---------- */
function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
function send(res, status, obj, headers) {
  const body = JSON.stringify(obj);
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers));
  res.end(body);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    if (!type.startsWith('application/json')) return reject(httpError(415, 'Formato inválido.'));
    const origin = req.headers.origin;
    if (origin) {
      let ok = false;
      try { ok = new URL(origin).host === req.headers.host; } catch (_) { /* inválida */ }
      if (!ok) return reject(httpError(403, 'Origem não permitida.'));
    }
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(httpError(413, 'Dados grandes demais.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (_) { reject(httpError(400, 'JSON inválido.')); }
    });
    req.on('error', reject);
  });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function creds(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  return { email, password };
}

async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;

  if (route === 'GET /api/me') {
    const u = sessionUser(req);
    return send(res, u ? 200 : 401, u ? { email: u.email } : { error: 'Não autenticado.' });
  }

  if (route === 'POST /api/register') {
    const { email, password } = creds(await readJson(req));
    if (!EMAIL.test(email) || email.length > 120) throw httpError(400, 'Informe um e-mail válido.');
    if (password.length < 8 || password.length > 200) throw httpError(400, 'A senha precisa ter pelo menos 8 caracteres.');
    if (tooMany('reg:' + req.socket.remoteAddress)) throw httpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    noteAttempt('reg:' + req.socket.remoteAddress);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw httpError(409, 'Este e-mail já tem uma conta.');
    const info = db.prepare('INSERT INTO users (email, pass_hash, created_at) VALUES (?, ?, ?)').run(email, hashPassword(password), Date.now());
    const uid = Number(info.lastInsertRowid);
    ensureMeta(uid);
    const token = createSession(uid);
    return send(res, 201, { email }, { 'Set-Cookie': cookie(req, token, SESSION_DAYS * 86400) });
  }

  if (route === 'POST /api/login') {
    const { email, password } = creds(await readJson(req));
    const key = 'login:' + req.socket.remoteAddress + ':' + email;
    if (tooMany(key)) throw httpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    const row = db.prepare('SELECT id, pass_hash FROM users WHERE email = ?').get(email);
    const ok = verifyPassword(password, row ? row.pass_hash : DUMMY_HASH) && !!row;
    if (!ok) { noteAttempt(key); throw httpError(401, 'E-mail ou senha incorretos.'); }
    attempts.delete(key);
    const token = createSession(row.id);
    return send(res, 200, { email }, { 'Set-Cookie': cookie(req, token, SESSION_DAYS * 86400) });
  }

  if (route === 'POST /api/logout') {
    const u = sessionUser(req);
    if (u) db.prepare('DELETE FROM sessions WHERE id = ?').run(u.sid);
    return send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
  }

  /* A partir daqui é preciso estar logado */
  const user = sessionUser(req);
  if (!user) throw httpError(401, 'Sessão expirada. Entre novamente.');

  if (route === 'GET /api/state') return send(res, 200, readState(user.id));
  if (route === 'GET /api/rev') {
    ensureMeta(user.id);
    return send(res, 200, { rev: db.prepare('SELECT rev FROM user_meta WHERE user_id = ?').get(user.id).rev });
  }
  if (route === 'POST /api/sync') {
    const body = await readJson(req);
    return send(res, 200, { rev: applyChanges(user.id, body) });
  }
  throw httpError(404, 'Não encontrado.');
}

/* ---------- Arquivos do site ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json'
};
const HIDDEN = /^\/(server|data|node_modules)(\/|$)|\/\.|\.(db|db-wal|db-shm|zip|md)$/i;
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch (_) { res.writeHead(400); return res.end(); }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || HIDDEN.test(rel)) { res.writeHead(404); return res.end('Não encontrado'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Não encontrado'); }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': /\.(png|jpg)$/.test(file) ? 'public, max-age=86400' : 'no-cache'
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (url.pathname.startsWith('/api/')) {
    try { await api(req, res, url); } catch (e) {
      if (!e.status) console.error(e);
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'Erro interno.' });
    }
    return;
  }
  serveStatic(req, res, url);
});

if (require.main === module) {
  server.listen(PORT, () => console.log('colector em http://localhost:' + PORT + '  (dados em ' + DATA_DIR + ')'));
}
module.exports = { server, db, hashPassword };
