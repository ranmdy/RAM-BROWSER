'use strict';
// Only build locally. Publishing is a separate, explicit action.
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const env = process.env;

function release() {
  if (process.platform !== 'darwin') throw Error('A Mac is required.');
  const identities = execFileSync('/usr/bin/security',['find-identity','-v','-p','codesigning'], {encoding:'utf8'});
  if (!identities.includes('Developer ID Application:')) throw Error('Missing Apple Developer ID Application signing identity.');
  if (!env.APPLE_KEYCHAIN_PROFILE && !(env.APPLE_ID && env.APPLE_TEAM_ID && env.APPLE_APP_SPECIFIC_PASSWORD) &&
      !(env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER)) throw Error('Missing Apple notarization credentials.');
  const output = path.resolve('dist/release');
  execFileSync(path.resolve('node_modules/.bin/electron-builder'),[
    '--mac','zip','--arm64','--publish','never','-c.forceCodeSigning=true',
    '-c.mac.notarize=true','-c.directories.output='+output
  ],{stdio:'inherit'});
  const bundle = path.join(output,'mac-arm64','Ram Browser.app');
  execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit'});
  execFileSync('/usr/bin/xcrun',['stapler','validate',bundle],{stdio:'inherit'});
  execFileSync('/usr/sbin/spctl',['--assess','--type','execute',bundle],{stdio:'inherit'});
}
try { release(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
