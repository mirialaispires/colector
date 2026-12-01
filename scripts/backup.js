'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  createLocalBackup,
  listRemoteBackups,
  resolvePaths,
  restoreToStaging,
  s3Configuration,
  uploadBackup,
  verifyLocalBackup
} = require('./backup-lib');

const ROOT = path.resolve(__dirname, '..');

function parseOptions(args) {
  const parsed = { positional: [] };
  for (let index = 0; index < args.length; index += 1) {
    const item = args[index];
    if (!item.startsWith('--')) {
      parsed.positional.push(item);
      continue;
    }
    const key = item.slice(2);
    if (key === 'confirm' || key === 'remote') {
      parsed[key] = true;
      continue;
    }
    const value = args[index + 1];
    if (!value || value.startsWith('--')) throw new Error('Missing value for --' + key + '.');
    if (!['to', 's3-key'].includes(key)) throw new Error('Unknown option --' + key + '.');
    parsed[key] = value;
    index += 1;
  }
  return parsed;
}

function printLocalBackups(backupDir) {
  if (!fs.existsSync(backupDir)) {
    console.log('No local backups found.');
    return;
  }
  const files = fs.readdirSync(backupDir)
    .filter((name) => /^colector-.+\.manifest\.json$/.test(name))
    .sort()
    .reverse();
  if (!files.length) {
    console.log('No local backups found.');
    return;
  }
  for (const name of files) {
    const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, name), 'utf8'));
    console.log(manifest.createdAt + '\t' + manifest.backupId + '\t' + manifest.database.file);
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || !['create', 'list', 'verify', 'restore'].includes(command)) {
    throw new Error('Usage: node scripts/backup.js <create|list|verify|restore> [options]');
  }
  const options = parseOptions(args);
  const paths = resolvePaths(process.env, ROOT);

  if (command === 'create') {
    const backup = await createLocalBackup({ rootDir: ROOT, env: process.env });
    console.log('Validated local snapshot: ' + backup.backupId);
    console.log('Local copies: ' + backup.artifacts.length + ' files in BACKUP_DIR.');

    const remoteConfig = s3Configuration(process.env, false);
    if (!remoteConfig) {
      console.error('Offsite copy is not configured. Local files were retained; this backup is not complete.');
      process.exitCode = 2;
      return;
    }
    const keys = await uploadBackup(backup, process.env);
    console.log('Uploaded and read-back verified: ' + keys.length + ' objects.');
    return;
  }

  if (command === 'list') {
    printLocalBackups(paths.backupDir);
    if (options.remote) {
      const objects = await listRemoteBackups(process.env);
      for (const object of objects) {
        console.log(object.lastModified + '\t' + object.size + '\t' + object.key);
      }
    }
    return;
  }

  if (command === 'verify') {
    const filename = options.positional[0];
    if (!filename || options.positional.length !== 1) throw new Error('Usage: node scripts/backup.js verify <backup-file>');
    const filePath = path.resolve(paths.backupDir, filename);
    const result = await verifyLocalBackup(filePath, paths.backupDir);
    console.log('SQLite backup is valid.');
    console.log('Tables: ' + result.tables.join(', '));
    console.log('SHA-256: ' + result.sha256);
    return;
  }

  const localFilename = options.positional[0];
  if (options.positional.length > 1 || Boolean(localFilename) === Boolean(options['s3-key'])) {
    throw new Error('Specify exactly one local backup filename or --s3-key, and provide --to <staging-path> --confirm.');
  }
  const restored = await restoreToStaging({
    rootDir: ROOT,
    env: process.env,
    file: localFilename,
    s3Key: options['s3-key'],
    target: options.to,
    confirm: options.confirm
  });
  console.log('Validated database restored to a new staging file: ' + restored.target);
  console.log('The active database was not changed.');
}

main().catch((error) => {
  console.error('Backup operation failed: ' + (error && error.message ? error.message : 'unknown error'));
  process.exitCode = 1;
});
