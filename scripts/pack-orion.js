'use strict';
const {execFileSync} = require('node:child_process');
const path = require('node:path');

// Compile the helper into the bundle before electron-builder signs it.
module.exports = async ({electronPlatformName,appOutDir,packager,arch})=>{
  if (electronPlatformName !== 'darwin') return;
  const target = arch === 3 ? 'arm64' : 'x86_64';
  const app = packager.appInfo.productFilename+'.app';
  for (const [file,name] of [['OrionWindow','ram-orion'],['NotificationPower','ram-power']]) {
    const output = path.join(appOutDir,app,'Contents','MacOS',name);
    execFileSync('/usr/bin/xcrun',['swiftc','-O','-target',target+'-apple-macosx12.0',
      path.resolve(__dirname,'../native/'+file+'.swift'),'-o',output],{stdio:'inherit'});
  }
};
