# Changelog

All notable changes to Cialai will be documented in this file.

The format follows Keep a Changelog, and the project intends to use Semantic Versioning after its first public release.

## Unreleased


### Added

* A cross platform Tauri desktop application for project workspaces, terminal sessions, files, previews, Git tools and local integrations
* A Go tunnel sidecar that pairs desktops and mobile devices and connects them directly or through an embedded Tor onion service, with no server to host
* Expo shells for iOS and Android with QR pairing, protected local profiles and biometric session locking
* Signed update support prepared for desktop releases
* Automated checks for the desktop, shared interface, tunnel protocol, mobile shell and release documentation
* An AppImage smoke test that opens the Linux app under Xvfb on Ubuntu 24.04 and Arch Linux with the system Mesa, WebKitGTK and GVfs
* The phone Home ends with the community rooms. Two buttons, Discord and WhatsApp, open the same invitations the website publishes, in the system browser. The addresses live in `apps/mobile/src/config/community.ts` as data, never as dictionary text, and only a public https invitation is accepted. The brand marks are generated from the official path by `tools/brand/build-community-glyphs.mjs` and tinted by the palette, so one file serves both themes
* A performance budget, `npm run check:performance`, measured on a computer simulated four times slower and over the production build. It records how long the studio takes to become usable, the payload of the first paint, the long tasks and the frame rate of the animated sheet, compares them with a versioned baseline and prints the change. Passing it by turning animation off is impossible: the animation scenario runs with motion on and the check asserts the sheet still animates
* The application icon and every brand mark are generated, not drawn by hand. The icon is the mantis head in colour on a white rounded plate, built from two finished brand pieces that carry the artwork in the same place, so the desktop plate is the approved piece reduced and no curve is rasterized here. `tools/brand/build-app-icons.mjs` writes the three icon sources and the interface mark from the white and the black master, and `tools/brand/build-site-brand.mjs` writes the brand files of the website, each one at the exact size of the file it replaces so no page markup has to change. The gate cross reads the gradient ends and the symbol height from the generator, so the files and the code cannot drift apart
* A `cialai` command in the terminal. The app writes it on first launch and checks it on every launch, so it repairs itself when the application moves. It only opens Cialai, with no arguments and no subcommands. On macOS and Linux it lands in `~/.local/bin` and the app never edits a shell file: when the folder is outside the PATH, Preferences shows the exact line to paste. On Windows it lands in `%LOCALAPPDATA%` and the folder is added to the user `Path` in the registry, read without expanding so `%USERPROFILE%` entries survive. A file with that name that is not ours is never overwritten or deleted, and removing the command from Preferences keeps it removed
* A native phone Home, with Projects and Agents tabs. Home shows the Codex and Claude Code usage, the computers, the favourite projects and quick actions from the last snapshot the computer sent; Projects lists the folders with sessions and Agents shows every account with its plan and usage windows. Home shows one card per agent with the session limit of the account in use, and Agents lists every account of both agents in one list, the account in use first. Without a paired computer the tabs that depend on one are locked
* Projects on the phone can be shown as a grid or as a list, from a button in the header; the grid is the default and the choice stays on the device
* Local notices on the phone for a finished session and for a usage limit close to its end, switched on one by one in Settings. A notice is only raised between consecutive snapshots, so opening the app does not repeat an old one

### Fixed

