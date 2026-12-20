# AGENTS.md

For whoever changes this repo next — a person or an agent. `README.md` explains
the product; this file is the map, the invariants, and the failure modes that
will bite if you don't read the docs first.

## Current state

**M1 MVP implemented.** Code lives in `src/`, unit tests in `tests/unit/`
(84 passing), static gates in `tests/scripts/gate-network.mjs`, `web-ext lint`
clean. Verified installing/initializing in Firefox 160 headless. Next: M0/M1
live-Firefox fixture harness (`docs/TESTING.md`), live-capture verification of
provider signatures, then M2 (`docs/ROADMAP.md`).

## Map

| Path | What it is |
|---|---|
| `README.md` | pitch, doc index, layout, non-negotiables, what is not implemented yet |
| `manifest.json` | Firefox MV3 manifest: `cookies`, `storage`, `alarms`, `activeTab`; module event page |
| `src/rules/` | pure engine: `patterns` (exact/glob/`re:`), `hosts` (dot-boundary suffixes), `schema` (validates DB, isolates bad providers), `engine` (`buildEngine().match`), `decision` (`decide()` ordering), `identity` (`cookieToRemoveDetails` preserving `firstPartyDomain`/`partitionKey`/`storeId`), `log`, `settings`, `queue` |
| `src/data/providers.json` | 12 providers (core: google, microsoft, meta; extended: amazon, apple, x, tiktok, linkedin, reddit, pinterest, yandex, yahoo) — seed signatures awaiting live-capture verification |
| `src/background/` | `index.js`: synchronous listener registration + wakes; `core.js`: init, cookie watcher, queue, fight counter, sweep, kill session, temp/permanent/site allows, log, counters, message API; `store.js`: local/session storage + the single packaged-DB `fetch` |
| `src/popup/` | status pill, session counters, site context + recent removals, kill session, sweep, temp allow, provider toggles, pause |
| `src/options/` | provider enable/allow table, temp allows, allowed sites, log viewer/export/clear, interval, aggressive, kill switch |
| `src/onboarding/` | opens on install; preset picker (core / core+extended), first sweep, result |
| `src/ui/common.css` | shared light/dark styles |
| `icons/`, `tools/make-icons.mjs` | generated PNG icons (zero-dep PNG encoder) |
| `tests/unit/` | 84 tests: hosts, patterns, schema, engine, decision truth table, identity, settings, log, queue, core flows (fake browser), provider DB lint (anyHost name allowlist) |
| `tests/scripts/gate-network.mjs` | G1/G2/G3/G7: no network APIs/remote URLs, fetch allowlist, manifest permission snapshot, no inline scripts, version sync |
| `docs/PLAN.md` | problem, personas, scope/non-goals, feature priorities, UX |
| `docs/ARCHITECTURE.md` | components, manifest permissions, event flows, removal algorithm, Firefox/MV3 constraints |
| `docs/PROVIDERS.md` | knowledge-base schema + seed cookie signatures per platform |
| `docs/ROADMAP.md` | milestones M0–M4, acceptance criteria, effort |
| `docs/THREAT_MODEL.md` | guarantees, non-guarantees, failure modes, arms race |
| `docs/TESTING.md` | unit + fixture + live-Firefox integration tests |

## Invariants (do not break)

1. **Zero network egress from the extension.** No `fetch`/`XMLHttpRequest` to
   anywhere. The provider DB is shipped in `src/data/providers.json` and updated
   by AMO releases. If someone proposes remote updates, that is a new ADR, an
   opt-in permission, and a re-review of `THREAT_MODEL.md`.
2. **Never use blanket deletion APIs for cookie removal.** Use
   `cookies.remove` with the full identity of the cookie object you matched:
   `url` (rebuilt from `secure` + `domain` + `path`), `name`, `storeId`,
   `firstPartyDomain`, and `partitionKey`. Firefox's Total Cookie Protection
   partitions cookies by top-level site; omitting `firstPartyDomain` deletes the
   wrong partition (or nothing).
3. **Rules are data, not code.** Matching logic lives in the rule engine; the
   provider list is `providers.json` validated by a schema check at load. A
   broken provider entry must disable only that entry and log a warning, never
   throw at background startup.
4. **Removal path is synchronous-decision, async-action.** `cookies.onChanged`
   handlers decide *synchronously* from an in-memory decision cache; no awaits
   before deciding, or you will race the page and lose. Actions are queued.
5. **Allowlist wins over everything except the kill switch.** A temporary
   "break glass" allow for a provider is time-boxed (default 15 min), visible in
   the toolbar badge, and auto-expires even if the browser was closed (store the
   deadline, not the timer).
6. **MV3 Firefox, not Chrome.** Background is an event page
   (`"background": {"scripts": [...], "type": "module"}`), not a
   `service_worker`. Assume the page is torn down at any moment: persist state
   in `storage.local` / `storage.session`; never rely on in-memory timers.
   Blocking `webRequest` is supported in Firefox MV3, `declarativeNetRequest`
   is not our mechanism.

## Failure modes already understood

- **Re-set loops** — a page's JS sets the auth cookie again immediately after
  removal. Countered by escalating a fighting `(provider, cookieName)` to
  network-layer `Set-Cookie` stripping (M2), with rate limiting before that.
- **Consent walls** — deleting the functional consent cookie (`SOCS`,
  `CONSENT`) can loop the consent dialog. Functional cookies are classified
  separately and kept by default.
- **Bot checks** — repeated auth-cookie deletion can raise CAPTCHAs on Google.
  Keeping non-auth cookies intact and stripping at response time (not after
  the fact) reduces this; document it, do not hide it.
- **SPA sessions not in cookies** — Google/Microsoft/Meta may keep tokens in
  IndexedDB/localStorage. Cookie-only coverage is incomplete; see M2.
- **CORS/redirect breakage from over-broad patterns** — a regex like `SID` will
  match unrelated sites. Patterns must be scoped to a host suffix (or explicit
  `anyHost` scope) and tested against the fixture corpus.

## Conventions

- Docs are the source of truth while planning; code changes that deviate update
  the docs in the same commit.
- No runtime npm dependencies. Node's built-in test runner for tests.
- Prefer explicit, boring code in `src/rules/` — it is the part that gets
  audited by humans and by AMO reviewers.
