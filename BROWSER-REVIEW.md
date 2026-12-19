# RAM Browser review and implementation plan

Baseline [826f27d](https://github.com/ranmdy/RAM-BROWSER/tree/826f27d). This is a source review and targeted local testing. No GitHub issues were listed at intake. The baseline passed 105 unit tests. Several baseline tests copied policy logic or skipped assertions when controls disappeared.

## Fixes still needed

For personal use, tackle profile protection first. For distribution, also complete the release checks below. The [implementation results](#implementation-results) distinguish completed work from the [original findings](#findings-and-order-of-work).

| Priority | Remaining work | How to verify the fix |
| --- | --- | --- |
| P0 | Remove the readable Base64 key fallback in `profiles/manager.js`. Migrate existing keys safely and replace deprecated synchronous keychain calls in the profile and PIN modules. | Test a locked, unavailable and restored Keychain. Confirm existing snapshots remain recoverable and new keys never fall back to plaintext. |
| P0 | Move PIN attempt counting and cooldowns out of individual windows into the main process. Keep limits per profile across restarts. | Alternate failed attempts across windows and restart midway. Verify the configured threshold, successful unlock and decoy flow with disposable profiles. |
| P1 | Recover abandoned CyberGhost helper profiles after crashes. Check provider changes, proxy outages, DNS, WebRTC and existing connections during route changes. | Force a helper exit and restart RAM. Check that cleanup skips live sessions and that remote requests stay blocked when the required route fails. Repeat live routing checks for the other three countries with approval. |
| P1 | Verify Orion export compatibility. RAM accepts a selected JSON or Netscape file. Direct transfer of open sessions remains unavailable. | Test a supported export from a disposable Orion profile with a test site. Check cookie expiry, scope and isolation after restart. |
| P1 | Verify media permissions, capture protection, redaction and download behavior on hardware. | Revoke camera and microphone permissions during playback. Check active streams, multiple monitors and additional windows. |
| Before distribution | Plan reviewed updates for Electron, the pinned Chrome runtime and CyberGhost. Address the ten moderate build-tool advisories inherited from `glob` when compatible dependencies are available. | Recheck pinned hashes and extension identity, build from a fresh checkout, repeat the audit and run the packaged tests. Review third-party distribution terms. |
| Before distribution | Complete keyboard and screen reader checks, independent security review and platform packaging. | Test on each target OS, verify Developer ID signing, notarization and update delivery on a clean Mac. |

### Current behavior to keep in mind

- Panic clears the active profile’s browsing session and clipboard. It leaves other persistent profiles, downloads and settings intact. It preserves the existing lock state. Automatically locking an unlocked profile after Panic would be a separate choice.
- The scheduled wipe interval restarts on relaunch or profile activation. It measures time while the profile is active. Persistent mode starts with automatic wipes off.
- CyberGhost needs a new connection after a restart. Enable **Require a proxy for RAM tabs** to block remote requests until a route is available.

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

- The profile index contains readable metadata. PIN-less key protection falls back to base64 if OS storage is unavailable. Browser settings are shared across windows. A short PIN and UI lock do not provide full disk encryption.
- Browser request filters cannot establish system-wide VPN coverage, secure DNS or anonymity. Static host lists and heuristic finance rules have false positives and omissions. Page API patches can affect compatibility and are detectable.
- Screen recording protection depends on the OS. Verify redaction, ongoing media streams after permission changes, download behavior, and multi-monitor capture with hardware before making guarantees.
- Signing, notarization, update delivery, Windows/Linux packaging and independent external security review need separate release checks. The old release and website are separate deployments.

## Implementation results

The local branch `codex/browser-revival` preserves RAM’s five in-memory containers by default and offers per-profile persistence. This pass changed the following areas.

| Area | What changed | Verification and outstanding limits |
| --- | --- | --- |
| Network | Removed automatic WARP configuration and startup probes. Direct mode is explicit. Route changes close connections. Proxy requirements block remote requests during failures. HTTPS upgrades no longer retry in cleartext. | A real loopback proxy received the expected CONNECT. A required but absent route blocked navigation. Panic preserved the manual proxy. Local addresses are exempt. No system DNS or VPN assurance. |
| Privacy | The local shell owns privileged IPC. Tab navigation is restricted to web addresses. The media vault asks for a site and tab grant. Notifications are denied. Profile names are no longer injected into sites. | Checked network, container and tab isolation. Camera, microphone, ongoing capture and OS-level permission behavior still need hardware testing. |
| Profile lifecycle | PIN checks precede restore. Decoy unlock moves to a different profile. Switching profiles closes the previous tabs and preserves eligible site data in persistent mode. Session wipes clear native tabs, cached state, saved tabs and the temporary CyberGhost extension host. | Tested multi-window panic, decoy unlock and panic at locked startup, including an interrupted snapshot write. A UI lock leaves the app process running. |
| Browser design | Rebuilt the toolbar, tab strip, start page, settings, privacy controls and error states. Added a back button to settings and clarified the Panic menu label. Light and dark themes share a locally drawn landscape. Replaced the old promotional claims in the website source. | Inspected both themes, narrow windows, settings and blocked navigation. Checked the local site at phone and desktop widths. No website deployment. |
| Migration | Added local JSON and Netscape file import with a destination, a site summary, native confirmation and counts of accepted and skipped cookies. | Used synthetic records. Verified cancellation and isolation. No access to live Orion profiles. Native Orion cookie export and third-party add-on support remain unconfirmed. |
| CyberGhost | A local Apple Silicon setup installs the pinned Google Chrome for Testing runtime and the [Chrome Web Store extension](https://chromewebstore.google.com/detail/cyberghost-vpn-%E2%80%93-proxy-fo/ffbkglfijbcbgblgflchnbphjdllaogb). The extension runs headlessly and RAM controls its official popup. | Electron failed the proxy API probe. With a fresh RAM profile and Romania selected in CyberGhost 10.0.0, all five RAM sessions resolved to the same HTTPS route. Cloudflare observed a changed public IP in the default RAM container. After disconnect the original IP returned. Closed and removed the test profile. This checks one route and does not cover every protocol or failure mode. |
| Tooling | Updated Electron to 45.8.2, Playwright to 1.66.1 and electron-builder to 26.18.1. Removed the legacy WARP supervisor, its simulated tests, an unused test wrapper and tracked generated reports. | npm audit reported zero production advisories and ten moderate findings in the development dependency tree from [glob](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g). Unit tests now use the same request policy as the browser. The smoke check validates shell assets, script syntax and duplicate control IDs. Playwright reports stay outside the source tree. |

### Local verification

- 122 unit tests and 36 Electron end-to-end tests passed. The 13 privacy and storage tests also passed against the packaged arm64 app using Chromium’s mock keychain in a scratch profile. The first packaged launch timed out before the switch to an isolated test keychain. Real Keychain access with a stable Developer ID remains a release check.
- The packaged app passed offline selection checks for all four countries. The live traffic check used Romania. A simulated helper failure and a wipe during connection both ended in a blocked state. The tests also switch the profile to persistent mode while connected and check the new Work container’s route.
- Verified the ad hoc signature of the local app with macOS codesign. Distribution signing and notarization remain open. The external engine stays on this Mac when the app bundle is rebuilt.

### Sign-in retention follow-up

The implemented plan separates the storage choice, website state and tab restore.

1. Preserve private browsing for existing profiles. Make persistence an explicit, confirmed choice in Settings → Privacy. Explain the session reset before switching. Show the mode in the status bar.
2. Give each persistent profile five native Chromium partitions keyed by the profile UUID and container. Reuse Chromium’s cookie lifetimes and disk writes. Flush pending site storage and the primary window’s encrypted snapshot on normal quit. Keep dormant profiles out of active browsing and reapply the current proxy on return.
3. Default persistent mode to no automatic wipes. Support opt-in interval and quit cleanup, including profiles left earlier in the run. Keep manual wipes, Panic, decoy unlock and single-container cleanup effective on disk. Keep isolated windows and the CyberGhost helper profile temporary.
4. Test with a local HTTP server that sets synthetic expiring and session-only cookies plus local storage. Verify real app restarts, cancellation, PIN-gated restore, profile and container separation, both directions of mode changes, scheduled wipe selection, normal quit, Wipe on Quit, manual wiping and locked-startup Panic.

The PIN controls access through RAM. Chromium site storage is outside the profile PIN encryption boundary. Timers run while the profile is active and restart on profile activation. A forced process kill or power loss may interrupt the last writes or prevent cleanup. No real account, live Orion session or system reboot was used for these tests.
