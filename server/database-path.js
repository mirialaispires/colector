'use strict';

const path = require('node:path');

function isProductionEnvironment(env) {
  return env.NODE_ENV === 'production' || Boolean(env.RAILWAY_ENVIRONMENT);
}

function resolveDataDir(env, rootDir) {
  if (isProductionEnvironment(env) && (!env.DATA_DIR || !path.isAbsolute(env.DATA_DIR))) {
    throw new Error('Production DATA_DIR must be an absolute persistent-volume path.');
  }
  const root = path.resolve(rootDir);
  return path.resolve(env.DATA_DIR || path.join(root, 'data'));
}

function resolveDatabasePath(env, rootDir) {
  return path.join(resolveDataDir(env, rootDir), 'colector.db');
}

module.exports = { isProductionEnvironment, resolveDataDir, resolveDatabasePath };
