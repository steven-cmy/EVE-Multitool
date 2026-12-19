# EVE helper

A small program that follows your EVE **Gamelogs** folder and passes the combat lines to the live
combat tool in your browser. It runs on the computer where you play and talks to the browser on
that same computer only.

You do not need it with Chrome or Edge: the live page can read the Gamelogs folder directly. Use the
helper for Firefox, Safari and other browsers.

## What it reads and sends

- It reads only the session files in the Gamelogs folder (`YYYYMMDD_HHMMSS[_id].txt`) written in the
  last 30 minutes, and only the lines of the categories `combat`, `bounty` and `notify`. Chat and
  everything else is never read or forwarded.
- Lines go only to your own browser, over a WebSocket on `127.0.0.1`. The program does not connect to
  the internet and does not listen on any other address.
- The page parses the lines itself. If you share to a team room, only per-second totals are uploaded
  (damage per target, repairs, control), never the raw lines; you can also hide target names.
- The last 8 MB of lines are kept in memory so a page that reconnects can catch up. Nothing is
  written to disk except a small settings file (pairing token, web page address).

## Which way to connect

| Browser | How |
| --- | --- |
| Chrome, Edge | No helper needed: the live page asks for the Gamelogs folder. The tab must stay open. |
| Firefox and others that allow it | Start the helper, open the link it prints. The website page connects to `ws://127.0.0.1`. The browser may ask for permission to reach devices on this computer: allow it. |
| Safari, or when the browser blocks the above | Open `http://127.0.0.1:47821/` (printed by the helper). This page is served by the helper itself and does the parsing and uploading; open the team view in another tab. Release builds include this page. |

## License

GPL-3.0-only. Release archives include `LICENSE`, `NOTICE` and the third-party notices.

## Run

```
eve-helper --site https://your.site.example/path --backend https://api.your.site.example
```

- `--site` is the address of the web page; the helper prints (and opens) a link ending in
  `#helper=<port>.<token>`. The page stores the pairing and removes it from the address bar.
  The address is saved for next time.
- `--backend` is the team-room service, used by the local capture page. Saved for next time.
- `--dir <path>` points to the Gamelogs folder and is remembered for the next start. Without it the
  helper uses the first folder that exists of: `<Documents>/EVE/logs/Gamelogs` (Windows, macOS, Linux),
  the older macOS location under `~/Library/Application Support/EVE Online/p_drive/User/My Documents/`,
  and the Steam Proton prefix (`.../steamapps/compatdata/8500/pfx/drive_c/users/steamuser/My Documents/`,
  also the Flatpak Steam folder). Other Wine setups: pass the folder with `--dir`.
- `--port <n>` (default 47821), `--origin <url>` (extra allowed page origin), `--no-open`,
  `--reset-token`.

Keep the helper running while you play. Press Ctrl+C to stop.

## How it is protected

- Listens on `127.0.0.1` only.
- The `Host` header must be this loopback address (stops DNS rebinding).
- WebSocket connections need the pairing token (random, created on first run, stored in the user's
  settings folder) and an `Origin` that is this address or an origin you allowed.
- The token travels in the address fragment (`#...`), which browsers never send to any server.

## Protocol

JSON text frames on `ws://127.0.0.1:<port>/ws?token=<token>`:

- server: `{"type":"hello","v":1,"app":"eve-helper","version":"...","session":"..."}`
- client: `{"type":"resume","after":N}`: the last sequence number already received (0 for none).
  The server closes the connection if it is not sent within 5 seconds.
- server: `{"type":"gap","oldest":N}` if lines after `after` were already dropped.
- server: `{"type":"header","file":"...","lines":[...]}`: the session file's header, once per file.
- server: `{"type":"lines","file":"...","from":N,"lines":[...]}`: line `i` has sequence `N + i`.

`session` changes when the helper restarts; sequence numbers then begin again.

## Download and verify

Each release has the archives for Windows (zip), macOS (Apple silicon and Intel) and Linux (tar.gz)
and a `SHA256SUMS` file. Check the download:

```
# Linux / macOS
shasum -a 256 -c SHA256SUMS --ignore-missing
# Windows (PowerShell): compare the output with the line in SHA256SUMS
Get-FileHash eve-helper-windows-x64.zip -Algorithm SHA256
```

