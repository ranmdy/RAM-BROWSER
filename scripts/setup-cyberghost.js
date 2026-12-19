'use strict';
// Personal installation from the original vendors. Keep third-party binaries
// out of Git and the distributed application. Updates require reviewed hashes.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { root, id, extension, executable } = require('../src/main/cyberghost');
if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('This engine build requires Apple Silicon macOS.');
fs.mkdirSync(root, {recursive:true, mode:0o700});
const tmp = fs.mkdtempSync(path.join(root, 'setup-'));
function download(name, url, hash) {
  const dest = path.join(tmp,name);
  const cached = process.env.RAM_ENGINE_CACHE && path.join(process.env.RAM_ENGINE_CACHE, name);
  if (cached && fs.existsSync(cached)) fs.copyFileSync(cached,dest);
  else execFileSync('/usr/bin/curl',['--proto','=https','--proto-redir','=https','-fLSs','--retry','2',url,'-o',dest],{stdio:'inherit'});
  if (createHash('sha256').update(fs.readFileSync(dest)).digest('hex') !== hash) {
    throw Error('Unexpected '+ name +' build. Review the upstream update before changing the digest.');
  }
  return dest;
}
try {
  if (!fs.existsSync(executable)) {
    const archive = download('chrome.zip','https://storage.googleapis.com/chrome-for-testing-public/159.0.8154.112/mac-arm64/chrome-mac-arm64.zip',
      '5e17989f49537c43cc79c976d395f59fdae24d3e5c819922fd7ead662d9ad743');
    execFileSync('/usr/bin/ditto',['-x','-k',archive,tmp]);
    fs.renameSync(path.join(tmp,'chrome-mac-arm64'),path.join(root,'chrome-mac-arm64'));
  }
  if (!fs.existsSync(path.join(extension,'manifest.json'))) {
    const crx = fs.readFileSync(download('cyberghost.crx',
      'https://clients2.google.com/service/update2/crx?response=redirect&prodversion=148.0.0.0&acceptformat=crx3&x=id%3D'+id+'%26installsource%3Dondemand%26uc',
      '59a41bd95f78f052a4bc56cb82f2a5cbce633a45d32d0b75190e3e90370d237d'));
    // Author key from this exact CRX3 header preserves the store identity
    // when loading unpacked. Leave all vendor scripts and resources intact.
    const key = crx.subarray(577,871);
    const keyId = createHash('sha256').update(key).digest('hex').slice(0,32).replace(/./g,c => 'abcdefghijklmnop'[parseInt(c,16)]);
    if (keyId !== id) throw Error('Extension identity mismatch');
    const zip = path.join(tmp,'extension.zip');
    fs.writeFileSync(zip,crx.subarray(12+crx.readUInt32LE(8)));
    const folder = path.join(tmp,'extension');
    execFileSync('/usr/bin/ditto',['-x','-k',zip,folder]);
    const manifest = path.join(folder,'manifest.json');
    const data = JSON.parse(fs.readFileSync(manifest,'utf8').replace(/,\s*}/g,'}'));
    data.key = key.toString('base64');
    fs.writeFileSync(manifest,JSON.stringify(data));
    fs.renameSync(folder,extension);
  }
  console.log('RAM CyberGhost engine installed locally.');
} finally { fs.rmSync(tmp,{ recursive:true,force:true }); }
