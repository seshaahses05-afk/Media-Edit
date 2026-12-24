// electron-builder afterPack: the app gets Electron's patent-free ffmpeg.dll in place of the full one,
// before the installer is made. The file is checked after copying; anything else stops the build.
const { createHash } = require('node:crypto');
const { copyFileSync, readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const { PACK_FREE_SHA256 } = require(join(root, 'dist', 'node', 'shared', 'playback-pack.js'));
  const free = join(root, 'build', 'free-ffmpeg', 'ffmpeg.dll');
  if (!existsSync(free) || sha(free) !== PACK_FREE_SHA256) throw new Error('after-pack: run scripts/free-ffmpeg.mjs first (patent-free ffmpeg.dll missing or wrong).');
  const target = join(context.appOutDir, 'ffmpeg.dll');
  copyFileSync(free, target);
  if (sha(target) !== PACK_FREE_SHA256) throw new Error('after-pack: ffmpeg.dll in the app is not the patent-free one.');
  console.log('  • after-pack: patent-free ffmpeg.dll put in the app');
};
