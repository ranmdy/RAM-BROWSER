# RAM Browser review

**0.1.7 · 239 passed · 0 skipped**

[Progress](progress.md) · [Engineering report](docs/PROJECT-REPORT.md) · [Unit and integration tests](#unit-and-integration-tests) · [Application tests](#application-tests)

## 0.1.7 wake recovery

[Issue #29](https://github.com/ranmdy/RAM-BROWSER/issues/29) · [Implementation](https://github.com/ranmdy/RAM-BROWSER/commit/f13a551263421ae4ce918a540d33443424f9a355) · [Engineering notes](docs/PROJECT-REPORT.md#restoring-names-and-the-inbox-after-wake)

| Check | Evidence |
| --- | --- |
| 0.1.6 baseline | A disposable profile retained its saved name while the tab showed D1 and the inbox disappeared. The simulated unlock event arrived before the OS status changed. No second event followed. |
| [Lock monitor tests U162–U164](test/desktop-lock.test.js) | Repeated reads shared one retry. An uncertain Mac status kept the workspace hidden. A new screen lock or suspend cancelled pending recovery. Both display and screen had to be ready before recovery. |
| [Packaged regression A075](test/e2e/discord-inbox.e2e.js) | The corrected offline fixture failed on 0.1.6 and passed on 0.1.7. Names and inbox returned in the main and detached windows. Unlocking macOS alone left the RAM PIN in force. The windows retained 19 and 1 Discord tabs respectively. |
| Upgrade and restart | A disposable PIN-protected profile retained 20 of 20 test labels from 0.1.6 to 0.1.7. The same tabs recovered after a delayed unlock. All labels survived a second normal restart. |
| Installed workspace | Verified the installed signature against the tested app and checked the retained 0.1.6 rollback copy. After entering the PIN, the user confirmed the names and inbox returned. |
| Full suite | 164 unit and integration tests and 75 application tests passed with zero skips. The application tests used one worker. The smoke check covered 82 JavaScript files, 17 shell resources, 260 controls and 90 IPC channels. |
| Pre-push checks | Repeated the smoke check, all 164 unit and integration tests and the packaged wake regression. All passed. Reruns are counted once in the total. |

The first version of the regression fixture could not locate the detached test page. Serving the page locally made the lock timing reproducible. Power events were simulated without putting the host Mac to sleep. [Issue #5](https://github.com/ranmdy/RAM-BROWSER/issues/5) tracks overnight and physical power checks.

To repeat the focused checks, first prepare the packaged app and set the `app` variable as shown in [Reproduce the automated pass](#reproduce-the-automated-pass).

```sh
node --test test/desktop-lock.test.js
RAM_DISCORD_EXE="$app/Contents/MacOS/RAM Browser" RAM_TEST_ENGINE=1 npm run test:e2e -- --workers=1 --reporter=list discord-inbox.e2e.js -g "restore tab names"
```

## 0.1.6 detached windows

- The smoke check covered 80 JavaScript files, 17 shell resources, 260 controls and 90 IPC channels. All 161 unit and integration tests passed.
- In a disposable profile, 0.1.5 saved a detached account at the end of the combined list. Its original window could no longer be identified. All 22 tabs and 20 distinct storage values survived the upgrade. The regular user reported the missing tab returned after opening the 20 Discord tabs. We did not inspect the account or test its authentication.
- Two consecutive restarts restored 21 tabs in the main window and one separate Discord tab after PIN entry. All 20 test storage values survived. A notification still routed to Window 2, and **Move Tab Back** returned the page to its original window.
- **Open tab** found a running tab in another window, reopened a closed account with its original test value and selected it again without duplication. The request was rejected behind the PIN.
- In an earlier suite run the test app exited during the switch to four windows. The same test passed in isolation and again in the final suite. The cause of that exit remains unknown.
- Installer assembly printed permission warnings. All 658 extracted entries matched the test app, including contents, modes and symbolic links. The app signature and package checksum passed.

## 0.1.5 notification checks

- All 160 unit and integration tests and 74 application tests passed. The smoke check covered 80 JavaScript files, 17 shell resources, 259 controls and 89 IPC channels.
- Checked the packaged app with a disposable PIN, local Discord fixtures and an intercepted Telegram endpoint. The original private setting stayed redacted. With full locked details selected and local previews disabled, Telegram received the sender and sample message on simulated display sleep and screen lock. Native alerts stayed generic. The RAM inbox omitted the locked message.
- On macOS, the test process held a system idle sleep assertion and no display sleep assertion. The first check expected a different name for the same assertion. The test now recognizes both names. The test did not put the host Mac to sleep.
- macOS printed permission warnings during installer assembly. All 658 extracted entries matched the tested bundle, including contents, modes and symbolic links. The package checksum and app signature verified.

## 0.1.4 tab moves

- The smoke check covered 78 JavaScript files, 17 shell resources, 251 control IDs and 89 IPC channels. All 155 unit and integration tests and 74 application tests passed.
- A local test site kept its running document, unsent draft, history and storage through menu and drag moves. Both windows locked together and rejected a move behind the PIN. A normal restart restored the two tabs after PIN entry and retained the persistent sample sign-in.
- The 22-tab test used the packaged app with 20 offline Discord sessions and two regular tabs. Moving one account out and dragging it back preserved all 20 running pages. **File → Open 20 Discord Tabs** skipped the detached account. A previous inbox entry reached its new window, and a new alert included the new window number.
- The installer build printed permission warnings. After extraction, all 657 entries in the app matched the tested bundle, including contents, modes and symbolic links. The signature and package checksum verified.

## 0.1.3 restart checks

- Smoke checks and all 155 unit tests passed. Of 73 app tests, 72 passed on the first run. During an overlapping test the Discord window was in the background, where it correctly showed 20 unread badges instead of 19. The test now requires window focus before checking the 19 background tabs. Both Discord tab tests passed on rerun. All 73 app tests then passed together in a single serial run. The final smoke check covered 77 JavaScript files, 17 shell resources, 249 control IDs and 86 IPC channels.
- Tested the extracted 0.1.3 installer payload against the backed-up 0.1.0 app in a fresh profile using macOS Keychain and a local sample website. The first run timed out at PIN unlock. An isolated retry with a longer timeout passed. The PIN, all 20 workspace tabs, a persistent test cookie and a local storage marker survived an old-build restart, upgrade and new-build restart.
- In a separate 0.1.2 profile with persistence enabled, CyberGhost US and no PIN, the user signed in to one Discord account. After normal quit and relaunch the user confirmed that Discord was still signed in. The temporary copy and profile were removed.
- The user confirmed that one real Discord account stayed signed in after opening the same PIN-protected test profile from 0.1.0 in 0.1.2 and then in the extracted 0.1.3 build. The two upgrade checks used CyberGhost US. The test copy and its profile were removed. The regular install and its 0.1.2 rollback copy both passed signature checks.
- After 0.1.3 was installed and the regular workspace reopened, the user confirmed that the Discord tabs returned and accounts signed in before this update stayed signed in.
- Two new regression tests failed on 0.1.2 and passed on 0.1.3. A tab change during PIN setup could leave a delayed write using the old key. The same write queue now handles the PIN change and subsequent navigation. A failed restore could also overwrite the encrypted list with a new tab. RAM now preserves that list, reports the failure and pauses tab saving. An explicit reset or Panic still clears it.
- These failures concern the saved page list. Neither establishes why Discord requested authentication in the original workspace. Website storage remains separate from the encrypted list.
- Compared the local 0.1.3 package against the test build. All 1,586 entries matched, including file contents, modes and symbolic links. The extracted app passed strict signature verification and the package checksum matched.

## 0.1.1 test baseline

**224 tests passed with no skips.** The final run used one worker and ran the 153 unit and integration tests first, followed by 71 application tests. The checklists below reflect the later 0.1.3 run.

Tested on Apple Silicon with macOS 27.0.1, Node 25.2.1, Electron 45.8.2 and Playwright 1.66.1. This baseline included the tab badges and Telegram pair test. The [earlier review](BROWSER-REVIEW.md) has the original roadmap.

## 0.1.2 installer verification

- Repeated the 153 unit and 71 application tests after unifying the Mac product name. The application tests also check the title and About version.
- The personal package installs one RAM Browser app for the current user. Verified all 656 extracted entries against the tested build, including file contents, file modes and symbolic links. macOS Installer accepted the package locally. The installed app signature matched the tested build.
- The first offline upgrade run crashed while the automation attached request handlers to live test pages. The cause was not isolated. Three consecutive replays with the handlers attached before unlocking preserved the test PIN, profile and 20 independent local storage markers. Mock Keychain runs cannot establish production sign-in continuity.
- Retested the real macOS Keychain using disposable copies of 0.1.0 and 0.1.2, a new profile and a local-only test site. The test set a persistent HttpOnly cookie and a local storage marker, enabled a PIN, restarted 0.1.0, then opened 0.1.2 twice. The PIN, 20 tabs and both site markers survived all three transitions.
- **Open issue** An existing workspace opened without its Discord tabs despite startup restore being enabled. File → Open 20 Discord Tabs repopulated the tab strip alongside existing tabs. Previously authenticated tabs requested sign-in again. The synthetic upgrade test did not reproduce the sign-out.
- The public release still needs Apple signing and notarization. The local package excludes external VPN components.

## Additional checks

- [x] Launched an isolated copy of the installed 0.1.0 application with a new profile, a test PIN and a different local storage value in each of 20 offline Discord tabs. Queued the update while all 20 remained open. The installed copy was unchanged until normal quit. The copy reopened as 0.1.1, requested the PIN, reported the new version and local update status, and retained the same profile and all 20 values. Verified the saved 0.1.0 application signature.
- [x] Checked CyberGhost route selection offline for Romania, the Netherlands, Germany and the United States. All five containers selected the same HTTPS proxy per country. Each disconnect returned to idle and cleared the disposable helper directory.
- [x] Verified unique control IDs and local resource references in the browser shell, notification card and static website.
- [x] All 20 simulated tabs stayed active through 65 seconds minimized and issued 20 notifications. The least active timer ran 259 times and the longest observed gap was 397 ms. No tab had focus. All reported visible, consistent with disabled background throttling. Electron logged a sandbox resource warning during startup. The timer and notification assertions passed.
- [x] Compared the packaged files with 48 source and asset files and six sound files. All matched. The archive excluded the test and installer directories. Checked local references and balanced blocks in all six stylesheets.

## Findings and changes

| Priority | Finding | Change and check |
| --- | --- | --- |
| High | A full tab strip left almost nowhere to grab the window. | A fixed grip beside **+** moves the window. A corner handle resizes it. Dragged an offline Mac window with 20 tabs, then tested both controls with pointer events down to 500 × 400. The new tab button remained clickable. |
| High | Two windows could save competing versions of the profile list. | Serialized profile index changes and waited for outstanding writes on quit. Concurrent creation, preference changes and switching retained all five test profiles and both changes. |
| High | An unreadable preferences file could be treated as empty on some saves. | Interval, homepage and PIN changes now stop on a failed read. A metadata edit preserves the unreadable file. Tests checked the original bytes. |
| High | Recreating a window could duplicate sleep handlers. Shared lock state could leave other windows behind on unlock. | Registered the power callbacks once. Global unlock reaches only the windows of the active profile when unlocking a shared lock. The separate PIN challenge for a newly opened protected window remains in place. A missing or invalid decoy destination fails closed. |
| High | A screenshot could be saved after a lock while the save dialog was open. A failed panic could appear successful. | Check session state again before writing. Report cleanup failure to open windows. Reviewed these branches in code. Tests cover capture, redaction and normal multi-window panic. |
| Medium | Active tab changes were missing from saved snapshots. The dashboard setting was written and read in different places. | Save the selected tab when it changes, keep the dashboard toggle in General, and scope settings reads and edits to the window’s own profile. The restart test checks persistence and switching. |
| Medium | The personal build had no working update path while open. | Added a local update command, quit monitor, bundle verification, atomic exchange, previous build retention and About status. Disposable app tests cover rollback, altered packages and abnormal exit. |
| Maintenance | Stale selectors and incomplete smoke coverage made regressions easy to miss. | Removed obsolete bindings. The smoke test parses the project JavaScript, checks shell resources and literal control references, and compares main-process IPC registration with preload requests. |

## Scope and limits of the earlier review

- The earlier static checks covered 76 JavaScript files, 17 shell resources, 249 control IDs and 86 request and send channels. The native Orion helper compiled during packaging. The update helper compiled with warnings treated as errors. The macOS entitlements file passed validation. The npm audit listed zero known vulnerabilities.
- Manual review focused on window and tab behavior, profile and PIN changes, locks, wipe and quit, permissions, snapshots, notification handling, startup and updates. Automated checks covered the broader tree. No claim of exhaustive manual inspection of every line, platform or third-party dependency is made.
- Test profiles were disposable. The tests used local pages, mocked OS key storage, simulated device tracks, controlled network routes and a simulated Telegram endpoint. They did not sign into real accounts, read Orion windows, contact the saved bot or check live VPN exit addresses in this pass.
- A PIN rotation still writes multiple files. Power loss between writes and production Keychain access across ad hoc builds need separate validation. Keep a current backup. Existing profile wipe settings still apply on quit. Retained apps do not back up user data.
- Local installation requires a trusted checkout and a live monitor until normal quit. A force quit cancels the attempt. A system restart or immediate relaunch can interrupt it. Public signed updates, notarization, other operating systems and multi-monitor arrangements remain unverified.

## Reproduce the automated pass

Use an Apple Silicon Mac with the optional CyberGhost host already prepared. Leave live demo and hardware opt-ins unset. Run each command after the preceding one finishes.

```sh
CSC_IDENTITY_AUTO_DISCOVERY=false npm run pack:mac
app="$PWD/dist/personal/mac-arm64/RAM Browser.app"
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
npm run smoke
npm run test:serial
RAM_DISCORD_EXE="$app/Contents/MacOS/RAM Browser" RAM_TEST_ENGINE=1 npm run test:e2e -- --workers=1 --reporter=list
npm run test:vpn
./node_modules/.bin/electron scripts/check-discord-idle.js
```

See the [personal update instructions](README.md#update-the-personal-ram-browser-installation) for normal use and rollback.

## Unit and integration tests

- [x] U001 · `deriveKeyFromPin returns a 32-byte Buffer`
- [x] U002 · `same PIN + salt yields same key (deterministic)`
- [x] U003 · `different PINs yield different keys`
- [x] U004 · `different salts yield different keys`
- [x] U005 · `setPin + verifyPin returns valid`
- [x] U006 · `wrong PIN returns invalid`
- [x] U007 · `setDecoyPin + verify returns decoy`
- [x] U008 · `hasPin returns true after setPin`
- [x] U009 · `builder glob adapter handles callbacks, sync and asar packaging`
- [x] U010 · `the dedicated profile pins the requested store ID`
- [x] U011 · `the dedicated profile disables password saving and blocks device permissions`
- [x] U012 · `background host loads only the installed extension`
- [x] U013 · `both preferences and launch flags restrict non-proxied WebRTC traffic`
- [x] U014 · `closing an idle engine never removes another session or creates a profile`
- [x] U015 · `rejects unowned, direct, insecure, malformed and fallback routes`
- [x] U016 · `loss of extension control blocks immediately and never falls back to direct`
- [x] U017 · `failure in any partition leaves RAM blocked`
- [x] U018 · `a wipe during connection invalidates late routing results`
- [x] U019 · `crash recovery respects live owner and Chromium lock, ignores unrelated paths`
- [x] U020 · `saved CyberGhost location blocks remote startup on missing engine`
- [x] U021 · `workspace layout preserves all session identities and additional tabs`
- [x] U022 · `tab appearance settings constrain names, local assets and known sessions`
- [x] U023 · `tab badges stay local to the originating view, separate from history`
- [x] U024 · `inbox bounds history, preserves duplicate events and clears click targets`
- [x] U025 · `generateKey returns a 32-byte Buffer`
- [x] U026 · `generateSalt returns a 32-byte Buffer`
- [x] U027 · `encrypt/decrypt roundtrip preserves string plaintext`
- [x] U028 · `encrypt/decrypt roundtrip preserves arbitrary bytes`
- [x] U029 · `decrypt throws with wrong key (auth tag mismatch)`
- [x] U030 · `decrypt throws when blob is too short`
- [x] U031 · `explicit salt is embedded at the start of the blob`
- [x] U032 · `omitting salt produces a zero-filled salt prefix`
- [x] U033 · `each encrypt call produces a unique ciphertext (random IV)`
- [x] U034 · `encryptJson/decryptJson roundtrip preserves complex object`
- [x] U035 · `encryptJson/decryptJson roundtrip preserves arrays and nulls`
- [x] U036 · `leaves a minimal valid PNG unchanged`
- [x] U037 · `strips tEXt chunks`
- [x] U038 · `strips eXIf chunks`
- [x] U039 · `strips iTXt chunks`
- [x] U040 · `strips tIME (timestamp) chunks`
- [x] U041 · `preserves IHDR, IDAT, IEND, PLTE chunks`
- [x] U042 · `returns non-PNG data unchanged`
- [x] U043 · `stripDataUrlMetadata handles PNG data URLs`
- [x] U044 · `stripDataUrlMetadata passes through non-PNG data URLs unchanged`
- [x] U045 · `handles multiple metadata chunks in sequence`
- [x] U046 · `WebExtension JSON preserves scope, flags and expiry`
- [x] U047 · `Netscape text supports HttpOnly, subdomains and empty values`
- [x] U048 · `invalid, expired and partitioned records are skipped without widening scope`
- [x] U049 · `local exceptions require real local hosts or IP literals`
- [x] U050 · `link settings are independent`
- [x] U051 · `blocks remote http without a required proxy`
- [x] U052 · `blocks remote https without a required proxy`
- [x] U053 · `blocks remote ws without a required proxy`
- [x] U054 · `blocks remote wss without a required proxy`
- [x] U055 · `allows local localhost without a required proxy`
- [x] U056 · `allows local 127.0.0.1 without a required proxy`
- [x] U057 · `allows local office-wifi.local without a required proxy`
- [x] U058 · `allows an applied proxy or explicit direct mode`
- [x] U059 · `blocks remote requests during changes, routing errors or helper failure`
- [x] U060 · `suspends even loopback on reset or route mismatch`
- [x] U061 · `strips tracking parameters while preserving content parameters`
- [x] U062 · `allows clean URLs without cosmetic redirects`
- [x] U063 · `leaves POST requests and subresources unchanged`
- [x] U064 · `obeys the tracker switch independently of parameter stripping`
- [x] U065 · `upgrades remote HTTP only after checking route enforcement`
- [x] U066 · `blocks third-party scripts even without a .js suffix`
- [x] U067 · `separates tenants on private suffixes`
- [x] U068 · `allows same-site scripts including subdomains`
- [x] U069 · `allows cross-site images and scripts outside Finance`
- [x] U070 · `removes common tracking parameters while preserving useful parameters`
- [x] U071 · `unwraps known redirect links`
- [x] U072 · `leaves non-http protocols untouched`
- [x] U073 · `detects local addresses for kill-switch bypass`
- [x] U074 · `recognizes utm-prefixed tracking keys`
- [x] U075 · `local update waits for normal exit, retains rollback and never changes profile files`
- [x] U076 · `abnormal exit and altered payloads leave the current application in place`
- [x] U077 · `preview preserves tab order, ignores private links and removes query and fragment data`
- [x] U078 · `encrypted Orion lists respect profile keys, containers, PIN updates and wipes`
- [x] U079 · `silent Discord requests never specify a native sound, including redacted alerts`
- [x] U080 · `server and channel context comes from Discord’s notification, never the active tab`
- [x] U081 · `unlocked cards honor capped counts and never infer the sender from a channel title`
- [x] U082 · `setup: init creates a default Personal profile`
- [x] U083 · `init is idempotent (calling again does not create a second default)`
- [x] U084 · `getActiveProfile returns the currently active profile`
- [x] U085 · `createProfile adds a profile to the list`
- [x] U086 · `createProfile with PIN sets hasPin and clears keyBase64`
- [x] U087 · `profileDir returns a path that contains the profile UUID`
- [x] U088 · `switchProfile to a PIN-less profile returns ok`
- [x] U089 · `switchProfile updates getActiveProfile`
- [x] U090 · `switchProfile to PIN-protected profile without PIN returns pin-required`
- [x] U091 · `switchProfile with correct PIN returns ok`
- [x] U092 · `switchProfile with wrong PIN returns invalid-pin`
- [x] U093 · `switchProfile throws for a nonexistent UUID`
- [x] U094 · `PIN profile prefs are readable with the unlock key`
- [x] U095 · `healPrefs regenerates prefs encrypted under a lost key`
- [x] U096 · `healPrefs leaves readable prefs untouched`
- [x] U097 · `deleteProfile removes the profile from the list`
- [x] U098 · `concurrent profile writes from different windows preserve unrelated changes`
- [x] U099 · `a metadata edit leaves unreadable encrypted settings intact`
- [x] U100 · `teardown: remove temp directory`
- [x] U101 · `legacy profile keys migrate atomically without rotating the profile key`
- [x] U102 · `keychain loss never downgrades PIN storage or consumes a failed attempt`
- [x] U103 · `legacy PIN record survives interrupted migration and upgrades after a valid PIN`
- [x] U104 · `PIN cooldown survives restart, applies across windows and recovers pending cleanup`
- [x] U105 · `exports expected public API`
- [x] U106 · `isContentProtectionEnabled returns false before attach`
- [x] U107 · `applyContentProtection is a no-op when no window is attached`
- [x] U108 · `captureWindowFrame returns null when no window is attached`
- [x] U109 · `triggerLock calls the lock callback with the reason`
- [x] U110 · `triggerLock sends security:lock IPC to webContents`
- [x] U111 · `attach enables content protection on the window`
- [x] U112 · `attach disables content protection when contentProtection=false`
- [x] U113 · `reopening the primary window retains a single sleep listener and the latest lock policy`
- [x] U114 · `legacy and malformed metadata never opt in to persistent storage`
- [x] U115 · `saved profiles have independent cleanup defaults, including at locked startup`
- [x] U116 · `profile partition identities are disjoint, stable and independent of display name`
- [x] U117 · `container field round-trips through write/read`
- [x] U118 · `legacy containerId snapshots are normalised to container on read`
- [x] U119 · `rekey preserves the snapshot under the new key`
- [x] U120 · `rekey with a wrong old key clears the snapshot instead of leaving an undecryptable blob`
- [x] U121 · `clear removes the snapshot file`
- [x] U122 · `normal quit flushes the most recent queued snapshot and a wipe discards it`
- [x] U123 · `an unreadable snapshot cannot be overwritten by startup or a delayed tab save`
- [x] U124 · `PIN rotation serializes in-flight saves and keeps the newest container list`
- [x] U125 · `Telegram validates destinations and secrets, and permits changing chat without resubmitting a token`
- [x] U126 · `Telegram only uses the fixed HTTPS API, with a plain, link-preview-free message`
- [x] U127 · `Telegram drops message contents by default and hides identifiers when locked`
- [x] U128 · `a simultaneous 20-account burst stays within Telegram limits, without lost labels`
- [x] U129 · `changing recipients, blocking the network and disconnecting never redirect pending messages`
- [x] U130 · `rate limits are respected and an in-flight test can be cancelled on lock`
- [x] U131 · `two-tab receipts exclude unrelated messages and fail closed on rejection or reset`
- [x] U132 · `development and ad hoc builds cannot start automatic update checks`
- [x] U133 · `eligible release checks only after opt-in and never forces a restart`
- [x] U134 · `local update status only reports an active installer beside the matching app`
- [x] U135 · `emits before-wipe before wiping`
- [x] U136 · `emits wiped after wipeNow`
- [x] U137 · `cancels scheduled timer when wipeNow is called`
- [x] U138 · `schedule starts a new timer after wipeNow clears it`
- [x] U139 · `wipeNow calls _clearSessions for every partition`
- [x] U140 · `tick emits countdown data including formatted string`
- [x] U141 · `formats 0 seconds as 00:00:00`
- [x] U142 · `formats 3661 seconds as 01:01:01`
- [x] U143 · `formats 86399 seconds as 23:59:59`
- [x] U144 · `always returns HH:MM:SS format`
- [x] U145 · `formatCountdown formats zero seconds`
- [x] U146 · `formatCountdown formats exactly one minute`
- [x] U147 · `formatCountdown formats hours, minutes, seconds`
- [x] U148 · `formatCountdown handles near-24-hour value`
- [x] U149 · `formatCountdown zero-pads each component`
- [x] U150 · `schedule registers a countdown for a profile`
- [x] U151 · `cancel removes the scheduled countdown`
- [x] U152 · `secondsRemaining returns null for an unscheduled profile`
- [x] U153 · `rescheduling a profile replaces the existing timer`
- [x] U154 · `startTick emits tick events and stopTick halts them`
- [x] U155 · `startTick is idempotent (calling twice does not double-fire)`
- [x] U156 · `one sleep assertion per profile respects battery, power source, locks and disabled alerts`
- [x] U157 · `actual sleep releases the assertion, wake rechecks delivery, and offline status is explicit`
- [x] U158 · `locked sharing is private by default and independent from unlocked previews`
- [x] U159 · `locking redacts pending alerts, preserves opted-in previews and respects revocation`
- [x] U160 · `offline alerts expire in memory and resume only for the original destination`
- [x] U161 · `encrypted restore preserves detached groups, active tabs and return windows without duplicate URLs`
- [x] U162 · `delayed Mac unlock recovers once, even after repeated hidden workspace reads`
- [x] U163 · `a fresh lock cancels wake recovery until both the screen and the display are ready`
- [x] U164 · `system resume waits for Mac status and respects a subsequent suspend`

## Application tests

### [alerts.e2e.js](test/e2e/alerts.e2e.js)

- [x] A001 · `Discord alert is generic and audible while locked, and Panic removes it`
- [x] A002 · `private alerts deny other origins and honor revocation and profile isolation`
- [x] A003 · `persistent profile can receive Discord alerts behind a PIN and keeps the VPN until a wipe`
- [x] A004 · `locked alerts are off until selected, and enabling them does not authorize Finance`
- [x] A005 · `PIN lock ignores badge changes and redacts every actual page request`
- [x] A006 · `artwork and tone can be mixed, survive restart and stay in the selected profile`
- [x] A007 · `only built-in assets can be used, and each is present in the app`
- [x] A008 · `illustrated pop-up plays the profile sound once and respects the PIN and Panic`
- [x] A009 · `Mac screen lock falls back to Notification Center and unlock restores the card`
- [x] A010 · `enabling on an open Friends tab shows a count and a detailed alert, then clears on lock`
- [x] A011 · `unlocked page notifications take precedence, native history and disabled previews omit private text`
- [x] A012 · `Discord permissions follow opt-in, revocation and re-enabling on a live document`
- [x] A013 · `server notifications preserve channel context and silence across both page APIs`
- [x] A014 · `a silent illustrated notification is visible without starting audio`
- [x] A015 · `Discord’s silent server banner plays the chosen tone by default, including behind the PIN`

### [app.e2e.js](test/e2e/app.e2e.js)

- [x] A016 · `app window title is RAM Browser`
- [x] A017 · `dashboard shows VPN status indicator`
- [x] A018 · `dashboard has panic button`
- [x] A019 · `can open a new tab`
- [x] A020 · `profile switcher is reachable via the shield panel`
- [x] A021 · `vault controls are present in the shield panel`
- [x] A022 · `screenshot shortcut is registered`
- [x] A023 · `wipe countdown is displayed`
- [x] A024 · `grip moves a crowded window, stays reachable after resize and leaves tabs clickable`

### [devices.e2e.js](test/e2e/devices.e2e.js)

- [x] A025 · `web contents restrict WebRTC and the vault terminates a granted document`
- [x] A026 · `screenshot keeps the page, masks browser controls and applies solid redactions`
- [x] A027 · `WebRTC gathers no local host candidates in a RAM tab`
- [x] A028 · `About uses the RAM artwork and disables unsigned updates`

### [discord-inbox.e2e.js](test/e2e/discord-inbox.e2e.js)

- [x] A029 · `split and merge 20 sessions, route bursts and retain missed alerts`
- [x] A075 · `restore tab names and inbox after delayed Mac unlock without bypassing the RAM PIN`

### [discord-tabs.e2e.js](test/e2e/discord-tabs.e2e.js)

- [x] A030 · `four Discord tabs reuse isolated sessions and deliver independent page alerts`
- [x] A031 · `RAM Browser restores 20 isolated sessions, routes notifications and wipes them`

### [flows.e2e.js](test/e2e/flows.e2e.js)

- [x] A032 · `dashboard shows centered search and status strip`
- [x] A033 · `old dashboard metric cards are gone`
- [x] A034 · `status strip opens the shield panel`
- [x] A035 · `new tab button adds a tab, close button removes it`
- [x] A036 · `keyboard tab cycling does not throw with multiple tabs`
- [x] A037 · `wipe countdown is a positive number and trigger-now resets it`
- [x] A038 · `profile create + list + switch round-trip`
- [x] A039 · `shield panel reflects the active profile name`
- [x] A040 · `File > New Window opens a second window`
- [x] A041 · `theme=light and startPage=blank apply body classes via applyLiveSettings`
- [x] A042 · `lock overlay shows one dot per PIN digit and unlocks with a 4-digit PIN`
- [x] A043 · `settings persist to localStorage under ram:settings`

### [orion.e2e.js](test/e2e/orion.e2e.js)

- [x] A044 · `preview is disposable and creating a destination leaves the source profile open`
- [x] A045 · `active profile imports are isolated, ordered, resumable and defer background navigation`
- [x] A046 · `locking discards the preview and blocks access to saved lists`
- [x] A047 · `a site opened from an import uses the existing RAM container session and removal leaves tabs open`

### [panic.e2e.js](test/e2e/panic.e2e.js)

- [x] A048 · `panic from a non-primary window resets ALL windows`
- [x] A049 · `main-process panic path (menu accelerator equivalent) resets all windows again`
- [x] A050 · `panic destroys tab WebContents (no orphaned media playback)`
- [x] A051 · `one successful PIN unlock releases the other regular windows`

### [privacy.e2e.js](test/e2e/privacy.e2e.js)

- [x] A052 · `consent, selected cookie destination and profile isolation`
- [x] A053 · `real tab stays in the chosen container and a panel hides the native view`
- [x] A054 · `a blocked navigation shows recovery actions without a padlock`
- [x] A055 · `environment enforcement survives renderer preferences and routes through a local proxy`
- [x] A056 · `HTTPS proxy receives target hostname without a DNS transaction`
- [x] A057 · `CyberGhost routes regular tabs without another window, then blocks on wipe`
- [x] A058 · `decoy unlock replaces the real profile and its session`
- [x] A059 · `panic at locked startup removes saved tabs without unlocking`

### [storage.e2e.js](test/e2e/storage.e2e.js)

- [x] A060 · `private default, cancellation, persistent sign-in, automatic restore and return to private`
- [x] A061 · `a tab change while setting a PIN survives restart in the correct session`
- [x] A062 · `a failed restore leaves the encrypted tab list intact until explicit reset`
- [x] A063 · `PIN gates startup requests and Panic clears persistent data while locked`
- [x] A064 · `persistent profiles and their containers stay separate and a full wipe survives restart`
- [x] A065 · `saved mode has independent opt-in timers and Wipe on Quit`
- [x] A066 · `Wipe on Quit also clears a saved profile after switching away`
- [x] A067 · `container wipe removes the selected saved session only`
- [x] A068 · `failed PIN changes and unlocks share a cooldown across windows and restarts`
- [x] A069 · `opt-in CyberGhost startup waits for PIN and explicit disconnect removes preference`
- [x] A070 · `reaching the PIN limit at locked startup clears saved sign-ins and tabs`
- [x] A071 · `start page status preference survives restart and stays with its profile`
- [x] A072 · `unreadable settings block a change of wipe interval, home page or PIN`
- [x] A074 · `move a live page by menu and drag without losing the session or reloading`

### [telegram.e2e.js](test/e2e/telegram.e2e.js)

- [x] A073 · `Telegram setup, redaction, destination changes, persistence and removal`