* The phone page served to the mobile apps was missing the shell design tokens: text fell back to the system serif font, buttons had no background and neither theme applied. The page now activates the same visual layer the desktop uses, follows the device font and the appearance chosen in the app, and no longer repeats the computer name and transport that the native bar already shows
* The phone terminal keys row is wrapped so every key is visible, with a single scrolling row only while the software keyboard is open. Terminal, files and new session actions are labelled buttons with a visible background
* The phone terminal no longer blinks: the WebGL renderer is off on the phone, the page is no longer reloaded by pull to refresh, losing the terminal lease dims the view instead of blanking it, and the desktop keeps a remote lease for 45 s instead of 15 s
* The mobile app no longer drops a working connection because one health probe was slow over the backup: it needs two consecutive failures, confirms with the tunnel core and a longer probe before reopening the proxy, and pairing shows the elapsed time, explains the backup delay and can be cancelled
* The pairing dialog kept resetting the ten minute validity at every code rotation. The window now starts once, each rotated code carries the remaining time, and the dialog says when it expired. The duplicated pairing shortcut in the Devices toolbar was removed
* Session cards show the model, the context window used and the estimated cost of the Claude Code session, and offer to install the status line hook from the card or from Preferences when it is missing
* Session activity now says what is actually happening. The desktop publishes the agent turn, read from the files each agent writes, and the age of the last PTY output, and the interface derives label, tone and animation from a single pure function. An agent that already answered shows Answer delivered with a still dot instead of animating until you quit it, an idle `ssh` or `python` prompt shows Process open, and a quiet process never turns into finished. The phone terminal header gained the indicator it never had
* Sessions no longer look busy or disconnected after the connection drops and comes back. Activity evidence is invalidated when the bridge falls, replayed history no longer counts as new output, and a parked session with a live PTY gets its state from the desktop without being reattached, so the list corrects itself in one poll without opening every terminal
* The studio gained a documentation graph. A tab in the central area draws every Markdown file of the session folder, and only the folders that lead to them, as a navigable force graph: a project with a thousand folders and documentation in ten areas shows ten areas and the paths to them, nothing else. It opens from the work area header, from ⇧⌘D, from the command palette or from Show in the documentation graph in the explorer context menu, and it opens documents in the same editor, reveals them in the same explorer and refreshes through the same file watchers. The scan reads paths and metadata only, never file contents, and never follows a symbolic folder
* Agent accounts can now be switched from the interface, with no command typed into a terminal. A screen lists every Claude Code and Codex profile found on the computer with its plan and window usage, marks the one in use and offers to use another one for new sessions; it opens from the phone session list and from Preferences on the computer. A new terminal is born with that account's variables, a running task stays on the account it started on, and an already open terminal gets a menu action that opens the agent on the chosen profile instead. Creating a profile makes an empty private folder and opens a terminal on it so the CLI itself can log in. Cialai only chooses which folder the agent uses: it never moves `auth.json`, never copies a credential and never reads one
* A collapsed side column no longer disappears without a trace. The rail that brings it back is 28 px wide, clickable along its whole length, and shows what is hidden: the session count with a pending attention badge on the left, the Git change count on the right. The work area header also gained two always visible toggles, sessions on the left and files on the right, and the first time each column collapses a notice says where to reopen it
* The mobile app now always opens on the Home screen, even when the last computer answers. Home is the hub: the Continue card reaches the terminal in one tap, and Computers, Pair and Settings are there without going through the terminal first. Nothing connects before that tap, and the mark the old launch rule kept in the secure store is deleted once
* The phone gained the terminal actions the desktop already had. A three dot button on every card, and a long press as a shortcut, open a bottom sheet with rename, subtitle, color, pin, move up and down, new session in this folder, change folder, copy path, restart and close; the open terminal header now opens the same menu instead of a lone power icon. Card presentation became server owned with a revision per write, so a name given on the phone is no longer erased by the computer's next save
* The folder picker can now reach folders it could not reach before. Each project root offers itself, so a session can open in the root instead of only in its subfolders, and a browse mode with a trail, Folder above, Use this folder and tap to descend covers the rest of the disk within the limits the computer sets. It answers over a new `list_dirs` command that returns folder names only, never file contents, and refuses `..`, relative paths, symbolic links, hidden folders and anything outside the home tree, the project roots and the mounted volumes
* The phone terminal gained a floating composer. A bubble over the terminal opens a native text box where a long instruction can be written, corrected and reviewed with the device keyboard, selection, clipboard, autocorrect and dictation. Enter inside the box always breaks a line, and the text only reaches the terminal through Insert, which writes it and stops there, or Send, which writes it and only then sends Enter as a separate write. A multi-line text going to a program without bracketed paste asks for a second confirmation, and the draft survives closing the box
* Windows paths now follow one contract on both sides. The Rust side sends every path with forward slashes, including the process working directory and the session folder, and announces the same separator; the interface normalizes the only other door, the system dialog, at the boundary. Going up from `C:/Users` reaches the drive root instead of an invalid `C:`, folders compare without case on a file system that ignores it, dropping a file from Explorer works, and the explorer no longer keeps switching roots
* A desktop window that fails to paint is no longer a dead rectangle. The startup safety net now acts on a positive signal from the interface instead of on window visibility, which never triggered because every window is created visible; after the deadline the window grows, becomes resizable again and, with no frame of its own, gets the system one so it can be moved and closed. The page also ships a static first paint with the brand background and a drag region, platform detection races a deadline instead of blocking the mount, and a failure to start the phone page, the bridge or the tunnel supervisor is recorded and degraded instead of killing the app
* Opening the studio no longer downloads four megabytes of brand artwork. The sidebar, the splash and the first run imported the 4096 px master to draw the mark at 20, 52 and 64 px, which was 87% of everything fetched before the first paint. They now use a 256 px derivative generated from the same master, with the same framing, so nothing changes on screen: the first paint went from 4601 KB to 615 KB
* Collapsing a side column is one button again. The headers of the sessions and the files columns each carried a collapse button with the same icon, the same label and the same shortcut as the toggle in the work area header, and the two sat side by side across the divider. The one in the work area header stayed, because it also brings the column back and reports its state
* Desktop dialogs no longer depend on styles injected at runtime to have a size. The width and the height ceiling of the sheet now live in the application stylesheet, so a failure to inject the emotion styles no longer leaves the sheet spread across the window with its content cut off at the top and the bottom. The sections inside a dialog also stopped measuring the window: on a 880 px window the pairing sheet used to collapse the QR code into a single column with the full 700 px of the sheet available, and grew from 463 to 660 px tall. Two new gates cover this, one over the production stylesheet and one in the browser over the production build, with twelve accounts on screen
* Desktop dialogs no longer depend on styles injected at runtime to be positioned either. In the installed 0.2.7 the pairing sheet appeared at the bottom corner of the window, in the document flow, with no scrim and no centring. The fixed layer, the centring, the scrim and the padding of the title, the body and the actions now come from the application stylesheet with the values MUI uses, so nothing changes while the injected styles are there. The browser gate drops the emotion sheets and measures again, in both engines
* The `cialai` command is found on Linux. Typing it gave command not found, and the application still reported everything was fine. The cause is an ordering trap: the Debian and Ubuntu `~/.profile` only adds `~/.local/bin` to PATH when the folder already exists, and it runs at login, before Cialai creates the folder; opening a new terminal did not help either, because a terminal opens an interactive shell, which reads `~/.bashrc`. The application now writes a marked block into that file, guarded so it cannot stack the folder on PATH, with a backup before the first write and an exact removal from Preferences. On fish nothing is edited: a file of its own lands in `conf.d`. The probe stopped lying too, because it measured a freshly opened login shell, where the folder already exists
* On Windows the keyboard and the mouse wheel were dead in the whole application while clicks still worked, which is the report that opened the Windows front. The window asked the WebView2 to take focus on every focus event, and on Windows Tauri raises that event from the WebView2 itself, so the two windows of the WebView2 handed the focus back and forth 69 times in 45 s and no key ever landed. The call now runs only on macOS and Linux
* The Windows terminal had no colours and drew with a proportional font. Tauri adds the hash of the inline style of `index.html` to `style-src`, and once a hash is present the browser ignores `'unsafe-inline'` and blocks the style sheet xterm injects at runtime. The application now keeps `style-src` as written, on every system
* A freshly installed `claude` or `codex` was not found on Windows until a restart or a manual PATH prefix. The default folders were empty on Windows and the PATH was copied once when the application opened. The user bin folder, the npm folder, the winget links, cargo and scoop are now in the default list, and the machine and user PATH are read again from the registry for every new shell
* Clicking outside the Windows terminal and back left `[I` on the command line. The ConPTY enables focus reporting, xterm answers with `ESC[I` and `ESC[O`, and the PSReadLine shipped with Windows PowerShell echoes them as text. Those two reports are discarded on Windows before they reach the shell
* The drag hint in the explorer named the Option key on every system. It now names Alt on Linux and Windows
* Session cards no longer share one Claude Code reading across terminals. The status line hook publishes one entry per conversation and the card picked it by folder, so every terminal in the same folder showed the newest conversation, and a new Claude Code session in that folder rewrote the model, context and cost of every other card. The desktop now sends the conversation id of each terminal, read from the file Claude Code keeps per process, and the card matches the entry by that id; without an id the folder still decides, but only when a single conversation runs there, and no card borrows the model of another conversation
* The sessions column and the work area header fit narrow windows. The column became a container: below 230 px the agent row wraps and the elapsed time takes its own line, chips truncate with an ellipsis instead of overflowing, and in the header the session name shrinks while the running label, the subtitle and the path give way in that order
* Agent accounts are one flat list, on the computer and on the phone. Each row carries the glyph of its agent in the text colour, with the agent name for the screen reader, and the end of the list offers a new profile for each agent plus the reload button; the group per agent is gone
* The phone no longer loses the accounts, the projects and the open sessions of a computer. The page sent its first snapshot before the bridge was connected, so every reading failed and an empty snapshot replaced the last good one on the phone; the snapshot now goes out only while the bridge is connected and the sessions are loaded, a fresh one follows each reconnection, and a failed accounts reading keeps the last good list instead of sending none
* The phone session has one header. The page tells the shell which pane it shows, and the shell hides its computer bar while a terminal or the files are open, so the back button of the page is the only one; the reconnection strip still appears above the page
* On the phone the agent glyphs are drawn in the text colour instead of the brand orange, so the same rule serves every agent. The new session flow and Settings are more compact, with every button still 44 px tall
* The pairing dialog says why the network is not ready instead of waiting forever. When the tunnel supervisor could not start or the sidecar refused `net.start`, the dialog stayed on Preparing the connection with no code and no reason; on Linux this was the whole report from users who pressed Connect and saw no QR. The place of the code now shows the real message, where the `app.log` is and a button to the advanced diagnostics, and a tunnel command called while the network setup failed answers with that setup error instead of an internal state error
* The tunnel no longer dies for good when its identity or onion key file carries group or world permission bits, as a umask or a manual copy leaves them. A key owned by the user is repaired to 0600 and loaded; a key owned by someone else, a symbolic link or a special file is still refused. The sidecar path is written to `app.log` on every start, and a failure to find the phone page bundle names the folder it checked
* A Linux check of the tunnel, `tools/check/linux-tunnel.mjs`, builds the sidecar for Linux, runs it in an Ubuntu 22.04 container with Avahi and D-Bus, and fails unless `net.start` opens the direct listener and `pair.begin` answers with a payload
* The iOS app adopts the UIScene lifecycle. An app linked against the iOS 27 SDK must use scenes or UIKit stops it at launch, which is how the 0.2.10 build 12 compiled with Xcode 27 fell on every iPhone. A config plugin declares the scene manifest, moves the window creation from the app delegate to a scene delegate and forwards opened URLs through the scene, so the app can be built with Xcode 26 or 27
* The Linux AppImage no longer aborts on current distributions such as Arch Linux with Mesa 26 and recent Ubuntu. The system Mesa stack and its base libraries now come from the host, the WebKit helpers find the bundled libraries on their own, the bundled GLib ignores the host GIO modules and the launcher no longer exports `LD_LIBRARY_PATH`, `PYTHONHOME`, `PYTHONPATH`, `PERLLIB` or `QT_PLUGIN_PATH`. The updater signature is made over the final AppImage

### Security

* Pairing credentials remain outside the browser interface and are stored by platform protected storage
* The mobile proxy accepts loopback traffic only and uses a short lived opening secret
* Release publication is blocked until the updater public key and signing secrets are configured

### Release status

Version 1.0.0 has not been published. Signed installers, native mobile archives, physical device testing, store review and the external release gates remain pending.

## 0.9.0 · Unreleased

### Added

* A mute button in the top bar, next to the theme button, switches the sound of every alert on the computer. It is the same switch as Sound in Preferences, so both always agree. It cuts a sound that is playing, keeps the volume and the choice of each alert, and stays after a restart
* When the tunnel executable is missing or refused by the system, the pairing dialog and the access panel say so and how to fix it. On Windows they list the steps to restore the file from quarantine and open Windows Security. The connection comes back by itself once the file is there
* The Go executables on Windows carry product name, company and version, so the file is recognizable in Protection history, in Properties and in Task Manager

### Changed

* Work an agent leaves running in the background counts as working. The arc, the delivered sound and the unseen mark wait for the end of a background shell in Claude Code or of a background command in Codex. A server left running stops counting after 15 s of quiet, and any other command after 10 minutes without CPU and output
* The computer stays awake for up to 4 hours while a background command of an agent is alive, also without terminal output

### Fixed

* The state `shell`, written by recent versions of Claude Code when a turn closes with a background shell, no longer leaves the session without a state
* A missing tunnel executable writes one line to `app.log` instead of one per attempt, and no longer hides its reason behind the restart limit

## 0.8.1 · 2026-12-21

### Added

* Four new alert sounds, all off by default: an agent started working, the terminal bell, a notification sent by the program itself and a terminal that disconnected. The disconnect sound waits 5 s, so a short drop stays silent
* Each alert plays the Cialai sound or a file chosen on the computer, up to 10 s and 10 MB, in WAV, MP3, FLAC, Ogg Vorbis or AIFF. The desktop decodes it with Symphonia and keeps a 16 bit mono WAV copy in the app data, so every system plays the same file. A new sound cuts the previous one, and reaching the terminal that called stops a long one
* Each tab with Claude Code or Codex shows how much of the plan window is used
* The computer stays awake while an agent works in a local terminal, also with the window hidden. The display may sleep and closing the lid still sleeps the machine. The option is on by default and lives in Preferences

### Changed

* The state of a terminal is drawn by shape, always in the session colour, on the card chip, the tab and the phone pill: an arc runs along the border while it works, and an exclamation mark, a check and an x mark approval, delivery and failure. The marks are still; reduced motion also stops the arc
* The tab strip is always shown in a local session, with the plus button, even with a single terminal
* A terminal only counts as seen when there was a key, click, touch or scroll in the window in the last 3 minutes, so a sound plays when the window is in front and nobody is looking. Automatic replies of the terminal do not count
* With an empty query the ⌘K palette lists sessions by urgency, in the same order as the chips
* Preferences opens in a larger sheet with six tabs: General, Terminal, Alerts, Agents, Network and power, and Advanced. No option changed name or value
* The CPU on the session card is a share of the whole machine, from 0 to 100%, and its tooltip lists CPU and memory per tab. The per core value still drives the busy state

