'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const yazl = require('yazl');
const {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  S3Client
} = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');
const { resolveDataDir, resolveDatabasePath } = require('../server/database-path');

const CORE_TABLES = ['users', 'sessions', 'user_meta', 'idols', 'cards', 'cegs'];
const BACKUP_PREFIX = 'colector';
const EXCLUDED_DIRS = new Set(['.git', 'node_modules', 'data', 'backups', 'coverage', 'dist', 'build', '.cache']);

function canonicalPath(candidate) {
  let current = path.resolve(candidate);
  const suffix = [];
  while (!fs.existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    suffix.unshift(path.basename(current));
    current = parent;
  }
  return path.join(fs.realpathSync(current), ...suffix);
}

function isWithin(parent, candidate) {
  const relative = path.relative(canonicalPath(parent), canonicalPath(candidate));
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function resolvePaths(env, rootDir) {
  const root = path.resolve(rootDir);
  const dataDir = resolveDataDir(env, root);
  const databasePath = resolveDatabasePath(env, root);
  if (!env.BACKUP_DIR) throw new Error('BACKUP_DIR must point to a persistent directory outside the deployed source directory.');
  const backupDir = path.resolve(env.BACKUP_DIR);
  if (isWithin(root, backupDir)) throw new Error('BACKUP_DIR must be outside the deployed source directory.');
  return { root, dataDir, databasePath, backupDir };
}

function s3Configuration(env, required) {
  const keys = [
    'BACKUP_S3_BUCKET', 'BACKUP_S3_REGION', 'BACKUP_S3_ENDPOINT',
    'BACKUP_S3_ACCESS_KEY_ID', 'BACKUP_S3_SECRET_ACCESS_KEY', 'BACKUP_S3_SESSION_TOKEN'
  ];
  const configured = keys.some((key) => Boolean(env[key]));
  if (!configured && !required) return null;

  const bucket = String(env.BACKUP_S3_BUCKET || '').trim();
  const region = String(env.BACKUP_S3_REGION || '').trim();
  if (!bucket || !region) throw new Error('BACKUP_S3_BUCKET and BACKUP_S3_REGION are required for offsite backups.');
  if (bucket.includes('/') || /[\u0000-\u0020]/.test(bucket)) throw new Error('BACKUP_S3_BUCKET is invalid.');

  const accessKeyId = env.BACKUP_S3_ACCESS_KEY_ID || '';
  const secretAccessKey = env.BACKUP_S3_SECRET_ACCESS_KEY || '';
  const sessionToken = env.BACKUP_S3_SESSION_TOKEN || '';
  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new Error('Set both BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY, or neither to use the runtime role.');
  }
  if (sessionToken && !accessKeyId) throw new Error('BACKUP_S3_SESSION_TOKEN requires static access-key credentials.');

  let endpoint;
  if (env.BACKUP_S3_ENDPOINT) {
    let parsed;
    try { parsed = new URL(env.BACKUP_S3_ENDPOINT); } catch (_) { throw new Error('BACKUP_S3_ENDPOINT must be a valid URL.'); }
    const localHttp = parsed.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !localHttp) throw new Error('BACKUP_S3_ENDPOINT must use HTTPS except for local tests.');
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('BACKUP_S3_ENDPOINT must not contain credentials, a query, or a fragment.');
    }
    endpoint = parsed.toString().replace(/\/$/, '');
  }

  const prefix = String(env.BACKUP_S3_PREFIX || BACKUP_PREFIX).replace(/^\/+|\/+$/g, '');
  if (prefix.split('/').some((part) => part === '..') || /[\u0000-\u001f]/.test(prefix)) {
    throw new Error('BACKUP_S3_PREFIX is invalid.');
  }

  const forcePathStyleValue = env.BACKUP_S3_FORCE_PATH_STYLE;
  const forcePathStyle = forcePathStyleValue === undefined
    ? Boolean(endpoint)
    : ['1', 'true'].includes(String(forcePathStyleValue).toLowerCase());

  return {
    bucket,
    region,
    endpoint,
    prefix,
    forcePathStyle,
    credentials: accessKeyId ? { accessKeyId, secretAccessKey, sessionToken: sessionToken || undefined } : undefined
  };
}

function makeS3Client(config) {
  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
    credentials: config.credentials,
    maxAttempts: 3
  });
}

function utcBackupId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return stamp + '-' + crypto.randomBytes(3).toString('hex');
}

