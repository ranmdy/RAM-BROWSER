# RAM Browser

A personal desktop browser with five separate cookie jars, scheduled cleanup and optional browser-only routing through the CyberGhost Chrome extension. This development build has been tested on Apple Silicon macOS.

![RAM Browser in light mode](docs/assets/ram-light.png)

[Dark mode](docs/assets/ram-dark.png) · [Recovered roadmap, audit and remaining work](BROWSER-REVIEW.md)

## Run locally

Use a current Node.js LTS and npm. The optional setup step downloads Google Chrome for Testing and CyberGhost directly from Google on Apple Silicon. Skip it to use just the main browser.

```sh
npm ci
npm run setup:vpn
npm start
```

## Keep sign-ins across restarts

1. Save any work in the current profile. Click **Private** in the status bar or open **Settings → Privacy**.
2. Enable **Remember sign-ins** and confirm. Changing modes closes the profile’s regular tabs in all windows and clears its current cookies, site storage and saved tabs. It starts a fresh session for the selected mode.
3. Sign in once in your chosen container. Select the website’s own “Stay signed in” option if offered. Return to the same profile and container after restarting. The status bar displays **Persistent**.
4. Leave **Auto-Wipe Interval** and **Wipe on Quit** off for that profile to keep eligible sign-ins. Both are off by default when you enable persistence. Leave **Settings → General → Restore tabs on startup** on to also reopen the primary window’s saved tabs.

[See the storage settings](docs/assets/ram-storage.png)

| Behaviour | Private (default) | Persistent |
| --- | --- | --- |
| Regular cookies and website storage | In memory | Stored on this device per profile and container |
| Normal quit or profile switch | Site data cleared | Eligible sign-ins retained unless wiped |
| Scheduled wipe | Every 24 hours by default | Off until you select an interval |
| Wipe Now, Panic or decoy unlock | Clear current session and saved tabs | Also clear the active profile’s remembered sign-ins |
| Wipe one container | Clear just that container’s site data | Also remove its saved sign-ins |