### Fixed

* The Linux AppImage no longer closes when it plays a sound, such as the alert of a terminal out of view or an audio file opened in the editor. The bundled GStreamer, from Ubuntu 22.04, looked for plugins in a folder that does not exist on Arch Linux and that holds only newer, incompatible plugins on Ubuntu 24.04 and later, so WebKit found no audio output and aborted. The AppImage now carries the audio plugins listed in `tools/release/gstreamer-plugins.mjs`, the launcher points GStreamer to them only, and terminals do not inherit those variables
* Restarting a terminal asks for confirmation
* A short history restored a second time, after the shell of that tab was reopened, opens at the end instead of an almost empty screen
* After the person cancels the authorization of a new name, the phone goes back to the name the computer keeps
* On Linux, returning to a session from its card sends a single resize to the shell, after the fit settles across frames

## 0.8.0 · 2026-12-21

### Added

* A session is now a folder with one or more terminals in tabs. Each tab keeps its own agent, history and resume plan, and tabs can be dragged, renamed and closed. A session with a single terminal looks and behaves as before
* A plus menu on the tab strip, opened with ⌘T on macOS and Ctrl Shift T on Windows and Linux, creates a Claude Code, Codex or Terminal tab in the same folder, or a new session. ⌃Tab and ⌃⇧Tab move between tabs on the three systems; on macOS ⌥⌘1 to ⌥⌘9 pick a tab and ⇧⌘T reopens the last closed one
* A session card with more than one terminal shows one chip per terminal with the agent icon and its state, the state line follows the most urgent terminal, and CPU and memory add up every terminal
* A closed tab can be reopened with its history and its agent conversation while the app stays open
* The phone page shows the same tabs as pills and swiping the terminal sideways changes tab. The native Projects list and the local notices carry the terminal they refer to
* A short sound plays when a terminal delivers an answer, asks for approval or fails out of view: in another tab, in another session or with another app in front. Preferences gained an Alerts section with a master switch, one switch per kind, volume and a button to hear each sound. On the phone the sound starts off
* The mobile apps read the pairing code as a link, `https://cialai.com.br/p#…`, through Universal Links on iOS and App Links on Android, so the system camera opens Cialai on the confirmation screen and sends people without the app to the store. A link never pairs by itself. The desktop pairing dialog opens on the QR the camera understands and offers the old QR for an app that has not updated yet
* The pairing QR and the Broto QR are drawn by one component with the Cialai pixel mascot in the centre and the finder patterns in the brand colour. It is the same symbol as before, with medium error correction, and the selftest reader now corrects errors with Reed-Solomon and reads the brand QR back

### Changed

* Approval by code for each new phone is on by default, and existing installations get it switched on once. It can be switched off in Preferences
* Sessions in the new format are stored under `cialai_terminals_v3`, and `cialai_terminals` keeps a version 2 mirror that 0.7 opens, with reconciliation when 0.7 changes it. Going back to 0.7 keeps the sessions; only the history of the extra tabs is lost
* The exit of a terminal ended on request, from any client, carries `requested`, so the other clients no longer show it as a failure
* `pty_spawn` takes an optional `restore`. Only reopening a disconnected terminal or a closed tab asks for the agent conversation; restarting a terminal and changing folder start clean, as before
* A live shell that comes back on screen receives only the size it settles at. Switching sessions used to send two resizes to the shell every time, with the same final size. Measured on macOS and Windows; on an emulated Linux the two resizes still arrive
* The first paint loads only the language in use, and the other languages load on demand

### Fixed

* The history cleanup at start no longer runs after an incomplete read of the stored sessions, which could erase every terminal history
* The QR reader of the app selftest picked the wrong QR version for some sizes drawn at 280 px
* The Android app no longer crashes when it goes to the background and comes back quickly with a computer connected. Stopping the connection service before it reached the foreground ended the app
* The phone no longer repeats the request to authorize a change on the computer after the person cancels it or after the connection drops and returns, and closing the tab in view no longer resizes the terminal on the computer by itself
* The message for a pairing code that has already rotated no longer says only that pairing was cancelled on the computer

## 0.7.3 · 2026-12-09

### Changed

* The activity bars on the session cards and in the AI bar no longer animate their height. Each bar is a fixed rounded clip and its colour slides inside it with `translateY`, which runs on the compositor, so an agent at work no longer forces style, layout and paint of the whole page on every frame. Shape, colours and timing are the same
* After a minute with no key, click, scroll or terminal output, the studio reads CPU and memory every 10 s instead of every 2 s, the plan usage every minute instead of every 5 s and the shared session list every 10 s instead of every 3 s. Any activity, including a change of agent turn reported by the AI bar, brings the normal pace back at once
* A session card redraws only when the text it shows changes. CPU, memory and state are compared as they are displayed, and the job clock ticks on its own timer
* The session list is written to storage and announced to the interface only when it really changes
* The Claude Code session record, read by the metrics and by the AI bar, comes from memory while its modification date and size are unchanged, and a file modified less than a second before it was read is always read again. The resolved folder of an agent profile is kept for 30 s
* The computer opens the terminal of an Android Broto in `/system/bin/sh`, and the pairing dialog names the system Android

### Fixed

* In the dark theme the welcome screen and the onboarding rail painted the Cialai mark white. They now show the official coloured mark, as the sidebar does
* On macOS the Cialai mark at the top of the sidebar sat 4 px from the window edge, because a 4 px rule overrode the spacing planned in 0.7.2. It now starts 18 px down, as on Windows and Linux

## 0.7.2 · 2026-11-16

### Changed

* Search, the app menu and the window controls share the 52 px toolbar on macOS, Windows and Linux. On macOS the system buttons are hidden, the toolbar draws close, minimize and full screen in the traditional colors after the app menu, and the native buttons come back if the interface does not load
* Linux starts without window manager decorations. The toolbar draws minimize, maximize or restore and close, and eight edge areas start `startResizeDragging`; the rescue frame keeps the Wayland button order of the system
* Up to 800 px of toolbar width, search becomes an icon and the subtitle and connection label are hidden

### Fixed

* On Linux, inotify reported the directory opens made by the graph indexer as changes, which started another scan and kept the Refreshing notice blinking. Access events are ignored except a close after writing

## 0.7.1 · 2026-11-15

### Fixed

* Reopening a terminal resumes the Claude Code or Codex conversation of that terminal. A detected conversation keeps the PATH of the agent process, and the resume looks for the CLI there before the PATH of the app, which on a Mac opened from the Dock is only `/usr/bin:/bin:/usr/sbin:/sbin`; the version probe runs with the same PATH so `#!/usr/bin/env node` finds node
* Codex served by the shared `codex app-server` daemon gets a conversation id. On quit the studio takes a last sample and sends up to three Ctrl+C to each interactive Codex without a proven conversation, reads the `codex resume <id>` it prints in its own terminal and keeps that id for the terminal, validated against the profile before any command
* On Windows the resume command was never sent, because readiness required the shell to own the foreground and Windows has no foreground group. An idle prompt now counts as ready
* The default Claude account resumes with `CLAUDE_CONFIG_DIR` and `CLAUDE_PROFILE` removed instead of pointing at `~/.claude`
* Terminal replies such as cursor position, attributes, colors, modes, version and focus no longer count as typing and no longer cancel the resume
* The macOS app declares `NSLocalNetworkUsageDescription`, in Portuguese, English and Spanish, and `NSBonjourServices` with `_cialai._udp`. Without the local network permission every multicast send failed with EHOSTUNREACH, the mDNS announcement never left the Mac and a Broto paired by QR could only reach the computer through Tor

### Changed

* The mDNS announcer reports when the system refuses the multicast sends and when they go out again, retrying every 15 s while refused. The mDNS state gains `blocked`, logged as a warning, and the advanced diagnostics of the desktop say where to allow it
* The interrupt button of the phone terminal bar is named Interromper Ctrl+C, without parentheses

## 0.7.0 · 2026-11-14

### Added

* Android keeps the direct connection to the computer while the app is in the background. With a computer open, the tunnel module starts `ConnectionService`, a foreground service of type `connectedDevice` with a pinned notification that names the computer and offers Disconnect. It holds the connection until the app returns, Disconnect is tapped or the app is removed from recents, through `stopWithTask`. Without an open computer, or when the system refuses the foreground start, the previous 120 s stop still applies. Disconnect stops the core like that deadline, and returning reopens the last computer. The module reports `kept-alive` and `background-stopped`, and the app waits for the native reopening only when the core really stopped
* Session notices show the session icon in white on the session color. The phone page draws one 192 px PNG per icon and color with a canvas and sends each image once in the Home snapshot, under `badges`, with each session pointing to its own in `badge`; the shell never writes them to disk. On Android the notice is posted by the tunnel module with the image as the large icon, the terminal glyph as the small icon and the session color, and a tap opens the session through the launch intent. On iOS the image is attached to the notice and shows as its thumbnail
* Holding a button of the phone terminal bar shows its name in a bubble above it, kept inside the screen, and releasing does nothing. A short tap runs the action, and with a mouse the name shows on hover

### Changed