function sqliteLiteral(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function ensurePrivateFile(filePath) {
  if (process.platform !== 'win32') fs.chmodSync(filePath, 0o600);
}

function ensurePrivateDirectory(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(dirPath, 0o700);
}

function openReadOnlyDatabase(filePath) {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    throw new Error('Backup operations require Node.js 22.12 or newer for read-only SQLite access.');
  }
  return new DatabaseSync(filePath, { readOnly: true });
}

async function hashFile(filePath) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  for await (const chunk of fs.createReadStream(filePath)) {
    size += chunk.length;
    hash.update(chunk);
  }
  return { size, sha256: hash.digest('hex') };
}

function listTables(db) {
  return db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  ).all().map((row) => row.name);
}

function validateDatabase(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error('Backup database file does not exist.');
  }

  const db = openReadOnlyDatabase(filePath);
  try {
    db.exec('PRAGMA query_only = ON');
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
      throw new Error('SQLite integrity_check failed for the backup.');
    }
    if (db.prepare('PRAGMA foreign_key_check').all().length) {
      throw new Error('SQLite foreign_key_check failed for the backup.');
    }
    const tables = listTables(db);
    const missing = CORE_TABLES.filter((table) => !tables.includes(table));
    if (missing.length) throw new Error('Backup is missing required Collector tables.');
    return {
      tables,
      userVersion: db.prepare('PRAGMA user_version').get().user_version
    };
  } finally {
    db.close();
  }
}

function isExcludedFile(name) {
  const normalized = name.replace(/\\/g, '/');
  const basename = path.posix.basename(normalized);
  if (basename === '.env' || (basename.startsWith('.env.') && basename !== '.env.example')) return true;
  return /\.(?:db|sqlite|sqlite3)(?:$|-)|\.log$/i.test(normalized);
}

async function sourceFiles(rootDir) {
  const files = [];
  async function visit(directory, relativeDirectory) {
    const entries = await fs.promises.readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relative = relativeDirectory ? path.join(relativeDirectory, entry.name) : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!EXCLUDED_DIRS.has(entry.name)) await visit(path.join(directory, entry.name), relative);
      } else if (entry.isFile() && !isExcludedFile(relative)) {
        files.push({ absolute: path.join(directory, entry.name), relative: relative.split(path.sep).join('/') });
      }
    }
  }
  await visit(rootDir, '');
  return files;
}

async function createSourceArchive(rootDir, archivePath) {
  const files = await sourceFiles(rootDir);
  if (!files.length) throw new Error('No source files were found for the code snapshot.');

  const zip = new yazl.ZipFile();
  const output = fs.createWriteStream(archivePath, { flags: 'wx', mode: 0o600 });
  const finished = new Promise((resolve, reject) => {
    output.once('close', resolve);
    output.once('error', reject);
    zip.outputStream.once('error', reject);
  });
  zip.outputStream.pipe(output);
  try {
    for (const file of files) zip.addFile(file.absolute, file.relative, { mode: 0o100600 });
    zip.end();
    await finished;
  } catch (error) {
    output.destroy();
    try {
      fs.rmSync(archivePath, { force: true });
    } catch (cleanupError) {
      throw new Error('Source archive creation failed and its incomplete local file could not be removed.');
    }
    throw error;
  }
  ensurePrivateFile(archivePath);
  return hashFile(archivePath);
}

async function createLocalBackup(options) {
  const { root, databasePath, backupDir } = resolvePaths(options.env || process.env, options.rootDir);
  if (!fs.existsSync(databasePath) || !fs.statSync(databasePath).isFile()) {
    throw new Error('The configured SQLite database does not exist; no database was created.');
  }

  ensurePrivateDirectory(backupDir);
  const backupId = utcBackupId(options.now);
  const dbName = 'colector-' + backupId + '.sqlite';
  const sourceName = 'colector-source-' + backupId + '.zip';
  const manifestName = 'colector-' + backupId + '.manifest.json';
  const dbPath = path.join(backupDir, dbName);
  const sourcePath = path.join(backupDir, sourceName);
  const manifestPath = path.join(backupDir, manifestName);

  if (fs.existsSync(dbPath) || fs.existsSync(sourcePath) || fs.existsSync(manifestPath)) {
    throw new Error('A backup with this identifier already exists; no files were overwritten.');
  }
  const sourceDb = openReadOnlyDatabase(databasePath);
  try {
    sourceDb.exec('VACUUM INTO ' + sqliteLiteral(dbPath));
  } catch (error) {
    if (fs.existsSync(dbPath)) {
      try {
        fs.rmSync(dbPath, { force: true });
      } catch (_) {
        throw new Error('SQLite snapshot creation failed and its incomplete local file could not be removed.');
      }
    }
    throw error;
  } finally {
    sourceDb.close();
  }
  ensurePrivateFile(dbPath);
  const databaseIntegrity = validateDatabase(dbPath);
  const databaseFile = await hashFile(dbPath);

  const sourceFile = await createSourceArchive(root, sourcePath);
  const createdAt = new Date().toISOString();
  const manifest = {
    formatVersion: 1,
    backupId,
    createdAt,
    database: {
      file: dbName,
      size: databaseFile.size,
      sha256: databaseFile.sha256,
      tables: databaseIntegrity.tables,
      userVersion: databaseIntegrity.userVersion
    },
    source: {
      file: sourceName,
      size: sourceFile.size,
      sha256: sourceFile.sha256
    }
  };

  try {
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  } catch (error) {
    throw new Error('The SQLite snapshot is valid, but writing its manifest failed; local files were retained.');
  }
  ensurePrivateFile(manifestPath);

  return {
    root,
    backupDir,
    backupId,
    manifest,
    artifacts: [
      { name: dbName, path: dbPath, ...databaseFile },
      { name: sourceName, path: sourcePath, ...sourceFile },
      { name: manifestName, path: manifestPath, ...(await hashFile(manifestPath)) }
    ]
  };
}

