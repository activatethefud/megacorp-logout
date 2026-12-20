const api = globalThis.browser;
const $ = (id) => document.getElementById(id);

let state = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function send(message) {
  try {
    return await api.runtime.sendMessage(message);
  } catch (err) {
    note(String(err?.message ?? err), true);
    return { ok: false, error: String(err?.message ?? err) };
  }
}

function note(text, isError = false) {
  const node = $("actionNote");
  node.textContent = text;
  node.style.color = isError ? "var(--danger)" : "var(--muted)";
}

function formatRemaining(ms) {
  return `${Math.max(1, Math.ceil(ms / 60_000))} min`;
}

function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString();
  } catch {
    return String(ts);
  }
}

function renderProviders(state) {
  const body = $("providersBody");
  body.textContent = "";
  for (const provider of state.providers) {
    const tr = document.createElement("tr");

    const nameTd = el("td", "", provider.name);
    const presetTd = el("td", "muted", provider.preset);
    const hostsTd = el("td", "hosts-cell", provider.hosts.join(", "));
    const rulesTd = el(
      "td",
      "muted",
      `${provider.ruleCounts.auth} auth · ${provider.ruleCounts.tracker} track · ${provider.ruleCounts.functional} func`,
    );
    const removedTd = el("td", "", String(provider.removedCount ?? 0));

    const enabledTd = document.createElement("td");
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.checked = provider.enabled;
    enabled.setAttribute("aria-label", `Enable ${provider.name}`);
    enabled.addEventListener("change", async () => {
      await send({ type: "setProviderEnabled", providerId: provider.id, enabled: enabled.checked });
      await refresh();
    });
    enabledTd.append(enabled);

    const allowedTd = document.createElement("td");
    const allowed = document.createElement("input");
    allowed.type = "checkbox";
    allowed.checked = provider.allowed;
    allowed.setAttribute("aria-label", `Permanently allow ${provider.name}`);
    allowed.addEventListener("change", async () => {
      await send({ type: "setProviderAllowed", providerId: provider.id, allowed: allowed.checked });
      await refresh();
    });
    allowedTd.append(allowed);

    tr.append(nameTd, presetTd, hostsTd, rulesTd, removedTd, enabledTd, allowedTd);
    body.append(tr);
  }

  const errors = $("engineErrors");
  if (state.engineErrors?.length) {
    errors.classList.remove("hidden");
    errors.textContent = `Provider database warnings:\n${state.engineErrors.join("\n")}`;
  } else {
    errors.classList.add("hidden");
  }
}

function renderTempAllows(state) {
  const list = $("tempList");
  list.textContent = "";
  const temp = state.allow.tempProviders;
  $("tempEmpty").classList.toggle("hidden", temp.length > 0);
  for (const entry of temp) {
    const provider = state.providers.find((p) => p.id === entry.providerId);
    const li = document.createElement("li");
    const label = el("span", "");
    label.append(el("strong", "", provider?.name ?? entry.providerId));
    label.append(` — ${formatRemaining(entry.remainingMs)} remaining`);
    const btn = el("button", "", "Revoke");
    btn.type = "button";
    btn.addEventListener("click", async () => {
      await send({ type: "revokeTempAllow", providerId: entry.providerId });
      await refresh();
    });
    li.append(label, btn);
    list.append(li);
  }
}

function renderSites(state) {
  const list = $("siteList");
  list.textContent = "";
  const sites = state.allow.sites;
  $("siteEmpty").classList.toggle("hidden", sites.length > 0);
  for (const site of sites) {
    const li = document.createElement("li");
    const code = el("code", "", site);
    const btn = el("button", "", "Remove");
    btn.type = "button";
    btn.addEventListener("click", async () => {
      await send({ type: "removeSiteAllow", site });
      await refresh();
    });
    li.append(code, btn);
    list.append(li);
  }
}

