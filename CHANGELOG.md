# RAM Browser changelog

[Open issues](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aopen) · [Fixes](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aclosed%20label%3Afixes) · [Done](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aclosed%20label%3Adone) · [Verification record](REVIEW-CHECKLIST.md)

These entries describe personal Apple silicon test builds. Dates reflect local verification. The repository contains source and build instructions. Public signing and notarization remain [open](https://github.com/ranmdy/RAM-BROWSER/issues/7).

## 0.1.7 · 31 December 2026

### Fixed

- On wake, macOS could send an unlock event while still reporting the screen as locked. RAM then kept the default tab codes on screen and hid the inbox. RAM now checks again automatically and restores the saved names and inbox across windows when the Mac and profile are unlocked.
- A new lock, display sleep or system sleep cancels the pending check. The fix uses the existing saved labels and leaves the tabs and their sign-ins alone.

### Verified

The user confirmed that the names and inbox returned in the regular workspace after upgrading. The packaged test reproduced the failure on 0.1.6 and passed on 0.1.7. The full suite passed 239 tests with no skips. See [issue #29](https://github.com/ranmdy/RAM-BROWSER/issues/29), the [code change](https://github.com/ranmdy/RAM-BROWSER/commit/f13a551263421ae4ce918a540d33443424f9a355) and the [test record](REVIEW-CHECKLIST.md#017-wake-recovery).

## 0.1.6 · 29 December 2026

### Fixed

- [Detached windows disappeared after a normal quit](https://github.com/ranmdy/RAM-BROWSER/issues/8). RAM saves each detached group, its active tab, window bounds and return destination in the encrypted snapshot. It recreates the windows after unlock and adjusts their position when a display is missing.
- [A specific account was hard to locate](https://github.com/ranmdy/RAM-BROWSER/issues/9). In **Inbox → Tab settings**, choose the account and click **Open tab**. RAM focuses the existing page across windows or opens the missing page in its original container.

### After upgrading

Older versions saved the tabs together. Detach the tab once more, keep **Restore tabs on startup** enabled and quit with both windows open. Closing a detached window before quitting removes that window from the saved layout. Save drafts before restarting. Websites can expire their own sessions.

### Verified

All 161 unit and integration checks and 74 application tests passed in the final runs. Two PIN-protected restarts preserved a 21-plus-one layout with 20 separate test values. The installer matched the tested app across all 658 entries. An [intermittent test exit](https://github.com/ranmdy/RAM-BROWSER/issues/6) and a [Keychain prompt after the update](https://github.com/ranmdy/RAM-BROWSER/issues/1) remain under investigation.

## 0.1.5 · 29 December 2026

- [Display-off delivery](https://github.com/ranmdy/RAM-BROWSER/issues/12) can keep a connected Mac awake on external power or, if selected, on battery above 20%. The default is off. System sleep and shutdown still interrupt delivery.
- [Locked Telegram forwarding](https://github.com/ranmdy/RAM-BROWSER/issues/11) can send private text, an account label or full details. Full details require an explicit choice for the destination. Locked Mac alerts stay private.
- Eligible offline notifications wait in memory for up to five minutes. Changing destinations cancels pending messages. Uncertain deliveries are excluded from replay.

## 0.1.4 · 27 December 2026

- [Move a live tab](https://github.com/ranmdy/RAM-BROWSER/issues/10) through its context menu or by dragging it below the toolbar. **Move Tab Back** returns it to the original window. Transfers keep the running page, history, storage and alert routing within the same profile.
- The original implementation combined the windows at restart. Version 0.1.6 preserves the separation.

## 0.1.3 and earlier revival work · 19–22 December 2026

### Fixes

| Area | Result |
| --- | --- |
| Startup | [Serialized snapshot writes during PIN changes and preserved failed restores](https://github.com/ranmdy/RAM-BROWSER/issues/13). The [original sign-out](https://github.com/ranmdy/RAM-BROWSER/issues/2) is still under investigation. |
| Windows | Added [a drag grip and resize handle](https://github.com/ranmdy/RAM-BROWSER/issues/14) and [preserved address edits after leaving Settings](https://github.com/ranmdy/RAM-BROWSER/issues/23). |
| Profiles | [Serialized profile saves and protected unreadable preferences](https://github.com/ranmdy/RAM-BROWSER/issues/15). [OS-protected profile keys and persistent PIN attempts](https://github.com/ranmdy/RAM-BROWSER/issues/16) now apply across windows. |
| Locking | [Shared unlock reaches regular windows](https://github.com/ranmdy/RAM-BROWSER/issues/24). Locking the vault [ends granted camera and microphone access](https://github.com/ranmdy/RAM-BROWSER/issues/17). |
| Capture and cleanup | [Rechecked lock state before saving a screenshot and surfaced cleanup failures](https://github.com/ranmdy/RAM-BROWSER/issues/25). |
| Discord | [Removed sound alerts based only on badge counts](https://github.com/ranmdy/RAM-BROWSER/issues/18). A badge-only DM can still update the tab without producing a desktop notification. |

### Added

- [Independent Discord sessions and notification history](https://github.com/ranmdy/RAM-BROWSER/issues/21) with one or four windows, per-account names, artwork, tones and unread indicators. [Telegram forwarding](docs/USER-GUIDE.md#forward-alerts-to-telegram) is optional.
- [CyberGhost routing](https://github.com/ranmdy/RAM-BROWSER/issues/20) with a separately installed helper and optional reconnect. Four country selections passed live route checks. [Performance comparisons](https://github.com/ranmdy/RAM-BROWSER/issues/3) remain open.
- [Orion window preview](https://github.com/ranmdy/RAM-BROWSER/issues/22), encrypted address lists and a separate [cookie export file picker](docs/USER-GUIDE.md#import-your-own-cookies). Restoring an address can require a fresh sign-in.
- [Local Mac updates](https://github.com/ranmdy/RAM-BROWSER/issues/19) staged during use, installed at normal quit and verified before swapping the application. The previous build is retained for rollback.

[Original roadmap](BROWSER-REVIEW.md#original-roadmap-recovered-from-git) · [Engineering report](docs/PROJECT-REPORT.md) · [Next verification](https://github.com/ranmdy/RAM-BROWSER/milestone/2)
