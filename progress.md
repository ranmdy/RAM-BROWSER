# RAM Browser progress

**31 December 2026 · Version 0.1.7 · Personal Mac testing**

Version 0.1.7 installed on the test Mac after a normal quit. The installed build matched the tested signature, and the updater retained the verified 0.1.6 application for rollback. The user confirmed both custom names and the inbox returned after unlocking the regular workspace. The delayed wake sequence was simulated in a separate profile. [Overnight hardware verification](https://github.com/ranmdy/RAM-BROWSER/issues/5) remains open.

[Changelog](CHANGELOG.md) · [Completed work](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aclosed%20label%3Adone) · [Next verification](https://github.com/ranmdy/RAM-BROWSER/milestone/2)

[Setup and updates](README.md) · [User guide](docs/USER-GUIDE.md) · [Engineering report](docs/PROJECT-REPORT.md) · [Test results](REVIEW-CHECKLIST.md)

## Latest verification

| Check | Result | What it establishes |
| --- | --- | --- |
| Automated suite | **239 passed** | 164 unit and integration tests plus 75 application tests. The final application run used one worker with no skips. |
| 0.1.6 → 0.1.7 | Passed in a disposable workspace | All 20 custom names survived upgrade, delayed Mac unlock and a second restart. A separate test covered the inbox and a detached window behind the RAM PIN. |
| 0.1.5 → 0.1.6 | Passed in a disposable workspace | All 22 tabs and 20 separate test values survived the upgrade. After separating the account again and switching layouts, RAM restored four standard windows plus a two-tab detached window with the correct selection. |
| Detached tabs | Passed with simulated accounts | A separate test restored 21 tabs plus one detached tab through two PIN-protected restarts. **Open tab** located a running account in another window and reopened a closed account in its original container. Live account authentication was not checked. |
| 0.1.4 → 0.1.5 | Passed in a disposable workspace | The extracted package preserved a test bot, 22 tabs and 20 separate site values. Locked Telegram alerts defaulted to Private. New settings survived a restart. |
| Locked delivery | Passed with fixtures | After selecting Full details, 20 simultaneous simulated Discord alerts reached the mock Telegram endpoint with the correct account labels, senders and text. All 20 native Mac notifications stayed private. Display sleep and lock events were simulated. |
| Single-tab moves | Passed | Menu and drag moves kept a local test page running. A 22-tab test kept the original 20 simulated Discord pages and routed alerts to the moved tab. |
| 0.1.3 → 0.1.4 | Passed in a disposable workspace | All 22 tabs and 20 distinct test values survived the upgrade, then a second restart with one tab detached and both windows PIN-locked. Real Discord accounts were not used for this check. |
| Normal restart | Passed | One live Discord account remained signed in after quitting and reopening 0.1.2. |
| Upgrade with a PIN | Passed | A separate live account test retained sign-in through 0.1.0 → 0.1.2 → 0.1.3. The two upgraded launches used CyberGhost US. |
| Local website and macOS Keychain | Passed on retry | A PIN, 20 workspace tabs, a persistent sample cookie and a local storage value survived an upgrade and restart. |
| Regular workspace | Confirmed by the user | Previously signed-in accounts and tabs returned on 0.1.3. The number of authenticated accounts was not measured. |
| Personal installer | Verified | The extracted app matched the tested build. Its local signature and the package checksum passed. |

## Milestones

| Date | Work completed |
| --- | --- |
| 19 Dec | [Rebuilt the browser shell](https://github.com/ranmdy/RAM-BROWSER/commit/1f28486), separated sessions, revised network controls and integrated CyberGhost. Moved profile keys to OS storage and enforced PIN attempt limits in the main process. |
| 20 Dec | Added profile artwork, three-second tones, illustrated desktop alerts and locked redaction. [Changed alert delivery](https://github.com/ranmdy/RAM-BROWSER/commit/6b1c131) to follow Discord’s page requests. Added the [Orion window assistant](https://github.com/ranmdy/RAM-BROWSER/commit/5977323) and 20 independent account slots. |
| 21 Dec | Added [window layouts, account labels and history](https://github.com/ranmdy/RAM-BROWSER/commit/918ac62), [Telegram forwarding](https://github.com/ranmdy/RAM-BROWSER/commit/f838af2), unread badges and multi-tab tests. Improved dragging, resizing, profile writes and local updates. Consolidated the two Mac builds under RAM Browser. |
| 22 Dec | [Completed 0.1.3](https://github.com/ranmdy/RAM-BROWSER/commit/ac89847). Reproduced two tab-restore failures, added regression tests, verified live upgrades and installed the tested app. |
| 27 Dec | Added [single-tab moves](docs/USER-GUIDE.md#move-a-tab-between-windows), verified the 0.1.4 installer and queued it for normal quit. |
| 29 Dec | Added [always-on notifications](docs/USER-GUIDE.md#always-on-notifications), independent [locked Telegram details](docs/USER-GUIDE.md#forward-alerts-to-telegram) and bounded offline retries. Verified the 0.1.5 installer and queued it for normal quit. |
| 29 Dec | Added [detached window restore and individual Discord tab recovery](docs/USER-GUIDE.md#move-a-tab-between-windows). Verified and queued 0.1.6 for normal quit. |
| 31 Dec | [Fixed missing account names and inbox after wake](https://github.com/ranmdy/RAM-BROWSER/issues/29). Installed 0.1.7 and confirmed recovery in the regular workspace. [Test evidence](REVIEW-CHECKLIST.md#017-wake-recovery) · [Review milestone](https://github.com/ranmdy/RAM-BROWSER/milestone/3) |

## What remains open

| Investigation | Evidence still needed |
| --- | --- |
| [Repeated Keychain prompt](https://github.com/ranmdy/RAM-BROWSER/issues/1) | Compare a same-build restart with an upgrade. A prompt followed an update even though previous permissions had been saved. |
| [Original sign-out](https://github.com/ranmdy/RAM-BROWSER/issues/2) | Separate account expiry, route changes and container selection from the two corrected tab-list failures. Use the [diagnostic checklist](docs/PROJECT-REPORT.md#investigating-a-recurrence). |
| [CyberGhost throughput](https://github.com/ranmdy/RAM-BROWSER/issues/3) | Compare matched routes, units and workloads using the [comparison procedure](docs/PROJECT-REPORT.md#network-performance). |
| [Discord delivery](https://github.com/ranmdy/RAM-BROWSER/issues/4) and [power transitions](https://github.com/ranmdy/RAM-BROWSER/issues/5) | Verify live mutes, mentions, DMs and overnight delivery. A ping or badge alone cannot identify a muted channel. |
| [Four-window test exit](https://github.com/ranmdy/RAM-BROWSER/issues/6) | One test process exited early. An isolated retry and the full final run passed. Investigate the cause if it recurs. |
| [Mac distribution](https://github.com/ranmdy/RAM-BROWSER/issues/7) | Verify signing, notarization, signed updates and distribution rights. Investigate installer warnings before release. |
| [Accessibility](https://github.com/ranmdy/RAM-BROWSER/issues/26), [independent review](https://github.com/ranmdy/RAM-BROWSER/issues/27) and [platform support](https://github.com/ranmdy/RAM-BROWSER/issues/28) | Establish the support matrix and review broader release readiness. |

## Continuing work

Start from the [current test checklist](REVIEW-CHECKLIST.md#reproduce-the-automated-pass). Use a disposable profile and preserve the installed workspace during development. For the next change, record the version, test environment, observed behavior and any unresolved result here. Keep private account details, screenshots of real chats, exports, credentials and local build products out of Git.

The [original audit](BROWSER-REVIEW.md#original-roadmap-recovered-from-git) preserves the earlier roadmap and retired features. Earlier test totals in that document refer to earlier builds.
