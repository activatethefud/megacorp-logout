# PROVIDERS — knowledge base and seed signatures

`src/data/providers.json` is the heart of the addon. It is shipped inside the
package (no remote fetch — see invariants) and validated at load. A bad entry
disables only itself.

**The seed list below is from memory and public documentation — every signature
must be verified against live captured cookies (own accounts, in a test
profile) before being enabled by default.** Wrong entries are how privacy
addons break the web; the fixture corpus (TESTING.md) is the gate.

## Entry schema

```jsonc
{
  "schemaVersion": 1,
  "updated": "YYYY-MM-DD",
  "providers": [{
    "id": "string",                 // stable slug
    "name": "string",               // UI label
    "defaultEnabled": true|false,   // only true for Core presets
    "preset": "core"|"extended"|"optional",
    "hosts": ["google.com", "..."], // suffix match on dot boundary
    "cookies": [{
      "id": "provider.kind.slug",   // unique
      "kind": "auth"|"tracker"|"functional",
      "scope": "provider"|"anyHost",// default provider
      "names": ["SID", "__Secure-*", "re:^__Host-"],
      "hosts": ["accounts.google.com"], // override provider hosts if present
      "domains": ["doubleclick.net"],   // for anyHost: cookie's own host must be in here
      "note": "optional human note"
    }],
    "storage": {
      "origins": ["accounts.google.com"],
      "localStorageKeys": ["*"],
      "indexedDB": true
    }
  }]
}
```

**Matching:**
- `scope: provider` (default): cookie's host must match one of the provider's
  `hosts` (or rule `hosts`), and `cookie.name` must match a `names` pattern.
- `scope: anyHost`: cookie can appear on *any* site. Two sub-cases:
  - *first-party pixel cookie* — e.g. `_fbp` is a host-only cookie on
    `example.com` set by Meta's script. The cookie's host is `example.com`, so
    `domains` cannot match. The name is distinctive enough (`_fbp`, `_fbc`,
    `_uetvid`, `_uetsid`, `_clck`, `_clsk`, `_gcl_au`, `_ga`) to match by name
    alone. Mark these rules with `"domains": []` and `"scope": "anyHost"`;
    matching then requires only `name` + an attribute check where useful
    (e.g. hostOnly or path).
  - *third-party cookie on provider domain* — e.g. `NID` on `google.com` while
    visiting `example.org`. Matched by normal provider-host rules; the engine
    checks all `firstPartyDomain` partitions in the sweep.
  Name-only `anyHost` rules must be extremely collision-unlikely; the corpus
  test asserts they don't match unrelated fixtures.

- Pattern syntax: plain name = exact; `*` glob; `re:<regex>` anchored full match.
  Keep globs preferred over regex for reviewability.
- `functional` rules are never removed by default; they exist to explain
  "kept" in the UI/log and to support an aggressive toggle later.
- Cookie classification policy: **auth** = proves/extends login or account
  identity; **tracker** = persistent identifier used for ads/analytics (even if
  not a login); **functional** = consent, locale, UI preference, anti-CSRF that
  is session-scoped and non-identifying across sites.

## Seed providers

### Core (default enabled)

**Google / Alphabet** — `google.com`, `accounts.google.com`,
`accounts.youtube.com`, `youtube.com`, `gstatic.com`, `googleusercontent.com`,
`doubleclick.net`, `googlesyndication.com`, `google-analytics.com`,
`googletagmanager.com`, `googleadservices.com`, `youtube-nocookie.com`,
`gmail.com`.

| Kind | Names (verify) |
|---|---|
| auth | `SID`, `HSID`, `SSID`, `APISID`, `SAPISID`, `__Secure-1PSID`, `__Secure-3PSID`, `__Secure-1PAPISID`, `__Secure-3PAPISID`, `__Secure-1PSIDTS`, `__Secure-3PSIDTS`, `__Secure-1PSIDCC`, `__Secure-3PSIDCC`, `SIDCC`, `LSID`, `__Host-GAPS`, `ACCOUNT_CHOOSER`, `LOGIN_INFO` (YouTube), `__Secure-YEC`? (YouTube session/geo — verify), `VISITOR_PRIVACY_METADATA` (consent-ish) |
| tracker | `NID`, `ANID`, `1P_JAR`, `PREF`, `UULE`? (URL-derived, not cookie), `__Secure-1PAPISID` overlaps auth, `AID`? , `__gads`? (stored on google.com), `__gpi`, `IDE` (doubleclick), `DSID` (doubleclick), `test_cookie` (doubleclick, harmless/functional), `FPGCLDC`?, `_ga`, `_gid`, `_gat`, `_gcl_au`, `_gcl_aw`, `_gcl_dc`, `_gac_*` (anyHost, set by gtag) |
| functional | `SOCS`, `CONSENT`, `AEC`, `SEARCH_SAMESITE`, `PREF` — *decide `PREF` carefully: it carries language/preferences but also ad personalization signal; treat tracker unless verified* |

