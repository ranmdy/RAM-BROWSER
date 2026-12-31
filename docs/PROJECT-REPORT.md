# RAM Browser engineering report

**0.1.7 · 19–31 December 2026**

[Project status](../progress.md) · [Setup](../README.md) · [User guide](USER-GUIDE.md) · [Verification checklist](../REVIEW-CHECKLIST.md)

## Outcome

RAM Browser now combines everyday browsing and the multi-account workspace in a single Mac application. A fresh workspace opens 20 independent Discord sessions. Each can keep an eligible sign-in, identify its alerts and reuse the same storage after switching layouts. The browser can route its own traffic through CyberGhost and forward selected notifications to Telegram. The local updater can prepare a new build while tabs remain open.

The test Mac now runs the 0.1.7 build with 0.1.6 retained for rollback. The user confirmed that a missing account tab reappeared after reopening the account set. The [earlier unexplained sign-out](https://github.com/ranmdy/RAM-BROWSER/issues/2) and [repeated Keychain prompt](https://github.com/ranmdy/RAM-BROWSER/issues/1) have separate investigations.

## Starting point and decisions

The [baseline](https://github.com/ranmdy/RAM-BROWSER/tree/826f27d) had a custom Electron shell, five browsing containers, PIN controls and a cleanup timer. The [historical audit](../BROWSER-REVIEW.md) records the original plan and the evidence collected during the review. The revival addressed routing, storage, locks and cleanup before adding account workflows. Previously retired LAN messaging, the bridge and simulated decoy pages stayed retired.

| Decision | Reason | Consequence |
| --- | --- | --- |
| Keep Electron and use a separate extension host | The requested CyberGhost build needs Chrome’s proxy API. The Electron extension probe could not supply it. | The official extension runs under a pinned, headless Chrome for Testing installation. The user browses in RAM. |
| Assign one storage partition to each account slot | Discord’s account picker does not establish whether inactive accounts will receive notifications. | Twenty live pages can use significant memory. The same slot identities work in both layouts. |
| Use notifications requested by Discord Web | A sound or a total unread count cannot identify the originating mute rule. | A badge-only DM can update the tab without producing a RAM card, tone or Telegram message. |
| Separate desktop artwork from Mac history | A compact native banner omitted artwork even with an image attached. | RAM draws illustrated cards. An optional silent Mac copy preserves minimal history. |
| Preserve the existing workspace identity | Renaming folders or selecting a different storage root could make existing accounts appear missing. | The visible product is RAM Browser. Compatibility names remain in the bundle and on disk. |
| Apply local updates on normal quit | The test Mac lacked a Developer ID signing identity for public updates. | The current session can keep running during preparation. The next launch uses the new code. |

## Browser shell and permissions

The shell now has a compact tab strip, navigation controls, a locally drawn landscape, light and dark themes, profile and storage indicators, and a back action in Settings. The app, Dock, About panel and favicon use the same ram artwork. A fixed grip beside **+** lets the user drag a window even when all tab space is occupied. The bottom-right handle resizes the window. The review checked pointer dragging, minimum-size behavior, tab clicks and native full screen.

The local shell and external pages use different preloads. The main process checks privileged requests and chooses the storage partition. Web pages no longer receive the active profile name. Navigation accepts supported web addresses. HTTPS upgrades, request filtering, tracking-parameter removal and redirect settings have distinct controls.

The media vault requires a grant for the tab and origin. Locking the vault or ending a timed grant unloads the affected document. A disposable local page with real camera and microphone tracks confirmed document teardown. RAM’s screenshot tool masks browser controls, applies opaque redactions and checks the session again after the save dialog. Other capture tools and device combinations require separate validation.

### Moving and restoring windows

The [tab transfer code](../src/main/tab-transfer.js) moves the live view between regular windows in the same profile. It reassigns the page, media grants and alert destination before the new window displays the tab. Dragging a tab or choosing the menu command uses the same transfer. Moving a running page preserves its draft. A restart reloads pages and can lose unsaved input.

On normal quit, one writer saves a combined encrypted list. Version 0.1.6 appends each detached group and records its size, selected tab, normal window bounds and return window. The main process recreates those groups after unlock, reassigns the new window IDs and fits the saved bounds to the available displays. If the grouping cannot be decoded, RAM restores the readable combined list. Earlier snapshots lack the information needed to recreate the old separation.

**Open tab** checks live pages and pending restore entries before opening a missing Discord slot. A tab label identifies the account container. The website decides whether the session is still valid.

## Storage, PINs and cleanup

Three pieces of state explain most restart questions.

| State | What RAM stores | Recovery behavior |
| --- | --- | --- |
| Profile settings | Profile identity and policy metadata, encrypted preferences, PIN verification records protected by the OS | RAM verifies a protected copy before replacing legacy readable key material. Failed reads block affected settings changes. |
| Tab list | Encrypted URLs, titles, logical containers, selected tab and deferred loading flags | Startup restores the list after required unlock and route checks. An address can reopen even when the website requests authentication. |
| Website data | Chromium site storage scoped to the profile and container in persistent mode | The website determines session validity. The PIN protects access through RAM. Chromium’s persistent data sits outside the PIN-encrypted tab list. |

A fresh Mac workspace starts in persistent mode with scheduled cleanup and wipe on quit disabled. Other private sessions keep site data in memory. The private timer defaults to 24 hours of an active profile and restarts on activation. A PIN lock or sleep by itself is not a wipe trigger. Switching storage modes clears the current profile’s browsing data.

- **Lock** hides protected content. A PIN must be set first. Locking also revokes granted media access. If configured, eligible Discord tabs may keep their route for private alerts.
- **Panic** closes affected browsing sessions, clears the active profile’s saved tabs, associated migration lists and clipboard, and preserves the existing lock state. Other persistent profiles, downloads and stored settings can remain.
- **Failed PIN attempts** share a per-profile counter across windows and restarts. Cooldowns increase after mismatches. The configured limit triggers cleanup of that profile. A correct unlock resets the counter.
- **Decoy unlock** switches to a separate profile and clears the real session. An invalid decoy destination cannot unlock the original profile.
- **Normal quit** waits for pending profile and tab writes and flushes persistent browser storage unless cleanup was requested. An abrupt termination can interrupt these steps.

### The 0.1.3 restore investigation

After the first consolidated installation, the workspace opened at a new page. The expected storage folders still existed. **File → Open 20 Discord Tabs** brought back the tab slots, but some formerly authenticated pages asked the user to sign in again. The existence of a folder or a loaded page could not establish whether an account was still authenticated.

Two regressions were reproduced on 0.1.2 with disposable data.

1. **Navigation during PIN setup.** A delayed tab save could run under the old key after the PIN change. The new code keeps one write queue for the snapshot and key change, checks the saved list before changing the PIN and replaces the file atomically. A test adds a second container while PIN setup is paused, restarts the browser and checks both containers and the sample login.
2. **Failed restore overwriting saved tabs.** An unreadable list was handled like a missing file. A new blank tab could replace it. RAM now reports the failure and pauses saving. The regression test checks the original bytes, retries with a readable list and verifies that an intentional Panic still removes it.

Both tests failed before the patch and passed afterward. Neither defect demonstrates deletion of Discord login data. The live upgrade and regular workspace checks are recorded in the [restart results](../REVIEW-CHECKLIST.md#013-restart-checks).

### Investigating a recurrence

1. Keep the affected workspace intact. Avoid changing storage mode, disabling restore, wiping data or repeatedly guessing a PIN.
2. Record the app version, whether it was a restart or an upgrade, the normal or forced quit path, the selected route, the number of tabs and whether **Persistent** is visible. Keep identifying details private.
3. Distinguish a missing tab, a blocked connection, a verification prompt and a sign-in page. If RAM reports a failed restore, check disk access and retry a normal restart before changing settings.
4. Compare the same named slot in the same profile. Use **Inbox → Tab settings → Open tab** for one account or **File → Open 20 Discord Tabs** for all missing slots after addressing any restore warning. A new profile or an isolated window can legitimately show fresh sign-ins.
5. Reproduce with a disposable local website and the appropriate old and new builds. For live confirmation, let the account owner sign in privately and report the result. Keep passwords, tokens, pages, message text and exported session files out of logs.

## Network routing

The prior automatic WARP setup and unsolicited startup probe were removed. RAM can use a direct route, configured proxy, local Tor listener or CyberGhost. During route changes RAM closes old connections, clears the host resolver cache and checks the selected route for each managed partition. A failed required route blocks remote requests until recovery. Startup reconnection is optional and an explicit disconnect removes the saved preference.

The optional installer pins Chrome for Testing 159.0.8154.112 and CyberGhost 10.0.0. RAM operates the extension’s popup in a separate temporary browser profile. It uses the selected HTTPS proxy for managed browser sessions. The setup script checks vendor download hashes and the extension identity. The helper runtime is installed separately and requires its own update review.

Live checks covered Romania, the Netherlands, Germany and the United States. The observed public IP changed through each tested route and returned after disconnect. A controlled test also checked route failure and a wipe during connection. These checks cover the tested requests. They do not guarantee DNS coverage, anonymity, throughput or routing for other applications.

### Network performance

The reported speed difference between RAM, Chrome and Safari remains unresolved. The measurements mixed direct and proxied traffic, potentially different workloads and ambiguous units. A shared exit address can also complicate comparisons. The Google traffic challenge alone did not establish a cause.

For a repeatable comparison, use one machine, one test service and server, one time window and the same unit in Mbps. Compare idle, single-tab profiles before adding the 20-tab workload. Record the route, whether exits matched, median download rate, latency and failures across repeated runs. Do not publish IP addresses or challenge URLs.

## Discord sessions and notifications

The 20 slots belong to four groups of five. Choosing one or four windows changes their arrangement. The main process preserves each logical container and merges workspace windows into a shared saved list. Ordinary secondary windows cannot replace that list. Newly restored background Discord pages start in sequence to ease startup load. Selecting a waiting tab starts it immediately.

Loaded Discord pages keep background timers active while the Mac is awake. A 65-second minimized fixture run exercised all 20 pages. Signed-out measurements on a 16 GiB test Mac favored one window. In the [documented five-sample run](../BROWSER-REVIEW.md#discord-workspace-verification), median summed process memory was 4,385 MiB in one window and 4,918 MiB in four. A separate comparison also favored one window. Calls, attachments and active feeds can change memory use.

### Restoring names and the inbox after wake

The [desktop lock monitor](../src/main/privacy/desktop-lock.js) reconciles system sleep, display sleep, screen lock and the operating system’s idle status. On macOS the unlock event can arrive while that status still indicates a lock. Version 0.1.6 could hide names and the inbox indefinitely after that sequence. The encrypted names remained intact in the test profile.

Version 0.1.7 keeps names hidden during that disagreement and schedules one retry at a time, starting at 150 milliseconds and backing off to three seconds. A fresh lock or sleep cancels the pending check. Confirmed recovery uses the existing workspace refresh, which checks the active profile and PIN before returning labels. This path does not write preferences or recreate tabs.

In the affected 0.1.6 workspace, manually locking RAM and entering the PIN again left the names and inbox missing. The user confirmed that both returned after the normal-quit update and subsequent unlock on 0.1.7. The [regression tests](../REVIEW-CHECKLIST.md#017-wake-recovery) reproduce one event sequence that explains the symptoms. The exact sequence on the original Mac overnight was not recorded.

### From Discord to the user

1. Discord Web decides which notifications to request. RAM handles eligible page notification requests after the profile opts in. The early badge-to-sound fallback was retired because aggregate activity could include muted channels.
2. The tab strip displays Discord’s unread count when available. Otherwise it can show the number of pending RAM alerts for a background tab. Selecting a tab clears its local indicator. Discord controls its own count.
3. A profile or account slot can select one of six artworks and six three-second tones. Up to three illustrated cards can appear together. Simultaneous requests share a chime. A preference controls whether silent requests also play a RAM tone.
4. The shared in-memory inbox keeps up to 100 entries. A click can return to the originating tab across windows. The optional Mac history entry shows a window and tab label while unlocked. New locked entries omit both. Old OS entries can remain visible.
5. Unlocked cards may include the sender and a short preview. A PIN lock removes message details. When macOS itself reports a locked screen, illustrated cards give way to native delivery. Focus and operating-system settings affect what the user sees.

Live testing distinguished Discord’s own ping from a desktop notification. With desktop delivery disabled, RAM saw no page request. With delivery enabled, Discord sent silent requests. The full muted, mentions-only and unmuted matrix was not established in a controlled live run. The automated suite covers permission changes, redaction, silent banners and multiple origins. Closed tabs, a sleeping Mac and activity visible only in Discord’s own UI can still produce missed alerts.

### Display sleep and power

The [power monitor](../src/main/privacy/notification-power.js) shares one idle sleep assertion across eligible windows. The [Mac helper](../native/NotificationPower.swift) reports display and battery changes. The option starts off. Users can choose external power only or allow battery operation above 20 percent. RAM releases the assertion when the workspace becomes ineligible. The display can sleep while the browser continues running. An actual system sleep pauses delivery. Wake and network recovery trigger a route check.

### Telegram forwarding

The profile stores its bot configuration in encrypted preferences. The renderer receives configuration status and destination information without the saved token. The main process posts plain text to the fixed Telegram endpoint through a separate in-memory session that follows RAM’s route. The queue batches nearby alerts, handles short rate limits and cancels pending deliveries when the session or destination changes.

A live two-tab check showed both labeled examples while unlocked and two redacted entries while PIN-locked. Telegram combined nearby entries into messages. Automated tests use a simulated endpoint and dummy values. The **Test two tabs** action stays local. **Privacy → Test Telegram and Lock…** requires confirmation and sends to the saved destination. Already delivered messages remain outside RAM’s cleanup controls.

From 0.1.5, locked forwarding defaults to private text. The user can explicitly choose the source or full details for the destination. Mac notifications remain private while locked. The queue holds up to 100 alerts in memory. Eligible offline alerts expire after five minutes. A destination change cancels queued alerts, and uncertain deliveries are excluded from replay to avoid duplicates. The full-detail test used a simulated endpoint.

## Orion and local imports

The macOS helper previews web addresses from the front Orion window through Automation. The user reviews the selection and saves an encrypted checklist in the chosen persistent profile. The assistant strips query strings and fragments, skips unsupported addresses, flags repeated hosts and can resume after restart. A live one-window check confirmed address preview without opening the sites.

The cookie importer accepts a separately chosen JSON or Netscape file, validates the records and asks for confirmation before writing to a destination container. Automated checks used synthetic values. Automatic Orion session transfer, website account enumeration and unsaved page state are outside the migration assistant. No native Orion cookie export was verified during the review.

## Packaging, updates and release status

The personal installer targets the current user’s Applications directory. Consolidation retained the workspace bundle identifier and historical data path. The previous application copies were backed up separately. Only application files are packaged. The external CyberGhost host, profiles, exports and account data stay outside the installer.

The local updater checks the staged and installed applications, waits for normal quit when necessary, verifies them again and exchanges the bundles. A previous application is kept for rollback. The app shows the pending state in About. A rollback changes the application version and leaves the profile in its current state. Local signing does not establish a public publisher identity.

The 0.1.6 installer build printed permission warnings. All 658 extracted entries matched the tested app, including file contents, modes and symbolic links. The signature and package checksum verified. Public distribution still needs a Developer ID build, notarization, a signed update rehearsal and review of external component distribution. The Git repository contains source and build scripts. The personal installer remains local.

The test Mac installed 0.1.6 at normal quit. A Keychain prompt followed the update. Both builds passed local signature checks, but their ad hoc identities differ. An ordinary restart of the same approved binary still needs a controlled check. Retain the existing Keychain item and avoid broadening its access during diagnosis.

## Code map

| Area | Starting points |
| --- | --- |
| Application startup, windows, routing and IPC | [Main process](../src/main/index.js) · [Shell bridge](../src/main/preload.js) · [Page bridge](../src/main/tab-preload.js) |
| Shell and dashboard | [HTML](../phantom-browser-ui.html) · [Tabs and settings](../src/renderer/browser.js) · [Window controls](../src/renderer/shell.js) |
| Profile lifecycle | [Manager](../src/main/profiles/manager.js) · [Protected storage](../src/main/profiles/secure-store.js) · [PIN limits](../src/main/profiles/pin-guard.js) |
| Session retention | [Policy](../src/main/privacy/session-policy.js) · [Tab list](../src/main/privacy/tab-snapshot.js) · [Wipes](../src/main/privacy/wipe-engine.js) |
| Requests and routing | [Request policy](../src/main/privacy/request-policy.js) · [CyberGhost](../src/main/cyberghost.js) · [Vendor setup](../scripts/setup-cyberghost.js) |
| Alerts | [Account slots and inbox](../src/main/privacy/discord-workspace.js) · [Desktop cards](../src/main/privacy/desktop-alert.js) · [Telegram](../src/main/privacy/telegram.js) |
| Imports | [Orion helper](../native/OrionWindow.swift) · [Window lists](../src/main/privacy/orion.js) · [Cookie validation](../src/main/privacy/cookie-import.js) |
| Mac builds | [Installer](../scripts/installer-mac.js) · [Local updater](../scripts/update-mac.js) · [Swap helper](../native/UpdateSwap.c) · [Signed updates](../src/main/updates.js) |

## Verification record

The [test checklist](../REVIEW-CHECKLIST.md) separates simulated tests from live checks and describes the initial failures and reruns. The [progress log](../progress.md#what-remains-open) tracks the remaining work. This review covered the main application paths, focused code inspections, regression tests and selected hardware and service checks. It does not constitute an independent security audit or a guarantee of continued third-party compatibility.
