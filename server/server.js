/* colector — servidor Node.js: contas, sessões, banco SQLite e arquivos do site.
   Rodar:  node server/server.js      (PORT=3000, DATA_DIR=./data)                                      */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const nodemailer = require('nodemailer');
const { isProductionEnvironment, resolveDataDir, resolveDatabasePath } = require('./database-path');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = resolveDataDir(process.env, ROOT);
const DB_PATH = resolveDatabasePath(process.env, ROOT);
const SESSION_DAYS = 30;
const MAX_BODY = 25 * 1024 * 1024; // photocards guardam a foto dentro do JSON
const PASSWORD_RESET_MS = 30 * 60 * 1000;
const PRODUCTION = isProductionEnvironment(process.env);

if (PRODUCTION) {
  if (!fs.existsSync(DATA_DIR) || !fs.statSync(DATA_DIR).isDirectory()) {
    throw new Error('Production DATA_DIR is unavailable; refusing to create a database outside the mounted volume.');
  }
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (process.env.BACKUP_AUTOMATION_ENABLED === '1' && process.env.COLECTOR_BACKUP_STARTUP_VERIFIED !== '1') {
  throw new Error('Backup automation requires the npm start pre-start backup to succeed.');
}
const databaseAlreadyExists = fs.existsSync(DB_PATH);
if (databaseAlreadyExists && !fs.statSync(DB_PATH).isFile()) {
  throw new Error('The configured SQLite database path is not a file.');
}
const db = new DatabaseSync(DB_PATH);
if (PRODUCTION && databaseAlreadyExists && process.env.ALLOW_EMPTY_DATABASE !== '1') {
  const requiredTables = ['users', 'sessions', 'user_meta', 'idols', 'cards', 'cegs'];
  const existingTables = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  ).all().map((row) => row.name);
  if (requiredTables.some((table) => !existingTables.includes(table))) {
    db.close();
    throw new Error('Production database is missing core Collector tables; refusing to initialize an empty or different database.');
  }
}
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
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
  CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id, id);
  CREATE INDEX IF NOT EXISTS idx_password_reset_exp ON password_reset_tokens(expires_at);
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
function tooMany(key, limit) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60000);
  attempts.set(key, a);
  return a.length >= (limit || 10);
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

function recoveryMailConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;
  const baseUrl = process.env.APP_BASE_URL;
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from || !baseUrl) return null;

  let url;
  try { url = new URL(baseUrl); } catch (_) { return null; }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) ||
      url.username || url.password || url.search || url.hash) return null;

  return {
    transport: nodemailer.createTransport({
      host, port, secure: port === 465,
      requireTLS: port !== 465 && !['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase()),
      auth: { user, pass }
    }),
    from,
    baseUrl: url.toString().replace(/\/$/, '')
  };
}

