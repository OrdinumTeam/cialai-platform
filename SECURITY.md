# Security Policy

## Supported versions

Cialai has no supported stable release yet. Preview builds are published on cialai.com.br and the repository contains preparation for version 1.0.0. Security fixes are applied to the current `main` branch while release support is being defined.

## Reporting a vulnerability

Security contact: **TO BE CONFIRMED BEFORE PUBLICATION**

Until the dedicated contact is confirmed, use GitHub private vulnerability reporting when it is enabled for this repository. If it is unavailable, contact an Ordinum maintainer through a private channel listed on their GitHub profile and ask for a secure reporting route.

Do not disclose a vulnerability in a public issue. Do not include credentials, pairing QR payloads, device tokens, private files or unredacted logs in any report.

Please include:

- The affected revision and platform
- A concise description of the impact
- Reproduction steps using test data
- Sanitized logs or screenshots
- Any suggested mitigation

Do not test against another person's device or computer, and do not attack the public Tor network or STUN servers. Use devices, networks and accounts you are authorized to control.

## Response expectations

The acknowledgment target and remediation timeline are **TO BE CONFIRMED BEFORE PUBLICATION**. The project will not advertise an unverified deadline. A maintainer will confirm a private communication path before requesting additional evidence.

## Scope notes

Cialai handles terminal input, terminal output and project files across paired devices. Reports involving authentication, pairing replay, device isolation, local proxy access, bridge command authorization, update signatures or secret storage are especially important.

## Connectivity threat model

Since the 0.2.0 preview the computer and the phone connect without any server run by the user, by Ordinum or by the project. The summary below lists what the design protects and what it does not.

| Asset or threat | Design |
| --- | --- |
| Device identity | Each computer and each phone has its own Ed25519 key. The phone pins the desktop key carried in the pairing QR code |
| Traffic between devices | Every session uses mutual TLS 1.3, on the direct QUIC path and inside the Tor network. Tor relays and STUN servers never see terminal content |
| Unpaired devices | A key that is not registered gets a restricted session that only reaches `POST /pair`, only while a pairing code is active, with at most four such sessions living 60 seconds each |
| Pairing code theft | The `CIALAI2.` QR rotates every 90 seconds, expires after 600 seconds, carries a one time secret, allows 5 attempts per minute and locks after 10 wrong secrets. Approval by code on the computer is on by default: each new phone waits until the person compares the four digit code shown on both screens and authorizes it on the computer. It can be turned off in Preferences, and computers that had it off before this default turn it on once |
| Device credentials | One `cdt1` token per phone, stored as a hash on the computer and in secure storage on the phone, rotated every 30 days. The browser page never receives it |
| Lost or stolen phone | Revocation on the computer closes the phone sessions on both transports and the bridge closes its sockets with code 4401 |
| Local network exposure | The direct listener accepts only mutual TLS sessions. The DNS-SD `_cialai._udp` announcement uses a name derived from the key fingerprint and never the computer name |
| Location privacy | Not provided. The desktop onion service is single hop and non anonymous; it exists for reachability, not to hide the computer |
| Availability | Not guaranteed. The computer must be on with Cialai open, networks that block both Tor and UDP leave no path, and the Tor backup is slower than a direct connection |

## Pairing QR as a link

The pairing QR can also carry a link: `https://cialai.com.br/p#` followed by the same `CIALAI2.` payload. Pointing the phone camera at it opens the Cialai app, version 0.8.0 or newer, which takes the payload from the link and follows the usual pairing. Since 0.8.0 the computer shows the link by default: pointed at the plain text QR, the iPhone camera offers to search the whole code on Google, and one tap would send the secret, the onion address and the IP addresses to the search engine. For an app 0.7 or older, which only reads the plain text, the dialog offers My app does not recognize this QR, which goes back to the plain text QR while the dialog is open. The Broto window does the same with the `/b` path and its `CIALAIQ1.` payload, starting with the next Broto release, with the same way back to the plain text QR.

