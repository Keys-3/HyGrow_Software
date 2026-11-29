import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { resolve } = require('metro-resolver');
const { resolver } = require('../metro.config.js');
const originModulePath = fileURLToPath(new URL('../firebase.ts', import.meta.url));

for (const platform of ['ios', 'android', 'web']) {
  test(`${platform} uses the platform-specific Firebase Auth initializer`, () => {
    const resolved = resolve({
      originModulePath,
      sourceExts: resolver.sourceExts,
      assetExts: new Set(resolver.assetExts),
      preferNativePlatform: platform !== 'web',
      getPackageForModule: () => null,
      fileSystemLookup: candidate => {
        const info = fs.statSync(candidate, { throwIfNoEntry: false });
        return info ? { exists: true, type: info.isFile() ? 'f' : 'd', realPath: candidate } : { exists: false };
      },
    }, './src/services/firebaseAuth', platform);
    if (platform === 'web') {
      assert.equal(path.basename(resolved.filePath), 'firebaseAuth.ts');
    } else {
      assert.match(path.basename(resolved.filePath), /^firebaseAuth\.(?:ios|android|native)\.[jt]s$/);
      assert.match(fs.readFileSync(resolved.filePath, 'utf8'), /getReactNativePersistence\(AsyncStorage\)/);
    }
  });
}
