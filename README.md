# MegaCorp Logout

**Status: M1 MVP implemented.** Working Firefox MV3 extension (rules engine,
background watcher/sweep, popup, options, onboarding, provider DB for 12
platforms), 86 unit tests passing, static gates clean, `web-ext lint` clean,
and verified to install and initialize in Firefox 160. The live-Firefox
integration harness from `docs/TESTING.md` is the next implementation step.

## Screenshots

<p align="center">
  <img src="docs/screenshots/popup.png" width="300" alt="Popup: protection status, today's removals, this site, kill session, per-platform switches, and the Scan for logins toggle" />
  <img src="docs/screenshots/onboarding.png" width="440" alt="Onboarding: preset picker and what will change" />
</p>

<p align="center"><sub>Popup (left) and first-run onboarding (right).</sub></p>

<details>
<summary><strong>Options page</strong> — platform table, temporary allows, allowed sites, local removal log, advanced settings</summary>

<img src="docs/screenshots/options.png" width="760" alt="Options: platform table, temporary allows, allowed sites, local removal log, advanced settings" />

</details>

Regenerate them with `npm run screenshots` (renders the real UI pages against a mock browser API in headless Chromium).

## Install

[![Install MegaCorp Logout for LibreWolf / Firefox](docs/install-button.svg)](https://github.com/activatethefud/megacorp-logout/releases/latest/download/megacorp-logout.xpi)
[![Install from file](docs/install-file-button.svg)](https://github.com/activatethefud/megacorp-logout/raw/main/dist/megacorp-logout.xpi)

**→ [Download the latest release `.xpi`](https://github.com/activatethefud/megacorp-logout/releases/latest/download/megacorp-logout.xpi)** · **→ [Download `dist/megacorp-logout.xpi` from the repo](https://github.com/activatethefud/megacorp-logout/raw/main/dist/megacorp-logout.xpi)** (Firefox-family 142+: LibreWolf, Firefox ESR/Developer Edition/Nightly)

The same `megacorp-logout.xpi` file is shipped in two places so it can be installed from a file: it is tracked in the repo at [`dist/megacorp-logout.xpi`](dist/megacorp-logout.xpi) and attached to every GitHub release.

> [!TIP]
> **Recommended browsers: [LibreWolf](https://librewolf.net/) on desktop and [IronFox](https://ironfoxoss.org/) on Android.**
> Both are privacy- and security-hardened Firefox forks (telemetry removed, tracking protection tuned for privacy) that let you install an unsigned add-on from a file — unlike standard Firefox Release/Beta, which block unsigned add-ons with no override.
> - **LibreWolf (desktop)** honours `xpinstall.signatures.required = false`, so this unsigned `.xpi` installs from a file and stays across restarts. Current LibreWolf releases track Firefox (162.x at the time of writing), well above this add-on's Firefox 142 minimum.
> - **IronFox (Android)** is a hardened Firefox fork for Android based on Fenix/GeckoView. Add-on installation is off by default: enable **Settings → IronFox → IronFox settings → Security → Allow installation of add-ons**. IronFox is built without Mozilla's `MOZ_REQUIRE_SIGNING` enforcement and allows unsigned installation via `xpinstall.signatures.required = false` in `about:config` — but the IronFox maintainers leave unsigned installation disabled by default and do not recommend it, so do it at your own risk.
>
> If you care about the goals of this project, LibreWolf (desktop) and IronFox (Android) are the browsers this add-on is meant for.

### Install in LibreWolf (desktop, recommended)

1. Download `megacorp-logout.xpi` (either link above; right-click → *Save Link As…* if your browser tries to preview it).
2. In LibreWolf, open `about:config` and set `xpinstall.signatures.required` to `false`.
3. Restart LibreWolf so the preference is picked up.
4. Open `about:addons` → gear icon → **Install Add-on From File…** → choose `megacorp-logout.xpi` (or drag the file into the LibreWolf window).
5. The add-on stays installed across restarts and keeps working after browser updates.

> [!NOTE]
> `xpinstall.signatures.required = false` disables Mozilla's add-on signature check for *all* add-ons in that profile, so only install `.xpi` files from sources you trust. LibreWolf maintainers confirm this install path in [issue #2017](https://codeberg.org/librewolf/issues/issues/2017) and [issue #1714](https://codeberg.org/librewolf/issues/issues/1714); standard Firefox Release/Beta ignore that preference.

### Install in IronFox (Android, recommended)

1. Download `megacorp-logout.xpi` on the phone (either link above; Chrome or your file manager is fine).
2. In IronFox, open **Settings → IronFox → IronFox settings → Security** and enable **Allow installation of add-ons**.
3. Unsigned add-ons are still blocked by default even after that toggle: open `about:config` in IronFox and set `xpinstall.signatures.required` to `false` (IronFox ships with `MOZ_REQUIRE_SIGNING` disabled precisely so this preference can be honoured, at your own risk).
4. Open the downloaded `.xpi` with IronFox (in your file manager: long-press → Open with → IronFox; or open the download link in IronFox) and confirm the install prompt.
5. If IronFox refuses the download origin, add it to the allowed-install sources in `about:config` via the `xpinstall.whitelist.add.*` preferences (see IronFox's `ironfox.cfg`), or wait for the AMO-signed release.

> [!NOTE]
> IronFox is deliberately conservative about add-ons: the maintainers state that installation is disabled by default out of privacy/security concern and that unsigned add-ons are not recommended. Enabling it lowers that guard for *all* add-ons in the browser, so only install `.xpi` files you trust. Once this add-on is signed through AMO, installing it in IronFox is a single toggle with no unsigned workaround.

### Install in Firefox (ESR / Developer Edition / Nightly)

> [!WARNING]
> **Unsigned add-on — persistent installation in Firefox requires Firefox ESR or a Developer/Nightly build.**
> MegaCorp Logout is **not signed by Mozilla** yet. Firefox Release and Beta refuse to install unsigned add-ons persistently and provide **no preference to override this**. To install this `.xpi` from a file and keep it across restarts in Firefox, you need one of:
> - **Firefox ESR** — a version ≥ 142 (current ESR is 153.x), with `xpinstall.signatures.required` set to `false` in `about:config`;
> - **Firefox Developer Edition** or **Firefox Nightly**, with `xpinstall.signatures.required` set to `false` in `about:config`;
> - an unbranded Firefox build, which exposes the same preference.
>
> On standard Firefox Release (and Beta) the only option is a **temporary load** through `about:debugging`, which is removed when Firefox restarts. This matches Mozilla's extension-signing policy: Release and Beta have no signature override; ESR, Developer Edition and Nightly expose `xpinstall.signatures.required`.

1. Download `megacorp-logout.xpi`.
2. **Firefox ESR ≥ 142, Developer Edition or Nightly:** set `xpinstall.signatures.required` to `false` in `about:config`, then open `about:addons` → gear icon → **Install Add-on From File…** (or drag the `.xpi` into the Firefox window). It stays installed across restarts. (Plain Beta does not allow this — only ESR, Developer Edition, Nightly and unbranded builds do.)
3. **Standard Firefox (Release or Beta):** open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select the `.xpi`. It works until Firefox is restarted, because the add-on is not signed.
4. Once the add-on is signed through AMO, regular Firefox can install the file persistently as well; the install button will then point at the signed AMO listing.

- Build it yourself: `./scripts/build-xpi.sh` → `dist/megacorp-logout.xpi`.

A Firefox extension (Manifest V3) that keeps the user *permanently signed out*
of the big platforms (Google/Alphabet, Microsoft, Meta, and friends) and strips
their tracking cookies, so that visiting any site does not leave a pile of
authenticated, cross-site, mega-corp identifiers sitting in the browser.

Working name: **MegaCorp Logout** (slug `megacorp-logout`). Rename freely before
the first release — the AMO id in `manifest.json` is the only thing that has to
be decided once.

## One-paragraph pitch

Logins are the strongest identity anchors mega-corps have: a Google session
follows you into YouTube, Maps embeds and "Sign in with Google" buttons; a Meta
session follows you into every site with a Pixel; a Microsoft session links
Outlook, Bing, Teams and LinkedIn. MegaCorp Logout watches every cookie the
browser receives, matches it against a versioned, data-driven provider
knowledge base (auth + tracker signatures), and deletes matching cookies the
instant they appear — at the network layer where possible, reactively when not
— with a manual "break glass" allowlist for the rare case where you actually
need to sign in. It also clears the local-storage/IndexedDB tokens that
single-page apps use to remember sessions, and (optional mode) confines any
deliberate login to a throwaway Firefox container.

## Documents

| File | What it answers |
|---|---|
| [`docs/PLAN.md`](docs/PLAN.md) | Problem, users, scope, features (MoSCoW), UX, success metrics |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Components, permissions, event flows, removal algorithm, Firefox-specific constraints |
| [`docs/PROVIDERS.md`](docs/PROVIDERS.md) | Knowledge-base schema and the seed provider/cookie signature list |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Milestones M0–M4 with acceptance criteria |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | What this protects, what it does **not**, known failure modes and arms race |
| [`docs/TESTING.md`](docs/TESTING.md) | Test plan: levels, BiDi harness + fixture server, unit/replay/integration case catalog, static gates, manual checklist, CI |
| [`AGENTS.md`](AGENTS.md) | Map + invariants for whoever (human or agent) touches this next |

## Quick start

```sh
npm test                 # 84 unit tests (node --test): engine, decision, core, providers lint
npm run gate:network     # static gates: no network APIs, manifest snapshot, no inline scripts
npx web-ext lint --source-dir .
npx web-ext run          # load the extension in Firefox
```

No runtime dependencies, no bundler: plain ES modules. Test-only implementation
plan (replay captures, BiDi integration harness, manual checklist) is in
[`docs/TESTING.md`](docs/TESTING.md).

## Repository layout

```
manifest.json              Firefox MV3 manifest (background: scripts, not service_worker)
src/
  background/              event page: index.js (listeners) + core.js (watcher, sweep, state, messages) + store.js
  rules/                   pure, dependency-free rule engine: patterns, hosts, schema, engine, decision, identity, log, settings, queue
  data/providers.json      versioned provider knowledge base (shipped, no remote fetch): Google, Microsoft, Meta + 9 extended
  popup/                   toolbar popup: status, counters, site info, kill session, temp allow, provider toggles
  options/                 platform toggles/allow, allowlisted sites, log viewer + export, advanced settings
  onboarding/              first-run explanation + preset picker + first sweep
  ui/common.css            shared styles (light/dark)
icons/                     PNG icons (generated by tools/make-icons.mjs)
tools/make-icons.mjs       zero-dependency PNG icon generator
tests/
  unit/                    node --test: rule engine, decision truth table, engine, settings, log, queue, core (fake-browser flows), providers lint
  scripts/gate-network.mjs static gates (G1/G2/G3/G7 subset)
  replay/, integration/, fixtures/   planned — see docs/TESTING.md
docs/                      spec, architecture, providers, roadmap, threat model, test plan
```

## Non-negotiables (the short version)

- **Zero telemetry, zero network calls.** The provider DB ships with the addon
  and updates with it; there is no "phone home", not even for DB updates.
- **Removal uses the exact cookie identity** (`domain`, `path`, `name`,
  `firstPartyDomain`, `partitionKey`, `storeId`) — never `browsingData.remove`
  with a blanket domain, which would nuke other partitions and containers.
- **Nothing is removed that is not matched** by the provider knowledge base;
  a miss must degrade gracefully (site still works, maybe still logged in),
  never break unrelated sites.
- **Every removal is auditable locally**: the user can see what was removed,
  from which host, and why (rule id).

## What is not implemented yet (M2/M3 + test harness)

- Network-layer `Set-Cookie` stripping, fight-loop escalation to header
  stripping, localStorage/IndexedDB cleanup, config import/export (M2).
- Container mode UI + auto-purge (decision logic and settings exist; M3).
- Tab-URL-match sweep, replay captures/fixtures, BiDi integration suite,
  manual real-site checklist run (docs/TESTING.md).
- Provider signatures are the documented seed lists and still need live-capture
  verification (`docs/PROVIDERS.md`).
