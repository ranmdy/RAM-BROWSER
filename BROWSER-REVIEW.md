# RAM Browser review and implementation plan

This document records the historical baseline, roadmap and earlier test runs. See the [0.1.3 progress log](progress.md), [engineering report](docs/PROJECT-REPORT.md) and [current test checklist](REVIEW-CHECKLIST.md) for the installed Mac build.

Baseline [826f27d](https://github.com/ranmdy/RAM-BROWSER/tree/826f27d). This is a source review and targeted local testing. No GitHub issues were listed at intake. The baseline passed 105 unit tests. Several baseline tests copied policy logic or skipped assertions when controls disappeared.

## Hardening pass

| Priority | Change | Verification |
| --- | --- | --- |
| Critical | Removed the readable key fallback. The OS-protected copy must round-trip before an atomic index replacement. Existing PIN records migrate after successful verification. | Simulated locked storage, interrupted migration and recovery with unchanged key and preferences. Real production Keychain access still needs a stable Developer ID signature. |
| Critical | The main process serializes PIN attempts, persists per-profile counters and deadlines, and retries interrupted threshold wipes. | A failed PIN change blocked a second window and survived relaunch. A controlled clock tested cooldowns, independent profiles and pending cleanup. Reaching the configured limit during locked startup removed the test sign-in and saved tabs across restart in development and packaged builds. |
| High | Added optional CyberGhost reconnection before restoration, cleanup for abandoned marked helper folders, host cache resets and per-tab WebRTC restrictions. | Live IP and country checks passed for Romania, Netherlands, Germany and the United States. Each disconnect returned to the original IP. The proxy test saw the target hostname and local cache checks without a target DNS transaction. A local WebRTC test gathered no host candidates. |
| High | Reviewed Orion 1.0.3 export labels and [Orion documentation](https://help.kagi.com/orion/faq/faq.html). | No confirmed native cookie export. JSON and Netscape import tests use synthetic files. Live session transfer remains unverified. |
| Medium | Vault lock unloads granted documents. Screenshot capture keeps OS protection enabled and masks sensitive areas before saving. | Live camera and microphone tracks opened in a disposable local page. Locking the vault destroyed that document. Image tests checked page pixels, toolbar and footer masking, opaque redaction and cancellation. |
| Medium | Replaced the vulnerable build matcher with a pinned modern release via a callback adapter. Added an opt-in updater for signed macOS releases and a local release command. | A clean dependency install, archive test, audit and packaged build passed. Update checks were simulated. The release command refused to proceed without a Developer ID identity. |
| App icon | Matched the start-page ram mark across the Dock, native package, About screen and favicon. Regenerated the full icon set including 1024 px Retina. | Compared the packaged ICNS with the generated file and checked About in Electron. |

### Remaining release checks

- Sign and notarize with an Apple Developer ID, verify Keychain access between upgrades, and exercise a real signed update from a public release. No valid signing identity was available locally.
- Review external runtime and extension updates and redistribution terms. Test additional network environments, device combinations, capture tools and monitor layouts. A local trace and exit IP checks cannot establish universal leak protection.
- Confirm a supported Orion export on a disposable site before promising direct migration. Complete accessibility, independent security and cross-platform packaging reviews.

### Current behavior to keep in mind

- Panic clears the active profile’s browsing session and clipboard. It leaves other persistent profiles, downloads and settings intact. It preserves the existing lock state. Automatically locking an unlocked profile after Panic would be a separate choice.
- The scheduled wipe interval restarts on relaunch or profile activation. It measures time while the profile is active. Persistent mode starts with automatic wipes off.
- CyberGhost reconnects on startup only if enabled while connected. Disconnecting clears this preference. Enable **Require a proxy for RAM tabs** to block remote requests until a route is available.

## Original roadmap recovered from Git

The [May progress log](https://github.com/ranmdy/RAM-BROWSER/blob/dee891e/progress.md) and [feature inventory](https://github.com/ranmdy/RAM-BROWSER/blob/dee891e/features.md) were removed from the current tree. The checkmarks describe historical intent.

1. Core infrastructure. Electron, tab views, custom window controls, navigation, search, WARP supervision, DNS, network blocking, session partitions and a wipe timer.
2. Security hardening. Profiles, OS key storage, PIN and decoy access, locking, capture protection, panic and camera/microphone permissions.
3. User features. Five containers, tracking parameter cleanup, screenshot redaction, a configurable home page, reporting, encrypted tab snapshots and scheduled cleanup.
4. Messaging and bridge. Discovery on the local network, transport, rooms, presence, profile sharing and notification controls.
5. Cross-cutting work. Automated tests, security invariants, icons and desktop packaging.

Later sessions iterated on macOS glass, Safari styling, preferences and key storage. Session 15 intentionally retired LAN chat, the bridge, shake gestures, fake decoy pages and charts. It added WebRTC restrictions, HTTPS upgrades, request blocking, fingerprint mitigations and optional Tor. Subsequent commits introduced native macOS window controls, a minimal start page and multi-window browsing. Keep the retired features out.

## Findings and order of work

| Priority | Evidence at baseline | Plan and acceptance check |
| --- | --- | --- |
| P0 | Setting a proxy string counts as connected. Set failures are swallowed. Tor ignores port 9050 and its off path can claim a different route. Renderer startup can disable an environment requirement. | Validate endpoints, block during changes or errors, close old sockets and show configured vs unconfigured. Test a real local proxy and a blocked remote navigation. |
| P0 | A startup HTTP probe in the default session is described as DNS verification. WARP CLI setup attempts registration and changes machine settings. The UI claims unconditional VPN and DoH. | Remove unsolicited probe and automatic machine setup. Only run a connectivity test on request in a managed partition. Correct the product claims. |
| P0 | HTTPS-only retries HTTP on TLS failure. Local address checks accept arbitrary names starting with fc, fd or private IP prefixes. Repeated disable-features switches conflict. | Remove silent fallback, validate IP literals, consolidate flags, restrict non-proxied UDP. |
| P0 | A page can read the injected profile name. Notifications are automatically granted. The media vault records grants without enforcing origin consent. | Remove profile injection. Deny notifications. Require explicit permission per tab and origin when the vault is open. |
| P0 | Switching profiles leaves old live pages, sessions, timers and notifications. Wipe skips some windows. Delayed snapshot writes can undo deletion. Panic calls a deleted messaging function. | Tear down affected tabs before clearing storage. Cancel old timers, invalidate pending work and test multi-window resets. |
| P0 | Lock verification treats a decoy as a real unlock. Decoy setup lacks a target. Restores can start before PIN and routing settings. HTML lock and panels can be covered by native tabs. | Route decoys through profile switching, gate startup, and limit native view attachment. Verify against the running app. |
| P1 | Chromium tabs accept unrestricted URLs from the renderer. The privileged shell has no script policy. Several IPC methods accept unchecked updates. | Limit shell navigation, isolate scripts, validate inputs and restrict privileged calls to the local shell. |
| P1 | Link cleanup and redirect settings are coupled. Moving a tab silently clears storage based on a single window. Restored tabs steal focus. | Respect each switch, keep moves non-destructive and preserve tab selection. |
| P1 | No migration UI. Session cookies may grant account access. | Use a user-selected export, a destination container, preview and confirmation. No background profile inspection. Test with artificial records. |
| P1 | No extension host. The requested CyberGhost 10.0.0 manifest requires proxy, tabs, storage and all-site host access. | Verify engine support before relying on traffic protection. Preserve the memory-only default. |
| P1 | npm reported 27 affected packages including two critical. A deprecated Electron test wrapper is unused. Generated test output is tracked. | Refresh runtime and test tooling, clean generated reports, rerun audit and package locally. |
| P2 | Glass layers, small targets, a perpetual padlock, missing container identity, dead display toggles, fake About counts and conflicting theme rules. | Redesign the shell, start page, privacy panel, settings and lock surfaces. Verify both themes and narrow windows. |

## Release risks to track separately

- The profile index contains readable metadata. Keychain failures stop protected operations. Browser settings are shared across windows. A short PIN and UI lock do not provide full disk encryption.
- Browser request filters cannot establish system-wide VPN coverage, secure DNS or anonymity. Static host lists and heuristic finance rules have false positives and omissions. Page API patches can affect compatibility and are detectable.
- Screen recording protection depends on the OS. Additional hardware and capture tools still need checks.
- Signing, notarization, update delivery, Windows/Linux packaging and independent external security review need separate release checks. The old release and website are separate deployments.

## Implementation results

The local branch `codex/browser-revival` preserves RAM’s five in-memory containers by default and offers per-profile persistence. This pass changed the following areas.

| Area | What changed | Verification and outstanding limits |
| --- | --- | --- |
| Network | Removed automatic WARP configuration and startup probes. Direct mode is explicit. Route changes close connections. Proxy requirements block remote requests during failures. HTTPS upgrades no longer retry in cleartext. | A real loopback proxy received the expected CONNECT. A required but absent route blocked navigation. Panic preserved the manual proxy. Local addresses are exempt. No system DNS or VPN assurance. |
| Privacy | The local shell owns privileged IPC. Tab navigation is restricted to web addresses. The media vault asks for a site and tab grant. Native site notifications remain denied. An opted-in Discord tab can send a short notification preview while unlocked. PIN-locked alerts omit the details. Profile names are no longer injected into sites. | Checked network, container and tab isolation. Device revocation passed a local hardware check. Other OS and device combinations remain untested. |
| Profile lifecycle | PIN checks precede restore. Decoy unlock moves to a different profile. Switching profiles closes the previous tabs and preserves eligible site data in persistent mode. Session wipes clear native tabs, cached state, saved tabs and the temporary CyberGhost extension host. | Tested multi-window panic, decoy unlock and panic at locked startup, including an interrupted snapshot write. A UI lock leaves the app process running. |
| Browser design | Rebuilt the toolbar, tab strip, start page, settings, privacy controls and error states. Added a back button to settings and clarified the Panic menu label. Light and dark themes share a locally drawn landscape. Replaced the old promotional claims in the website source. | Inspected both themes, narrow windows, settings and blocked navigation. Checked the local site at phone and desktop widths. No website deployment. |
| Migration | Added local JSON and Netscape file import with a destination, a site summary, native confirmation and counts of accepted and skipped cookies. | Used synthetic records. Verified cancellation and isolation. No Orion credential storage was read. Native Orion cookie export and third-party add-on support remain unconfirmed. |
| CyberGhost | A local Apple Silicon setup installs the pinned Google Chrome for Testing runtime and the [Chrome Web Store extension](https://chromewebstore.google.com/detail/cyberghost-vpn-%E2%80%93-proxy-fo/ffbkglfijbcbgblgflchnbphjdllaogb). The extension runs headlessly and RAM controls its official popup. | Electron failed the proxy API probe. With a fresh RAM profile and each country selected in CyberGhost 10.0.0, all five RAM sessions resolved to the same HTTPS route. Cloudflare observed a changed public IP in the default RAM container. After disconnect the original IP returned. Closed and removed the test profile. The check covers four countries and a single HTTPS probe. |
| Tooling | Updated Electron to 45.8.2, Playwright to 1.66.1 and electron-builder to 26.18.1. Removed the legacy WARP supervisor, its simulated tests, an unused test wrapper and tracked generated reports. | npm audit reported zero findings after replacing the build dependency affected by the [glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). Unit tests now use the same request policy as the browser. The smoke check validates shell assets, script syntax and duplicate control IDs. Playwright reports stay outside the source tree. |

### Orion migration assistant

The packaged Mac app detected four running Orion instances. In a temporary RAM profile the live preview of one front window returned two tabs on one host, with no skipped entries. Neither page was opened. The preview was discarded and the scratch profile removed. This tested window selection and address delivery only. Website account counts and sign-in transfer were never inferred from tab counts.

Four packaged tests with sample sites covered selection and discard, a new persistent destination, preserving the original active profile, checklist recovery after restart, same-container storage reuse, deferred page loads, PIN lock, container wipe, list removal and Panic. Unit tests checked address filtering, encrypted storage, rekeying and isolation. [Sample preview](docs/assets/ram-orion-preview.png).

### Discord workspace verification

On an Apple Silicon Mac with 16 GiB of memory, both layouts loaded 20 signed-out Discord pages with distinct persistent sessions. The table shows the sum of macOS `top` process memory for RAM Discord and its children. Each layout used a fresh temporary profile. Sampling began 12 seconds after the twentieth page registered. These five readings per layout describe one run with background throttling disabled on Discord pages. The test excluded calls, signed-in feeds and attachments. The split layout added three browser interface processes.

| Layout | Processes | Range (MiB) | Median (MiB) |
| --- | ---: | ---: | ---: |
| One window, twenty tabs | 26 | 4,245–4,541 | 4,385 |
| Four windows, five tabs each | 29 | 4,868–5,072 | 4,918 |

A separate Electron check ran twenty offline pages in a minimized window for 65 seconds with no Playwright focus emulation. All twenty pages reported visible and unfocused, each recorded at least 259 ticks at a target interval of 250 ms, and all twenty synthetic notifications reached the mocked native delivery layer before restoring the window. The largest timer gap was 450 ms. This checks page scheduling during minimization. Sleep, long-term Discord connections and network recovery remain outside this test.

Each layout retained 20 out of 20 simulated page requests in the shared inbox. Separate two-alert demonstrations used real illustrated panels and native Mac notifications with simulated page content. Notification Center still contained both matching labels after the illustrated cards expired. These are sample cards from [Window 1](docs/assets/ram-discord-window-1.png) and [Window 4](docs/assets/ram-discord-window-4.png). A click from the first window opened the originating tab in the fourth. The PIN test checked private notifications and denied inbox access while locked, then restored all four windows after a restart. Actual Discord delivery depends on account and channel settings.

### Telegram forwarding

Telegram is opt-in for the active regular profile. The dedicated in-memory network session follows the browser route and blocks requests when the route is unavailable. The packaged test intercepted the Telegram HTTPS endpoint locally with a dummy token and host resolution disabled. It covered a sample send before saving, profile isolation, destination and topic changes, blocked connections, encrypted settings, a restart, redaction while locked and disconnecting. Unit tests also checked a simultaneous 20-source burst, cancellation, rate-limit responses and exclusion of token-bearing errors. No live Telegram account was used in automated tests.

### Local verification

- 145 unit tests and 67 Electron end-to-end tests passed. The 21 privacy, device and storage tests also passed against the packaged arm64 app using Chromium’s mock keychain in a scratch profile. The first packaged launch timed out before the switch to an isolated test keychain. Real Keychain access with a stable Developer ID remains a release check.
- The regular browser opened four isolated Discord tabs and reused them on a second request. In the packaged RAM Discord build, 20 simulated pages kept separate sample values through a restart and each issued a desktop notification. The test also checked inactive tab indicators, clearing one session and Panic. It did not test 20 authenticated accounts.
- All 15 Discord notification tests passed in the packaged arm64 app with a local simulated Discord page. They covered profile isolation, revocation, PIN privacy, the CyberGhost lock policy, settings persistence, notification permission changes, native and illustrated silent alerts, and two consecutive page requests. A badge change by itself produced no card or sound in locked and unlocked tests.
- With previews enabled, a page notification supplied [a sender preview](docs/assets/ram-discord-preview.png). A request without text could show [the current total](docs/assets/ram-discord-count.png). PIN lock cleared the illustrated preview. The native banner omitted private text.
- Earlier live Discord DM testing included a badge-only event that bypassed the page notification API. The old badge fallback chimed behind the PIN but could not distinguish muted activity. The current version intentionally ignores such changes for servers and DMs. Only Discord Web page notification requests trigger RAM alerts.
- Live Discord Web in a temporary RAM profile played the site ping without sending a desktop request while Discord’s desktop notifications were off. With desktop notifications enabled and the window minimized, RAM received three silent requests and showed a detailed card. The test counted requests, card visibility and playback without recording senders, channel names or messages. It could not attribute requests to individual channels or verify the muted and mentions-only cases independently. The temporary profile was removed.
- The profile tone override was added after that live run. In the final packaged app, simulated silent requests played Nova to completion both unlocked and behind the PIN. The test muted speaker output. With the override off, a silent request displayed a card without starting audio. To reproduce the delivery check, use a fresh interactive window without automated focus emulation. Enable desktop notifications in Discord, choose All Messages on one test channel, mute a second and set a third to Only @mentions. Minimize RAM, then arrange one ordinary message in each channel followed by one personal mention in the third. Leave at least 15 seconds between messages. Check for a card on the first and last messages only. Repeat with RAM PIN-locked and locked alerts enabled to check redaction.
- The Mac package includes six square artwork attachments and six three-second tones. [Settings preview](docs/assets/ram-alerts.png) and [PIN preview](docs/assets/ram-alert-pin.png) show the Orbit artwork in a scratch profile. The native Mac banner omitted the thumbnail even though the delivered test notification had one attachment. RAM now displays its own [illustrated desktop card](docs/assets/ram-desktop-alert.png) by default. A muted packaged run verified playback progress, visibility, auto-dismissal, click behavior, PIN protection, cleanup and native fallback on simulated Mac lock. Actual speaker volume and the physical macOS lock screen remain unverified for this build.
- The packaged app passed offline selection checks for all four countries. The live traffic check used all four countries. A simulated helper failure and a wipe during connection both ended in a blocked state. The tests also switch the profile to persistent mode while connected and check the new Work container’s route.
- Verified the ad hoc signature of the local app with macOS codesign. Distribution signing and notarization remain open. The external engine stays on this Mac when the app bundle is rebuilt.

### Sign-in retention follow-up

The implemented plan separates the storage choice, website state and tab restore.

1. Preserve private browsing for existing profiles. Make persistence an explicit, confirmed choice in Settings → Privacy. Explain the session reset before switching. Show the mode in the status bar.
2. Give each persistent profile five native Chromium partitions keyed by the profile UUID and container. Reuse Chromium’s cookie lifetimes and disk writes. Flush pending site storage and the primary window’s encrypted snapshot on normal quit. Keep dormant profiles out of active browsing and reapply the current proxy on return.
3. Default persistent mode to no automatic wipes. Support opt-in interval and quit cleanup, including profiles left earlier in the run. Keep manual wipes, Panic, decoy unlock and single-container cleanup effective on disk. Keep isolated windows and the CyberGhost helper profile temporary.
4. Test with a local HTTP server that sets synthetic expiring and session-only cookies plus local storage. Verify real app restarts, cancellation, PIN-gated restore, profile and container separation, both directions of mode changes, scheduled wipe selection, normal quit, Wipe on Quit, manual wiping and locked-startup Panic.

The PIN controls access through RAM. Chromium site storage is outside the profile PIN encryption boundary. Timers run while the profile is active and restart on profile activation. A forced process kill or power loss may interrupt the last writes or prevent cleanup. These storage tests used sample site data and app restarts. A separate live Orion test covered the window preview only.
