# RAM Browser

RAM Browser is a desktop browser for keeping multiple accounts open side by side. The Mac app combines everyday browsing, isolated Discord sessions, optional CyberGhost routing and customizable alerts in one window.

**0.1.7 · Personal test build for Apple silicon · macOS 13 or later**

[**Open issues**](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aopen) · [**Fixes**](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aclosed%20label%3Afixes) · [**Done**](https://github.com/ranmdy/RAM-BROWSER/issues?q=is%3Aissue%20is%3Aclosed%20label%3Adone) · [**Milestones**](https://github.com/ranmdy/RAM-BROWSER/milestones) · [**Changelog**](CHANGELOG.md)

**What changed in 0.1.7**

RAM restores custom tab names and the inbox automatically after macOS finishes unlocking. If a RAM PIN is set, unlock the profile as usual. See [issue #29](https://github.com/ranmdy/RAM-BROWSER/issues/29) and the [wake recovery tests](REVIEW-CHECKLIST.md#017-wake-recovery).

The latest verification passed 164 unit and integration tests and 75 application tests. The app is locally signed. Public signing and notarization are still pending. The [Keychain prompt investigation](https://github.com/ranmdy/RAM-BROWSER/issues/1) remains open.

[Progress](progress.md) · [User guide](docs/USER-GUIDE.md) · [Engineering report](docs/PROJECT-REPORT.md) · [Test checklist](REVIEW-CHECKLIST.md) · [Original roadmap and audit](BROWSER-REVIEW.md)

![RAM Browser start page with a mountain landscape and five browsing containers](docs/assets/ram-light.png)

[Dark theme](docs/assets/ram-dark.png) · [Per-tab alert example](docs/assets/ram-discord-window-1.png) · [Notification settings](docs/assets/ram-alerts.png)

## Before you open it

- A fresh Mac workspace starts with **20 Discord tabs** in one window. It uses persistent storage, with no initial PIN, scheduled wipe or wipe on quit. Websites can still expire sessions.
- **Changing storage mode clears current sign-ins in that profile.** If the status bar already says **Persistent**, leave it enabled. Keep **Settings → General → Restore tabs on startup** on to reopen pages.
- Discord alerts and unlocked previews start on in the first workspace. Set a PIN under **Settings → Security**. Locked alerts, Telegram forwarding and CyberGhost routing are separate choices.
- The Mac development build and installed app can use the same workspace. For experiments use an empty data folder as shown below.

## Run locally

Use an Apple silicon Mac with a current Node.js LTS release (22 or later), npm and Xcode Command Line Tools. From the repository root, install the locked dependencies and run a separate development profile.

```sh
npm ci
scratch="$(mktemp -d)" && RAM_USER_DATA="$scratch" npm start
```

The second command creates a fresh profile folder each time it runs. Its data remains on disk after quit. For a repeatable development profile, use a dedicated absolute path outside the checkout. Running plain `npm start` on macOS uses the default workspace.

For optional CyberGhost support, run `npm run setup:vpn`. The script downloads pinned vendor components and checks their hashes. RAM runs the original extension in a background Chrome for Testing process. The toolbar changes RAM’s browser route. Other apps keep their existing connections. [Setup, reconnection and limits](docs/USER-GUIDE.md#cyberghost-inside-ram)

## Install the personal Mac build

After installing the dependencies, build and verify the current package.

```sh
npm run installer:mac
(cd dist/installers && shasum -a 256 -c RAM-Browser-0.1.7-mac-arm64.pkg.sha256)
```

The installer script builds one RAM Browser app, assembles a script-free Installer package and verifies the extracted app signature and install domain. It writes the versioned `.pkg` and its SHA-256 checksum to `dist/installers/`.

Save your work and quit the previous app normally. Open the package and install for your own account. Launch `~/Applications/RAM Browser.app` and verify the version in **Settings → About**. Local builds are ad hoc signed. The package is unsigned and unnotarized. Public distribution requires a separate signing and notarization workflow.

The app retains the previous multi-account bundle identifier and the internal `~/Library/Application Support/RAM Discord` workspace path for compatibility. Do not rename that folder. The old five-container application's data stays separate. No credentials, site data or CyberGhost binaries ship in the package. CyberGhost setup is optional on another Mac.

## Everyday tasks

| Task | How it works |
| --- | --- |
| [Manage accounts](docs/USER-GUIDE.md#using-several-discord-accounts) | Switch between one window of 20 accounts and four windows of five. To find or reopen one account, select its label in **Inbox → Tab settings** and click **Open tab**. |
| [Move a single tab](docs/USER-GUIDE.md#move-a-tab-between-windows) | Right-click the tab and choose **Move Tab to New Window**, or drag it below the toolbar. Quit with both windows open to restore them separately. Use **Move Tab Back** to return it. |
| [Recover missing tabs](docs/USER-GUIDE.md#keep-sign-ins-across-restarts) | If RAM reports a restore failure, check disk access and restart before changing settings. **File → Open 20 Discord Tabs** fills missing slots. It cannot renew an expired login. |
| [Recognize alerts](docs/USER-GUIDE.md#window-layout-and-tab-alerts) | Customize a tab’s label, artwork and tone. Check red unread badges, the shared RAM inbox or optional Mac Notification Center copies. |
| [Respect Discord mutes](docs/USER-GUIDE.md#private-discord-alerts) | Set permissions and channel rules in Discord. A sound or badge change alone produces no RAM alert. Keep the tab open and the Mac awake. |
| [Keep Discord active with the display off](docs/USER-GUIDE.md#always-on-notifications) | Choose **Settings → Notifications → Keep Mac awake for Discord**. Enable locked alerts to continue behind the PIN. |
| [Forward to Telegram](docs/USER-GUIDE.md#forward-alerts-to-telegram) | Choose **Settings → Telegram → Locked notification details**. Full details are opt-in. Locked alerts on the Mac stay private. |
| [Migrate from Orion](docs/USER-GUIDE.md#bring-a-window-over-from-orion) | Preview the front window and save an encrypted address checklist. Some sites require fresh sign-in. A separate file picker handles supported cookie exports. |
| [Control cleanup](docs/USER-GUIDE.md#privacy-boundaries) | Lock with **⌘⇧L** after setting a PIN. **⌘⇧X** triggers Panic and clears the active session, saved tabs and system clipboard. Downloads and settings can remain. |

## Verify and package

```sh
npm run smoke
npm run test:serial
npm run test:e2e -- --workers=1 --reporter=list
```

The plain application suite skips tests that require a packaged executable or optional engine. Follow the [full Mac test procedure](REVIEW-CHECKLIST.md#reproduce-the-automated-pass) to exercise these cases. Automated Discord and Telegram tests use simulated data.

After optional engine setup, `npm run test:vpn` launches RAM with a disposable profile, disables host resolution in the helper, exercises all four country selections and verifies proxy selection in five containers. Running `npm run test:vpn -- --live` additionally contacts CyberGhost and Cloudflare from a disposable RAM profile, compares the public IP before and during connection, disconnects and checks the original route. Append `--all` for all four countries. Use this only when you intend to make those external requests. Device tests use simulated tracks by default. Only set `RAM_LOCAL_MEDIA_TEST=1` for an intentional camera and microphone check.

## Update the personal RAM Browser installation

From this trusted checkout on an Apple Silicon Mac with Node 22 or later, installed dependencies and Xcode Command Line Tools, run `npm run update:mac`. The command builds this checkout locally. It targets only the personal, ad hoc signed copy at `~/Applications/RAM Browser.app`. It does not publish or download a RAM release.

If RAM Browser is running, wait for **Queued for normal quit**. Keep working as usual. When ready, choose **RAM Browser → Quit** or press **⌘Q**. Closing a window, locking RAM or sleeping the Mac leaves the update pending. If the app is already closed when staging finishes, installation happens immediately. Allow a few seconds for verification before reopening. Check **Settings → About** for the version. This page also reports pending local updates.

The installer verifies the current and staged apps, then exchanges their directories in one operation. It keeps the old application in `~/Applications/.ram-browser-updates/`. Run `npm run rollback:mac` to put the previous build back under the same quit rules. Rollback changes the application only. It cannot undo profile changes. Retained app copies take disk space. Existing profile retention, expiry and wipe rules remain in effect with either build.

If the Mac restarts before installation, the app crashes or RAM is reopened too soon, check the version and `~/Applications/.ram-browser-updates/install.log`. Re-run the command if the update was interrupted. A local signature checks that the queued copy is unchanged. It does not authenticate a remote publisher.

### macOS release workflow

Run `npm run icons` on macOS with librsvg to regenerate all icon sizes. Use Node 22 or newer and the checked-in lockfile. The development-only adapter in `scripts/glob-compat` provides the older callback interface used by the packager while calling the patched matcher.

With a Developer ID Application identity and [notarization credentials](https://www.electron.build/docs/notarization/) configured locally, `npm run release:mac` builds an Apple Silicon ZIP and checks the signature, stapled ticket and Gatekeeper assessment. The command never publishes. Review the remaining risks in [BROWSER-REVIEW.md](BROWSER-REVIEW.md).

**Settings → About → Automatic app updates** is available on Developer ID builds. It defaults off. Opting in checks [Electron’s update service](https://github.com/electron/update.electronjs.org) on startup and daily, outside the browsing proxy. The request includes the platform, architecture and version. A newer compatible ZIP must be on the project’s public GitHub Releases page. Installation occurs on normal quit. The external Chrome runtime and extension are still separately pinned.
