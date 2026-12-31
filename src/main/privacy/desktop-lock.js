'use strict';

// macOS can announce an unlock before its idle-state query stops returning
// "locked". There may be no more events once the query catches up. Keep
// explicit locks authoritative and retry only while waiting for that query.
function createDesktopLock(monitor,platform=process.platform) {
  let screenLocked=false, displayOff=false, suspended=false;
  let retry=null, delay=150, notify;

  function locked() {
    if (screenLocked || displayOff || suspended) return true;
    const state=monitor.getSystemIdleState(60);
    const hidden=state==='locked' || (platform==='darwin' && state==='unknown');
    if (hidden && notify && !retry) {
      retry=setTimeout(recheck,delay);
      retry.unref();
      delay=Math.min(3000,delay*2);
    }
    return hidden;
  }

  function recheck() {
    retry=null;
    if (locked()) return;
    delay=150;
    // Re-enter the normal unlock path. Each window must still pass the
    // active profile and PIN checks before receiving any workspace data.
    notify(false);
  }

  function changed() {
    clearTimeout(retry);
    retry=null;
    delay=150;
    notify(locked());
  }

  function watch(onLock) {
    notify=onLock;
    monitor.on('lock-screen',()=>{screenLocked=true;changed();});
    monitor.on('unlock-screen',()=>{screenLocked=false;changed();});
    monitor.on('ram-display-sleep',off=>{
      if (displayOff===off) return;
      displayOff=off;
      changed();
    });
    monitor.on('suspend',()=>{suspended=true;changed();});
    monitor.on('resume',()=>{suspended=false;changed();});
  }

  return {locked,watch};
}

module.exports={createDesktopLock};
