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

Persistent mode uses [Electron’s disk-backed sessions](https://www.electronjs.org/docs/latest/api/session). Sites can expire sessions, request additional verification or use [session-only cookies](https://www.electronjs.org/docs/latest/api/cookies) that disappear on quit. RAM never extends a cookie’s lifetime. This feature does not transfer live Orion logins, save passwords or preserve unsaved forms.

A profile PIN gates tab restoration and browser access. The browser’s website storage uses Chromium’s disk protection and is outside the PIN-encrypted tab snapshot. Use an OS account you trust. Other persistent profiles keep their own data during a wipe of the active profile. File → New Profile Window always uses isolated temporary storage.

## Choose a browsing session

**Regular tabs** open in Default, Work, Social, Finance or Research. Each uses a separate Electron session in either mode. Select a container on the start page or use the tab context menu. Regular tabs connect directly by default. A custom proxy in Settings → Network applies for the current session. Enable the proxy requirement to block remote requests when unconfigured. For startup enforcement, set `RAM_REQUIRE_VPN=1` and provide a trusted `RAM_PROXY_URL` if available. A local Tor listener can also be selected. A configured endpoint alone does not establish anonymity or confirm its exit IP.

### CyberGhost inside RAM

1. Click **VPN** in the toolbar. Disconnect a custom proxy or Tor first.
2. Choose Romania, the Netherlands, Germany or the United States and click **Connect**. Existing tabs stay open. Switching routes closes existing network connections, which can interrupt an upload or a call.
3. Click **Test connection** to check the current public IP and location with Cloudflare. Click **Back to browser** to resume using your existing tabs. To change countries, disconnect first.
4. To use the same location on the next launch, enable **Reconnect on startup** while connected. This opt-in preference saves the country locally and applies across RAM profiles. On startup RAM waits for PIN unlock when required and attempts the route before restoring tabs. Failed reconnection blocks remote requests. Select **Retry** or explicitly reset the route.
5. Click **Disconnect** to stop the proxy and turn off automatic reconnection. Disconnecting restores direct access unless **Require a proxy for RAM tabs** is on. Enable that setting before quitting if you want remote requests blocked on the next launch until you reconnect.

[Network settings](docs/assets/ram-network.png)

This uses the real [CyberGhost extension](https://chromewebstore.google.com/detail/ffbkglfijbcbgblgflchnbphjdllaogb) in a sandboxed [headless Chrome](https://developer.chrome.com/docs/chromium/headless) process. RAM controls the extension’s popup via a private pipe because [Electron’s extension APIs](https://www.electronjs.org/docs/latest/api/extensions) lack Chrome’s proxy controls. Chromium resolves the extension’s [proxy setting](https://developer.chrome.com/docs/extensions/reference/api/proxy) in an isolated session. RAM accepts one HTTPS proxy in the pinned provider pool, verifies that its managed sessions select that route, and applies it to existing and new RAM containers. RAM keeps its own pages, cookies, filters and storage modes. No separate browser window opens.

The toolbar indicates a configured route. It cannot establish anonymity or continuous reachability. This covers regular RAM browsing traffic. It does not change system VPN settings or guarantee coverage for all protocols, local addresses, WebRTC or DNS. There is no silent fallback to a direct browser route when the helper fails. If the extension stops, a route fails to apply, or a PIN lock, profile change or full wipe stops an active connection, RAM blocks remote requests until you retry or explicitly reset the route. A saved startup route applies only at launch. If a lock or wipe stops CyberGhost, reconnect manually. The optional Discord setting below can keep an existing connection active during a PIN lock.

The engine and extension stay installed under `~/Library/Application Support/RAM Browser Engines`. RAM uses a temporary helper profile per connection and removes it at shutdown. Startup checks marked helper folders for abandoned sessions. A live owner, a live Chromium lock or an unrecognized directory prevents automatic deletion. Failed cleanup can leave files behind. Your normal browser profiles are never used by the helper.

The setup script pins Chrome for Testing 159.0.8154.112 and CyberGhost 10.0.0. The unpacked store build retains the original extension ID via the public key in its manifest. These local components do not auto-update. Review new vendor releases, hashes and compatibility before upgrading. An unexpected store build stops setup. Third-party binaries are excluded from Git and the app bundle.

## Notification artwork and sound

Open **Settings → Notifications** in the active regular profile. Pick a print, choose a tone, then use **Test alert** to preview the selected style even if Discord alerts are off. Each choice saves automatically in the encrypted profile preferences. Switch profiles to customize another. The defaults cycle through six pairs. Signal is the original chime.

| Artwork | Default tone |
| --- | --- |
| Dunes | Signal |
| Tide | Ripple |
| Orbit | Nova |
| Grove | Timber |
| Bloom | Petal |
| Beacon | Harbor |

On Mac, **Illustrated desktop pop-up** defaults to on. RAM shows one illustrated card for 7.5 seconds in the upper-right corner of the screen with the pointer. It plays the chosen tone at the current output volume. Messages arriving together refresh the card without interrupting the chime. Click to return to RAM or use × to dismiss. RAM’s PIN still protects the tab.

The illustrated pop-up runs outside Notification Center and can appear and play during Focus. Turn it off in this profile to use macOS banners and notification controls instead. RAM uses the native banner when macOS reports a locked screen. macOS may hide the attached image in compact banners. People who recognize a profile’s artwork or sound may infer which profile received an alert. Choose the same pair across profiles to keep them indistinguishable.

The artwork and sound assets ship with the project. To regenerate them, run `node scripts/generate-alert-art.js` with librsvg installed and `node scripts/generate-alert.js`.

## Using several Discord accounts

In regular RAM, **File → Open Four Discord Tabs** opens or reuses one tab in each of Default, Work, Social and Research. These tabs use the current profile’s storage and notification preferences.

The separate **RAM Discord** build for Apple Silicon starts with 20 independent sessions in one window. D1–D5, W1–W5, S1–S5 and R1–R5 are four color groups. Even tabs in the same group have separate site storage. Sign in to one account per tab and enable desktop notifications in Discord for each account. Keep those tabs open. **File → Open 20 Discord Tabs** restores missing sessions without duplicating open Discord tabs. Twenty running pages can use substantial memory.

The initial Discord profile keeps eligible sign-ins in `~/Library/Application Support/RAM Discord` and enables alerts with unlocked previews. Discord can still expire a session. There is no initial PIN, timer or wipe on quit. To get alerts behind the PIN screen, set a PIN and enable **Allow alerts while RAM is locked**. Panic and full wipes clear the sessions. Your regular RAM profile has separate storage.

RAM Discord keeps loaded Discord tabs running in the background while the Mac is awake. It disables [Electron timer throttling](https://www.electronjs.org/docs/latest/api/web-contents#contentssetbackgroundthrottlingallowed) on those pages. This can increase power use and keep Discord’s page visibility state at “visible” while minimized. Discord still decides when to send an alert. RAM does not simulate input, force refreshes or prevent sleep. A PIN lock with locked alerts off, a lost connection, an expired login or a system interruption can stop updates.

### Window layout and tab alerts

Open the inbox icon next to the address bar and choose **Tab settings**. Select **One window · 20 tabs** or **Four windows · 5 tabs each**, then quit and reopen RAM Discord. Both layouts use the same storage for each account. Keep tab restore enabled. The four windows use the D, W, S and R groups in that order. Each group has five independent Discord pages. Closing a window stops alerts from those pages.

Right-click a tab and choose **Customize tab alerts…** to set its name, artwork and tone. Select **Save tab**. These choices follow the account slot across restarts. Use different names for different slots. **Test two tabs** sends samples for the selected tab and another open tab, preferring a different window. Both pages must finish loading with alerts enabled. You can test while signed out.

The illustrated pop-ups show up to three cards together. Simultaneous alerts share one chime. The inbox holds the last 100 alerts across windows in memory, including alerts that arrived after the three cards filled up. Choose an entry to return to its open tab. A dot marks a background tab until you select it. **Mark all read** keeps the list. **Clear** clears the inbox and the app’s current desktop notifications. The inbox clears on quit, profile changes, wipes and disabling alerts.

With **Keep a copy in Mac Notification Center** on, RAM Discord sends a silent copy alongside each illustrated alert. The copy shows only a window number and tab label. Use non-sensitive labels. Earlier labels can remain visible after locking. New alerts received while locked omit both labels and message text. The inbox can identify their tab again after unlock. macOS can also display a second banner. In [Mac notification settings](https://support.apple.com/guide/mac-help/change-notifications-settings-mh40583/mac), keep Notification Center enabled for RAM Discord and turn off desktop banners if you only want RAM’s illustrated cards. The system can group or limit notifications.

Discord decides whether to send each notification. Neither window layout can guarantee delivery from every account.

## Private Discord alerts

1. Click the bell in a Discord tab or open **Settings → Notifications**. Enable **Play a sound and show an alert** for the current profile. Enable **Allow alerts while RAM is locked** separately if you want them behind the PIN screen. Both start off in regular RAM.
2. Use **Test alert**. In [macOS notification settings](https://support.apple.com/en-nz/guide/mac-help/mh40583/mac), allow RAM Browser notifications, sounds and lock screen delivery. These macOS permissions apply to native delivery. Check output volume for illustrated alerts.
3. Keep [Discord](https://discord.com/app) open in a regular tab outside Finance. Enable desktop notifications in [Discord settings](https://support.discord.com/hc/en-us/articles/215253258-Notifications-Settings-101). RAM attaches to an open tab immediately. Reload once if Discord cached the previous permission.
4. In Discord, open a server’s **Notification Settings**. Choose the server default, then use **Notification Overrides** for a category or channel. Choose **All Messages** for every post, **Only @mentions** for mentions, or **Mute** for quiet channels. Discord can still allow mentions through a server mute. Review its suppression settings for @everyone, @here and roles. See [Discord’s mute guide](https://support.discord.com/hc/en-us/articles/209791877-How-do-I-mute-and-disable-notifications-for-specific-channels).

**Show previews while unlocked** starts on. Once you enable alerts, the illustrated card can show the Discord notification title and a short message preview. People nearby can see it. Discord supplies any server or channel name in the notification. The active tab may be a different conversation. A notification without text can show the current unread total. The bell tells you whether alerts are on for this profile. A Discord ping by itself does not trigger a RAM alert.

When RAM is PIN-locked or previews are off, alerts read “You have a new notification.” The Mac’s native notification history never receives the sender or message text from RAM. If you prefer native banners, look for the detailed preview in the RAM toolbar. Clicking a locked alert brings up RAM’s PIN screen. With locked alerts enabled, an eligible Discord tab can keep the shared CyberGhost connection running for all RAM tabs during a lock. Panic and full wipes close the tabs and stop that connection.

Discord Web can play its own ping and send a [silent desktop notification](https://developer.mozilla.org/en-US/docs/Web/API/Notification/silent). **Play my tone for silent banners** starts on so delivered notifications still get the profile tone. You may hear both sounds. Switch this off to honor Discord’s silent flag. This setting never creates alerts on its own.

RAM follows desktop notification requests from the open Discord page. RAM doesn’t read your chat history, query your account settings or require a bot. A badge change alone no longer triggers an alert because the total cannot identify a muted channel. This also applies to DMs. If Discord only plays a sound or changes the badge, RAM stays quiet. Try switching away from the conversation and testing with a message from someone else.

RAM handles the page’s Notification constructor and page calls to showNotification. Background worker notifications, closed tabs, a sleeping Mac and a quit browser are outside this feature. Rapid messages can share a card and tone. RAM limits desktop alerts to ten per five seconds in the regular browser and twenty per five seconds in RAM Discord.

## Forward alerts to Telegram

**Settings → Telegram** is available in regular RAM and RAM Discord. It starts off. Each profile can use a different bot and destination. In RAM Discord the setting covers every account tab and window in the current profile.

1. Use [@BotFather](https://t.me/BotFather) to create a bot or replace a token that has been shared. Keep the full token private. A numeric bot ID alone cannot authenticate the bot. See [Telegram’s bot setup guide](https://core.telegram.org/bots/tutorial).
2. Start the bot in a private chat, or add it to a group or channel with permission to post. Enter the chat ID, including any leading minus sign. Public groups and channels can also use an @username. For a specific forum topic, fill in **Topic ID**.
3. **Send test** immediately sends a fixed sample to the entered destination without saving or enabling forwarding. Verify the recipient. Turn on **Forward notifications** and click **Save changes**. When changing chats, leave the token field empty to reuse the saved token. **Disconnect** removes both the token and destination.
4. Enable Discord alerts in RAM and Discord Web. RAM forwards actual notification requests, including silent ones. Badge changes, sounds and the local tab demonstration do not send Telegram messages. Browser notices such as the media vault timer also use this setting.

By default, forwarded messages contain only a source label. **Include sender and message preview** also requires local previews. Locked Discord alerts require the local lock preference and omit window labels, names and message text. A recipient can read already delivered messages even after a wipe. Saving a new destination, locking, changing profiles or wiping cancels queued sends. Normal browsing wipes leave the saved integration in profile preferences.

The main process uses [Telegram’s sendMessage method](https://core.telegram.org/bots/api#sendmessage) over HTTPS through an isolated, in-memory session that follows RAM’s network route. The encrypted profile stores the token. RAM never returns the saved token to the settings page. Nearby notifications can share one text message to respect [Telegram’s rate limits](https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this). The pending queue holds up to 100 alerts in memory. A short Telegram rate-limit response can retry once. A blocked route, network failure or expired bot token can prevent delivery. Check the status in **Settings → Telegram**.

## Bring a window over from Orion

1. Keep the original window open. Bring it forward in Orion, switch back to RAM’s main window and open **Settings → Import from Orion → Preview window**. The macOS helper asks Orion for the addresses of the front window only. Allow Automation if prompted. Alternatively, choose **Paste tab links instead** and paste one web address per line.
2. Review the [window preview](docs/assets/ram-orion-preview.png). Deselect any tabs you do not need. Counts refer to hostnames, so two tabs on one site may represent several accounts. Review the paths before saving. RAM strips query strings and fragments and skips unsupported links, including common authentication callbacks. Some pages may open at a different view. The limit is 500 tabs per preview.
3. Name the window and choose the destination. Use the same persistent RAM profile and container where you already use the site, if available. Keep accounts managed by one website’s account switcher together. Choose separate containers for independent sign-ins on the same site. Repeated hosts in the same container’s existing lists are flagged.
4. **Save window** keeps the selected addresses and manual checklist encrypted under the destination profile key. The current private session can stay open while **Create profile & save** creates a separate persistent profile. New profiles created here start with Remember sign-ins on, automatic cleanup off and no PIN. Set a PIN in Security after switching. Switching away from a private profile clears that session, so save any work first.
5. In the destination profile, return to **Import from Orion** and select the same container. Use **Visit** for one site or **Open tabs** for the group. RAM reuses matching tabs, adds missing tabs in order and loads them when selected. Verify the website’s account switcher and check each site manually. The list and progress survive a restart. **Remove list** leaves open tabs and site storage alone.

RAM does not transfer Orion passwords, active sessions or unsaved forms. A site may require you to authenticate each account in RAM. Keep Orion available until you have verified access. A preview is discarded on leaving the panel or PIN lock. Panic, profile wipes and container wipes remove the corresponding saved lists. Removing a list does not erase a tab already saved for startup.

The Mac build uses Xcode command line tools to compile the local Orion reader during packaging. The packaged app includes the reader. Local development uses the Swift toolchain. Other platforms support pasted links.

## Import your own cookies

1. Start with a trusted WebExtension JSON export or Netscape `cookies.txt` file. A bookmark or password export will not work. Cookies may grant account access. Never send an export to someone else.
2. Choose **Settings → Import cookies**, select a destination container and choose the file. Check the site summary and confirm the import. Existing sign-ins can be replaced.
3. Reload the site in that container. Delete the source file when you no longer need it. Some services require a new login.

RAM reads a selected local file up to 5 MiB and 5,000 records. It skips expired, unsupported, partitioned and malformed entries. It does not read another browser’s private profile. Imported cookies follow the selected profile’s storage policy and their original expiry.

**Orion on macOS** documents [extension support](https://help.kagi.com/orion/browser-extensions/macos-extensions.html). I could not verify a native cookie export in [Orion’s documentation](https://help.kagi.com/orion/faq/faq.html). The English export labels in Orion 1.0.3 on the test Mac also showed no dedicated cookie export. If a cookie manager you already trust works in your Orion version, export only the desired site in JSON or Netscape format. [Cookie-Editor](https://cookie-editor.com/) describes both formats. Orion compatibility and transfer of real signed-in sessions remain unverified.

## Privacy boundaries

- The shield opens profile and privacy controls. In private mode the default wipe timer runs for 24 hours while the profile is active in RAM. Timers restart on relaunch and profile activation. Adjust it in Settings → Privacy. A full wipe clears open browsing sessions and the active profile’s saved tabs. The panic shortcut is Command or Control + Shift + X. Panic also clears the system clipboard.
- Startup restore saves encrypted tab URLs and titles on disk. Disable it in Settings → General to stop saving the list. Profile metadata, settings, downloads and external exports can persist after a wipe.
- Profile keys and PIN records require [Electron asynchronous secure storage](https://www.electronjs.org/docs/latest/api/safe-storage). Legacy readable profile keys are sealed and checked before the index is replaced. Legacy PIN verification files migrate on successful verification. If Keychain is inaccessible, unlock it and retry. Do not delete your profile to work around that error.
- Failed PIN entries for a profile share an increasing cooldown across windows and restarts, starting at one minute. The limit in Settings → Security applies to unlocking, switching and changing PINs. At the limit RAM clears the affected profile’s session and saved tabs. A successful unlock resets its count. A full-disk attacker could modify local counters.
- Locking the media vault or reaching the time limit unloads documents that received media permission. Their tabs can be reopened using Retry. Save unsent work before locking the vault. RAM’s screenshot tool captures its own page, masks the toolbar and status bar, and applies opaque redactions before copying or saving. Other capture tools may ignore OS window protection.
- Request filters and HTTPS upgrades have limits. RAM does not set up a system VPN or promise encrypted DNS. The optional network test contacts Cloudflare.

## Verify and package

```sh
npm test
npm run test:e2e -- --reporter=list
npm run test:vpn
RAM_TEST_ENGINE=1 npm run test:e2e -- --reporter=list
npm run pack -- --publish never
```

The two engine checks require the optional installation. The normal VPN test launches RAM with a disposable profile, disables host resolution in the helper, exercises all four country selections and verifies proxy selection in five containers. Running `npm run test:vpn -- --live` additionally contacts CyberGhost and Cloudflare from a disposable RAM profile, compares the public IP before and during connection, disconnects and checks the original route. Append `--all` for all four countries. Use this only when you intend to make those external requests. Device tests use simulated tracks by default. Only set `RAM_LOCAL_MEDIA_TEST=1` for an intentional camera and microphone check.

To build and test the dedicated workspace on Apple Silicon, run the following with the packaged app closed. Tests use disposable storage and simulated Discord pages.

```sh
npm run pack:discord
RAM_DISCORD_EXE="$PWD/dist/discord-workspace/mac-arm64/RAM Discord.app/Contents/MacOS/RAM Discord" \
  npm run test:e2e -- discord-tabs.e2e.js discord-inbox.e2e.js --reporter=list
```

Run `npx electron scripts/check-discord-idle.js` for the optional 65-second minimized timer test. Only use `RAM_ALERT_DEMO=1` for a visible, audible demonstration in the installed runtime. The demo uses synthetic page content and real macOS notifications.

### macOS release workflow

Run `npm run icons` on macOS with librsvg to regenerate all icon sizes. Use Node 22 or newer and the checked-in lockfile. The development-only adapter in `scripts/glob-compat` provides the older callback interface used by the packager while calling the patched matcher.

With a Developer ID Application identity and [notarization credentials](https://www.electron.build/docs/notarization/) configured locally, `npm run release:mac` builds an Apple Silicon ZIP and checks the signature, stapled ticket and Gatekeeper assessment. The command never publishes. Review the remaining risks in [BROWSER-REVIEW.md](BROWSER-REVIEW.md).

**Settings → About → Automatic app updates** is available on Developer ID builds. It defaults off. Opting in checks [Electron’s update service](https://github.com/electron/update.electronjs.org) on startup and daily, outside the browsing proxy. The request includes the platform, architecture and version. A newer compatible ZIP must be on the project’s public GitHub Releases page. Installation occurs on normal quit. The external Chrome runtime and extension are still separately pinned.