| Control | Design |
| --- | --- |
| Verified link | The iPhone app declares `applinks:cialai.com.br` and the Android app an `https` intent filter with `autoVerify` for `/p` and `/b` only. A verified link opens only the app that owns the domain. The custom `cialai` scheme is still never read |
| Payload kept off servers | The payload goes after the `#`, a part of the address that browsers never send in any request. The app never opens or queries the address; it only reads the payload from the text |
| A link never pairs by itself | The app always stops at the confirmation screen, which shows the computer name, says the request came from a link and asks to continue only in front of the computer that shows the QR. With the app locked, biometrics come first. A link that arrives during another pairing is ignored |
| Website in the trusted base | For a person who does not have the app yet, the system opens the `/p` page on cialai.com.br, which leads to the store. That page is static, loads no analytics and no third party resource, carries its own content security policy and removes the fragment from the address bar on load. Before this feature no server took part in pairing; now the website does, for people without the app. People with the app never load the page |

What remains, from the threat table in `docs/arquitetura/18-abas-som-e-qr-como-link.md`:

| Threat | Response | Residual risk |
| --- | --- | --- |
| Another app registers the same link | On iPhone and on Android 12 or newer the system opens only the verified owner | Android 8 to 11 may show a list of apps. The secret is single use and only one device wins the pairing |
| A pairing link sent by message to trick someone | Mandatory confirmation screen with the computer name and the origin of the request, and approval by code on the computer | The person can still confirm on the phone, so approval on the computer is the last check |
| Website altered by an attacker | Static page, no third parties, content security policy | People without the app trust the website when they scan the QR |
| Payload in the browser history | The fragment leaves the address bar at once. The code rotates every 90 seconds and expires after 600 seconds. Approval by code is on by default | Removing the fragment from the address bar does not remove it from history. A review on 20 December 2026 found the full address in the Chromium history and session files and in the Performance API of Chromium and WebKit. The secret expires in ten minutes, but the onion address, the IP addresses, the name and the public key of the computer stay in the browser of whoever opened the page without the app, and reach that browser account when history sync is on |
| Third party QR reader that sends what it reads to its own server | Outside Cialai's reach. Single use, the deadline and approval by code still apply | Such a reader sees the payload. The system camera does not do this |
| System camera in front of the plain text QR | The dialog opens on the link since 0.8.0. In plain text mode it tells the person to scan with the app reader, not the system camera | A person who goes back to the plain text QR for an old app and points the iPhone camera at it still gets the offer to search the code on Google, and one tap sends the payload to the search engine |
| Error page with analytics | The error pages remove any fragment that starts with `CIALAI` before loading analytics, and each publication checks that the `/p` page exists | None, as long as the check runs |

The Tor Expert Bundle, tor-android and Tor.framework are third party components. Vulnerabilities in Tor or in other upstream components should also be reported to their maintainers when appropriate, after coordinating disclosure for any Cialai specific impact.

The Headscale mode of the 0.1.x previews remains in the repository only as inert code until device validation of the new connectivity. `infra/headscale` is kept as history and is not part of the product path.

## Broto security scope

Broto is a remote access agent running under the local account. Treat its pairing
code and credentials as secrets. The host authorizes each Broto independently;
a phone pairing does not grant Broto permissions. Revocation must close active
connections. A paired host can exercise only the local capability ceiling.
Read-only access still exposes file contents and metadata. Command execution
runs with the full rights of the service account, administrator or root
included when Broto is installed on such an account. Restrict project roots
to what the host should reach.

The local control socket belongs to the service user and must not be exposed
over TCP. Local administrators and processes running under that user remain
outside this isolation boundary. Pausing blocks new operations; it does not
undo completed writes. Disconnecting removes the relationship and must stop
remote access. Audit records must omit pairing codes, tokens and file contents.
MCP tools inherit the same permission checks and require host authorization.

Broto release manifests require a separate minisign key. Installers verify the
signed manifest before copying files, reject unknown payload files and require
codesign plus Gatekeeper assessment on macOS. Windows builds currently have no
Authenticode signature and can trigger SmartScreen. A verified release identity
does not make remote commands safe. No cross-platform service installation,
notarized release, automatic updater or soak result is claimed by local fixtures.