* The phone terminal bar has a fixed order: Chat, Esc, Paste, Special keyboard, Quick commands, Interrupt and Enter. Chat has a neutral background, Interrupt the red of the theme and Enter the session color. The choice of bar keys left the keyboard preferences, and an older stored choice is ignored
* Settings on Android explains that notices keep arriving in the background while the app stays open

## 0.6.1 · 2026-11-13

### Changed

* The phone leaves the Tor fallback as soon as a direct path answers. An improvement attempt used to run once every 5 minutes; it now runs 5, 10, 20 and 30 s after the previous one and then once a minute, with the fallback still carrying the streams. A network change, the foreground and a desktop address the phone did not have restart the backoff, and the learned address brings the next attempt forward. The slow rules, 2 minutes after a switch and one attempt every 5 minutes, now apply only while a direct path keeps dying within a minute of its adoption
* The NAT punch budget went from 5 s to 30 s, because opening the control connection over Tor alone could take the old budget. The final dial of the exchanged candidates stays bounded by 5 s
* On open, the phone attaches only the session on screen instead of every session, each with its 256 KiB replay. The others attach when opened
* `pty_attach` takes an optional `have` offset, and the desktop replays only the bytes after it. The phone sends the offset it has already received, so a reattach no longer resends the whole ring. The reattach backoff resets only after 30 s attached
* The phone terminal bar has seven icon only buttons: Enter, Esc, Interrupt, Paste, Special keyboard, Quick commands and Message. Interrupt still sends Ctrl+C. The special keyboard reuses the same icons from one map, has Enter on every tab and the arrows at the bottom of every tab, and shows symbols with short captions for Tab, Shift Tab, Backspace and the arrows

### Added

* The desktop writes `session.opened`, `session.closed` and `path.changed` to `tunnel.log` with the device, the transport, the path, the address and the reason, never the device key

### Fixed

* A Broto saved a renewed reach card to disk but did not hand it to the running path manager, so it kept dialing the old desktop addresses until restart
* The yellow disconnected pill showed on every live phone session that was off screen; it is gone from the cards

## 0.6.0 · 2026-11-07

### Added

* Session cards collapse to a single line with the icon, the name, the activity dot and an arrow to expand again. Each card collapses from its arrow or from the three dot menu, the sessions header collapses or expands all of them at once, and Preferences can make new cards join the list collapsed. The choice stays on this computer and is not shared with the phone, whose cards are already a summary.
* A folder remembers the color and the icon last chosen for a session in it. Close the session, open a new terminal in the same folder the next day, and the card comes back as it was. Choosing the default on purpose makes the folder forget, restoring saved sessions never changes their look, sessions of a Broto stay out because their folders belong to another machine, and the memory keeps the 200 folders used most recently.
* The terminal can have its own theme. Preferences › Appearance › Terminal theme picks Match window, Light or Dark, so a dark terminal can live in a light window and the reverse. The choice applies right away, stays on this computer and is also in the command palette. The session color, the cursor, the selection and the search marks follow the terminal theme, while the editor, the graph and the rest of the window keep the window theme. The phone terminal stays dark as before.
* The editor opens more formats. Audio and video play inside the editor, served in byte ranges, so a long recording seeks without being loaded into memory and has no size cap; a format the system cannot play says so and offers the default app. Fonts show the alphabet, the digits, the accented letters and a sample sentence at six sizes, with a field to try any text. Jupyter notebooks open read only, with the Markdown rendered, the code in the editor colours and the outputs below each cell: text, images, tables as text and errors, with progress bars reduced to their final state. Lockfiles such as `Cargo.lock` now open as text, `.env`, `.editorconfig`, the ignore files, Makefile and the shell profiles get highlighting, and the explorer has its own icons for audio, video, fonts, notebooks and spreadsheets. `.markdown` and `.mdx` count as Markdown in the documentation graph too, as they already did in the editor.
* The documentation graph has six views, picked from a selector in its bar. Map is the force layout as before. Tree and Radial draw the folders in layers and in rings, Blocks gives each file an area by its bytes to show where the project weighs, Neighbors shows one file with the files it links to and the ones that link to it, up to three steps away, and 3D turns the map in three axes with a drag, drawn on the same canvas as the other views, without WebGL. A new options panel reads the documentation or the whole project, up to 20,000 files, and draws the links between files over the folders: Markdown links, images and wikilinks, and the imports of JavaScript, TypeScript, CSS, HTML, Python, Rust and Go. The links come from the first 512 KiB of each file, within 3 seconds, and are cached, so the next scan only reads what changed; a read cut short says Links incomplete without marking the file list as partial. The colour can show the group, the top folder, the file type, the size, the date of change or rules of your own, each rule a path search with one of the 18 organisation colours, in four palettes: Safe, the default, tested for colour blindness, Neon, Pastel and Monochrome. The legend follows the language of the app. The view and the options are saved per project, and a project opened for the first time starts with the last choice. The graph commands stay off the phone bridge.
* A Broto can be connected from the phone, with nothing to copy. The Broto window shows a QR code, valid once and for ten minutes, and on the phone the three dot menu of a computer gains Connect a Broto, which reads it with the camera. The computer publishes a temporary onion derived from the QR and announces a mark on the local network, and the Broto finds it and dials, as always: nothing listens on the Broto and the phone never talks to it. The phone shows the Broto's name, its system and four digits to confirm, and the person types the same digits on the Broto, so a photo of the QR is not enough to pair another machine or to take this one over. On the same network it connects in seconds; over Tor it takes a minute or two, while the temporary onion is published. Pasting a code still works. A computer older than 0.6.0 serves the old phone page, which ignores the QR and leaves the Broto waiting until it expires, so the computer has to be updated first.

### Fixed

* The Windows terminal no longer mixes lines after long use or a change of window size. The size kept by the control renewal is now the size of the last fit, so after maximizing, opening a panel or changing the font the terminal no longer went back to the old size within 5 seconds. The pseudo console is only asked for a new size when the size changes, the xterm knows it runs on ConPTY and which Windows build, a terminal leaving the screen gives its WebGL context back right away, and a terminal whose WebGL context is lost fits again on the DOM renderer. On a Windows 11 virtual machine, 0.4.0 went back to the old size after maximizing and after restoring, and this build kept the size through ten steps of maximizing, restoring, closing and opening the side columns and changing the font. That machine has no real GPU, so the WebGL part still needs long use on a Windows machine with one.
* On Linux with Wayland the window buttons follow the system layout again. The title bar drew minimize, maximize and close on the right in a fixed order, ignoring the GNOME or KDE setting, so a desktop with the buttons on the left or in another order got a Cialai window unlike every other. The buttons now take the order and the side chosen in the system and follow a change made while the app is open. X11 and the AppImage already used the window manager frame and keep it.
* A collapsed side column had two buttons that brought it back, the rail at the edge and a toggle in the work area header, side by side. The rail is now the only way back on screen, and the header keeps only the collapse button, shown while the column is open. The shortcut and the command palette still toggle both columns, and the rail is disabled for a session of another device, as the old toggle was.
* The selected terminal takes the keyboard when the app finishes opening. The terminal could mount while the opening screen still hid the content, and the focus it asked for was lost, so typing went nowhere until a click. With reduced motion on, the stylesheet gave every property a 0.01 ms transition, visibility included, and content leaving the hidden state appeared one level per frame, keeping the terminal hidden for about fifteen frames after opening. Under reduced motion transitions are now instant

## 0.5.0 · 2026-10-29

### Added

* Cialai Broto preview for Windows and Linux, with approved pairing, remote terminals, AI permissions, streamed execution and file transfers.
* Host CLI and optional skill for AI tools, global approvals and a dedicated AI activity card for each Broto.
* Separate Broto installers and signed integrity manifests, without changing the desktop update channel.

### Fixed

* Host IPC failures report their cause and endpoint, and independent app instances use separate sockets.
* Windows execution and ConPTY prepare UTF-8 consoles and preserve Ctrl C across inherited process groups.
* Polling no longer consumes the operational info log; MCP descriptions explain process deadlines, terminal echo and the Windows graphical-session limitation.


## 0.4.4 preview

Preview dated 2026-10-27 for macOS, Windows and Linux. A quiet fix for the first run on Windows, where the PTY test stayed on Opening and the shell step could not be passed. No Discord announcement. The phone apps are unchanged.

### Fixed

* The onboarding PTY test answers the cursor position query the Windows console is born with and keeps reading its output until the end before closing it. It used to read a single chunk and drop the console with no reader, and before Windows 11 24H2 closing the console waits for that output to be read, so the test never returned
* The test waits for the prompt to settle, up to four seconds, and the onboarding strips the window title the Windows console sends before it
* A test opens a real shell through the PTY and requires the probe to return with the prompt and without the cursor query, on every system

## 0.4.3 preview

Preview dated 2026-10-27 for macOS, Windows and Linux. A quiet fix for the clickable terminal path shipped in 0.4.2: accented and spaced file names now become links. No Discord announcement. The phone apps are unchanged.

### Fixed

* A file name with an accent, like `Apresentação.pptx` or `Logística.csv`, is recognized whole instead of being cut at the accented letter. The path matcher now treats any Unicode letter as part of the name
* A file name with spaces, like `Desafio Logística.pptx`, becomes a single link. The match is grown leftward over the spaces and only the span that is a real file on disk is linked, so a run of words that is not a file is never underlined
* The feature is now covered by a test against real files on disk with accented and spaced names, the gap that let 0.4.2 ship without recognizing these names

## 0.4.2 preview

