## Cialai {{version}} preview

A session now holds several terminals in tabs, in the same folder, each with its own agent. The card shows one chip per terminal and the state of the most urgent one, and Cialai plays a sound when a terminal finishes, asks for approval or fails out of your view. The pairing QR is now a link, drawn with the Cialai mascot, that the phone camera opens straight in the app.

**macOS is signed with the Ordinum Developer ID and notarized by Apple.** **The Windows installers are not signed with a code signing certificate yet**, so SmartScreen warns you before the first launch. In app updates are verified with the Cialai updater key on every system.

### What is new

* **Tabs in a session.** A session is the folder, with one or more terminals in tabs above the terminal. Each tab has its own agent, history and resume plan. Tabs can be dragged, renamed with a double click and closed, with a confirmation when a process is running. With a single tab nothing changes.
* **The plus menu.** ⌘T on macOS, or Ctrl Shift T on Windows and Linux, opens the menu that creates a Claude Code, Codex or Terminal tab in the same folder, and also a new session. ⌃Tab and ⌃⇧Tab move between tabs on the three systems. On macOS, ⌥⌘1 to ⌥⌘9 pick a tab and ⇧⌘T reopens the last closed one.
* **Chips on the card.** With more than one terminal the card shows one chip per terminal, with the agent icon and its state. The state line follows the most urgent terminal, and CPU and memory add up all of them. Clicking a chip opens that tab.
* **Reopen a closed tab.** A closed tab comes back with its history and its agent conversation while the app stays open.
* **Tabs on the phone.** The session screen shows the same tabs as pills, and swiping the terminal sideways changes tab.
* **Alert sound.** A short sound plays when a terminal delivers an answer, asks for approval or fails in another tab, in another session or with another app in front. What is in view stays silent. Preferences gained an Alerts section with a master switch, one per kind, the volume and a button to hear each sound. On the phone the sound starts off.
* **A QR the camera understands.** The mobile app also reads the pairing code as a link, so the system camera opens Cialai on the confirmation screen and sends people without the app to the store. A link never pairs by itself. On the computer the pairing dialog opens on the QR the camera understands, drawn with the Cialai pixel mascot in the centre, and offers the old QR for an app that has not updated yet.
* **Idle terminals do no work.** A session with six idle tabs costs the same as a session with one, and on macOS and Windows switching sessions no longer resizes the shell that comes back on screen.
* **Approval by code is on.** Confirming each new phone is on by default, and existing installations get it switched on once. It can be switched off in Preferences.
* **Going back to 0.7 keeps your sessions.** The new format lives under its own key and the old key keeps a mirror that 0.7 opens. Only the history of the extra tabs is left behind.

Broto has its own version, 0.2.2, and release tag `broto-v0.2.2`. Its Windows and Linux installers and its Android APK are separate from the Cialai host installers below. Visit https://cialai.com.br/broto for downloads. Connecting a Broto by QR needs Cialai 0.6.0 on the computer and on the phone and Broto 0.2.0. Opening the Broto QR with the phone camera needs Cialai 0.8.0 on the phone and Broto 0.2.2.

Earlier versions are listed at https://github.com/OrdinumTeam/cialai-platform/tree/main/docs/releases

### Which file to download

| Platform | File |
| --- | --- |
| macOS on Apple silicon | `Cialai_aarch64.dmg` |
| macOS on Intel | `Cialai_x64.dmg` |
| Windows 10 and 11 | `Cialai_x64-setup.exe` or `Cialai_x64.msi` |
| Debian, Ubuntu and derivatives | `Cialai_amd64.deb` |
| Fedora, openSUSE and derivatives | `Cialai_x86_64.rpm` |
| Other Linux distributions | `Cialai_amd64.AppImage` |

The phone apps follow this version. `Cialai_android_universal.apk` 0.8.0 is attached to this release and is on the website. The Google Play version arrives after the store reviews it, and the iPhone app goes to TestFlight and to App Store review as build 22. The Android app also stops crashing when it comes back from the background too quickly with a computer connected.

### Install

**macOS.** Open the DMG, drag Cialai to Applications, then open it and click Open on the first launch.

**Windows.** Run the setup or the MSI. On the SmartScreen warning click More info, then Run anyway.

**Linux.** `sudo apt install ./Cialai_amd64.deb`, `sudo dnf install ./Cialai_x86_64.rpm`, or make the AppImage executable with `chmod +x` and run it. The app updates itself in all three formats.

**macOS and Linux in one line.** `curl -fsSL https://cialai.com.br/install.sh | bash`

### Verify your download

`SHA256SUMS` lists the checksum of every file here.

```sh
shasum -a 256 -c SHA256SUMS --ignore-missing
```

Use `sha256sum` instead of `shasum -a 256` on Linux.

### Public networks and limits

Cialai runs no server of its own, and neither does Ordinum. The connection uses the Tor network as meeting point and backup, optional STUN servers from Cloudflare and Google, and DNS-SD on your local network.

The computer must be on with Cialai open. A network that blocks both Tor and UDP leaves the phone without a path, and the backup through Tor is slower than a direct connection.

### Report a problem

Open an issue at https://github.com/OrdinumTeam/cialai-platform/issues with your system, the file you installed and what happened.