function objectKey(config, backupId, name) {
  return [config.prefix, backupId, name].filter(Boolean).join('/');
}

async function hashObjectBody(body) {
  const hash = crypto.createHash('sha256');
  let size = 0;
  for await (const chunk of body) {
    size += chunk.length;
    hash.update(chunk);
  }
  return { size, sha256: hash.digest('hex') };
}

async function uploadAndVerify(client, config, backupId, artifact) {
  const key = objectKey(config, backupId, artifact.name);
  try {
    const upload = new Upload({
      client,
      params: {
        Bucket: config.bucket,
        Key: key,
        Body: fs.createReadStream(artifact.path),
        ContentLength: artifact.size,
        ContentType: artifact.name.endsWith('.sqlite') ? 'application/vnd.sqlite3' : 'application/octet-stream',
        Metadata: { sha256: artifact.sha256 }
      },
      queueSize: 2,
      partSize: 8 * 1024 * 1024,
      leavePartsOnError: false
    });
    await upload.done();

    const head = await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }));
    if (head.ContentLength !== artifact.size || !head.Metadata || head.Metadata.sha256 !== artifact.sha256) {
      throw new Error('Remote object metadata did not match the local artifact.');
    }
    const result = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    const remoteHash = await hashObjectBody(result.Body);
    if (remoteHash.size !== artifact.size || remoteHash.sha256 !== artifact.sha256) {
      throw new Error('Downloaded remote object did not match the local artifact.');
    }
    return key;
  } catch (_) {
    throw new Error('S3 upload or read-back verification failed; all local backup files were retained.');
  }
}

async function uploadBackup(backup, env = process.env) {
  const config = s3Configuration(env, true);
  const client = makeS3Client(config);
  try {
    const keys = [];
    for (const artifact of backup.artifacts) {
      keys.push(await uploadAndVerify(client, config, backup.backupId, artifact));
    }
    return keys;
  } finally {
    client.destroy();
  }
}

async function listRemoteBackups(env = process.env) {
  const config = s3Configuration(env, true);
  const client = makeS3Client(config);
  const items = [];
  try {
    let continuationToken;
    do {
      const response = await client.send(new ListObjectsV2Command({
        Bucket: config.bucket,
        Prefix: config.prefix ? config.prefix + '/' : undefined,
        ContinuationToken: continuationToken
      }));
      for (const object of response.Contents || []) {
        items.push({
          key: object.Key,
          size: object.Size,
          lastModified: object.LastModified ? object.LastModified.toISOString() : ''
        });
      }
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);
    return items;
  } finally {
    client.destroy();
  }
}

async function downloadRemoteObject(env, key, destination) {
  const config = s3Configuration(env, true);
  if (!key || !key.startsWith(config.prefix + '/') || key.split('/').some((part) => part === '..')) {
    throw new Error('S3 restore key must be inside the configured backup prefix.');
  }
  const client = makeS3Client(config);
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    if (!response.Metadata || !/^[a-f0-9]{64}$/i.test(response.Metadata.sha256 || '')) {
      throw new Error('Remote object does not contain a valid SHA-256 metadata value.');
    }
    const hash = crypto.createHash('sha256');
    let size = 0;
    const verifier = new Transform({
      transform(chunk, encoding, callback) {
        size += chunk.length;
        hash.update(chunk);
        callback(null, chunk);
      }
    });
    await pipeline(response.Body, verifier, fs.createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
    const digest = hash.digest('hex');
    if (size !== response.ContentLength || digest !== response.Metadata.sha256) {
      throw new Error('Remote object failed SHA-256 or size validation.');
    }
    ensurePrivateFile(destination);
    return { size, sha256: digest };
  } catch (error) {
    try {
      fs.rmSync(destination, { force: true });
    } catch (_) {
      throw new Error('S3 download failed and its incomplete staging file could not be removed.');
    }
    if (error && error.message && error.message.startsWith('Remote object')) throw error;
    throw new Error('Could not download and verify the requested S3 object.');
  } finally {
    client.destroy();
  }
}

