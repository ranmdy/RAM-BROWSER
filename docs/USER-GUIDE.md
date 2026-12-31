# RAM Browser user guide

[Installation and updates](../README.md) · [Project status](../progress.md) · [Engineering report](PROJECT-REPORT.md)

| I want to… | Where to start |
| --- | --- |
| Move a crowded window | [Window controls](#move-or-resize-the-window) |
| Separate a single tab | [Move a tab between windows](#move-a-tab-between-windows) |
| Keep a login or recover tabs | [Storage and startup](#keep-sign-ins-across-restarts) |
| Choose a VPN route | [CyberGhost](#cyberghost-inside-ram) |
| Manage several Discord sessions | [Accounts and windows](#using-several-discord-accounts) |
| Recognize the source of an alert | [Artwork and sound](#notification-artwork-and-sound) |
| Troubleshoot a missing notification | [Discord permissions and mutes](#private-discord-alerts) |
| Keep alerts running with the display off | [Always-on notifications](#always-on-notifications) |
| Receive alerts on another device | [Telegram](#forward-alerts-to-telegram) |
| Bring over open sites | [Orion](#bring-a-window-over-from-orion) · [Cookie exports](#import-your-own-cookies) |
| Understand what a wipe removes | [Privacy boundaries](#privacy-boundaries) |

## Move or resize the window

Drag the short horizontal grip next to **+** at the right end of the tab strip. The grip stays visible when the tabs scroll. Drag the diagonal lines at the bottom right to resize. Leave full screen first.

## Move a tab between windows

Right-click a tab and choose **Move Tab to New Window**, or drag the tab down past the toolbar and release. Press **Esc** before releasing to cancel.

To return it, right-click the tab in the new window and choose **Move Tab Back** while the original window is still open. You can also drag the tab onto the visible tab strip of another regular RAM window in the same profile. Moving the last tab back closes the empty detached window.

RAM moves the running page with its history, container and sign-in. A detached Discord tab continues receiving alerts, and **File → Open 20 Discord Tabs** skips accounts that are already open. Isolated profile windows cannot exchange tabs.

Starting in **0.1.6**, keep **Settings → General → Restore tabs on startup** on and leave both windows open when you quit with **⌘Q**. After you unlock the profile, RAM reopens each detached window with its saved tabs, selected tab and position. A missing monitor moves the window onto an available screen. Closing a detached window before quitting removes it from the saved layout. Save drafts before quitting. Your storage and wipe settings still apply, and websites can expire their own sessions.

Earlier versions saved one combined list. After upgrading from 0.1.5, separate the tab once more to save its window.

To find one Discord account, open the inbox beside the address bar, select **Tab settings**, choose its short code or custom name under **Account tab**, then click **Open tab**. RAM brings the existing window forward or opens Discord in the same account container. To bring back all missing accounts, choose **File → Open 20 Discord Tabs** and allow the pages time to load. Leave **Remember sign-ins** unchanged.

## Keep sign-ins across restarts

First check the status bar. The first workspace on a fresh Mac starts in **Persistent** mode. If you already see **Persistent**, skip to step 3. Switching modes clears that profile’s current sign-ins.

1. Save any work in the current profile. Click **Private** in the status bar or open **Settings → Privacy**.
2. Enable **Remember sign-ins** and confirm. Changing modes closes the profile’s regular tabs in all windows and clears its current cookies, site storage and saved tabs. It starts a fresh session for the selected mode.
3. Sign in once in your chosen container. Select the website’s own “Stay signed in” option if offered. Return to the same profile and container after restarting. The status bar displays **Persistent**.
4. Leave **Auto-Wipe Interval** and **Wipe on Quit** off for that profile to keep eligible sign-ins. Both are off by default when you enable persistence. Leave **Settings → General → Restore tabs on startup** on to reopen the saved workspace and its detached windows.

[See the storage settings](assets/ram-storage.png)

If RAM reports that it could not restore saved tabs, it pauses tab saving to preserve the existing encrypted list. Check disk access and restart to retry. Turning **Restore tabs on startup** off discards that list. Turning the setting back on starts a new list. This setting controls which pages reopen. Changing **Remember sign-ins** clears website data, so leave that setting alone when troubleshooting a missing tab.

| Behaviour | Private | Persistent (initial Mac workspace) |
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

[Network settings](assets/ram-network.png)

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

On Mac, **Illustrated desktop pop-up** defaults to on. Illustrated cards stay visible for 7.5 seconds in the upper-right corner of the screen with the pointer. Up to three workspace cards can appear together. A burst shares one chime at the current output volume. Click to return to RAM or use × to dismiss. RAM’s PIN still protects the tab.

The illustrated pop-up runs outside Notification Center and can appear and play during Focus. Turn it off in this profile to use macOS banners and notification controls instead. RAM uses the native banner when macOS reports a locked screen. macOS may hide the attached image in compact banners. People who recognize a profile’s artwork or sound may infer which profile received an alert. Choose the same pair across profiles to keep them indistinguishable.

The artwork and sound assets ship with the project. To regenerate them, run `node scripts/generate-alert-art.js` with librsvg installed and `node scripts/generate-alert.js`.

## Using several Discord accounts

RAM hides custom account names and the inbox while locked. Starting in 0.1.7, if macOS still reports a lock during wake, RAM checks again automatically. After unlocking your Mac and entering your RAM PIN if prompted, allow a few seconds for the names to return. You do not need to rename tabs or change your storage settings.

A fresh **RAM Browser** workspace starts with 20 independent sessions in one window. D1–D5, W1–W5, S1–S5 and R1–R5 are four color groups. Even tabs in the same group have separate site storage. Sign in to one account per tab and enable desktop notifications in Discord for each account. Keep those tabs open. **File → Open 20 Discord Tabs** restores missing sessions without duplicating open Discord tabs. Twenty running pages can use substantial memory.

The initial profile keeps eligible sign-ins in the existing workspace folder and enables alerts with unlocked previews. Discord can still expire a session. There is no initial PIN, timer or wipe on quit. To get alerts behind the PIN screen, set a PIN and enable **Allow alerts while RAM is locked**. Panic and full wipes clear the sessions.

RAM Browser keeps loaded Discord tabs running in the background while the Mac is awake. It disables [Electron timer throttling](https://www.electronjs.org/docs/latest/api/web-contents#contentssetbackgroundthrottlingallowed) on those pages. This can increase power use and keep Discord’s page visibility state at “visible” while minimized. Discord still decides when to send an alert. RAM does not simulate input or force refreshes. A PIN lock with locked alerts off, a lost connection, an expired login or a system interruption can stop updates.

### Window layout and tab alerts

Open the inbox icon next to the address bar and choose **Tab settings**. Select **One window · 20 tabs** or **Four windows · 5 tabs each**, then quit and reopen RAM Browser. Both layouts use the same storage for each account. Keep tab restore enabled. The four windows use the D, W, S and R groups in that order. Each group has five independent Discord pages. Closing a window stops alerts from those pages.

Right-click a tab and choose **Customize tab alerts…** to set its name, artwork and tone. Select **Save tab**. These choices follow the account slot across restarts. Use different names for different slots. **Test two tabs** sends samples for the selected tab and another open tab, preferring a different window. Both pages must finish loading with alerts enabled. You can test while signed out.

The illustrated pop-ups show up to three cards together. Simultaneous alerts share one chime. The inbox holds the last 100 alerts across windows in memory, including alerts that arrived after the three cards filled up. Choose an entry to return to its open tab. A red badge shows the Discord unread count when available. Otherwise it counts pending RAM alerts for the background tab. Selecting the tab clears RAM’s indicator. A count supplied by Discord can remain until Discord updates it. **Mark all read** keeps the list. **Clear** clears the inbox and the app’s current desktop notifications. The inbox clears on quit, profile changes, wipes and disabling alerts.

With **Keep a copy in Mac Notification Center** on, RAM Browser sends a silent copy alongside each illustrated alert. The copy shows only a window number and tab label. Use non-sensitive labels. Earlier labels can remain visible after locking. New alerts received while locked omit both labels and message text. The inbox can identify their tab again after unlock. macOS can also display a second banner. In [Mac notification settings](https://support.apple.com/guide/mac-help/change-notifications-settings-mh40583/mac), keep Notification Center enabled for RAM Browser and turn off desktop banners if you only want RAM’s illustrated cards. The system can group or limit notifications.

Discord decides whether to send each notification. Neither window layout can guarantee delivery from every account.

## Private Discord alerts

1. Click the bell in a Discord tab or open **Settings → Notifications**. Enable **Play a sound and show an alert** for the current profile. Enable **Allow alerts while RAM is locked** separately if you want them behind the PIN screen. The initial Mac workspace enables alerts and unlocked previews. Alerts behind the PIN start off. Other newly created regular profiles start with alerts off.
2. Use **Test alert**. In [macOS notification settings](https://support.apple.com/en-nz/guide/mac-help/mh40583/mac), allow RAM Browser notifications, sounds and lock screen delivery. These macOS permissions apply to native delivery. Check output volume for illustrated alerts.
3. Keep [Discord](https://discord.com/app) open in a regular tab outside Finance. Enable desktop notifications in [Discord settings](https://support.discord.com/hc/en-us/articles/215253258-Notifications-Settings-101). RAM attaches to an open tab immediately. Reload once if Discord cached the previous permission.
4. In Discord, open a server’s **Notification Settings**. Choose the server default, then use **Notification Overrides** for a category or channel. Choose **All Messages** for every post, **Only @mentions** for mentions, or **Mute** for quiet channels. Discord can still allow mentions through a server mute. Review its suppression settings for @everyone, @here and roles. See [Discord’s mute guide](https://support.discord.com/hc/en-us/articles/209791877-How-do-I-mute-and-disable-notifications-for-specific-channels).

**Show previews while unlocked** starts on. Once you enable alerts, the illustrated card can show the Discord notification title and a short message preview. People nearby can see it. Discord supplies any server or channel name in the notification. The active tab may be a different conversation. A notification without text can show the current unread total. The bell tells you whether alerts are on for this profile. A Discord ping by itself does not trigger a RAM alert.

When RAM is PIN-locked or previews are off, alerts read “You have a new notification.” The Mac’s native notification history never receives the sender or message text from RAM. If you prefer native banners, look for the detailed preview in the RAM toolbar. Clicking a locked alert brings up RAM’s PIN screen. With locked alerts enabled, an eligible Discord tab can keep the shared CyberGhost connection running for all RAM tabs during a lock. Panic and full wipes close the tabs and stop that connection.

Discord Web can play its own ping and send a [silent desktop notification](https://developer.mozilla.org/en-US/docs/Web/API/Notification/silent). **Play my tone for silent banners** starts on so delivered notifications still get the profile tone. You may hear both sounds. Switch this off to honor Discord’s silent flag. This setting never creates alerts on its own.

RAM follows desktop notification requests from the open Discord page. RAM doesn’t read your chat history, query your account settings or require a bot. A badge change alone no longer triggers an alert because the total cannot identify a muted channel. This also applies to DMs. If Discord only plays a sound or changes the badge, RAM stays quiet. Try switching away from the conversation and testing with a message from someone else.

RAM handles the page’s Notification constructor and page calls to showNotification. Background worker notifications, closed tabs, a sleeping Mac and a quit browser are outside this feature. Rapid messages can share a card and tone. RAM Browser limits desktop alerts to twenty per five seconds in this workspace.

## Always-on notifications

In **Settings → Notifications**, enable **Play a sound and show an alert** and **Allow alerts while RAM is locked**. Under **Keep Mac awake for Discord**, choose **Plugged in only** for overnight use or **Plugged in or on battery** for mobile use. The default is **Off**. The battery option uses more power and pauses at 20% or below. The status below the menu shows whether RAM is keeping the Mac awake.

Keep RAM open with a signed-in Discord tab, leave the laptop lid open and let the display turn off. The setting requests [prevention of automatic idle sleep](https://www.electronjs.org/docs/latest/api/power-save-blocker) for this profile while eligible tabs are open. Your lock and wipe settings still apply. Closing the last eligible tab, disabling alerts or quitting releases the request.

Choosing Sleep, closing the lid or shutting down can stop delivery. After a real sleep, RAM checks the network again and respects the configured route. Discord handles its own reconnection. RAM cannot recover notifications Discord never sent. After restarting a PIN-protected profile, unlock it once to load the tabs.

## Forward alerts to Telegram

**Settings → Telegram** starts off. Each profile can use a different bot and destination. This covers every account tab and window in the current profile.

1. Use [@BotFather](https://t.me/BotFather) to create a bot or replace a token that has been shared. Keep the full token private. A numeric bot ID alone cannot authenticate the bot. See [Telegram’s bot setup guide](https://core.telegram.org/bots/tutorial).
2. Start the bot in a private chat, or add it to a group or channel with permission to post. Enter the chat ID, including any leading minus sign. Public groups and channels can also use an @username. For a specific forum topic, fill in **Topic ID**.
3. **Send test** immediately sends a fixed sample to the entered destination without saving or enabling forwarding. Verify the recipient. Turn on **Forward notifications** and click **Save changes**. When changing chats, leave the token field empty to reuse the saved token. **Disconnect** removes both the token and destination.
4. Enable Discord alerts in RAM and Discord Web. RAM forwards actual notification requests, including silent ones. Badge changes, sounds and the local tab demonstration do not send Telegram messages. Browser notices such as the media vault timer also use this setting.
5. For delivery while locked, enable **Allow alerts while RAM is locked** in **Notifications**. Return to **Telegram**, confirm the chat and topic, select **Locked notification details**, then click **Save changes**. To reuse the saved bot, leave its token blank.

| Locked setting | What the Telegram chat receives |
| --- | --- |
| Private (default) | RAM Browser · Private notification |
| Account only | The source, including the window and tab label when available |
| Full details | The source and available notification preview, including sender and channel when supplied by Discord |

The locked setting applies behind the RAM PIN, during Mac screen lock and while the display is detected as asleep. Full details work independently of local previews. Mac alerts stay private during lock. Everyone who can read the Telegram chat can see what RAM sends, including on other devices. Editing the destination, topic or bot resets the locked choice to Private. Review it again before saving.

### Test the saved destination while locked

**Test two tabs** in Tab settings is local. To send samples to the saved Telegram chat, enable forwarding, set a PIN, enable alerts while locked and wait for two eligible Discord tabs to load. Open **Privacy → Test Telegram and Lock…** and confirm **Test and Lock**. This sends two samples, locks RAM, then sends two more using the locked setting. Leave RAM locked for at least ten seconds. Telegram may combine a pair into a single message. The test does not post to Discord.

### What leaves the Mac

While unlocked, **Include previews while unlocked** also requires local previews. Locking applies the locked sharing limit to unsent alerts, or clears them when alerts behind the PIN are disabled. Saving a new destination, changing profiles or wiping cancels queued sends. A recipient can still read previously delivered messages. Normal browsing wipes leave the saved integration in profile preferences.

If RAM detects an offline connection or a failure before sending, it can hold an alert in memory and retry for up to five minutes. An unconfirmed request may already have arrived, so RAM avoids replaying it. Quitting discards pending messages.

The main process uses [Telegram’s sendMessage method](https://core.telegram.org/bots/api#sendmessage) over HTTPS through an isolated, in-memory session that follows RAM’s network route. The encrypted profile stores the token. RAM never returns the saved token to the settings page. Nearby notifications can share one text message to respect [Telegram’s rate limits](https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this). The pending queue holds up to 100 alerts in memory. A short Telegram rate-limit response can retry once. A blocked route, network failure or expired bot token can prevent delivery. Check the status in **Settings → Telegram**.

## Bring a window over from Orion

1. Keep the original window open. Bring it forward in Orion, switch back to RAM’s main window and open **Settings → Import from Orion → Preview window**. The macOS helper asks Orion for the addresses of the front window only. Allow Automation if prompted. Alternatively, choose **Paste tab links instead** and paste one web address per line.
2. Review the [window preview](assets/ram-orion-preview.png). Deselect any tabs you do not need. Counts refer to hostnames, so two tabs on one site may represent several accounts. Review the paths before saving. RAM strips query strings and fragments and skips unsupported links, including common authentication callbacks. Some pages may open at a different view. The limit is 500 tabs per preview.
3. Name the window and choose the destination. Use the same persistent RAM profile and container where you already use the site, if available. Keep accounts managed by one website’s account switcher together. Choose separate containers for independent sign-ins on the same site. Repeated hosts in the same container’s existing lists are flagged.
4. **Save window** keeps the selected addresses and manual checklist encrypted under the destination profile key. The current private session can stay open while **Create profile & save** creates a separate persistent profile. New profiles created here start with Remember sign-ins on, automatic cleanup off and no PIN. Set a PIN in Security after switching. Switching away from a private profile clears that session, so save any work first.
5. In the destination profile, return to **Import from Orion** and select the same container. Use **Visit** for one site or **Open tabs** for the group. RAM reuses matching tabs, adds missing tabs in order and loads them when selected. Verify the website’s account switcher and check each site manually. The list and progress survive a restart. **Remove list** leaves open tabs and site storage alone.

RAM does not transfer Orion passwords, active sessions or unsaved forms. A site may require you to authenticate each account in RAM. Keep Orion available until you have verified access. A preview is discarded on leaving the panel or PIN lock. Panic, profile wipes and container wipes remove the corresponding saved lists. Removing a list does not erase a tab already saved for startup.

The Mac build uses Xcode Command Line Tools to compile the local Orion reader during packaging. The packaged app includes the reader. Local development uses the Swift toolchain. Other platforms support pasted links.

## Import your own cookies

1. Start with a trusted WebExtension JSON export or Netscape `cookies.txt` file. A bookmark or password export will not work. Cookies may grant account access. Never send an export to someone else.
2. Choose **Settings → Import cookies**, select a destination container and choose the file. Check the site summary and confirm the import. Existing sign-ins can be replaced.
3. Reload the site in that container. Delete the source file when you no longer need it. Some services require a new login.

RAM reads a selected local file up to 5 MiB and 5,000 records. It skips expired, unsupported, partitioned and malformed entries. It does not read another browser’s private profile. Imported cookies follow the selected profile’s storage policy and their original expiry.

**Orion on macOS** documents [extension support](https://help.kagi.com/orion/browser-extensions/macos-extensions.html). The project has not verified a native cookie export in [Orion’s documentation](https://help.kagi.com/orion/faq/faq.html). The English export labels in Orion 1.0.3 on the test Mac also showed no dedicated cookie export. If a cookie manager you already trust works in your Orion version, export only the desired site in JSON or Netscape format. [Cookie-Editor](https://cookie-editor.com/) describes both formats. Orion compatibility and transfer of real signed-in sessions remain unverified.

## Privacy boundaries

- The shield opens profile and privacy controls. In private mode the default wipe timer runs for 24 hours while the profile is active in RAM. Timers restart on relaunch and profile activation. Adjust it in Settings → Privacy. A full wipe clears open browsing sessions and the active profile’s saved tabs. The panic shortcut is Command or Control + Shift + X. Panic also clears the system clipboard.
- Startup restore saves encrypted tab URLs and titles on disk. Disable it in Settings → General to stop saving the list. Profile metadata, settings, downloads and external exports can persist after a wipe.
- Profile keys and PIN records require [Electron asynchronous secure storage](https://www.electronjs.org/docs/latest/api/safe-storage). Legacy readable profile keys are sealed and checked before the index is replaced. Legacy PIN verification files migrate on successful verification. If Keychain is inaccessible, unlock it and retry. Do not delete your profile to work around that error.
- Failed PIN entries for a profile share an increasing cooldown across windows and restarts, starting at one minute. The limit in Settings → Security applies to unlocking, switching and changing PINs. At the limit RAM clears the affected profile’s session and saved tabs. A successful unlock resets its count. A full-disk attacker could modify local counters.
- Locking the media vault or reaching the time limit unloads documents that received media permission. Their tabs can be reopened using Retry. Save unsent work before locking the vault. RAM’s screenshot tool captures its own page, masks the toolbar and status bar, and applies opaque redactions before copying or saving. Other capture tools may ignore OS window protection.
- Request filters and HTTPS upgrades have limits. RAM does not set up a system VPN or promise encrypted DNS. The optional network test contacts Cloudflare.