Preview dated 2026-10-26 for macOS, Windows and Linux. A quiet addition on top of 0.4.1: a file path in the terminal output is clickable. No Discord announcement. The phone apps are unchanged.

### Added

* A file path in the terminal output is a link: a click opens the file in the session editor, like the VS Code terminal. It recognizes absolute, relative, `~` and Windows paths, and the `:line`, `:line:column`, `(line,column)` and Python `File "...", line N` suffixes. The path resolves against the live directory of the foreground process, then the shell, then the session folder, and only becomes a link when it exists on disk and is a file, checked on hover. A plain click opens it, the same as the http links the app already recognizes

## 0.4.1 preview

Preview dated 2026-10-26 for macOS, Windows and Linux. A quiet fix for the account menu and the session card shipped in 0.4.0. No Discord announcement. The phone apps are unchanged.

### Fixed

* The account menu picks the account with the arrow keys, or j and k, with the chosen one highlighted; Enter opens it. A number from 1 to 9 still opens its account directly, and Esc cancels. Before only a number worked
* The session card shows the agent and the account again instead of the shell. The agent now runs in the shell itself, never in a subshell that became the foreground group, and the card finds the agent even when a shell or a launcher leads the foreground group
* A process whose executable changes through an `exec`, like a script that turns into the agent, has its command line read again instead of staying cached

### Changed

* The account menu tutorial in the Agent profiles window teaches the arrow keys instead of the number

## 0.4.0 preview

Preview dated 2026-10-25 for macOS, Windows and Linux. Agent profiles get their own window and a shell menu to pick the account, the file explorer moves close to the VS Code one, and every agent card shows only the state of its own session. The phone apps are unchanged and receive the new page from the updated computer.

### Added

* An Agent profiles window with the Codex and Claude Code accounts, the quota of each one and an animated tutorial of the account menu, in a 60 and 40 split. A new profile links the instructions and copies the configuration of the default one, and the login runs in a new session typed by the computer. It opens from the command palette, the app menu, Preferences and the terminal accounts
* An account menu in the shells opened by Cialai. Typing `codex` or `claude` with more than one account lists them with their quota; Enter repeats the last account of the folder, a number switches, an exhausted account is skipped and `codex +name` goes straight to one. It covers zsh, bash and PowerShell, only with default arguments, and `CIALAI_AGENT_MENU=0` turns it off
* Cut, copy and paste in the explorer, from the menu and the keyboard. Pasting over an existing name picks a free one and never overwrites
* Multiple selection in the explorer with Cmd or Ctrl, Shift and Cmd A, with batch cut, copy, copy path and move to Trash, the count shown in the dialog
* Undo and redo of rename, move, copy and create in the explorer. Moving to Trash stays out, because the system does not give the item back by its original path. F2 renames
* Dragging a multiple selection out of the app hands every file to the system, for Finder, a folder or WhatsApp
* The file that becomes active in the editor is revealed and selected in the explorer

### Changed

* The Codex turn comes from the `OSC 7501` sequence Codex writes in its own terminal, read from the PTY output of each session, so Codex can show as waiting when it asks for permission
* The shared `codex app-server` daemon never proves who owns a conversation and stays out of the session process tree, together with what it spends and runs
* The AI Bar lists every live Codex conversation of a profile instead of only the most recent file
* Profile names accept underscore, so existing profile folders with it can be selected

### Fixed

* Several Codex cards in the same folder no longer show the same state. Since Codex 0.163 one daemon serves every tab of a profile and is born in the tree of the first one; its open rollout gave that tab the conversation of another, and the wrong id reached the resume record
* Metrics that arrive after a reconnection are discarded instead of passing for fresh, and a live PTY without a tag is adopted by folder only when the folder points to a single session
* The New session and Pair phone buttons of the empty screen were misaligned by 7 px and touching; they now share the centre line with space between them and between wrapped lines

### Compatibility

* New commands `agent_menu_publish`, outside the bridge, and the `login` field of `pty_launch_agent`, so the desktop front end and the Rust core ship in the same build. A Codex session served by the daemon has no conversation id and therefore no automatic resume until Codex exposes that link

## 0.3.0 preview

Preview dated 2026-10-19 for macOS, Windows, Linux, Android and iOS. The desktop takes on the visual language of the phone, every session carries its own colour and icon, the AI Bar shows the weekly limit and the phone raises attention notices.

### Added

* An icon per session. Thirty Lucide icons are picked together with the colour at creation or from Colour and icon, shown loose next to the name on the card and in the header on the computer and on the phone, and stored in the terminal presentation with the same validation as the colour. Without a choice the agent glyph or a terminal is shown
* A weekly inner ring in the AI Bar. The outer ring is the 5 hour session and the inner one the weekly window, with the same stroke and convention. Weekly state is available, none or unknown, decided only from the windows that arrived, so a missing reading never becomes 0% or unlimited. The tooltip and the accessible description name both windows, usage and reset
* Attention notices on the phone. The page snapshot carries each session's resolved tone, icon, attention and agent turn, and the app turns a new bell, terminal notice, finished command, agent waiting or asking for permission and finished answer into a local notice with the session name and colour, on a high importance Android channel. The notice for the session in view is skipped, a newer notice replaces the previous one of the same session and tapping opens the session, also on a cold start
* Four fixed keys in the phone terminal bar: Enter, Esc, Ctrl C and Ctrl V. Modifier shortcuts stack the modifier over the letter so the bar fits from 320 px; an untouched old bar migrates once and a customised one is kept

### Changed

* The desktop shell uses solid surfaces, rounded components and tone separation from the mobile design, without gradients, glass or glow, behind `html[data-shell="desktop"]` so the phone page is unaffected. The sidebar stays solid pink. Every interactive control and colour change shares a short transition
* The session colour drives the inner accents of its card, header, terminal focus ring, cursor and selection, palette entry, on screen notice and the AI Bar of the selected session, through one resolver with a 4.5:1 text contrast. Without a colour the Cialai pink applies. Semantic colours, ANSI colours and CLI output are untouched
* Usage bands are amber from 60% and red from 80% on the computer, the phone page and the native app. Preferences still on the old 50 and 70 defaults migrate once through `limits_revision`. The context chip keeps 75 and 90
* The official lockup replaces the hollow symbol in the sidebar, splash, boot screen and onboarding; with the sidebar closed the lettering shows small in the toolbar. The phone app uses the same lockup per theme and the coloured head. The pieces are generated from the brand masters by `tools/brand/build-ui-lockup.mjs`
* Decorative plates behind icons were removed on the desktop, the phone page and the native app
* The phone page and the native app follow the session tone, the weekly states and the new bands; the phone composer is solid

### Compatibility

* The terminal presentation gained the optional `icon` field and the Rust side rejects unknown fields, so the desktop front end and the Rust core ship in the same build. New dashboard snapshot fields are optional for the app: an older computer sends none and the app shows no attention notices

### Fixed

* Tapping an attention notice with the terminal already open now opens the session. The shell intent used to reach the page only through the bootstrap at load time; the app now also sends it as an `intent` message to the loaded page, and each intent id is still used once

### Verification

* The `v0.3.0` tag points at `9926eda`, the commit the packages were tested from. The full `npm test` passed with Node 22, plus 41 and 426 UI tests, 372 mobile tests, 5 browser scenarios and the performance budget at 729 KB and 853 ms. CI runs 39196103132 and 39192265156 passed on macOS, Linux and Windows
* Windows and both Mac packages came from runs 39192267839 and 39196105711, Linux from 39192270260, and AppImage smoke run 39192273255 opened the app on Ubuntu 24.04 and Arch. On the Windows 11 VM the installer exited 0 and colour, icon, theme and history survived a restart. Both DMGs passed Developer ID, stapled notarization and Gatekeeper checks
* On an Android 35 emulator paired with the VM desktop over the Tor backup, versionCode 37 showed the session colour and icon, raised the attention notice with the session dot, colour and computer name, and the tap opened the session. The iOS Release simulator build launched; build 18 is in internal TestFlight and in App Store and external beta review. No physical device was used

## 0.2.16 desktop website distribution

### Fixed

* Session profile badges and agent account screens use the alias from the AI Bar, preserving its capitalization for default and named profiles. A default profile without an alias keeps no badge, and a named profile without an alias keeps the terminal's exported name
* The default agent profile is resolved even without an exported profile variable. Alias changes refresh session cards independently of usage readings
* Phone session cards display the same profile badge, and native account snapshots preserve the account label
* Sessions that fail to open offer End session above the failure status on desktop and phone. The status tooltip includes the opening error, and the action retains the existing close confirmation

### Verification

* Local validation passed with 457 Rust tests and seven ignored, 390 UI tests, 40 runtime integration tests and 67 targeted native mobile tests, plus Rust formatting and visible text and translation checks
* Linux packages were built in workflow 39068060524 and Windows and both Mac architectures in workflow 39068063158, all from commit 2552946. Each runner passed three badge tests, 40 runtime tests and 33 clipboard tests; Linux and Mac passed 19 targeted Rust tests each and Windows passed 18
* The nine public desktop binaries passed SHA256 checks and all seven updater signatures were verified. Both Mac DMGs passed Developer ID and notarization checks. The six public website pages passed WKWebView checks in Portuguese, English and Spanish, and the served curl installer selected the new common channel without installing anything
* Distribution uses the website and curl, with no GitHub release, tag, announcement or mobile publication. The existing Android package, installer script and separate Linux channel were preserved. The screenshot's original opening failure remains undiagnosed; the new action and error tooltip were verified with isolated fixtures

