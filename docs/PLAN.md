# PLAN — problem, scope, features

## Problem

Mega-corporations do not need a browser fingerprint to recognize you; they
have a login. Once you sign into a Google, Microsoft or Meta account — even
once, even years ago, on a device you no longer use — those platforms mint
long-lived cookies that:

- identify you across their entire family of sites (Search, YouTube, Gmail,
  Maps, Bing, Outlook, Teams, LinkedIn, Facebook, Instagram, WhatsApp Web);
- show up on **third-party websites** through embeds, login buttons, and
  tracking pixels (`_fbp`, `_uetsid`, `_clck`, `NID`, `IDE`…), linking your
  browsing history to the same account;
- survive "clear cookies for this site" hygiene because they live on
  `accounts.google.com`, `login.live.com`, `facebook.com` — domains you rarely
  think to clean, not on the site you were visiting;
- are re-minted silently on the next visit if a session survives in another
  form (localStorage/IndexedDB, a synced browser profile, another tab).

Firefox's built-in protections (ETP strict, Total Cookie Protection, cookie
clearing on shutdown) help, but they are not targeted at *login persistence*
and they are not persistent about it: a session cookie with `Max-Age=1y` on a
never-visited-consciously domain stays, and a cleared cookie is re-issued the
next time you load a site with a Google font or Facebook Pixel.

## Goal

A Firefox extension that:

1. Detects **authentication and tracking cookies** belonging to a configurable
   set of mega-corporations, at the moment they are set and continuously while
   the browser runs;
2. Removes them immediately and keeps them removed (not a one-shot clear);
3. Clears the non-cookie session storage of those platforms where feasible;
4. Never breaks browsing for sites that don't require those logins — and when
   it must degrade, degrades visibly, never silently;
5. Optionally confines any intentional login to a disposable Firefox container;
6. Is itself privacy-clean: zero telemetry, zero network access, minimal
   permissions, inspectable rule data.

## Non-goals

- **Not an anti-fingerprinting tool.** We do not touch canvas/WebGL/font
  fingerprinting or IP. (Documented; recommend ETP strict / RFP / Tor alongside.)
- **Not a general cookie cleaner / consent manager.** Only known provider
  signatures; everything else is left to Firefox and the user.
- **Not an ad blocker.** Blocking pixel *requests* is an ad blocker's job
  (uBlock Origin pairs well); we delete the *state* they leave behind.
- **Not a login manager or password manager.** We actually make logging in
  harder; the "break glass" allow is a short-lived escape hatch.
- **Not a VPN / proxy.** IP-level identification is out of scope.

## Personas

- **Privacy-maximalist (primary).** Wants to be signed out of Google/MS/Meta
  everywhere, accepts that Drive/Teams/Facebook don't work logged in, uses
  containers for the rare exception. Wants zero network egress and a visible
  audit log.
- **Practical privacy user (secondary).** Wants to keep using the web normally
  but stop the silent cross-site tracking and accidental lingering sessions.
  Needs an allowlist / temporary allow and a non-scary onboarding that explains
  what breaks (e.g. YouTube comments, embedded Maps login, Teams).
- **Tinkerer / auditor (tertiary).** Reads `providers.json`, exports the
  removal log, contributes provider signatures, verifies the addon does what it
  claims (AMO review, source audit).

## Scope decisions (locked for v1)

| Decision | Choice | Why |
|---|---|---|
| Target | Firefox-family, MV3, AMO listed; **LibreWolf (desktop) and IronFox (Android) recommended** | Firefox MV3 keeps blocking `webRequest` (unlike Chrome) which we need for M2; containers are Firefox-only; LibreWolf honours `xpinstall.signatures.required=false`, so the unsigned add-on installs permanently from a file (Firefox Release/Beta block it); IronFox is the hardened Firefox fork for Android (add-on installation + unsigned installs are opt-in in its settings/about:config) |
| Chrome port | Not planned | No container API, no blocking webRequest in MV3, DNR rule caps |
| Default provider preset | **Core**: Google/Alphabet, Microsoft, Meta | The request's "big platforms"; extended set (Amazon, Apple, X, TikTok, LinkedIn*, Pinterest, Reddit, Snap, Yandex, Yahoo…) selectable in onboarding |
| \*LinkedIn | Separate toggle from Microsoft (it is a Microsoft company, but people want it separately) | Per-provider granularity |
| Default behaviour | Reactive delete + startup/sweep; **no blocking of navigation or login pages** | Non-destructive, simple to review; prevention lands in M2 |
| Data updates | Shipped with addon, no remote fetch | Zero-network invariant |
| Settings storage | `storage.local`; `storage.sync` opt-in only | Avoid surprising sync of privacy config |
| Language | English first; Serbian later if wanted | — |

