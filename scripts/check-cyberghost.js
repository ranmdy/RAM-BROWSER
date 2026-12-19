'use strict';
// Exercise the actual RAM application in a disposable profile. External IP
// checks only run with --live. The normal check uses an offline extension host.
const { _electron: electron } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { probe } = require('../src/main/cyberghost');

(async () => {
  const live = process.argv.includes('--live');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'ram-ghost-check-'));
  let app, page;
  try {
    const exe = process.env.RAM_TEST_EXE;
    app = await electron.launch({
      ...(exe ? {executablePath:exe} : {}),
      args:[...(exe ? [] : [path.resolve(__dirname,'..')]),'--use-mock-keychain'],
      env:{...process.env, NODE_ENV:'test', RAM_USER_DATA:dir, RAM_REQUIRE_VPN:'0',
        RAM_PROXY_URL:'',PHANTOM_PROXY_URL:'',RAM_GHOST_LIVE:live?'1':'0'}
    });
    page = await app.firstWindow();
    await page.waitForSelector('#spaces button');
    const publicIP = () => app.evaluate(async({session},url)=>{
      const response = await session.fromPartition('ram-default').fetch(url+'?ram='+Date.now(),
        {cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(20000)});
      if (!response.ok) throw Error('IP check failed');
      const ip = (await response.text()).match(/^ip=(.+)$/m)?.[1];
      if (!ip) throw Error('Missing public IP');
      return ip;
    },probe);
    const before = live && await publicIP();
    await page.click('#btnVpn');
    const state = await page.evaluate(()=>phantom.engine.status());
    assert.ok(state.available,'Run npm run setup:vpn first.');
    for (const country of live ? ['Romania'] : state.countries) {
      await page.selectOption('#engineCountry', country);
      await page.click('#engineToggle');
      try {
        await page.waitForSelector('#engineToggle[data-phase="connected"], #engineToggle[data-phase="blocked"]',{timeout:25000});
        const result = await page.evaluate(()=>phantom.engine.status());
        assert.equal(result.phase,'connected');
        assert.equal(result.country,country);
        const routed = await app.evaluate(async({session},url)=>{
          const names = ['default','work','social','finance','research'];
          const routes = await Promise.all(names.map(c=>session.fromPartition('ram-'+c).resolveProxy(url)));
          return routes.every(r=>r.startsWith('HTTPS ') && r===routes[0] && !r.includes('DIRECT'));
        },probe);
        assert.ok(routed,'Route mismatch between RAM containers');
        console.log(country+' • all five RAM containers selected the same HTTPS route');
        if (live) {
          const during = await publicIP();
          assert.ok(before !== during,'Public IP did not change');
          console.log('RAM public IP changed');
        }
      } finally {
        await page.evaluate(()=>phantom.engine.disconnect());
        assert.equal((await page.evaluate(()=>phantom.engine.status())).phase,'idle');
        assert.deepEqual(fs.readdirSync(path.join(dir,'vpn-sessions')),[]);
        if (live) {
          assert.ok(before === await publicIP(),'Original route did not return');
          console.log('Disconnected and verified the original public IP');
        }
      }
    }
  } finally {
    try { await app?.close(); }
    finally { fs.rmSync(dir,{recursive:true,force:true}); }
  }
})().catch(e=>{ console.error(e.message.slice(0,240));process.exitCode=1; });
