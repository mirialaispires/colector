'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { resolveDatabasePath } = require('../server/database-path');

const ROOT = path.resolve(__dirname, '..');
const automationEnabled = process.env.BACKUP_AUTOMATION_ENABLED === '1';
let activeChild;

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (activeChild && !activeChild.killed) activeChild.kill(signal);
  });
}

function runNodeScript(script, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, script), ...args], { cwd: ROOT, env, stdio: 'inherit' });
    activeChild = child;
    child.once('error', (error) => {
      activeChild = undefined;
      reject(error);
    });
    child.once('exit', (code, signal) => {
      activeChild = undefined;
      if (signal) return reject(new Error(script + ' exited after ' + signal + '.'));
      resolve(code === null ? 1 : code);
    });
  });
}

async function start() {
  let env = { ...process.env };
  if (automationEnabled) {
    const databasePath = resolveDatabasePath(env, ROOT);
    if (fs.existsSync(databasePath)) {
      const backupStatus = await runNodeScript('scripts/backup.js', ['create'], env);
      if (backupStatus !== 0) {
        throw new Error('Pre-start backup did not complete successfully. The application was not started.');
      }
    }
    env.COLECTOR_BACKUP_STARTUP_VERIFIED = '1';
  }

  const serverStatus = await runNodeScript('server/server.js', [], env);
  process.exitCode = serverStatus;
}

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
