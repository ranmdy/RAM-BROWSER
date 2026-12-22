# RAM Browser progress

**22 December 2026 · Version 0.1.3 · Personal Mac testing**

RAM Browser is installed as one app on the test Mac. The regular workspace reopened after the latest update, and accounts that were signed in immediately beforehand stayed signed in. The previous 0.1.2 app is available locally for rollback. The current feature set is complete for personal testing. No public installer has been released.

[Setup and updates](README.md) · [User guide](docs/USER-GUIDE.md) · [Engineering report](docs/PROJECT-REPORT.md) · [Test results](REVIEW-CHECKLIST.md)

## Latest verification

| Check | Result | What it establishes |
| --- | --- | --- |
| Automated suite | **228 passed** | 155 unit and integration tests plus 73 application tests. The final application run used one worker with no skips. |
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

## What remains open

1. **Original sign-out.** The first consolidated installation opened without its Discord tabs. Reopening the slots brought up sign-in prompts. Two tab-list bugs were fixed. A cause for the authentication loss has not been established. If it recurs, follow the [diagnostic checklist](docs/PROJECT-REPORT.md#investigating-a-recurrence) before resetting anything.
2. **Live notification coverage.** Both layouts handled 20 simulated sources. A sustained test with 20 authenticated accounts, individual muted-channel checks and sleep recovery remain unverified. A ping or unread count alone cannot identify a muted channel.
3. **Network performance.** All four CyberGhost locations passed routing checks. The reported throughput difference between browsers is unresolved. The [comparison procedure](docs/PROJECT-REPORT.md#network-performance) separates route, workload and measurement differences.
4. **Public distribution.** Apple Developer ID signing, notarization and a real signed update remain outstanding. Current builds and rollback are local to Apple silicon Macs. Broader platform, accessibility and independent security reviews remain open.

## Continuing work

Start from the [current test checklist](REVIEW-CHECKLIST.md#reproduce-the-automated-pass). Use a disposable profile and preserve the installed workspace during development. For the next change, record the version, test environment, observed behavior and any unresolved result here. Keep private account details, screenshots of real chats, exports, credentials and local build products out of Git.

The [original audit](BROWSER-REVIEW.md#original-roadmap-recovered-from-git) preserves the earlier roadmap and retired features. Earlier test totals in that document refer to earlier builds.