Notes: Google's docs (developer.google.com/identity) list the identity cookie
names; verify current set. `__Host-GAPS` is the account-session anchor on
`accounts.google.com`. Never remove `AEC` (spam/abuse cookie) aggressively or
Search will captcha.

**Microsoft** — `microsoft.com`, `live.com`, `microsoftonline.com`, `office.com`,
`outlook.com`, `bing.com`, `msn.com`, `microsoftstore.com`, `sharepoint.com`,
`onedrive.com`, `skype.com`, `msads.net`, `clarity.ms`, `bing.net`,
`live.net`, `office365.com`, `teams.microsoft.com`, `linkedin.com` (separate
toggle), `github.com` (separate toggle, optional).

| Kind | Names (verify) |
|---|---|
| auth | `ESTSAUTH`, `ESTSAUTHPERSISTENT`, `ESTSAUTHLIGHT`, `RPSAuth`, `RPSSecAuth`, `SignInStateCookie`, `MUID`? (identifier — classify tracker, but it also participates in sign-in), `NAP`, `ANON`, `AI`, `MSAAUTH`? / `__Host-MSAAUTH`, `AMCS`? |
| tracker | `MUID`, `MUIDB`, `_EDGE_S`, `_EDGE_V`, `ANONCHK`, `CLID`, `SM`, `MR`, `MSCC`, `MSFPC`, `SRCHUSR`, `SRCHD`, `_SS`, `_uetvid`, `_uetsid` (UET on anyHost), `_clck`, `_clsk` (Clarity on anyHost), `_uetmsclkid`, `_ef`?, `MS0`? |
| functional | `XSRF-TOKEN` (anti-CSRF — verify session scope), `locale`, `MicrosoftApplicationsTelemetryDeviceId`? (it is an identifier — tracker) |

**Meta** — `facebook.com`, `facebook.net`, `instagram.com`, `threads.net`,
`whatsapp.com`, `whatsapp.net`, `messenger.com`, `meta.com`, `fbcdn.net`,
`fbsbx.com`, `connect.facebook.net`, `atlassolutions.com`, `instagramstatic.com`.

| Kind | Names (verify) |
|---|---|
| auth | `c_user`, `xs`, `datr`? (device id — tracker), `sb`? (tracker), `m_user`, `i_user`, `sessionid` (instagram), `ds_user_id`, `csrftoken` (anti-CSRF, bind to session), `ig_did`, `ig_nrcb`, `mid` (instagram tracker), `ps_l`, `ps_n`, `wd`, `dpr`, `locale`, `spin`, `presence`, `fr`, `act`, `m_pixel_ratio` |
| tracker | `fr` (ads), `datr`, `sb`, `_fbp`, `_fbc` (anyHost, set by Meta Pixel on any site), `usida`, `wd`, `act`, `presence`? |
| functional | `locale`, `dpr`, `m_pixel_ratio`, `csrftoken`? (functional but rotating — keep unless it breaks) |

Careful: deleting `datr`/`sb`/`fr` on every visit to facebook.com is fine (user
is logged out anyway), but deleting `csrftoken` mid-form could break login pages
if the user uses break-glass allow — when a provider is allowlisted, **no**
deletion happens for that provider, so that's consistent.

### Extended (opt-in, `preset: "extended"`)

