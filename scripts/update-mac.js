'use strict';

// Personal Apple silicon build only. Builds come from this checkout. Neither
// the browser nor websites may supply an executable, path, feed or command.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {execFileSync,spawn,fork}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const run=(exe,args)=>execFileSync(exe,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const name='RAM Browser.app';
const payload=path.resolve(__dirname,'../dist/personal/mac-arm64',name);
const apps=path.join(os.homedir(),'Applications');

function identity(bundle) {
  assert.ok(fs.lstatSync(bundle).isDirectory(),'Expected an application directory');
  run('/usr/bin/codesign',['--verify','--deep','--strict',bundle]);
  const details=require('node:child_process').spawnSync('/usr/bin/codesign',['-dv','--verbose=4',bundle],{encoding:'utf8'});
  const info=details.stderr;
  assert.ok(details.status===0 && /^Identifier=com\.rambrowser\.discord$/m.test(info) &&
    /^Signature=adhoc$/m.test(info),'Expected RAM Browser personal build');
  const hash=/^CDHash=([0-9a-f]+)$/m.exec(info)?.[1];
  assert.ok(hash,'Missing code signature');
  return hash;
}
function running(exe) {
  const lines=run('/bin/ps',['-axo','pid=,comm=']).split('\n');
  return lines.map(s=>s.trim().match(/^(\d+)\s+(.+)$/)).filter(m=>m?.[2]===exe).map(m=>Number(m[1]));
}
function waitForExit(tool,pid,exe,ready) {
  return new Promise((resolve,reject)=>{
    const proc=spawn(tool,['wait',String(pid),exe],{stdio:['ignore','pipe','inherit']});
    proc.on('error',reject);
    proc.stdout.once('data',()=>{try {ready();} catch(error){proc.kill();reject(error);}});
    proc.once('close',code=>code===0 ? resolve() : reject(Error('No clean quit observed. Original app retained.')));
  });
}
function paths(parent) {
  const root=path.join(parent,'.ram-browser-updates');
  const installed=path.join(parent,name);
  return {root,installed,exe:path.join(installed,'Contents/MacOS/RAM Browser'),
    pending:path.join(root,'pending.json'),last:path.join(root,'last.json')};
}
function read(file) {
  return JSON.parse(fs.readFileSync(file,'utf8'));
}
function write(file,value) {
  const temp=file+'.'+randomUUID();
  fs.writeFileSync(temp,JSON.stringify(value),{mode:0o600,flag:'wx',flush:true});
  fs.renameSync(temp,file);
}
async function stage(parent,source,rollback,ready) {
  const {root,installed,exe,pending,last}=paths(parent);
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  assert.ok(fs.lstatSync(root).isDirectory() && fs.statSync(root).uid===process.getuid());
  const before=identity(installed);
  const id=randomUUID();
  const dir=path.join(root,id);
  const candidate=path.join(dir,name);
  const tool=path.join(dir,'swap');
  if (fs.existsSync(pending)) {
    const previous=read(pending);
    try { process.kill(previous.pid,0); throw Error('An update is already queued.'); }
    catch (error) {if (error.code!=='ESRCH') throw error;}
    fs.unlinkSync(pending);
  }
  fs.writeFileSync(pending,JSON.stringify({pid:process.pid,id}),{flag:'wx',mode:0o600});
  try {
    fs.mkdirSync(dir,{mode:0o700});
    if (rollback) {
      const prior=read(last);
      assert.ok(/^[a-f0-9-]{36}$/.test(prior.id) && prior.after===before,'Installed app changed since update');
      source=path.join(root,prior.id,name);
      assert.equal(identity(source),prior.before,'Previous bundle changed');
    }
    const after=identity(source);
    assert.notEqual(after,before,'That build is already installed');
    run('/usr/bin/ditto',[source,candidate]);
    assert.equal(identity(candidate),after);
    run('/usr/bin/xcrun',['clang','-Wall','-Werror',path.resolve(__dirname,'../native/UpdateSwap.c'),'-o',tool]);
    const pids=running(exe);
    assert.ok(pids.length<=1,'Multiple workspace processes are running');
    if (pids.length) await waitForExit(tool,pids[0],exe,()=>{
      write(pending,{pid:process.pid,id,waiting:true,rollback});
      ready('Queued for normal quit. RAM stays open.');
    });
    // Recheck both signatures and the process list immediately before swap.
    assert.equal(identity(candidate),after,'Queued build changed');
    assert.equal(identity(installed),before,'Installed build changed');
    assert.equal(read(pending).id,id);
    assert.equal(running(exe).length,0,'RAM reopened. No change made.');
    run(tool,['swap',installed,candidate]);
    try {
      assert.equal(identity(installed),after);
      write(last,{id,before,after});
    } catch (error) {
      if (!running(exe).length) run(tool,['swap',installed,candidate]);
      throw error;
    }
    ready('Installed. Previous build retained for rollback.');
  } finally {
    if (fs.existsSync(pending) && read(pending).id===id) fs.unlinkSync(pending);
  }
}

function main() {
  assert.ok(process.platform==='darwin' && process.arch==='arm64');
  const rollback=process.argv.includes('--rollback');
  if (process.send && process.argv.includes('--worker')) {
    const signal=(message,failed=false)=>{
      console.log(message);
      if (process.connected) { process.send({message,failed}); process.disconnect(); }
    };
    stage(apps,payload,rollback,signal).catch(error=>{signal(error.message,true);process.exitCode=1;});
    return;
  }
  if (!rollback) {
    run('/usr/bin/codesign',['--force','--deep','--sign','-',payload]);
  }
  const {root}=paths(apps);
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const log=fs.openSync(path.join(root,'install.log'),fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW,0o600);
  const child=fork(__filename,['--worker',...(rollback?['--rollback']:[])],{
    detached:true,stdio:['ignore',log,log,'ipc'],cwd:root,
    env:{HOME:os.homedir(),PATH:'/usr/bin:/bin:/usr/sbin:/sbin'}
  });
  fs.closeSync(log);
  let reported=false;
  child.once('message',({message,failed})=>{
    reported=true;
    console.log(message);
    if (failed) process.exitCode=1;
    child.unref();
  });
  child.once('exit',()=>{if(!reported) process.exitCode=1;});
}
if (require.main===module) main();
module.exports={identity,paths,stage,waitForExit};