function verifyManifestForFile(filePath, backupDir) {
  const name = path.basename(filePath);
  const matches = name.match(/^colector-(.+)\.sqlite$/);
  if (!matches) return null;
  const manifestPath = path.join(backupDir, 'colector-' + matches[1] + '.manifest.json');
  if (!fs.existsSync(manifestPath)) return null;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.database || manifest.database.file !== name) throw new Error('Backup manifest does not match the database file.');
  return manifest.database;
}

async function verifyLocalBackup(filePath, backupDir) {
  const resolved = path.resolve(filePath);
  if (!isWithin(backupDir, resolved) || resolved === path.resolve(backupDir)) {
    throw new Error('The backup file must be inside BACKUP_DIR.');
  }
  const databaseInfo = verifyManifestForFile(resolved, backupDir);
  if (databaseInfo) {
    const digest = await hashFile(resolved);
    if (digest.size !== databaseInfo.size || digest.sha256 !== databaseInfo.sha256) {
      throw new Error('Backup checksum does not match its manifest.');
    }
  }
  const validation = validateDatabase(resolved);
  return { ...validation, ...(databaseInfo ? { size: databaseInfo.size, sha256: databaseInfo.sha256 } : await hashFile(resolved)) };
}

function validateRestoreTarget(targetPath, paths) {
  if (!targetPath) throw new Error('A restore target path is required.');
  const target = path.resolve(targetPath);
  if (isWithin(paths.root, target)) throw new Error('Restore targets must be outside the deployed source directory.');
  if (isWithin(paths.dataDir, target)) throw new Error('Restore targets must be outside DATA_DIR; use a separate staging location.');
  if (target === path.resolve(paths.databasePath)) throw new Error('Restoring over the active database is not supported.');
  if (fs.existsSync(target)) throw new Error('Restore target already exists; no files were overwritten.');
  const parent = path.dirname(target);
  if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) {
    throw new Error('Restore target parent directory must already exist.');
  }
  return target;
}

async function restoreToStaging(options) {
  if (!options.confirm) throw new Error('Restore requires explicit --confirm acknowledgement.');
  const env = options.env || process.env;
  const paths = resolvePaths(env, options.rootDir);
  const target = validateRestoreTarget(options.target, paths);
  const temporary = target + '.partial-' + crypto.randomBytes(6).toString('hex');
  let targetCreated = false;
  try {
    if (options.s3Key) {
      await downloadRemoteObject(env, options.s3Key, temporary);
    } else {
      const localPath = path.resolve(paths.backupDir, String(options.file || ''));
      if (path.basename(localPath) !== options.file || !isWithin(paths.backupDir, localPath)) {
        throw new Error('Local restore source must be a filename in BACKUP_DIR.');
      }
      const sourceInfo = await verifyLocalBackup(localPath, paths.backupDir);
      fs.copyFileSync(localPath, temporary, fs.constants.COPYFILE_EXCL);
      const copied = await hashFile(temporary);
      if (sourceInfo.size !== copied.size || sourceInfo.sha256 !== copied.sha256) {
        throw new Error('Copied staging file did not match the selected local backup.');
      }
    }
    ensurePrivateFile(temporary);
    const validation = validateDatabase(temporary);
    fs.linkSync(temporary, target);
    targetCreated = true;
    try { fs.unlinkSync(temporary); } catch (_) {
      throw new Error('Validated staging file exists at the requested target, but its temporary hard link could not be removed.');
    }
    return { target, ...validation };
  } catch (error) {
    if (!targetCreated && fs.existsSync(temporary)) {
      try {
        fs.rmSync(temporary, { force: true });
      } catch (_) {
        throw new Error('Restore failed and its temporary staging file could not be removed.');
      }
    }
    throw error;
  }
}

module.exports = {
  CORE_TABLES,
  createLocalBackup,
  hashFile,
  isWithin,
  listRemoteBackups,
  resolvePaths,
  restoreToStaging,
  s3Configuration,
  uploadBackup,
  validateDatabase,
  verifyLocalBackup
};
