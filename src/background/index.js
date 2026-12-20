import { createCore } from "./core.js";

const api = globalThis.browser;
const core = createCore(api);

// Register every listener synchronously so the event page wakes for all of them.

api.cookies.onChanged.addListener((change) => {
  core.whenReady().then(() => core.onCookieChanged(change));
});

api.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name !== "megacorp-logout-sweep") return;
  core.whenReady().then(() => core.sweep("alarm"));
});

api.runtime.onStartup.addListener(() => {
  core.whenReady().then(() => core.sweep("startup"));
});

api.runtime.onInstalled.addListener((details) => {
  core.whenReady().then(async () => {
    if (details?.reason === "install") {
      try {
        await api.tabs.create({ url: api.runtime.getURL("src/onboarding/onboarding.html") });
      } catch (err) {
        console.warn("could not open onboarding", err);
      }
    }
    if (details?.reason === "update" || details?.reason === "install") {
      await core.sweep("installed");
    }
  });
});

api.runtime.onMessage.addListener((message) => {
  return core.handleMessage(message, {});
});

// Periodic maintenance: prune expired temp allows and refresh the badge even
// when no cookie events arrive (the alarm above also wakes us).
const badgeTimer = setInterval(() => {
  core
    .whenReady()
    .then(() => core.pruneExpiredTempAllows())
    .then(() => core.updateBadge())
    .catch(() => {});
}, 30_000);
if (badgeTimer?.unref) badgeTimer.unref();
