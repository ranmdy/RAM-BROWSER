'use strict';

// Produce a relocatable file, but install the app at a single fixed location
// under the current user's home. Never search for older apps or touch profiles.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const {identity} = require('./update-mac');
const {version} = require('../package.json');
const run = (cmd,args)=>execFileSync(cmd,args,{encoding:'utf8'});
const name = 'RAM Browser.app';
const product = 'com.rambrowser.personal.pkg';
const output = path.resolve(__dirname,'../dist/installers');
const source = path.resolve(__dirname,'../dist/personal/mac-arm64',name);
const filename = 'RAM-Browser-'+version+'-mac-arm64.pkg';

function build() {
  assert.ok(process.platform==='darwin' && process.arch==='arm64');
  assert.match(version,/^\d+\.\d+\.\d+$/);
  assert.equal(run('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','-o','-',path.join(source,'Contents/Info.plist')]).trim(),version);
  fs.mkdirSync(output,{recursive:true});
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(),'ram-package-'));
  const root = path.join(scratch,'root');
  const app = path.join(root,name);
  const productFile = path.join(scratch,filename);
  const component = path.join(scratch,'Browser.pkg');
  const distribution = path.join(scratch,'Distribution.xml');
  const manifest = path.join(scratch,'Component.plist');
  try {
    fs.mkdirSync(root);
    run('/usr/bin/ditto',[source,app]);
    run('/usr/bin/codesign',['--force','--deep','--sign','-',app]);
    const hash = identity(app);
    fs.writeFileSync(manifest,`<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><array><dict>
  <key>RootRelativeBundlePath</key><string>RAM Browser.app</string>
  <key>BundleIsRelocatable</key><false/>
  <key>BundleIsVersionChecked</key><true/>
  <key>BundleHasStrictIdentifier</key><true/>
  <key>BundleOverwriteAction</key><string>upgrade</string>
</dict></array></plist>`);
    run('/usr/bin/pkgbuild',['--root',root,'--identifier',product,'--version',version,
      '--install-location','/Applications','--component-plist',manifest,component]);
    const resources = path.join(scratch,'resources');
    fs.mkdirSync(resources);
    fs.writeFileSync(path.join(resources,'Welcome.html'),`<!DOCTYPE html><html lang="en"><meta charset="utf-8">
<style>body{font:14px -apple-system;line-height:1.5}h1{font-size:23px}small{font-size:12px}</style>
<h1>RAM Browser</h1><small>Version ${version} · Apple silicon · Personal test build</small>
<p>This installs RAM Browser in the Applications folder in your home folder. Save your work and quit the browser before continuing.</p>
<p>Your existing multi-account workspace stays on this Mac. Open RAM Browser from your home folder after installation. A new Mac starts with empty sessions.</p>
<p>CyberGhost uses a separate local installation. The installer contains no accounts, credentials or VPN binaries.</p></html>`);
    fs.writeFileSync(distribution,`<?xml version="1.0" encoding="utf-8"?>
<installer-gui-script minSpecVersion="2">
  <title>RAM Browser ${version}</title>
  <welcome file="Welcome.html" mime-type="text/html"/>
  <options customize="never" require-scripts="false" hostArchitectures="arm64"/>
  <domains enable_anywhere="false" enable_currentUserHome="true" enable_localSystem="false"/>
  <volume-check><allowed-os-versions><os-version min="13.0"/></allowed-os-versions></volume-check>
  <choices-outline><line choice="browser"/></choices-outline>
  <choice id="browser" title="RAM Browser" visible="false"><pkg-ref id="${product}"/></choice>
  <pkg-ref id="${product}" version="${version}" onConclusion="none">Browser.pkg</pkg-ref>
  <pkg-ref id="${product}"><must-close><app id="com.rambrowser.discord"/></must-close></pkg-ref>
</installer-gui-script>`);
    run('/usr/bin/productbuild',['--distribution',distribution,'--resources',resources,
      '--package-path',scratch,productFile]);
    const expanded = path.join(scratch,'verify');
    run('/usr/sbin/pkgutil',['--expand-full',productFile,expanded]);
    const payload = path.join(expanded,'Browser.pkg','Payload');
    assert.deepEqual(fs.readdirSync(payload),[name]);
    assert.equal(identity(path.join(payload,name)),hash,'Packaged signature changed');
    const domains = run('/usr/sbin/installer',['-dominfo','-pkg',productFile]);
    assert.match(domains,/CurrentUserHomeDirectory/);
    assert.doesNotMatch(domains,/LocalSystem/);
    const digest = createHash('sha256').update(fs.readFileSync(productFile)).digest('hex');
    fs.renameSync(productFile,path.join(output,filename));
    fs.writeFileSync(path.join(output,filename+'.sha256'),digest+'  '+filename+'\n');
    console.log('Verified',path.join(output,filename));
  } finally {
    fs.rmSync(scratch,{recursive:true,force:true});
  }
}
build();
