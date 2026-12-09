## Cialai {{version}} preview

Cialai now stays close to idle when nothing is happening: with nine terminals running a resting Claude Code and the window in front, the page and the GPU drop to under 1 % of CPU. The activity bars of a working agent no longer redraw the whole page on every frame.

**macOS is signed with the Ordinum Developer ID and notarized by Apple.** **The Windows installers are not signed with a code signing certificate yet**, so SmartScreen warns you before the first launch. In app updates are verified with the Cialai updater key on every system.

### What is new

* **Activity bars on the compositor.** The three bars on a card and in the AI bar animated their height, which recalculated the layout of the whole page on every frame while an agent worked. Each bar is now a fixed rounded clip with the colour sliding inside it, so the work stays on the compositor. Shape, colours and timing are the same.
* **Slower reads when nobody is using the app.** After a minute with no key, click, scroll or terminal output, CPU and memory are read every 10 seconds instead of every 2, plan usage every minute and the shared session list every 10 seconds. The first key, click or output, or a change of agent turn, restores the normal pace at once, so the end of turn and process exit notices arrive as before.
* **Cards redraw only when what they show changes.** CPU, memory, state and the job clock are compared as they are displayed, and the session list is saved and announced only when it changes.
* **Fewer disk reads for Claude Code sessions.** The session record that the metrics and the AI bar read every round comes from memory while the file is unchanged.
* **Coloured mark on the welcome screen.** The dark theme painted the Cialai mark white during onboarding. It now shows the official coloured mark.
* **Room above the mark on macOS.** The Cialai mark at the top of the sidebar touched the window edge. It now has the same 18 px of space as on Windows and Linux.
* **Android Brotos.** The computer opens their terminal in the system shell of the device and the pairing dialog names Android.

These numbers come from an isolated copy of the app on a Mac with nine terminals and an idle Claude Code in each, measured for two minutes per scenario with `top` before and after the change.

Broto has its own version, 0.2.1, and release tag `broto-v0.2.1`. Its Windows and Linux installers are separate from the Cialai host installers below. Visit https://cialai.com.br/broto for downloads. Connecting a Broto by QR needs Cialai 0.6.0 on the computer and on the phone and Broto 0.2.0.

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

The phone apps are unchanged in this preview. `Cialai_android_universal.apk` on the website stays at 0.7.0, and the iPhone app stays on build 21, on TestFlight and in App Store review.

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