| Provider | Hosts | Auth (verify) | Trackers (verify) |
|---|---|---|---|
| Amazon | `amazon.com` (+ regional TLDs), `amazon-adsystem.com`, `alexa.com` | `session-id`, `session-token`, `ubid-main`, `x-main`, `at-main`, `sess-at-main` | `ad-id`, `ad-privacy`, `session-id-time`? (functional) |
| Apple | `apple.com`, `icloud.com`, `itunes.com`, `mzstatic.com` | `myacinfo`, `dqsid`?, `dssid2`, `X-APPLE-WEBAUTH-*` | `dssid2`? |
| X / Twitter | `x.com`, `twitter.com`, `twimg.com`, `t.co` | `auth_token`, `ct0`, `twid` | `guest_id`, `personalization_id`, `muc`, `_twitter_sess`? |
| TikTok / ByteDance | `tiktok.com`, `byteoversea.com`, `tiktokv.com`, `musical.ly`, `ttwstatic.com` | `sessionid`, `sessionid_ss`, `sid_tt`, `uid_tt`, `passport_csrf_token`? | `tt_webid`, `tt_webid_v2`, `msToken`, `s_v_web_id`, `_ttp`, `ttwid` |
| LinkedIn | `linkedin.com`, `licdn.com`, `lnkd.in` | `li_at`, `JSESSIONID`, `liap` | `bcookie`, `bscookie`, `lidc`, `UserMatchHistory`, `AnalyticsSyncHistory`, `lang`?, `_guid`? |
| Reddit | `reddit.com`, `redd.it`, `redditmedia.com`, `redditstatic.com` | `reddit_session`, `token_v2`, `session`? | `loid`, `_recent`? |
| Pinterest | `pinterest.com`, `pinimg.com` | `_pinterest_sess`, `_auth` | `_pinterest_id`?, `_pinterest_ct_ua`? |
| Snapchat | `snapchat.com`, `sc-static.net` | `sc-a`, `sc-c`, `sc-l`? | `_scid`, `_sctr`? |
| Yandex | `yandex.com`, `yandex.ru`, `ya.ru`, `yastatic.net`, `mc.yandex.ru` | `Session_id`, `sessionid2`, `yandex_login` | `yandexuid`, `yuidss`, `i`, `ym_uid`, `_ym_*` |
| Yahoo | `yahoo.com`, `yahoo.net`, `yimg.com` | `A1`, `A3`, `APID`, `A1S`? | `A3` (tracker-ish), `B`, `s`? |
| eBay | `ebay.com` | `ebay`, `dp1`, `nonsession`? | `ebay`? |
| Adobe? / Salesforce? / Oracle? | optional later | — | — |

Keep the extended list growing via small reviewed PRs; each new provider
requires fixture captures and a corpus test.

## Third-party pixel cookie cheat sheet (`anyHost` rules)

| Cookie | Set by | Provider | Verify |
|---|---|---|---|
| `_fbp`, `_fbc` | Meta Pixel on any site | Meta | ✓ common |
| `_gcl_au`, `_gcl_aw`, `_gcl_dc` | Google Ads conversion linker | Google | ✓ common |
| `_ga`, `_gid`, `_gat`, `__utma`–`__utmz` | Google Analytics | Google | ✓ common |
| `_uetvid`, `_uetsid`, `_uetmsclkid` | Microsoft UET | Microsoft | ✓ common |
| `_clck`, `_clsk` | Microsoft Clarity | Microsoft | ✓ common |
| `_ttp` | TikTok pixel | TikTok | ✓ common |
| `_scid` | Snap pixel | Snap | likely |
| `_pin_unauth` | Pinterest pixel | Pinterest | likely |
| `li_fat_id` | LinkedIn ads on any site | LinkedIn | likely |
| `__qca`? | Quantcast (not a mega corp) | — | skip |
| `IDE`, `DSID` | doubleclick.net as third-party | Google | verify names current |

## Verification workflow for a signature

1. In a throwaway Firefox profile (or container), sign in to the provider
   with a test account and browse core properties.
2. Export cookies with a capture helper (integration test fixture or
   `cookies.getAll` dump from a debug build) to `tests/fixtures/captures/<id>/`.
3. Classify each cookie: auth / tracker / functional (use the definitions
   above; note firstPartyDomain partitions observed).
4. Add to `providers.json`; add a fixture page that sets each cookie; run the
   suite; confirm unrelated-site corpus still sees zero removals.
5. Record the capture date in the rule `note`; set a review reminder to
   re-verify when a provider changes login (auth cookie names do change — e.g.
   Google's `__Secure-*PSID*` family was added over time).

## Maintenance policy

- Provider DB review every ~6 months or when a breakage is reported.
- Never hardcode secret material; signatures are cookie *names*, not values.
- Versioning: bump `schemaVersion` only for structural change; `updated` date
  and the addon's changelog note signature changes.