## 0.2.15 desktop website distribution

### Fixed

* Codex conversation ownership no longer falls back to a matching directory and recent modification time. Process-owned rollout files and explicit conversation identifiers remain supported
* Proven card associations survive temporary loss of process file access, remain bound to the process generation, and are preserved during application shutdown

### Verification

* Local checks passed with 456 Rust tests, 383 UI tests and 39 runtime integration tests, including three Codex and Claude cards in the same directory. Native agent sessions remain unverified
* Initial Linux-only curl delivery was published from successful workflow 38938939824. All three public packages passed SHA256 and updater signature checks, and the served installer selected 0.2.15 without executing an installation. General downloads and website pages were preserved during that first stage; the installer, mobile package and latest GitHub release remain unchanged after the desktop rollout
* The Linux runner passed 17 targeted Rust session tests, 39 runtime tests and 33 clipboard tests. A Codex conversation without sufficient ownership evidence is not resumed automatically, and previously incorrect saved associations require manual resumption with the original conversation UUID
* Windows and macOS packages were delivered through successful target jobs in workflows 38971131140 and 38971840253, with no new GitHub release or tag. Each Mac runner passed 17 targeted Rust session tests and Windows passed 16; all three jobs also passed 39 runtime and 33 clipboard tests. Mac Intel was retried after preparing the native host sidecar required by its tests
* Both Mac app archives passed version and architecture inspection, both DMGs passed Developer ID and notarization checks, and all seven updater signatures were verified. The nine public desktop binaries passed SHA256 checks. The common installer channel now offers 0.2.15, reusing the exact Linux packages and preserving the Android package

## 0.2.14 desktop website distribution

### Fixed

* Linux terminal copy and paste use the native GTK clipboard with Ctrl+Shift+C/V. Plain Ctrl+C/V remain available to the foreground program regardless of its name.
* Clipboard files and images are delivered as quoted paths, with private temporary files for image data. Pending operations check the terminal identity before delivery, and copy fallback restores focus.
* Windows keeps its copy and paste shortcuts. macOS keeps native Command shortcuts and accepts the requested Control aliases.

### Distribution

* Windows EXE and MSI, notarized Apple Silicon and Intel DMGs, and the unchanged user-tested Linux packages are available on the website as version 0.2.14.
* Builds, updater signatures, Mac notarization, public download hashes and the website were verified. This delivery creates no GitHub release or tag and leaves mobile distribution unchanged. Physical Windows and Mac clipboard validation remains separate from build and browser checks.

## 0.2.13 preview

Desktop stability preview dated 2026-10-16. Pairing identities and agent histories are preserved. Android and iOS applications are not republished in this delivery.

### Fixed

* Tunnel ownership now uses a process-lifetime operating system lock instead of numeric PID existence. Legacy records are checked against executable identity and creation time; stale and corrupt records do not permanently block startup
* The tunnel supervisor retries after its rolling cooldown, isolates responses by process generation and includes blocked stdin delivery in the RPC deadline without replaying mutating operations
* Codex and Claude Code resumes validate the saved conversation, account, working directory, executable and supported arguments. A bounded per-profile queue, PTY generation checks and user-input cancellation prevent duplicate or misdirected commands
* Shared Codex daemon checks are passive and bounded. Transient draining can be retried without restarting shared services or forcing every session into no-daemon mode. Failed recovery preserves history and the exact conversation identifier for another attempt
* Native clipboard events and asynchronous reads share one delivery path. Text takes precedence over images, empty or denied reads never trigger image paste, and closing a terminal cancels pending delivery
* Disposing a WebGL terminal now pauses its cursor timers. Terminal metrics share a short-lived process sample rather than repeating the same scan for concurrent consumers

### Validation limits

* Isolated fixtures, local benchmarks and browser lifecycle tests are reproducible; they do not replace physical operating system, native clipboard, real-agent or extended production soak validation

## 0.2.12 preview

Preview dated 2026-10-12. Every terminal card shows the Claude Code reading of its own conversation, the sessions column fits narrow windows and agent accounts are one flat list. The phone keeps the accounts, projects and sessions a computer sent, shows one card per agent, lists every account in the Agents tab, shows Projects as a list and keeps one header in the session. The Linux pairing dialog says why the network did not start, and the iPhone app adopts the UIScene lifecycle, so a build made with Xcode 27 opens again. It is also the version that carries the phone Home, the Projects and Agents tabs, the local notices and the device keyboard button to the App Store and Google Play, which stayed on 0.2.9.

### Added

* Projects on the phone can be shown as a grid or as a list, from a button in the header. The grid is the default and the choice stays on the device
* A Linux check of the tunnel, `tools/check/linux-tunnel.mjs`, that runs the sidecar in an Ubuntu 22.04 container and fails unless `net.start` opens the direct listener and `pair.begin` answers with a payload

### Fixed

* Session cards no longer share one Claude Code reading across terminals in the same folder. The desktop sends the conversation id of each terminal and the card matches the entry by that id
* The sessions column and the work area header fit narrow windows. Below 230 px the agent row wraps and the chips truncate with an ellipsis, and in the header the name shrinks first and the path gives way last
* Agent accounts are one flat list on the computer and on the phone, with the agent glyph in the text colour on every row and a new profile button per agent
* The phone no longer loses the accounts, the projects and the open sessions of a computer. The snapshot only goes out while the bridge is connected, a fresh one follows each reconnection and a failed accounts reading keeps the last good list
* The phone Home shows one card per agent with the account in use, the Agents tab lists every account of both agents, the session screen has one header, and the new session flow and Settings are more compact
* The pairing dialog says why the network is not ready, with the `app.log` location and a button to the diagnostics, instead of waiting forever. An identity or onion key with open permission bits is repaired to 0600 instead of killing the tunnel
* The iOS app adopts the UIScene lifecycle required by the iOS 27 SDK, so a build made with Xcode 27 no longer stops at launch

## 0.2.11 preview

Preview dated 2026-10-11. The phone gets a native Home, Projects and Agents tabs, local notices and a terminal bar with the device keyboard button, and the Windows fixes that only reached the site as the 0.2.10 installer go out to every system through the updater. The number skips 0.2.10 because that installer already carries it, and the updater only offers a higher version.

### Added

* A native phone Home with Projects and Agents tabs, built from the snapshot the computer sends. Usage cards scroll sideways when an agent has more than one profile, and tapping one opens that profile
* Local notices for a finished session and for a usage limit close to its end, raised only between consecutive snapshots
* A device keyboard button in the phone terminal bar, which opens and closes the keyboard without touching the terminal. Esc, Tab and Paste stay in the bar and the special keys moved to an expand button

### Fixed

* The phone no longer shows a blank page while the computer page loads. The native shell covers the web view until the page answers, and the page shows Opening the terminal until the session is reachable, for at most 10 seconds
* Going back to the Terminals tab opens the session list instead of the last terminal, and the tab returns to the computer list when that was the last place in it
* The phone screen for an unreachable computer keeps everything in one card with one action per line
* Session snapshots name the agent again, project names come from Windows paths too, and a multi-line quick command asks for confirmation before Insert runs it
* On Windows the keyboard and the mouse wheel reach the application, the terminal has colours and its font, `claude` and `codex` are found right after installing, and clicking back into the terminal no longer leaves `[I` on the command line

## 0.2.9 preview

Preview dated 2026-09-22. The icon goes back to the colour artwork on a white rounded plate, on every system and in the browser tab, and the `cialai` command is finally found on Linux.

### Added

* A way for a delivery to ship without an announcement. A line in the release page ficha refuses the Discord message, and it holds on both paths, the automatic send from the tag and the manual resend, because the automatic one has nobody to pass an argument to

### Fixed

* The application icon is the mantis head in colour on a white rounded plate again, on the desktop, on both stores and in the browser tab. The framing differs per system and each difference has a reason: the plate fills the frame on the phone because the system rounds it, and steps back to the 824 of 1024 grid on the desktop so the icon does not touch its neighbours in the Dock. The gate reads the grid from the generator and asserts the plate is centred at exactly that size
* The `cialai` command is found on Linux. Typing it gave command not found, and the application still reported everything was fine. The cause is an ordering trap: the Debian and Ubuntu `~/.profile` only adds `~/.local/bin` to PATH when the folder already exists, and it runs at login, before Cialai creates the folder; opening a new terminal did not help either, because a terminal opens an interactive shell, which reads `~/.bashrc`
* Writing to the shell file reverses a decision from 0.2.7, because the promise behind it did not hold. The block is marked on both sides, guarded so it cannot stack the folder on PATH, backed up before the first write and removed exactly from Preferences. On fish nothing is edited: a file of its own lands in `conf.d`
* The PATH probe stopped lying. It measured a freshly opened login shell, where the folder already exists, so it answered that everything was fine while the user's terminal found nothing

## 0.2.8 preview

Preview dated 2026-09-21. The brand mark was redrawn, the icon became the brand gradient filling the whole frame with the white symbol on it, the same drawing reaches the computer, the iPhone and Android, and dialogs no longer depend on styles injected at runtime to be positioned.

### Added

