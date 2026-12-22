'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync,spawn}=require('node:child_process');
const {once}=require('node:events');
const {stage,paths,identity}=require('../scripts/update-mac');
const mac={skip:process.platform!=='darwin'};
function fixture(t) {
  const parent=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'ram-swap-')));
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
  const {installed,exe,pending}=paths(parent);
  const build=path.join(parent,'Next.app');
  for (const [index,dir] of [installed,build].entries()) {
    fs.mkdirSync(path.join(dir,'Contents/MacOS'),{recursive:true});
    fs.writeFileSync(path.join(dir,'Contents/Info.plist'),`<?xml version="1.0" encoding="UTF-8"?>
      <plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.rambrowser.discord</string>
      <key>CFBundleExecutable</key><string>RAM Browser</string><key>CFBundleVersion</key><string>${index+1}</string>
      <key>CFBundlePackageType</key><string>APPL</string></dict></plist>`);
    execFileSync('/usr/bin/xcrun',['clang','-x','c','-','-o',path.join(dir,'Contents/MacOS/RAM Browser')],{
      input:'#include <stdio.h>\nint main(){return getchar()==113?0:1;}'});
    execFileSync('/usr/bin/codesign',['--force','--sign','-',dir],{stdio:'ignore'});
  }
  return {parent,installed,exe,pending,build};
}
test('local update waits for normal exit, retains rollback and never changes profile files',mac,async t=>{
  const {parent,installed,exe,pending,build}=fixture(t);
  const sentinel=path.join(parent,'profile-data');
  fs.writeFileSync(sentinel,'unchanged');
  const old=identity(installed),next=identity(build);
  const app=spawn(exe);
  t.after(()=>app.kill());
  await once(app,'spawn');
  let waiting=false;
  await stage(parent,build,false,()=>{
    if (waiting) return;
    assert.ok(fs.existsSync(pending));
    assert.equal(identity(installed),old);
    waiting=true;
    app.stdin.end('q');
  });
  assert.equal(waiting,true);
  assert.equal(identity(installed),next);
  assert.ok(!fs.existsSync(pending));
  await stage(parent,null,true,()=>{});
  assert.equal(identity(installed),old);
  assert.equal(fs.readFileSync(sentinel,'utf8'),'unchanged');
});
test('abnormal exit and altered payloads leave the current application in place',mac,async t=>{
  const {parent,installed,exe,pending,build}=fixture(t);
  const old=identity(installed);
  const app=spawn(exe);
  t.after(()=>app.kill());
  await once(app,'spawn');
  await assert.rejects(stage(parent,build,false,()=>app.kill()),/clean quit/);
  assert.ok(!fs.existsSync(pending));
  fs.appendFileSync(path.join(build,'Contents/Info.plist'),' ');
  await assert.rejects(stage(parent,build,false,assert.fail));
  assert.equal(identity(installed),old);
});