function renderSettings(state) {
  const pill = $("statusPill");
  pill.textContent = state.settings.killSwitch ? "Paused" : "Protected";
  pill.className = `pill ${state.settings.killSwitch ? "paused" : "ok"}`;

  const select = $("intervalSelect");
  const value = String(state.settings.sweepIntervalMinutes);
  if ([...select.options].some((o) => o.value === value)) select.value = value;
  $("aggressiveToggle").checked = state.settings.aggressive;
  $("killSwitchToggle").checked = state.settings.killSwitch;
}

function renderLog(entries) {
  const body = $("logBody");
  body.textContent = "";
  $("logSummary").textContent = `${entries.length} entr${entries.length === 1 ? "y" : "ies"}`;
  for (const entry of entries) {
    const tr = document.createElement("tr");
    tr.append(
      (() => {
        const td = el("td", "log-time", formatTime(entry.ts));
        return td;
      })(),
      el("td", "", entry.action),
      el("td", "", entry.providerId ?? "—"),
      el("td", "wrap", entry.cookieName ?? "—"),
      el("td", "wrap", entry.host ?? "—"),
      el("td", "wrap", entry.firstPartyDomain || "—"),
      el("td", "", entry.storeId ?? "—"),
      el("td", "muted", entry.ruleId ?? entry.reason ?? "—"),
    );
    body.append(tr);
  }
}

async function loadLog() {
  const result = await send({ type: "getLog", limit: 500 });
  if (result?.ok) renderLog(result.entries ?? []);
}

async function refresh() {
  state = await send({ type: "getState", url: "" });
  if (!state?.providers) return;
  renderSettings(state);
  renderProviders(state);
  renderTempAllows(state);
  renderSites(state);
  await loadLog();
}

$("addSiteBtn").addEventListener("click", async () => {
  const input = $("siteInput");
  const result = await send({ type: "addSiteAllow", site: input.value });
  if (result?.ok) {
    input.value = "";
    await refresh();
  } else {
    note(result?.error ?? "Could not add site", true);
  }
});

$("siteInput").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    $("addSiteBtn").click();
  }
});

$("refreshLogBtn").addEventListener("click", () => void loadLog());

$("exportLogBtn").addEventListener("click", async () => {
  const result = await send({ type: "getLog", limit: 2000 });
  if (!result?.ok) return;
  const payload = {
    exportedAt: new Date().toISOString(),
    extension: "megacorp-logout",
    version: state?.version ?? null,
    entries: result.entries ?? [],
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `megacorp-logout-log-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  note(`Exported ${payload.entries.length} entries.`);
});

$("clearLogBtn").addEventListener("click", async () => {
  await send({ type: "clearLog" });
  await refresh();
  note("Log cleared.");
});

$("intervalSelect").addEventListener("change", async () => {
  await send({ type: "setSweepInterval", minutes: Number($("intervalSelect").value) });
  await refresh();
  note("Sweep interval updated.");
});

$("aggressiveToggle").addEventListener("change", async () => {
  await send({ type: "setAggressive", value: $("aggressiveToggle").checked });
  await refresh();
  note("Aggressive mode updated.");
});

$("killSwitchToggle").addEventListener("change", async () => {
  const off = $("killSwitchToggle").checked;
  const result = await send({ type: "setKillSwitch", value: off });
  await refresh();
  if (off) note("Scanning off. Cookies are left alone.");
  else note(`Scanning on. Scanned ${result?.summary?.scanned ?? 0}, removed ${result?.summary?.removed ?? 0}.`);
});

$("sweepNowBtn").addEventListener("click", async () => {
  note("Sweeping…");
  const result = await send({ type: "sweepNow" });
  if (result?.ok) {
    if (result.summary?.paused) note("Scanning is off. Turn protection on to sweep.");
    else note(`Scanned ${result.summary?.scanned ?? 0}, removed ${result.summary?.removed ?? 0}.`);
  }
  await refresh();
});

api.runtime.onMessage.addListener((message) => {
  if (message?.type === "stateChanged") void refresh();
});

refresh().catch((err) => note(String(err?.message ?? err), true));
