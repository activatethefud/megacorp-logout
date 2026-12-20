// Local-only storage helpers. The only fetch in the extension loads the
// packaged provider database from inside the extension package.

export async function loadProviderDatabase(api) {
  const url = api.runtime.getURL("src/data/providers.json");
  const response = await fetch(url);
  if (!response.ok) throw new Error(`failed to load providers.json: ${response.status}`);
  return response.json();
}

export async function readLocal(api, keys) {
  try {
    return await api.storage.local.get(keys);
  } catch (err) {
    console.warn("storage.local.get failed", err);
    return {};
  }
}

export async function writeLocal(api, values) {
  try {
    await api.storage.local.set(values);
  } catch (err) {
    console.warn("storage.local.set failed", err);
  }
}

export async function readSession(api, key) {
  try {
    if (!api.storage.session) return undefined;
    const result = await api.storage.session.get(key);
    return result?.[key];
  } catch {
    return undefined;
  }
}

export async function writeSession(api, values) {
  try {
    if (!api.storage.session) return;
    await api.storage.session.set(values);
  } catch {
    // non-fatal: counters are best-effort
  }
}
