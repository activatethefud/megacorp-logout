# ROADMAP

Small, shippable milestones. Each one ends usable. Effort is rough solo-dev
calendar time; no milestone starts before the previous acceptance criteria pass.

## M0 — Feasibility spike (1–2 days)

Prove the platform behaviours the whole design rests on, in a throwaway probe
extension on the installed Firefox (160+) and on Firefox ESR/Android if
available.

- [ ] **Cookie identity round-trip**: create cookies (host-only, domain,
      `Secure`, `HttpOnly`, session, long-lived) on a local test host; dump
      `cookies.getAll({})`; call `cookies.remove` with reconstructed `url`,
      `name`, `storeId`, `firstPartyDomain`, `partitionKey`; assert gone and
      nothing else removed.
- [ ] **dFPI behaviour**: with Total Cookie Protection on, confirm third-party
      cookies appear with `firstPartyDomain`, that `getAll({firstPartyDomain:
      null})` returns all partitions, and that removal targets only the
      intended partition.
- [ ] **Containers**: confirm `storeId` values (`default`,
      `firefox-container-N`) and removal inside a container.
- [ ] **`cookies.onChanged` timing**: measure whether an auth cookie is read by
      page JS before our remove runs (this justifies M2). Confirm removed
      events are distinguishable and don't loop.
- [ ] **MV3 event page**: confirm module background, unload/restart, `alarms`
      wake it, `storage.session` availability.
- [ ] **Blocking webRequest in Firefox MV3**: confirm `onHeadersReceived` +
      `webRequestBlocking` + host permission can drop `Set-Cookie` (for M2
      design confidence; Android lacks it).
- [ ] **browsingData hostnames** support for localStorage/IndexedDB (for M2).

Output: `docs/spike-notes.md` with exact API shapes, observed timings, and any
corrections to ARCHITECTURE.md.

**Exit:** every item answered yes/no with evidence; architecture amended where
reality differs.

## M1 — MVP: always-logged-out core (1–1.5 weeks)

- [x] Extension skeleton: `manifest.json`, MV3 event-page background, no build.
- [x] `src/rules/`: schema loader/validator, pattern compiler, `decide()` pure
      function, provider host matching. 100% unit-tested.
- [x] `src/data/providers.json`: Google, Microsoft, Meta — auth + tracker +
      `anyHost` pixel rules + functional classifications, verified captures.
- [x] Cookie watcher: `onChanged` → sync decide → ActionQueue remove; audit log
      ring buffer; counters.
- [~] Sweeps: startup, every 5 min alarm, and on demand done; on tab URL match pending (needs a URL source without the heavy `tabs` permission).
- [x] Allowlist: temporary allow (persisted deadline, 15 min default), permanent
      per-provider and per-site allow.
- [x] Popup: status, removed-today per provider, current-site info, kill
      session, temporary allow, options link.
- [x] Options: provider toggles, allowlists, log viewer + JSON export, sweep
      interval.
- [x] Onboarding: explanation, preset picker (Core on), "what breaks + escape
      hatch", first sweep.
- [x] Badge states for temporary allow.
- [~] `web-ext lint` clean (done); privacy review checklist in AMO notes and a
      day of real Google/MS/Meta use still pending.

**Exit (acceptance):**
- Fixture suite: every core auth/tracker cookie — including partitioned and in
  a container — is gone within one event-loop turn of being set; unrelated
  cookies untouched.
- Missed-event sweep test passes (plant while background asleep → removed on
  next alarm/tab-match).
- Zero `fetch`/XHR/WebSocket in extension code (static + runtime check).
- Manual day-long use: no impossible-to-bypass site breakage on non-core sites;
  Google/Microsoft/Meta login cookies never linger; log explains every removal.

## M2 — Prevention + fight handling + storage cleanup (1 week)

- [ ] Optional host-permission flow granting `webRequestBlocking`; UI explains
      what it adds.
- [ ] `onHeadersReceived`: strip matched `Set-Cookie` before page sees it, on
      provider hosts and known pixel endpoints; pass everything else through.
- [ ] Fight detection: sliding window per `(cookieHost, name)`; threshold
      escalation to strip; badge amber→red; log "fighting".
- [ ] Storage cleanup: for matched auth origins, clear localStorage/IndexedDB
      when no tab is on that origin; configurable.
- [ ] "Kill session now" across all stores/partitions with progress + result.
- [ ] Config export/import.
- [ ] Android graceful degradation (reactive only).

**Exit:** login page on a provider cannot establish a session that survives in
any form (cookie, localStorage, IndexedDB) under default settings; re-set-loop
fixture escalates and stops the loop at the network layer; no navigation or
redirect broken in fixture matrix.

## M3 — Containers, extended providers, polish (1–1.5 weeks)

- [ ] Container mode: "sign in only inside throwaway container", auto-purge,
      sweep on container close.
- [ ] Extended preset (Amazon, Apple, X, TikTok, LinkedIn, Reddit, Pinterest,
      Snap, Yandex, Yahoo, eBay) verified + fixture-tested; separate LinkedIn/
      GitHub toggles.
- [ ] Per-site exceptions (never/always).
- [ ] Notifications on fight/escalation.
- [ ] Localization: Serbian (Latin + Cyrillic) alongside English.
- [ ] Performance pass: sweep cadence vs CPU, decision cache rebuild cost,
      background wake time.

**Exit:** container sign-in isolation test passes (login in container persists
there, is removed outside); extended preset corpus has zero false positives;
AMO-ready listing, screenshots, reviewer notes.

## M4 — Ship and maintain (ongoing)

- [ ] AMO submission (listed, source available), respond to review.
- [ ] Issue templates: "broken site" (with domain + rule id from log),
      "provider signature change".
- [ ] Signature review cadence (6 months) and changelog discipline.
- [ ] Optional: packaging for `web-ext build`, versioned releases, signed xpi.

## Later / maybe never

- Downloadable signature updates (explicitly opt-in, own domain, signed — would
  break the zero-network invariant; needs an ADR and threat-model review).
- Aggressive mode that also deletes `functional` cookies per provider.
- Other browsers: Chrome (no blocking webRequest in MV3, no containers;
  DNR replacement), Safari. Not planned.
- Broader "corporate surveillance" coverage beyond mega-corp cookies.
