const api = globalThis.browser;
const $ = (id) => document.getElementById(id);

let currentUrl = "";
let refreshTimer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatRemaining(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `${minutes} min`;
}

function note(text, isError = false) {
  const node = $("actionNote");
  node.textContent = text;
  node.style.color = isError ? "var(--danger)" : "var(--muted)";
}

async function send(message) {
  try {
    return await api.runtime.sendMessage(message);
  } catch (err) {
    note(String(err?.message ?? err), true);
    return { ok: false, error: String(err?.message ?? err) };
  }
}

function renderProviders(state) {
  const list = $("providersList");
  list.textContent = "";
  for (const provider of state.providers) {
    const row = el("li", "provider");

    const nameWrap = el("label", "name");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = provider.enabled;
    checkbox.addEventListener("change", async () => {
      await send({ type: "setProviderEnabled", providerId: provider.id, enabled: checkbox.checked });
      await refresh();
    });
    nameWrap.append(checkbox, el("span", "", provider.name));

    const count = el("span", "count", String(provider.removedCount ?? 0));

    const tempBtn = el("button", "", "");
    tempBtn.type = "button";
    if (provider.tempAllowMs > 0) {
      tempBtn.textContent = `${formatRemaining(provider.tempAllowMs)} allowed`;
      tempBtn.addEventListener("click", async () => {
        await send({ type: "revokeTempAllow", providerId: provider.id });
        await refresh();
      });
    } else {
      tempBtn.textContent = "Allow 15m";
      tempBtn.addEventListener("click", async () => {
        await send({ type: "addTempAllow", providerId: provider.id, minutes: 15 });
        await refresh();
      });
    }

    row.append(nameWrap, count, tempBtn);
    list.append(row);
  }
}

function renderState(state) {
  const paused = state.settings.killSwitch;
  const pill = $("statusPill");
  pill.textContent = paused ? "Off" : "Protected";
  pill.className = `pill ${paused ? "paused" : "ok"}`;

  const toggle = $("scanToggle");
  toggle.checked = !paused;
  $("scanLabel").textContent = paused ? "Scanning off" : "Scan for logins";

  $("totalRemoved").textContent = String(state.counters.total ?? 0);

  const counts = $("providerCounts");
  counts.textContent = "";
  for (const provider of state.providers) {
    if (!provider.enabled) continue;
    const chip = el("span", "count-chip", `${provider.name.split(" ")[0]} ${provider.removedCount ?? 0}`);
    counts.append(chip);
  }
  if (counts.childElementCount === 0) {
    counts.append(el("span", "muted", "No platforms enabled"));
  }

  const temp = state.allow.tempProviders;
  const banner = $("tempBanner");
  if (paused) {
    banner.classList.remove("hidden");
    banner.classList.add("paused");
    $("tempText").textContent = "Scanning is off. Cookies are not being checked or removed.";
    $("revokeTempBtn").classList.add("hidden");
  } else if (temp.length > 0) {
    banner.classList.remove("hidden");
    banner.classList.remove("paused");
    $("revokeTempBtn").classList.remove("hidden");
    const names = temp
      .map((entry) => {
        const provider = state.providers.find((p) => p.id === entry.providerId);
        return `${provider?.name ?? entry.providerId} (${formatRemaining(entry.remainingMs)})`;
      })
      .join(", ");
    $("tempText").textContent = `Allowed: ${names}`;
    $("revokeTempBtn").onclick = async () => {
      for (const entry of temp) {
        await send({ type: "revokeTempAllow", providerId: entry.providerId });
      }
      await refresh();
    };
  } else {
    banner.classList.add("hidden");
    banner.classList.remove("paused");
  }

  const site = state.site;
  $("siteHost").textContent = site.host || "Not a website";
  const siteProviders = $("siteProviders");
  siteProviders.textContent = "";
  if (site.providers.length > 0) {
    for (const provider of site.providers) {
      siteProviders.append(el("span", "chip", provider.providerName));
    }
  } else if (site.host) {
    siteProviders.append(el("span", "muted", "No configured platform owns this site"));
  }

  const recent = $("siteRecent");
  recent.textContent = "";
  for (const entry of site.recent ?? []) {
    const line = el("div", "");
    if (entry.cookieName) {
      line.append(`${entry.action === "removed" ? "−" : "!"} `);
      line.append(el("code", "", entry.cookieName));
      line.append(` · ${entry.providerId ?? ""}`);
    } else {
      line.textContent = `${entry.action} · ${entry.reason ?? ""}`;
    }
    recent.append(line);
  }
  if (site.recent?.length) {
    const header = el("div", "muted", `Removed on this site: ${site.removedOnHost ?? 0}`);
    recent.prepend(header);
  }

  renderProviders(state);
}

async function refresh() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  currentUrl = tab?.url ?? "";
  const state = await send({ type: "getState", url: currentUrl });
  if (state && state.providers) renderState(state);
}

$("killBtn").addEventListener("click", async () => {
  note("Clearing matched cookies…");
  const result = await send({ type: "killSession" });
  if (result?.ok) note(`Removed ${result.summary?.removed ?? 0} cookie(s).`);
  await refresh();
});

$("sweepBtn").addEventListener("click", async () => {
  note("Sweeping…");
  const result = await send({ type: "sweepNow" });
  if (result?.ok) {
    if (result.summary?.paused) note("Scanning is off. Turn the switch on to sweep.");
    else note(`Scanned ${result.summary?.scanned ?? 0}, removed ${result.summary?.removed ?? 0}.`);
  }
  await refresh();
});

$("scanToggle").addEventListener("change", async () => {
  const enable = $("scanToggle").checked;
  note(enable ? "Turning scanning on — sweeping…" : "Scanning off. Cookies are left alone.");
  const result = await send({ type: "setKillSwitch", value: !enable });
  if (enable && result?.ok) {
    note(`Scanning on. Scanned ${result.summary?.scanned ?? 0}, removed ${result.summary?.removed ?? 0}.`);
  }
  await refresh();
});

$("optionsLink").addEventListener("click", (event) => {
  event.preventDefault();
  api.runtime.openOptionsPage();
  window.close();
});

api.runtime.onMessage.addListener((message) => {
  if (message?.type === "stateChanged") {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void refresh(), 150);
  }
});

refresh().catch((err) => note(String(err?.message ?? err), true));
setInterval(() => void refresh().catch(() => {}), 5000);
