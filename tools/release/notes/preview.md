## Cialai {{version}} preview

Cialai gets more sounds and lets each alert play your own file, up to 10 seconds. The state of each terminal is now drawn by shape, always in the session colour: an arc runs along the border while it works, and an exclamation mark, a check and an x mark a request, a delivery and a failure. The tab strip is always shown, each tab with an agent shows the plan usage, and Preferences opens in a larger sheet with tabs.

**macOS is signed with the Ordinum Developer ID and notarized by Apple.** **The Windows installers are not signed with a code signing certificate yet**, so SmartScreen warns you before the first launch. In app updates are verified with the Cialai updater key on every system.

### What is new

* **More sounds.** An agent started working, the terminal bell, a notification from the program itself and a disconnected terminal can play a sound. The four are off by default and switch on one by one in the Alerts tab of Preferences.
* **Your own sound.** Each alert plays the Cialai sound or a file you choose, up to 10 seconds and 10 MB, in WAV, MP3, FLAC, Ogg or AIFF. Cialai keeps a copy, so the original file can move. A long sound stops when you reach the terminal that called.
* **State by shape.** Chips, tabs and phone pills always keep the session colour. A working terminal has an arc running along its border, a request shows an exclamation mark, a delivery shows a check and a failure shows an x. The marks are still, and reduced motion also stops the arc.
* **The tab strip is always there.** Every local session opens with the strip and the plus button, even with a single terminal.
* **Plan usage on the tab.** Each tab with Claude Code or Codex shows how much of the plan is used.
* **Seen means seen.** A terminal only counts as seen when there was a key, click or touch in the window in the last 3 minutes, so the sound plays when you are away from the desk.
* **Palette by urgency.** With an empty query, ⌘K lists the sessions that need you first.
* **Awake while an agent works.** The computer does not sleep while an agent works, also with Cialai minimized. The display may sleep, and closing the lid still sleeps the machine. It is on by default and can be switched off in Preferences.
* **Preferences in tabs.** A larger sheet with General, Terminal, Alerts, Agents, Network and power, and Advanced. No option changed name or value.
* **Fixes.** Restarting a terminal asks first. A history restored a second time opens at the end. The phone goes back to the computer name after an authorization is cancelled. The CPU on the card is a share of the whole machine, from 0 to 100%. On Linux, returning to a session sends one resize to the shell, and the AppImage no longer closes when it plays a sound.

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

The phone apps are unchanged in this preview. `Cialai_android_universal.apk` on the website stays at 0.8.0, and the iPhone app stays on build 22, the one sent to TestFlight and to App Store review. The phone page comes from the computer, so it already shows the new chips and tabs.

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