## Feature list (MoSCoW)

### Must (M1 MVP)

- Provider knowledge base (`providers.json`) for Core preset: auth cookies,
  tracker cookies, third-party pixel cookies with `anyHost` scope, storage
  signatures.
- Cookie watcher: `cookies.onChanged` → synchronous rule match → queued
  `cookies.remove` with full cookie identity (partition-aware, container-aware).
- Startup + periodic sweep (`alarms`, default 5 min) + sweep on tab URL match,
  to catch cookies set while the event page was asleep.
- Popup: protection status, cookies found on the current tab's site (matched &
  removed today), "Clear now" button, per-provider toggle shortcut.
- Options: provider on/off, temporary allow (15 min, deadline persisted),
  permanent allowlist by provider and by site, log retention, export log JSON.
- Local audit log (ring buffer, default 500 entries, in `storage.local`):
  timestamp, provider, rule id, host, cookie name, partition, action.
- Onboarding: plain-language explanation + preset picker + "what will break".
- `web-ext lint` clean, zero network egress verified by test.

### Should (M2)

- Network-layer prevention: `webRequest.onHeadersReceived` strips `Set-Cookie`
  for matched cookies before the page ever sees them (requires host permission;
  Android Firefox does not support webRequest blocking — degrade to reactive).
- Re-set loop detection: per `(host, cookieName)` counter in a sliding window;
  above threshold mark as "fighting" → strip at network layer, badge warning.
- Storage cleanup: remove localStorage/IndexedDB for matched provider auth
  hosts via `browsingData.remove` restricted to hostnames + origin types, only
  when the user is not on that host in any tab.
- Export/import full config (JSON) for backup.
- "Kill session now": remove all matched cookies across all containers and
  partitions immediately.

### Could (M3)

- Container mode: dedicated `firefox-container-N` "MegaCorp throwaway";
  deliberate logins allowed only inside it; auto-delete container + its
  cookies on close via `contextualIdentities`.
- Extended provider preset + community-contributed signatures.
- Per-site rule exceptions ("never remove on this host" / "always remove here").
- Badge and toolbar states, notifications on fight/escalation.
- Serbian (Latin + Cyrillic) localization.

### Won't (v1)

- Any cloud sync, account, or remote rule feed.
- Cross-browser (Chrome/Edge/Safari).
- Blocking login pages or injecting anti-login UI into provider sites.
- Fingerprinting/anti-fingerprinting, VPN, ad blocking.

## UX outline

**Onboarding (3 screens):** what it does (logged out everywhere, tracking
cookies stripped) → pick preset (Core / Extended / custom) → what breaks and
the escape hatch (temporary allow / containers). Ends with a "run first sweep"
button showing how many cookies were removed.

**Popup (320 px):** header with shield state ("Protected · 3 platforms");
current tab host and what was removed/kept there; today's counters per provider;
buttons: `Kill session now`, `Allow <provider> for 15 min`, `Options`.

**Options:** tabs — Providers (toggle table with domains and last rule update),
Allowlist (temporary and permanent, with expiry), Log (table + export/clear),
Advanced (sweep interval, fight threshold, opt-in `storage.sync`, danger zone).

**Badge:** normal = none or count of removals this session; amber "temporary
allow active" with remaining minutes on hover; red "fighting" (M2).

## Success metrics (no telemetry — measured in tests and via user-visible log)

- Fixture suite: **zero** matched auth/tracker cookies survive more than one
  event-loop turn after being set, across all core providers, including
  partitioned (dFPI) cookies and containers.
- Sweep test: cookies planted while background is suspended are removed on next
  alarm/tab-match sweep.
- Non-interference: fixture pages without provider cookies see no removals;
  unrelated sites' cookies are never touched (asserted by corpus test).
- No network requests made by extension code path (asserted by static scan +
  integration test observing a local proxy with no hits).
- AMO lint 0 errors, reviewer notes prepared; no dangerous permissions in MVP
  beyond `cookies`, `storage`, `alarms`.
