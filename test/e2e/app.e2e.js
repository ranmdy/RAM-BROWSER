'use strict';

/**
 * E2E tests for RAM Browser using Playwright + Electron.
 *
 * These tests launch the real Electron application and interact with
 * the main browser window.
 *
 * Run: npx playwright test --config test/e2e/playwright.config.js
 */

const { test, expect } = require('@playwright/test');
const { _electron: electron } = require('playwright');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const APP_ENTRY = path.join(__dirname, '../../src/main/index.js');

let electronApp;
let window;
let scratchDir;

test.beforeAll(async () => {
  // Scratch userData so tests never touch real profiles/prefs.
  scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ram-e2e-'));
  electronApp = await electron.launch({
    args: [APP_ENTRY, '--use-mock-keychain'],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      RAM_USER_DATA: scratchDir,
      RAM_REQUIRE_VPN: '0'
    }
  });

  // Wait for the first window to open
  window = await electronApp.firstWindow();
  await window.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await electronApp?.close();
  if (scratchDir) fs.rmSync(scratchDir, { recursive: true, force: true });
});

// ── Dashboard renders ────────────────────────────────────────────────────────

test('app window title is RAM Browser', async () => {
  const title = await electronApp.evaluate(({ app }) => app.getName());
  expect(title).toBe('RAM Browser');
});

test('dashboard shows VPN status indicator', async () => {
  const vpnDot = window.locator('#statusRouteDot');
  await expect(vpnDot).toBeVisible({ timeout: 5000 });
});

test('dashboard has panic button', async () => {
  const panicBtn = window.locator('#btnPanic');
  await expect(panicBtn).toBeVisible({ timeout: 5000 });
});

// ── Tab management ───────────────────────────────────────────────────────────

test('can open a new tab', async () => {
  const before = await window.locator('.tab').count();
  await window.click('#tabBarNewBtn');
  await expect(window.locator('.tab')).toHaveCount(before + 1);
});

// ── Profile switcher ─────────────────────────────────────────────────────────

test('profile switcher is reachable via the shield panel', async () => {
  await window.click('#btnPrivacy');
  await expect(window.locator('#activeProfileName')).toBeVisible({ timeout: 5000 });
  await expect(window.locator('#newProfileBtn')).toBeVisible();
  await window.keyboard.press('Escape');
  await window.click('body', { position: { x: 5, y: 300 } }).catch(() => {});
});

// ── Security features ─────────────────────────────────────────────────────────

test('vault controls are present in the shield panel', async () => {
  await window.click('#btnPrivacy');
  await expect(window.locator('.vault-state-bar')).toBeVisible({ timeout: 5000 });
  await expect(window.locator('#lockVaultItem')).toBeVisible();
  await window.click('body', { position: { x: 5, y: 300 } }).catch(() => {});
});

test('screenshot shortcut is registered', async () => {
  const shortcut = await electronApp.evaluate(({ Menu }) => {
    const privacy = Menu.getApplicationMenu().items.find(item => item.label === 'Privacy');
    return privacy?.submenu.items.find(item => item.label === 'Screenshot Tool')?.accelerator;
  });
  expect(shortcut).toBe('CommandOrControl+Shift+S');
});

// ── Wipe engine ──────────────────────────────────────────────────────────────

test('wipe countdown is displayed', async () => {
  const wipeEl = window.locator('#statusWipe');
  await expect(wipeEl).toBeVisible({ timeout: 5000 });
});

test('grip moves a crowded window, stays reachable after resize and leaves tabs clickable',async()=>{
  const bounds=()=>electronApp.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].getBounds());
  const original=await bounds();
  const resize=box=>electronApp.evaluate(({BrowserWindow},box)=>BrowserWindow.getAllWindows()[0].setBounds(box),box);
  try {
    await resize({x:60,y:90,width:720,height:520});
    await window.evaluate(()=>{for(let n=0;n<20;n++) createTab({useHome:false});});
    const grip=window.locator('.window-grip');
    const before=await bounds();
    const box=await grip.boundingBox();
    expect(box.x+box.width).toBeCloseTo(before.width,0);
    const x=box.x+box.width/2,y=box.y+box.height/2;
    await window.mouse.move(x,y);
    await window.mouse.down();
    await window.mouse.move(x+36,y+39);
    await window.mouse.up();
    await expect.poll(bounds).toMatchObject({x:before.x+36,y:before.y+39});
    const corner=await window.locator('.window-resize').boundingBox();
    await window.mouse.move(corner.x+8,corner.y+8);
    await window.mouse.down();
    await window.mouse.move(corner.x-250,corner.y-160);
    await window.mouse.up();
    await expect.poll(bounds).toMatchObject({width:500,height:400});
    await expect(grip).toBeInViewport({ratio:1});
    const n=await window.locator('.tab').count();
    await window.click('#tabBarNewBtn');
    await expect(window.locator('.tab')).toHaveCount(n+1);
  }finally{await resize(original);}
});