If the release also has `SHA256SUMS.sig` or `SHA256SUMS.asc`, verify it as described under
"Signing" below.

### Unsigned builds

Builds are currently **not signed**, so the operating system warns on first start:

- Windows SmartScreen: "More info", then "Run anyway".
- macOS Gatekeeper: after unpacking run `xattr -d com.apple.quarantine eve-helper`, or open System
  Settings, Privacy & Security, and choose "Open Anyway". Then `chmod +x eve-helper` if needed.
- Linux: `chmod +x eve-helper`.

## Build from source

```
npm ci && npm run build:capture            # in the repository root: builds the capture page into dist-capture/
cp -r dist-capture/. helper/capture/       # embed it (skip to build without the capture page)
cd helper && cargo build --release
```

Without the second step the program still works; the local capture page then only shows an
information page. Tests: `cargo test` in `helper/`.

## Signing

Signing makes the system warnings go away (Windows, macOS) and lets people verify who built the
file. It needs certificates or keys that belong to the publisher. **Never commit them or put them in
the repository, logs or documentation.** In CI they are repository secrets, decoded to a temporary
file or keychain during the job and deleted at the end. Sign before computing the SHA-256 values so
the checksums match the files people download.

### Windows (Authenticode)

1. Get a code-signing certificate (an EV certificate gets SmartScreen's trust at once; other
   certificates build reputation over time), or use a cloud signing service (for example Azure
   Trusted Signing).
2. Store the certificate as a base64 secret (for example `WINDOWS_CERT_PFX`) and its password as
   `WINDOWS_CERT_PASSWORD`.
3. In the Windows job, after the build and before packaging:
   ```
   signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /f cert.pfx /p <password> eve-helper.exe
   signtool verify /pa eve-helper.exe
   ```
   Always use a trusted RFC 3161 timestamp server so the signature stays valid after the
   certificate expires.

### macOS (Developer ID and notarization)

1. Join the Apple Developer Program and create a "Developer ID Application" certificate. Export it as
   `.p12`; store it base64-encoded with its password, plus an app-specific password and the team
   id, as secrets (for example `MACOS_CERT_P12`, `MACOS_CERT_PASSWORD`, `APPLE_ID`,
   `APPLE_TEAM_ID`, `APPLE_APP_PASSWORD`).
2. In the macOS job, create a temporary keychain, import the certificate, then sign with the
   hardened runtime and a secure timestamp:
   ```
   codesign --force --options runtime --timestamp --sign "Developer ID Application: <name> (<team id>)" eve-helper
   ```
   For one file that runs on both chips, build both targets and join them with `lipo -create`.
3. Notarize the archive and wait for the result:
   ```
   ditto -c -k --keepParent eve-helper-macos.zip ...   # or the tar.gz you ship
   xcrun notarytool submit eve-helper-macos.zip --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_APP_PASSWORD" --wait
   ```
   A bare command-line binary cannot be stapled; Gatekeeper checks the notarization online. To
   staple, ship a `.dmg` or `.pkg` instead.

### Linux and the checksum file

Operating systems do not check signatures on Linux binaries, so sign the checksum file instead,
for every platform: with GnuPG, `gpg --armor --detach-sign SHA256SUMS` (key and passphrase in
secrets, public key published in the repository or on the maintainer's profile), or keyless with
Sigstore, `cosign sign-blob --yes SHA256SUMS --bundle SHA256SUMS.sigstore.json` (the CI job's
identity is the signer). Verify with `gpg --verify SHA256SUMS.asc SHA256SUMS` or
`cosign verify-blob --bundle SHA256SUMS.sigstore.json SHA256SUMS --certificate-identity-regexp ... --certificate-oidc-issuer https://token.actions.githubusercontent.com`.

### Adding it to CI

In `.github/workflows/helper.yml`, add the signing steps to the matching `build` matrix entry
(guarded by `if: runner.os == 'Windows'` and so on), before the "Package" steps, and the checksum
signature to the `release` job after "Checksums file". Keep every secret in the repository's
Settings, Secrets; do not echo them.
