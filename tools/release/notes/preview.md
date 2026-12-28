## Cialai {{version}} preview

An agent that closes its turn and leaves a command running in the background now shows as working, and the delivery is announced when everything ends. A button in the top bar mutes every alert. On Windows, when the antivirus blocks the connection component, the app says what happened and how to fix it.

**macOS is signed with the Ordinum Developer ID and notarized by Apple.** **The Windows installers are not signed with a code signing certificate yet**, so SmartScreen warns you before the first launch. In app updates are verified with the Cialai updater key on every system.

### What is new

* **Background work.** A command that Claude Code or Codex left running keeps the arc on the chip. The check and the delivered sound wait for the end. A server left open stops counting within seconds.
* **Awake until the end.** The computer does not sleep while that command is alive, for up to 4 hours, even with nothing written to the terminal.
* **Mute in one click.** A button next to the theme switches off the sound of every alert and cuts the one that is playing. Switching it on brings back the volume and the choices you had. It is the same switch as in Preferences.
* **Blocked connection notice.** If the antivirus removes the connection component, the Pair phone sheet explains it, lists the steps and opens Windows Security. Once the file is back, Cialai reconnects by itself.
* **Files with a name.** On Windows, the connection component shows Cialai, Ordinum and the version in Properties and in Protection history.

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

The phone apps are unchanged in this preview. `Cialai_android_universal.apk` on the website stays at 0.8.0, and the iPhone app stays on build 22, the one sent to TestFlight and to App Store review. The phone page comes from the computer, so it already shows background work.

### Install

**macOS.** Open the DMG, drag Cialai to Applications, then open it and click Open on the first launch.

**Windows.** Run the setup or the MSI. On the SmartScreen warning click More info, then Run anyway. If the antivirus quarantines `cialai-tunnel.exe`, check that the installer matches `SHA256SUMS` and restore the file in Protection history.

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
