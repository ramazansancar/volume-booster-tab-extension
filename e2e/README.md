# Browser tests

The E2E package has its own pnpm lockfile. Each alias in `package.json` pins a Playwright runner and its browser revisions. Use Node 22 and pnpm 10. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm --dir e2e install --ignore-workspace --frozen-lockfile --ignore-scripts
pnpm --dir e2e run browsers
pnpm --dir e2e test
pnpm --dir e2e run report
```

To run a historical version in PowerShell:

```powershell
$env:E2E_PLAYWRIGHT_VERSION = '1.48.2'
pnpm --dir e2e run browsers
pnpm --dir e2e test --project=installed-chrome-mv2
Remove-Item Env:E2E_PLAYWRIGHT_VERSION
```

Use `pnpm --dir e2e test --list` to see the projects and cases selected for a version. On Linux the browser installer accepts `--with-deps`. Each HTML report is saved under `e2e/playwright-report/<version>/`. Failed cases retain traces and screenshots.

## Coverage

| Project | What runs |
| --- | --- |
| Installed Chromium packages | A fresh persistent profile loads the shipped extension. Tests drive its popup and options against the browser's actual background, storage, content scripts, tabs, toolbar badge and cross-origin frames. The current runner loads the Chrome, Edge and Opera MV3 distributions in bundled Chromium. Version 1.48.2 also exercises the Chrome MV2 background page. |
| Chromium, Firefox and WebKit engine projects | The built popup, options, background and content scripts run in real browser engines. A small test adapter supplies WebExtension messaging and storage. The cases cover preferences, import rejection and confirmation, export, sender checks, permissions and safe text rendering. |
| Audio | A local PCM WAV exercises playback, deferred attachment, removal and reuse. A calibrated stereo buffer drives the packaged audio graph to measure gain, EQ, balance, mono, bypass and limiting. The encrypted-event case covers the wait for keys. Linux CI runs the audio tests for every supported engine. The Windows WebKit port skips audio-dependent cases when the Web Audio API is absent. |

Firefox MV3 engine coverage begins at Firefox 109. Older Firefox rows exercise MV2. Chromium MV2 engine coverage ends at Playwright 1.54. WebKit coverage starts at 16.4 and uses the Safari MV3 distribution. Native Firefox installation, the converted Safari app, commercial DRM playback and a successful user-authorized toolbar capture require separate browser checks.

The workflow labels each row with its browser generations. One job builds all seven distributions and installs both lockfiles. Browser jobs download that run's build and runner dependencies and run in matching images. Firefox validation reuses the same build and regenerates only the strict variant's manifest. [CI matrix](../.github/workflows/ci.yml)

Playwright 1.64.1 covers Chromium 156 and Firefox 157. Version 1.65.1 advances both to 159. The matrix keeps both generations to catch changes in media playback and extension behavior. Other historical rows cover manifest support transitions, Firefox ESR generations and the oldest supported engines.

## Encrypted playback

The local server plays a six-second encrypted Opus tone through Media Source Extensions. The tests use the browser's Encrypted Media Extensions API to request a temporary Clear Key license. They check the key ID, the media route while the key is missing, the outcome of a malformed license, and continued playback after a valid license. These cases run offline in the current Firefox MV2/MV3 engine projects and the installed Chromium MV2 (1.48.2) and MV3 (current) projects. Widevine, PlayReady and FairPlay require their own licensed content and supported browser environments.

`media/clearkey.webm` is a generated 440 Hz tone. To reproduce it using FFmpeg and Shaka Packager, run these commands from the E2E directory. The key below belongs to this fixture.

```sh
ffmpeg -f lavfi -i sine=frequency=440:sample_rate=48000:duration=6 -c:a libopus -b:a 16k tone.webm
packager in=tone.webm,stream=audio,output=media/clearkey.webm --enable_raw_key_encryption --clear_lead 0 --keys label=:key_id=102030405060708090a0b0c0d0e0f000:key=00112233445566778899aabbccddeeff
```

## Public player checks

Select **Run workflow → Also test public YouTube, Twitch and Kick playback** in CI to run three additional cases on the current installed Chrome MV3 project. The default sources are the YouTube video `aqz-KE-bpKQ` (Big Buck Bunny), Twitch channel `dashducks` and Kick channel `24-7-music`. All three inputs are editable. For a local run in PowerShell:

```powershell
$env:E2E_LIVE_PLAYERS = '1'
pnpm --dir e2e test --project=live-players
Remove-Item Env:E2E_LIVE_PLAYERS
```

Override sources with `E2E_YOUTUBE_VIDEO`, `E2E_TWITCH_CHANNEL` or `E2E_KICK_CHANNEL`. Each test embeds the official player, waits for actual playback, then verifies that playback advances with the extension set to 150% and again with bypass enabled. Offline channels, blocked embeds, consent prompts and network failures can prevent the baseline playback step. These checks exercise public player compatibility. The local Clear Key cases independently verify encrypted playback.