Persistent mode uses [Electron’s disk-backed sessions](https://www.electronjs.org/docs/latest/api/session). Sites can expire sessions, request additional verification or use [session-only cookies](https://www.electronjs.org/docs/latest/api/cookies) that disappear on quit. RAM never extends a cookie’s lifetime. This feature does not transfer live Orion logins, save passwords, preserve unsaved forms or reconnect CyberGhost on startup.

A profile PIN gates tab restoration and browser access. The browser’s website storage uses Chromium’s disk protection and is outside the PIN-encrypted tab snapshot. Use an OS account you trust. Other persistent profiles keep their own data during a wipe of the active profile. File → New Profile Window always uses isolated temporary storage.

## Choose a browsing session

**Regular tabs** open in Default, Work, Social, Finance or Research. Each uses a separate Electron session in either mode. Select a container on the start page or use the tab context menu. Regular tabs connect directly by default. A custom proxy in Settings → Network applies for the current session. Enable the proxy requirement to block remote requests when unconfigured. For startup enforcement, set `RAM_REQUIRE_VPN=1` and provide a trusted `RAM_PROXY_URL` if available. A local Tor listener can also be selected. A configured endpoint alone does not establish anonymity or confirm its exit IP.

### CyberGhost inside RAM

1. Click **VPN** in the toolbar. Disconnect a custom proxy or Tor first.
2. Choose Romania, the Netherlands, Germany or the United States and click **Connect**. Existing tabs stay open. Switching routes closes existing network connections, which can interrupt an upload or a call.
3. Click **Test connection** to check the current public IP and location with Cloudflare. Click **Back to browser** to resume using your existing tabs. To change countries, disconnect first.
4. Click **Disconnect** to stop the proxy. Disconnecting restores direct access unless **Require a proxy for RAM tabs** is on. Enable that setting before quitting if you want remote requests blocked on the next launch until you reconnect.

[Network settings](docs/assets/ram-network.png)

This uses the real [CyberGhost extension](https://chromewebstore.google.com/detail/ffbkglfijbcbgblgflchnbphjdllaogb) in a sandboxed [headless Chrome](https://developer.chrome.com/docs/chromium/headless) process. RAM controls the extension’s popup via a private pipe because [Electron’s extension APIs](https://www.electronjs.org/docs/latest/api/extensions) lack Chrome’s proxy controls. Chromium resolves the extension’s [proxy setting](https://developer.chrome.com/docs/extensions/reference/api/proxy) in an isolated session. RAM accepts one HTTPS proxy in the pinned provider pool, verifies that its managed sessions select that route, and applies it to existing and new RAM containers. RAM keeps its own pages, cookies, filters and storage modes. No separate browser window opens.

The toolbar indicates a configured route. It cannot establish anonymity or continuous reachability. This covers regular RAM browsing traffic. It does not change system VPN settings or guarantee coverage for all protocols, local addresses, WebRTC or DNS. There is no silent fallback to a direct browser route when the helper fails. If the extension stops, a route fails to apply, or a PIN lock, profile change or full wipe stops an active connection, RAM blocks remote requests until you retry or explicitly reset the route. Restarting RAM starts a new session with the normal proxy preferences.

The engine and extension stay installed under `~/Library/Application Support/RAM Browser Engines`. RAM uses a temporary helper profile per connection and removes it at shutdown. Crashes or failed cleanup can leave files behind. Your normal browser profiles are never used by the helper.

The setup script pins Chrome for Testing 159.0.8154.112 and CyberGhost 10.0.0. The unpacked store build retains the original extension ID via the public key in its manifest. These local components do not auto-update. Review new vendor releases, hashes and compatibility before upgrading. An unexpected store build stops setup. Third-party binaries are excluded from Git and the app bundle.

## Import your own cookies

1. Start with a trusted WebExtension JSON export or Netscape `cookies.txt` file. A bookmark or password export will not work. Cookies may grant account access. Never send an export to someone else.
2. Choose **Settings → Import cookies**, select a destination container and choose the file. Check the site summary and confirm the import. Existing sign-ins can be replaced.
3. Reload the site in that container. Delete the source file when you no longer need it. Some services require a new login.

RAM reads a selected local file up to 5 MiB and 5,000 records. It skips expired, unsupported, partitioned and malformed entries. It does not read another browser’s private profile. Imported cookies follow the selected profile’s storage policy and their original expiry.

**Orion on macOS** documents [extension support](https://help.kagi.com/orion/browser-extensions/macos-extensions.html). I could not verify a native cookie export in [Orion’s documentation](https://help.kagi.com/orion/faq/faq.html). If a cookie manager you already trust works in your Orion version, export only the desired site in JSON or Netscape format. [Cookie-Editor](https://cookie-editor.com/) describes both formats. Orion compatibility and transfer of real signed-in sessions remain unverified.

## Privacy boundaries

- The shield opens profile and privacy controls. In private mode the default wipe timer runs for 24 hours while the profile is active in RAM. Timers restart on relaunch and profile activation. Adjust it in Settings → Privacy. A full wipe clears open browsing sessions and the active profile’s saved tabs. The panic shortcut is Command or Control + Shift + X. Panic also clears the system clipboard.
- Startup restore saves encrypted tab URLs and titles on disk. Disable it in Settings → General to stop saving the list. Profile metadata, settings, downloads and external exports can persist after a wipe.
- A PIN protects a profile key. PIN-less profiles use OS key storage when available and have a weaker fallback. A screen lock does not encrypt the disk. Capture protection depends on the OS.
- Request filters and HTTPS upgrades have limits. RAM does not set up a system VPN or promise encrypted DNS. The optional network test contacts Cloudflare.

## Verify and package

```sh
npm test
npm run test:e2e -- --reporter=list
npm run test:vpn
RAM_TEST_ENGINE=1 npm run test:e2e -- privacy.e2e storage.e2e --reporter=list
npm run pack -- --publish never
```

The two engine checks require the optional installation. The normal VPN test launches RAM with a disposable profile, disables host resolution in the helper, exercises all four country selections and verifies proxy selection in five containers. Running `npm run test:vpn -- --live` additionally contacts CyberGhost and Cloudflare from a disposable RAM profile, compares the public IP before and during connection, disconnects and checks the original route. Use this only when you intend to make those external requests.

For distribution, review the remaining risks in [BROWSER-REVIEW.md](BROWSER-REVIEW.md). Local packaging does not provide a Developer ID signature, notarization or an update channel.
