'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const {
  CORE_TABLES,
  createLocalBackup,
  restoreToStaging,
  resolvePaths,
  uploadBackup,
  validateDatabase,
  verifyLocalBackup
} = require('../scripts/backup-lib');

const PROJECT_ROOT = path.resolve(__dirname, '..');

function makeTempProject() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'colector-backup-test-'));
  const root = path.join(base, 'source');
  const dataDir = path.join(base, 'database');
  const backupDir = path.join(base, 'persistent', 'backups');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<main>test source</main>');
  fs.writeFileSync(path.join(root, '.env'), 'SENSITIVE_TEST_VALUE=not-for-archive');
  fs.writeFileSync(path.join(root, '.env.example'), 'SAMPLE=value');
  fs.writeFileSync(path.join(root, 'data', 'colector.db'), 'PRIVATE_DATABASE_CONTENT');

  const databasePath = path.join(dataDir, 'colector.db');
  const db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE user_meta (user_id INTEGER PRIMARY KEY REFERENCES users(id), rev INTEGER NOT NULL DEFAULT 0, meta TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE idols (user_id INTEGER, id TEXT, data TEXT, PRIMARY KEY(user_id, id));
    CREATE TABLE cards (user_id INTEGER, id TEXT, idol_id TEXT, data TEXT, PRIMARY KEY(user_id, id));
    CREATE TABLE cegs (user_id INTEGER, id TEXT, data TEXT, PRIMARY KEY(user_id, id));
    CREATE TABLE password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    INSERT INTO users VALUES (1, 'person@example.test', 'test-scrypt-hash', 1700000000);
    INSERT INTO sessions VALUES ('session-hash-fixture', 1, 2000000000);
    INSERT INTO user_meta VALUES (1, 0, '{}');
    INSERT INTO cegs VALUES (1, 'ceg-1', '{"name":"test"}');
  `);
  db.close();
  return {
    base,
    root,
    dataDir,
    backupDir,
    databasePath,
    env: { DATA_DIR: dataDir, BACKUP_DIR: backupDir }
  };
}

function cleanTemp(project) {
  fs.rmSync(project.base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function cleanTempDirectory(directory) {
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function stopChild(child, exited) {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  child.kill('SIGTERM');
  const stopped = await Promise.race([exited.then(() => true), sleep(5000).then(() => false)]);
  if (stopped) return true;
  child.kill('SIGKILL');
  return Promise.race([exited.then(() => true), sleep(1000).then(() => false)]);
}

async function availablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

function getStatus(port) {
  return new Promise((resolve, reject) => {
    const request = http.get({ hostname: '127.0.0.1', port, path: '/' }, (response) => {
      response.resume();
      response.once('end', () => resolve(response.statusCode));
    });
    request.once('error', reject);
  });
}

function zipEntryNames(buffer) {
  const names = [];
  const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  let offset = buffer.indexOf(signature);
  while (offset >= 0 && offset + 46 <= buffer.length) {
    const filenameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const filenameStart = offset + 46;
    names.push(buffer.toString('utf8', filenameStart, filenameStart + filenameLength));
    offset = buffer.indexOf(signature, filenameStart + filenameLength + extraLength + commentLength);
  }
  return names;
}

async function createBackup(project) {
  return createLocalBackup({ rootDir: project.root, env: project.env });
}

test('production backup path resolution requires DATA_DIR instead of falling back to project data', () => {
  assert.throws(() => resolvePaths({
    NODE_ENV: 'production',
    BACKUP_DIR: path.join(os.tmpdir(), 'colector-backups')
  }, PROJECT_ROOT), /Production DATA_DIR must be an absolute persistent-volume path/);
});

function startS3Mock(options = {}) {
  const objects = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const objectKey = decodeURIComponent(url.pathname.replace(/^\/test-bucket\//, ''));
    if (options.failPut && req.method === 'PUT') {
      req.resume();
      res.writeHead(500);
      return res.end();
    }

    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        objects.set(objectKey, {
          body: Buffer.concat(chunks),
          sha256: req.headers['x-amz-meta-sha256']
        });
        res.writeHead(200, { ETag: '"test-etag"' });
        res.end();
      });
      return;
    }

    const object = objects.get(objectKey);
    if (!object) {
      res.writeHead(404);
      return res.end();
    }
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Length': object.body.length,
        'x-amz-meta-sha256': object.sha256
      });
      return res.end();
    }
    if (req.method === 'GET') {
      res.writeHead(200, {
        'Content-Length': object.body.length,
        'x-amz-meta-sha256': object.sha256
      });
      return res.end(object.body);
    }
    res.writeHead(405);
    res.end();
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        objects,
        server,
        env: {
          BACKUP_S3_BUCKET: 'test-bucket',
          BACKUP_S3_REGION: 'us-east-1',
          BACKUP_S3_ENDPOINT: 'http://127.0.0.1:' + address.port,
          BACKUP_S3_ACCESS_KEY_ID: 'test-access-key',
          BACKUP_S3_SECRET_ACCESS_KEY: 'test-secret-key',
          BACKUP_S3_FORCE_PATH_STYLE: '1',
          BACKUP_S3_PREFIX: 'test-backups'
        }
      });
    });
  });
}

test('creates a consistent SQLite snapshot, validates it, and excludes secrets and data from source archive', async () => {
  const project = makeTempProject();
  const activeWriter = new DatabaseSync(project.databasePath);
  try {
    activeWriter.exec(`
      PRAGMA journal_mode = WAL;
      INSERT INTO cards VALUES (1, 'card-1', 'idol-1', '{"name":"wal-card"}');
      INSERT INTO cegs VALUES (1, 'ceg-wal', '{"name":"wal-ceg"}');
    `);
    const backup = await createBackup(project);
    const databaseArtifact = backup.artifacts.find((item) => item.name.endsWith('.sqlite'));
    const sourceArtifact = backup.artifacts.find((item) => item.name.endsWith('.zip'));
    const manifestArtifact = backup.artifacts.find((item) => item.name.endsWith('.manifest.json'));

    assert.ok(databaseArtifact);
    assert.ok(sourceArtifact);
    assert.ok(manifestArtifact);
    assert.deepEqual(validateDatabase(databaseArtifact.path).tables, [...CORE_TABLES, 'password_reset_tokens'].sort());
    assert.equal((await verifyLocalBackup(databaseArtifact.path, project.backupDir)).sha256, databaseArtifact.sha256);
    const snapshot = new DatabaseSync(databaseArtifact.path, { readOnly: true });
    try {
      assert.equal(snapshot.prepare('SELECT email FROM users WHERE id = 1').get().email, 'person@example.test');
      assert.equal(snapshot.prepare('SELECT pass_hash FROM users WHERE id = 1').get().pass_hash, 'test-scrypt-hash');
      assert.equal(snapshot.prepare('SELECT id FROM sessions WHERE user_id = 1').get().id, 'session-hash-fixture');
      assert.equal(snapshot.prepare('SELECT data FROM cegs WHERE id = ?').get('ceg-wal').data, '{"name":"wal-ceg"}');
    } finally {
      snapshot.close();
    }
    const names = zipEntryNames(fs.readFileSync(sourceArtifact.path));
    assert.ok(names.includes('index.html'));
    assert.ok(names.includes('.env.example'));
    assert.ok(!names.includes('.env'));
    assert.ok(!names.includes('data/colector.db'));
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(databaseArtifact.path)).digest('hex'), databaseArtifact.sha256);
  } finally {
    activeWriter.close();
    cleanTemp(project);
  }
});

test('a failed external upload leaves a valid local snapshot intact', async () => {
  const project = makeTempProject();
  const mock = await startS3Mock({ failPut: true });
  try {
    const backup = await createBackup(project);
    await assert.rejects(uploadBackup(backup, mock.env), /local backup files were retained/);
    const databaseArtifact = backup.artifacts.find((item) => item.name.endsWith('.sqlite'));
    assert.ok(fs.existsSync(databaseArtifact.path));
    assert.equal((await verifyLocalBackup(databaseArtifact.path, project.backupDir)).sha256, databaseArtifact.sha256);
  } finally {
    await new Promise((resolve) => mock.server.close(resolve));
    cleanTemp(project);
  }
});

test('uploads are read back and checked, and restore only creates a new staging file', async () => {
  const project = makeTempProject();
  const mock = await startS3Mock();
  try {
    const backup = await createBackup(project);
    const keys = await uploadBackup(backup, mock.env);
    assert.equal(keys.length, 3);
    for (const artifact of backup.artifacts) {
      assert.ok(mock.objects.has('test-backups/' + backup.backupId + '/' + artifact.name));
    }

    const target = path.join(project.base, 'restore-staging.sqlite');
    await assert.rejects(
      restoreToStaging({ rootDir: project.root, env: project.env, file: path.basename(backup.artifacts[0].path), target }),
      /explicit --confirm/
    );
    const restored = await restoreToStaging({
      rootDir: project.root,
      env: { ...project.env, ...mock.env },
      s3Key: keys[0],
      target,
      confirm: true
    });
    assert.equal(restored.target, target);
    assert.deepEqual(validateDatabase(target).tables, [...CORE_TABLES, 'password_reset_tokens'].sort());
    const restoredDb = new DatabaseSync(target, { readOnly: true });
    try {
      assert.equal(restoredDb.prepare('SELECT email FROM users WHERE id = 1').get().email, 'person@example.test');
      assert.equal(restoredDb.prepare('SELECT id FROM sessions WHERE user_id = 1').get().id, 'session-hash-fixture');
      assert.equal(restoredDb.prepare('SELECT COUNT(*) AS count FROM cegs').get().count, 1);
    } finally {
      restoredDb.close();
    }
    await assert.rejects(
      restoreToStaging({
        rootDir: project.root,
        env: project.env,
        file: path.basename(backup.artifacts[0].path),
        target,
        confirm: true
      }),
      /already exists/
    );
    const localTarget = path.join(project.base, 'local-restore.sqlite');
    const localRestored = await restoreToStaging({
      rootDir: project.root,
      env: project.env,
      file: path.basename(backup.artifacts[0].path),
      target: localTarget,
      confirm: true
    });
    assert.equal(localRestored.target, localTarget);
    assert.equal(validateDatabase(localTarget).tables.length, 7);
  } finally {
    await new Promise((resolve) => mock.server.close(resolve));
    cleanTemp(project);
  }
});

test('production startup refuses to create the configured data directory when it is missing', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'colector-start-guard-'));
  const dataDir = path.join(base, 'missing-data');
  try {
    const result = spawnSync(process.execPath, [path.join(PROJECT_ROOT, 'server', 'server.js')], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, NODE_ENV: 'production', DATA_DIR: dataDir, PORT: '0' },
      encoding: 'utf8',
      timeout: 10000
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DATA_DIR is unavailable/);
    assert.ok(!fs.existsSync(path.join(dataDir, 'colector.db')));
    assert.ok(!fs.existsSync(dataDir));
  } finally {
    cleanTempDirectory(base);
  }
});

test('production startup refuses an existing empty SQLite file before schema initialization', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'colector-empty-guard-'));
  const databasePath = path.join(base, 'colector.db');
  const emptyDb = new DatabaseSync(databasePath);
  emptyDb.close();
  try {
    const result = spawnSync(process.execPath, [path.join(PROJECT_ROOT, 'server', 'server.js')], {
      cwd: PROJECT_ROOT,
      env: { ...process.env, NODE_ENV: 'production', DATA_DIR: base, PORT: '0' },
      encoding: 'utf8',
      timeout: 10000
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /missing core Collector tables/);
    const check = new DatabaseSync(databasePath, { readOnly: true });
    assert.deepEqual(check.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    ).all(), []);
    check.close();
  } finally {
    cleanTempDirectory(base);
  }
});

test('production startup initializes a missing database inside the existing DATA_DIR', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'colector-volume-init-'));
  const dataDir = path.join(base, 'mounted-data');
  fs.mkdirSync(dataDir);
  const databasePath = path.join(dataDir, 'colector.db');
  const port = await availablePort();
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts', 'start.js')], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DATA_DIR: dataDir,
      BACKUP_DIR: '',
      BACKUP_AUTOMATION_ENABLED: '1',
      PORT: String(port)
    },
    stdio: 'ignore'
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    let status;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (child.exitCode !== null) break;
      try {
        status = await getStatus(port);
        break;
      } catch (_) {
        await sleep(100);
      }
    }
    assert.equal(status, 200);
    assert.ok(fs.statSync(databasePath).isFile());
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const tables = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      ).all().map((row) => row.name);
      assert.deepEqual(tables, [...CORE_TABLES, 'password_reset_tokens'].sort());
    } finally {
      db.close();
    }
  } finally {
    assert.ok(await stopChild(child, exited), 'server wrapper should stop before its temporary database is removed');
    cleanTempDirectory(base);
  }
});

test('production startup preserves existing user and CEG data at the shared database path', async () => {
  const project = makeTempProject();
  const port = await availablePort();
  const resolvedPaths = resolvePaths(project.env, PROJECT_ROOT);
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts', 'start.js')], {
    cwd: PROJECT_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DATA_DIR: project.dataDir,
      PORT: String(port)
    },
    stdio: 'ignore'
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    assert.equal(resolvedPaths.databasePath, project.databasePath);
    let status;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (child.exitCode !== null) break;
      try {
        status = await getStatus(port);
        break;
      } catch (_) {
        await sleep(100);
      }
    }
    assert.equal(status, 200);
    const db = new DatabaseSync(project.databasePath, { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT email FROM users WHERE id = 1').get().email, 'person@example.test');
      assert.equal(db.prepare('SELECT data FROM cegs WHERE user_id = 1 AND id = ?').get('ceg-1').data, '{"name":"test"}');
    } finally {
      db.close();
    }
  } finally {
    assert.ok(await stopChild(child, exited), 'server wrapper should stop before its temporary database is removed');
    cleanTemp(project);
  }
});

test('npm start serves the app with an isolated database and shuts down through its wrapper', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'colector-start-'));
  const port = await availablePort();
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'scripts', 'start.js')], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, DATA_DIR: path.join(base, 'data'), PORT: String(port), NODE_ENV: 'test' },
    stdio: 'ignore'
  });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  try {
    let status;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (child.exitCode !== null) break;
      try {
        status = await getStatus(port);
        break;
      } catch (_) {
        await sleep(100);
      }
    }
    assert.equal(status, 200);
  } finally {
    assert.ok(await stopChild(child, exited), 'server wrapper should stop before its temporary database is removed');
    cleanTempDirectory(base);
  }
});

test('enabled pre-start automation aborts startup when the offsite copy is not configured', () => {
  const project = makeTempProject();
  const port = '0';
  try {
    const result = spawnSync(process.execPath, [path.join(PROJECT_ROOT, 'scripts', 'start.js')], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        DATA_DIR: project.dataDir,
        BACKUP_DIR: project.backupDir,
        BACKUP_AUTOMATION_ENABLED: '1',
        PORT: port
      },
      encoding: 'utf8',
      timeout: 30000
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /Validated local snapshot/);
    assert.match(result.stderr, /Offsite copy is not configured/);
    assert.match(result.stderr, /application was not started/);
    assert.ok(fs.readdirSync(project.backupDir).some((name) => name.endsWith('.sqlite')));
  } finally {
    cleanTemp(project);
  }
});