* An icon that follows the sibling Ordinum applications: the brand gradient edge to edge, from magenta orchid at the top to hot pink at the bottom, with the white symbol on it. The file is a full square with no rounded corners drawn in it, because current macOS applies the system mask itself
* The same icon on iPhone and on Android, where the adaptive foreground is the white symbol over the brand magenta instead of the white background that made it disappear
* Two generators for the brand files, one for the application icons and the interface mark, one for the website, both reading the same pair of masters

### Fixed

* The redrawn symbol reaches every place that showed the previous one: the sidebar, the splash and the first run of the studio, the website favicons, the iPhone shortcut and the light and dark marks of the pages
* Dialogs no longer depend on styles injected at runtime to be positioned, only to be decorated
* The release announcement is one block per highlight instead of a wall of text, and resending an old announcement uses today's format rather than the one that existed on the day of the tag
* The delivery script loads both secret files, so the Codemagic token is found and the Android and iOS steps no longer stall

## 0.2.7 preview

Preview dated 2026-09-21. Opening the studio got seven times lighter, the `cialai` command now exists in the terminal, dialogs carry their own size, collapsing a side column is one button again, the icon got room to breathe and the phone Home invites you to the community.

### Added

* A `cialai` command in the terminal, written on first launch and checked on every launch
* The community rooms at the end of the phone Home, Discord and WhatsApp
* A performance budget, `npm run check:performance`, measured on a computer simulated four times slower
* A dialog geometry gate over the production stylesheet, and two browser scenarios that measure the sheet with twelve accounts on screen

### Fixed

* Opening the studio no longer downloads four megabytes of brand artwork: the first paint went from 4601 KB to 615 KB
* Dialogs no longer depend on styles injected at runtime to have a size, and their sections measure the sheet instead of the window
* Collapsing a side column is one button again
* The application icon is framed by the solid mass of the head instead of the box its thin tips stretch

## 0.2.6 preview

Preview dated 2026-09-19. Studio dialogs are sized by their content again, the documentation graph reads a document beside the map, the phone gets the whole screen back after the keyboard closes, the agent accounts have a door of their own and a layout that fits a phone, and Claude Code shows the same plan numbers Codex already showed.

### Added

* The documentation graph reads a document beside the map. Preview on a Markdown node opens the rendered document in a panel next to the graph, inside the same tab, split in half and resizable by the divider. Choosing another document swaps the content of the same panel, closing it gives the whole area back to the graph, and one explicit action moves the document to a window of its own. Open in the editor keeps opening the file for editing, and the graph keeps its selection, zoom and position through all of it
* A door of its own for the agent accounts in the studio, next to the sessions, so switching account no longer goes through Preferences. The screen is the same one the phone already had, with the same list, the same actions and the same numbers

### Fixed

* Preview, Open in the editor and Reveal in the explorer did nothing in the documentation graph. The studio never handed the three path actions to the panel, so every click ended in `actions.previewPath is not a function`
* Studio dialogs are sized by their content again. Pair phone, Preferences, agent accounts and the revoke confirmation took the full width of their breakpoint, which stretched the pairing dialog to 900 px and pushed the instructions away from the QR code, and let Preferences cover almost the whole window. Each size now has the width its content asks for, the paper never passes 660 px in height, the body scrolls inside, focus stays in the dialog and goes back to the control that opened it, and the application behind keeps its dimensions
* The phone no longer keeps the height of the keyboard after it collapses. The shell follows the visual viewport at all times, instead of only while a shrink larger than 80 px lasts, so the native done button, a closed composer, a return from the background and a rotation all give the whole screen back. A lost intermediate measurement no longer leaves a grey band under the terminal and the session list, because every measurement is the visible height of that moment
* The agent accounts fit the width of a phone. Each account is a card of three lines, with name and plan on the first, the plan usage on the second and a short Use button beside them, instead of one row where a repeated long button squeezed the name into a few letters. The explanation of what the button does appears once, at the top, and the list scrolls to the last account with the close button still in reach
* Claude Code shows the plan and the usage percentage that Codex already showed, on the accounts screen and on the session cards, on the computer and on the phone. Both providers read from the same place as the AI bar, which reads the CLI, the official endpoint, the Claude Desktop cache and the status line hook, so an account without the hook is no longer left without a number. Every percentage carries the name of the window it belongs to, so two different periods never look like the same measure, a reading that failed says so, an old reading appears dimmed and says it is old, and a missing reading is never shown as zero per cent

## 0.2.5 preview

Preview dated 2026-09-19. The studio gained a documentation graph, session activity that says what is actually happening, and agent account switching from the interface. The phone gained a floating composer, a session menu and a folder picker that reaches the whole disk. Windows paths follow one contract on both sides.

### Added

* A documentation graph in the central area of the studio. It draws every Markdown file of the session folder, and only the folders that lead to them, as a navigable force graph: a project with a thousand folders and documentation in ten areas shows ten areas and the paths to them, nothing else. It opens from the work area header, from the command palette, from Shift Cmd D or Shift Ctrl D and from Show in the documentation graph in the explorer context menu, opens documents in the same editor and refreshes through the same file watchers. The scan reads paths and metadata only, never file contents, and never follows a symbolic folder
* An agent accounts screen that lists every Claude Code and Codex profile found on the computer with its plan and window usage, marks the one in use and offers to use another one for new sessions. It opens from the phone session list and from Preferences on the computer. Cialai only chooses which folder the agent uses: it never moves `auth.json`, never copies a credential and never reads one
* A floating composer on the phone terminal, where a long instruction can be written, corrected and reviewed with the device keyboard, selection, clipboard, autocorrect and dictation, and reaches the terminal only through Insert or Send
* A session menu on the phone with rename, subtitle, colour, pin, move, new session in this folder, change folder, copy path, restart and close, reached by a three dot button or a long press
* A Windows test script and a diagnostic collector for the checks that need the real system

### Fixed

* Session activity is derived from the agent turn and the age of the last terminal output by a single pure function, so an agent that already answered shows Answer delivered with a still dot, an idle `ssh` or `python` prompt shows Process open, and a quiet process never turns into finished
* Sessions no longer look busy or disconnected after the connection drops and comes back. Activity evidence is invalidated when the bridge falls, replayed history no longer counts as new output, and a parked session with a live terminal gets its state from the desktop without being reattached
* A collapsed side column no longer disappears without a trace. The rail that brings it back is 28 px wide, clickable along its whole length, and shows the session count with a pending attention badge on the left and the Git change count on the right
* The folder picker offers each project root itself, so a session can open in the root instead of only in its subfolders, and browses the rest of the disk with a trail, Folder above, Use this folder and tap to descend
* The mobile app always opens on the Home screen, even when the last computer answers, and nothing connects before the first tap
* Windows paths follow one contract on both sides. Going up from `C:/Users` reaches the drive root instead of an invalid `C:`, folders compare without case on a file system that ignores it, dropping a file from Explorer works, and the explorer no longer keeps switching roots
* A desktop window that fails to paint is no longer a dead rectangle. The startup safety net acts on a positive signal from the interface, and after the deadline the window grows, becomes resizable again and gets the system frame so it can be moved and closed

## 0.2.4 preview

Preview dated 2026-09-18. The iOS and Android apps ship the phone connection, terminal and navigation work that landed in 0.2.3, which until now existed only on the desktop side. The desktop app is unchanged from 0.2.3 and does not need to be updated: every fix below is either inside the phone app or inside the page the desktop already serves.

### Added

* The mobile apps carry the home screen with the last computer, Computers, Pair, Terminal and Settings, and every back button leads to it
* Core log lines reach the advanced diagnostics in the mobile settings and, on iOS, the macOS Console through `os_log`

### Fixed

* The phone connection no longer drops and reconnects every 20 to 30 s: the health probe uses a local route the loopback proxy answers without a cookie, losing health keeps the page behind a Reconnecting banner instead of unmounting it, the proxy is reused for the same computer, re-adopting the same path no longer closes the terminals, and network changes respect the reserve hysteresis
* One retry ladder from 2 s to 16 s per computer, no longer restarting when the reason changes, and an immediate retry when the core announces a path
* On iOS a healthy check after returning from the background no longer restarts a working session, and on Android the local discovery only restarts when the transport actually changed
* QUIC uses a 20 s keepalive with a 45 s idle timeout and a 4 s direct dial budget for slow mobile networks

## 0.2.3 preview

Preview dated 2026-09-17 with the AI bar, the phone terminal and connection fixes, the mobile home screen, the Windows console fix and the Linux sidecar fix on top of 0.2.2, whose desktop build was never published.

### Added

* An AI bar on the right of the content, retractable, with one ring per Claude Code and Codex account found on the computer. Each ring shows the current session usage of that plan, the detail shows the weekly and per model windows and the sessions of the account, and the studio session activity appears on the ring. Open, collapsed or hidden with Shift Cmd N or Shift Ctrl N, the View menu and a Preferences section. Usage is read from the tools' own files, the Claude Code CLI and the official usage endpoints, never written, and alerts are off by default. The reading logic comes from Codenotch, MIT
* The mobile app has a home screen with the last computer, Computers, Pair, Terminal and Settings cards, and every back button leads to it. The app opens on the home when there is no last computer or the last connection failed, and goes straight to the terminal otherwise. Leaving the terminal keeps the proxy open for 90 s so returning reuses the same connection, and Disconnect on the Continue card closes it at once. The offline screen offers the home, the list, settings and pairing, and the loading screen shows the Cialai name
* Core log lines reach the advanced diagnostics in the mobile settings and, on iOS, the macOS Console through `os_log`
* The nightly workflow builds the Windows app in release and repeats the self test counting console windows, the AppImage smoke fails when the tunnel core does not start from inside the image, and the website repository checks `install.sh` in Arch, Debian, Fedora and Ubuntu containers

