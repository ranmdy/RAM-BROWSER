'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const {createInterface}=require('node:readline');

function watchPower(packaged,report,failed) {
  const exe=packaged ? path.join(path.dirname(process.execPath),'ram-power') : '/usr/bin/swift';
  const args=packaged ? [] : [path.resolve(__dirname,'../../../native/NotificationPower.swift')];
  const child=spawn(exe,args,{stdio:['pipe','pipe','ignore'],env:{HOME:require('node:os').homedir(),PATH:'/usr/bin:/bin'}});
  let stopped=false;
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{
    if (stopped || !/^[01] (-1|\d{1,3})$/.test(line)) return;
    const [off,level]=line.split(' ').map(Number);
    report(!!off,level>=0 && level<=100 ? level : null);
  });
  child.stdin.on('error',()=>{});
  child.on('error',()=>{}); // close follows a failed launch too
  child.once('close',()=>{if (!stopped) failed();});
  return ()=>{stopped=true;lines.close();child.stdin.end();};
}

// One assertion for the active profile, regardless of tab or window count.
// The display can go dark and the Mac can still be put to sleep explicitly.
function createMonitor({blocker,monitor,watch,changed,screen,recover}) {
  let id=null, unwatch=null, tick=null, level=null, suspended=false, failed=false;
  let policy={}, state={active:false,reason:'off'}, previousOnline=true;
  function refresh() {
    const {mode,eligible,permitted,blocked,online}=policy;
    const watching=eligible && (mode!=='off' || policy.telegramDetails);
    if (!watching) {
      if (unwatch) {unwatch();unwatch=null;screen(false);}
      level=null;
      failed=false;
    } else if (!unwatch && !failed) {
      unwatch=watch((off,value)=>{level=value;screen(off);refresh();},()=>{
        failed=true;level=null;unwatch=null;refresh();
      });
    }
    const battery=monitor.isOnBatteryPower();
    let reason=mode==='off' ? 'off' : !eligible ? 'tabs' : !permitted ? 'locked' :
      suspended ? 'sleep' : battery && mode!=='always' ? 'battery' :
      battery && level===null ? 'unknown' : battery && level<=20 ? 'low' : '';
    if (reason && id!==null) {blocker.stop(id);id=null;}
    if (!reason && id===null) {
      try { id=blocker.start('prevent-app-suspension'); }
      catch { reason='error'; }
    }
    const next={active:id!==null,reason:reason || (blocked?'blocked':!online?'offline':'active'),battery,level,failed};
    if (JSON.stringify(next)!==JSON.stringify(state)) {state=next;changed(state);}
    // Passive reachability checks only. No external probe or page refresh.
    if (id!==null && !tick) {
      tick=setInterval(()=>recover(false),15000);
      tick.unref();
    } else if (id===null && tick) {clearInterval(tick);tick=null;}
  }
  function update(next) {
    const restored=next.online && !previousOnline;
    previousOnline=next.online;
    policy=next;
    refresh();
    return restored;
  }
  monitor.on('on-ac',refresh);
  monitor.on('on-battery',()=>{
    unwatch?.();unwatch=null;level=null;failed=false;
    refresh();
  });
  monitor.on('suspend',()=>{suspended=true;refresh();});
  monitor.on('resume',()=>{
    suspended=false;
    failed=false;
    refresh();
    recover(true);
  });
  return {update,state:()=>state};
}
module.exports={createMonitor,watchPower};