async function requestPasswordReset(req, res, email) {
  const ipKey = 'password-reset-ip:' + (req.socket.remoteAddress || 'unknown');
  const emailKey = 'password-reset-email:' + sha(email);
  if (tooMany(ipKey, 10) || tooMany(emailKey, 3)) {
    noteAttempt(ipKey);
    noteAttempt(emailKey);
    return send(res, 429, { error: 'Muitas solicitações. Aguarde alguns minutos e tente novamente.' });
  }
  noteAttempt(ipKey);
  noteAttempt(emailKey);

  const mail = recoveryMailConfig();
  if (!mail) return send(res, 503, { error: 'A recuperação de senha está temporariamente indisponível.' });
  if (!EMAIL.test(email) || email.length > 120) {
    return send(res, 202, { message: 'Se houver uma conta com esse e-mail, enviaremos um link de recuperação.' });
  }

  const account = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (!account) {
    return send(res, 202, { message: 'Se houver uma conta com esse e-mail, enviaremos um link de recuperação.' });
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = sha(token);
  const now = Date.now();
  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND expires_at <= ?').run(account.id, now);
  const result = db.prepare(
    'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(account.id, tokenHash, now + PASSWORD_RESET_MS, now);
  const resetUrl = mail.baseUrl + '/#/reset-password/' + token;

  try {
    await mail.transport.sendMail({
      from: mail.from,
      to: email,
      subject: 'Redefinição de senha do Colector',
      text: 'Recebemos uma solicitação para redefinir sua senha. Use este link em até 30 minutos:\n\n' +
        resetUrl + '\n\nSe você não solicitou a redefinição, ignore esta mensagem.',
      html: '<p>Recebemos uma solicitação para redefinir sua senha.</p><p><a href="' + resetUrl +
        '">Redefinir senha</a></p><p>O link expira em 30 minutos. Se você não solicitou a redefinição, ignore esta mensagem.</p>'
    });
  } catch (error) {
    db.prepare('DELETE FROM password_reset_tokens WHERE id = ?').run(result.lastInsertRowid);
    const code = error && /^[A-Z0-9_]{1,40}$/.test(error.code || '') ? error.code : 'SMTP_ERROR';
    console.error('Falha ao enviar e-mail de recuperação de senha (' + code + ').');
  }
  db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ? AND id < ?').run(account.id, result.lastInsertRowid);

  return send(res, 202, { message: 'Se houver uma conta com esse e-mail, enviaremos um link de recuperação.' });
}

function completePasswordReset(req, res, token, password) {
  const ipKey = 'password-reset-complete:' + (req.socket.remoteAddress || 'unknown');
  if (tooMany(ipKey, 10)) {
    noteAttempt(ipKey);
    return send(res, 429, { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' });
  }
  noteAttempt(ipKey);

  if (password.length < 8 || password.length > 200) {
    return send(res, 400, { error: 'A senha precisa ter pelo menos 8 caracteres.' });
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return send(res, 400, { error: 'O link de recuperação é inválido ou expirou.' });
  }

  const tokenHash = sha(token);
  const now = Date.now();
  const pending = db.prepare(
    'SELECT user_id FROM password_reset_tokens WHERE token_hash = ? AND expires_at > ?'
  ).get(tokenHash, now);
  if (!pending) return send(res, 400, { error: 'O link de recuperação é inválido ou expirou.' });

  const passHash = hashPassword(password);
  const valid = inTx(() => {
    const current = db.prepare(
      'SELECT user_id FROM password_reset_tokens WHERE token_hash = ? AND expires_at > ?'
    ).get(tokenHash, Date.now());
    if (!current) return false;
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(passHash, current.user_id);
    db.prepare('DELETE FROM password_reset_tokens WHERE user_id = ?').run(current.user_id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(current.user_id);
    return true;
  });
  if (!valid) return send(res, 400, { error: 'O link de recuperação é inválido ou expirou.' });
  return send(res, 200, { message: 'Senha atualizada. Você já pode entrar.' });
}

async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;

  if (route === 'POST /api/password-reset/request') {
    const { email } = creds(await readJson(req));
    return requestPasswordReset(req, res, email);
  }

  if (route === 'POST /api/password-reset/complete') {
    const body = await readJson(req);
    return completePasswordReset(req, res, String(body.token || ''), String(body.password || ''));
  }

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
  server.listen(PORT, () => {
    console.log('colector em http://localhost:' + PORT + '  (dados em ' + DATA_DIR + ')');
    if (process.env.BACKUP_AUTOMATION_ENABLED === '1' && process.env.COLECTOR_BACKUP_STARTUP_VERIFIED === '1') {
      scheduleDailyBackup();
    }
  });
}

function scheduleDailyBackup() {
  const now = new Date();
  const next = new Date(now);
  next.setUTCHours(2, 0, 0, 0);
  if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
  const timer = setTimeout(() => {
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'backup.js'), 'create'], {
      cwd: ROOT,
      env: process.env,
      stdio: 'inherit'
    });
    child.once('error', (error) => {
      console.error('Scheduled backup could not start: ' + error.name);
      scheduleDailyBackup();
    });
    child.once('exit', (code) => {
      if (code === 0) return scheduleDailyBackup();
      console.error('Scheduled backup failed; local snapshots, if created, were retained. Retrying at the next daily run.');
      scheduleDailyBackup();
    });
  }, Math.max(1000, next.getTime() - now.getTime()));
  timer.unref();
}

module.exports = { server, db, hashPassword };