### Fixed

* The Linux AppImage showed Network with a problem from the first launch and never started `cialai-tunnel`: the sidecar was looked up next to the `.AppImage` file instead of inside the mounted image. It is now resolved next to the real executable and under `$APPDIR/usr/bin`, and a missing or invalid sidecar is written to `app.log` with the path that was tried
* On Windows the app kept opening console windows: the Git status of the explorer, the tunnel core and the diagnostic were spawned from a GUI subsystem process without `CREATE_NO_WINDOW`. All three now start as background commands, the tunnel binary is built as a GUI subsystem program, and the check `check:background-commands` refuses any production `Command::new` without that protection
* The tunnel core is started at most ten times per ten minute window, counting automatic restarts and interface calls, so a crash loop no longer multiplies processes
* The desktop neutralizes cursor, attribute and colour queries in the session history, even when they are split between two chunks, so replaying a history to a new subscriber never produces keystrokes. The `binary` path of `pty_write` refuses characters above U+00FF instead of truncating them
* The phone terminal typed by itself after switching sessions or computers or after a dropped connection: the replayed history carried cursor and attribute queries that the terminal answered as keystrokes. The page now ignores everything the terminal emits while a replay is being written, reattaches with a backoff from 500 ms to 8 s per session instead of every 500 ms, no longer reattaches sessions in error or parked off screen, and only sends wheel reports when the program is still tracking the mouse after the replay
* Accented characters and ç typed on the phone came out doubled or broken: the keyboard composition is sent once, the input is normalized to NFC, and the binary channel of the terminal only carries mouse reports
* The explorer runs Git status less often: every 60 s while visible, none while hidden, with a 2.5 s debounce on watcher events and at least 5 s between runs, which matters on Windows where each run starts two processes
* The mobile connection dropped and reconnected every 20 to 30 s on iPhone: the health probe hit the gated `/api/health` route without the proxy cookie and got 403. The proxy now answers a local `/_cialai/health` route from the path manager state without any cookie, and each failed probe records its HTTP status in the advanced diagnostics
* Losing health on the phone no longer unmounts the page: a Reconnecting banner shows above the terminal, the proxy is reused when it is still open, and the offline screen only appears when the core confirms there is no path or after 45 s
* Reopening the same computer reuses the local proxy with the same port, nonce and cookie, and every page load with a valid cookie is redirected to the URL carrying the bridge, so the WebView recovers after a content process restart without reloading the terminals
* Re-adopting a path to the same address no longer closes the WebSockets or counts as a switch, and network interface changes reach the core only after 2.5 s of stability and respect the reserve hysteresis. QUIC uses a 20 s keepalive with a 45 s idle timeout and a 4 s direct dial budget for slow mobile networks
* The offline screen and the connection state share one retry ladder from 2 s to 16 s per computer, no longer restarting when the reason changes, and retry at once when the core announces a path. On iOS a healthy check after returning from the background no longer restarts the session, and the page waits for the previous socket to close before opening the next one
* The Linux installer decides the package format from `ID` and `ID_LIKE` in `/etc/os-release` before checking tools, so Arch with `apt-get` or `dnf` installed receives the AppImage. It replaces the AppImage atomically so updating with the app open works, creates the `cialai.desktop` entry with icons, and only warns about FUSE when neither `fusermount3` nor `fusermount` exists

## 0.2.2 preview

Preview dated 2026-09-16 with the phone presentation, the phone connection and the mobile settings work on top of 0.2.1, which was never published.

### Added

* Face ID or biometrics can be set in the mobile settings to always, only when opening the computer, or off. The default stays always

### Changed

* The phone page and the mobile shell follow the presentation of the Ordinum Control iPhone app they were born from: flat toolbar icons for back, files, end session and new session, a single scrolling row of 44 px keys, session cards with the session colour and 17 px names, a 13 px terminal, and a 44 px native bar with the computer name, the transport as a small chip and the Computers action in the accent colour over the iOS neutral palette
* The phone keys row starts with Esc and Enter, the two keys used most with an agent

### Fixed

* The phone connection no longer restarts every few seconds while sessions produce output. The desktop bridge dropped the whole phone connection whenever its 64 frame output queue filled, which happened on every replay of the session histories, so the page reconnected in a loop. The queue holds 4096 frames, output larger than one frame is split, and a full queue now detaches only the lagging terminal, which the page reattaches from the offset it already has. The bridge logs why each phone connection ended
* The phone page keeps its bridge socket across short hides such as a Face ID prompt or the notification centre, instead of reconnecting and replaying every terminal
* Touch scrolling inside a program that uses the alternate screen no longer sends arrow keys, which recalled the prompt history in Claude Code. It sends mouse wheel reports when the program tracks the mouse and nothing otherwise

## 0.2.1 preview

Preview dated 2026-09-15 with Linux, interface and macOS packaging fixes on top of 0.2.0. The Android app is the same as in 0.2.0.

### Fixed

* The Linux AppImage aborted on recent distributions such as Arch and newer Ubuntu with `Could not create default EGL display`, because it bundled graphics libraries older than the Mesa of the system. The AppImage now leaves the graphics stack to the system, finds the WebKit helpers without `LD_LIBRARY_PATH` and starts without the classic AppRun variables
* Terminals, Git, the Dev Browser, the Office conversion and the tunnel sidecar no longer inherit `PYTHONHOME`, `PYTHONPATH`, `LD_LIBRARY_PATH` and the other variables the AppImage sets for itself, which broke Python, Git over HTTPS, curl and pacman inside Cialai
* On Linux the folder, command and environment of each process are read again on every sample, so the session card follows `cd` and `exec`
* The AI usage follows the Claude Code or Codex process behind launcher scripts and finds Codex homes outside `~/.codex`
* The terminal no longer shows a black frame around it in the light and dark themes, on the desktop and on the phone page
* The search and copy buttons of the session header, which did nothing, were removed; the terminal search through Cmd F or Ctrl F now highlights results
* The macOS DMG is notarized and stapled, not only the app inside it

### Changed

* Linux downloads recommend the DEB package for Debian and Ubuntu and the RPM package for Fedora and openSUSE, with the AppImage for other distributions

## 0.2.0 preview

Preview dated 2026-09-15 for macOS, Windows, Linux and Android. It replaces the Headscale setup with automatic connectivity.

### Changed

* The phone reaches the computer with no server run by you, by Ordinum or by the project. When Cialai opens, the computer brings its connectivity up by itself: Ed25519 identity keys, a direct QUIC connection on UDP port 4740 or a free port with mutual TLS 1.3 and the desktop key pinned in the QR code, port mapping through UPnP, NAT-PMP or PCP when the router allows, optional STUN through public Cloudflare and Google servers, a DNS-SD `_cialai._udp` announcement on the local network and an embedded single hop Tor onion service as meeting point and backup
* The phone tries the local network, then the direct path over the internet, then the backup through Tor. From the backup it keeps trying to move to a direct path with a NAT punch coordinated over the control channel. The Devices screen and the phone show Direct and Backup badges
* The desktop bundles the Tor Expert Bundle 15.0.22 with tor 0.4.9.12; Android uses tor-android and iOS uses Tor.framework
* The Headscale setup assistant gave way to the Phone access panel on the Devices screen, with advanced diagnostics that list the public networks in use

### Pairing

* `CIALAI2.` pairing codes always carry the onion address and up to six direct candidates in under 700 bytes. The QR code rotates every 90 seconds and expires after 600 seconds
* A phone that is not paired yet only reaches the pairing request. Approval by code on the computer stays optional
* Each phone gets its own `cdt1` token, rotated every 30 days. Revoking a phone closes its sessions on both paths and the bridge closes its sockets with code 4401

### Upgrade notes

* Pairings from 0.1.x previews do not carry over. Pair each phone again after updating
* A Headscale API key saved by an earlier version is no longer used and can be deleted in the advanced diagnostics of the Devices screen
* The Headscale mode stays in the repository as inert code until device validation, and `infra/headscale` is kept only as history

### Public networks used

* The Tor network, optional STUN servers from Cloudflare and Google, and DNS-SD on the local network

### Known limits

* The computer must be on with Cialai open
* Networks that block both Tor and UDP leave the phone without a path
* The backup through Tor is slower than a direct connection
* Validation covers automated suites and in process tests against the real Tor network. The physical checklist on real phones and networks is still pending

## 0.1.1 preview

Released on 2026-09-14 for macOS, Windows and Linux. The Android APK in this release is the same 0.1.0 build.

### Fixed

* On Windows the window grows past the splash size, new terminals no longer stay blank while the console waits for a cursor position reply, terminal memory is measured before Windows 11 and the phone can read project files through the Win32 backend
* The mobile site served by the desktop uses fixed content types instead of the types in the Windows registry
* Side columns that a narrow window collapsed open again from their button, shortcut and command palette entry

## 0.1.0 preview

Released on 2026-09-14 as the first public preview for macOS, Windows, Linux and Android, without Apple or Microsoft code signing.
