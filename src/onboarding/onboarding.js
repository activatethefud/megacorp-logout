const api = globalThis.browser;
const $ = (id) => document.getElementById(id);

async function send(message) {
  return api.runtime.sendMessage(message);
}

function showError(message) {
  const node = $("errorText");
  node.textContent = message;
  node.classList.remove("hidden");
}

async function init() {
  const state = await send({ type: "getState", url: "" });
  const providers = state?.providers ?? [];
  const core = providers.filter((p) => p.preset === "core");
  const extended = providers.filter((p) => p.preset === "extended");
  if (core.length > 0) {
    $("coreNames").textContent = core.map((p) => p.name).join(", ");
  }
  if (extended.length > 0) {
    $("extendedNames").textContent = `Also ${extended.map((p) => p.name).join(", ")}`;
  }
  globalThis.__providers = providers;
}

$("startBtn").addEventListener("click", async () => {
  const providers = globalThis.__providers ?? [];
  const preset = document.querySelector('input[name="preset"]:checked')?.value ?? "core";
  const selected = providers
    .filter((p) => p.preset === "core" || (preset === "extended" && p.preset === "extended"))
    .map((p) => p.id);

  $("startBtn").disabled = true;
  $("startBtn").textContent = "Starting…";
  try {
    const result = await send({ type: "completeOnboarding", providerIds: selected });
    if (!result?.ok) throw new Error(result?.error ?? "Could not save settings");
    const summary = result.summary ?? {};
    $("presetStep").classList.add("hidden");
    $("resultCard").classList.remove("hidden");
    $("resultText").textContent =
      `${selected.length} platform${selected.length === 1 ? "" : "s"} enabled. ` +
      `Scanned ${summary.scanned ?? 0} cookie(s), removed ${summary.removed ?? 0} matching cookie(s). ` +
      `You will now stay signed out of these platforms.`;
    $("closeBtn").focus();
  } catch (err) {
    showError(String(err?.message ?? err));
    $("startBtn").disabled = false;
    $("startBtn").textContent = "Start protection";
  }
});

$("optionsBtn").addEventListener("click", () => {
  api.runtime.openOptionsPage();
});

$("closeBtn").addEventListener("click", async () => {
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) await api.tabs.remove(tab.id);
  } catch {
    window.close();
  }
});

init().catch((err) => showError(String(err?.message ?? err)));
