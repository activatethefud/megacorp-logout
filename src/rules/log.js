export const LOG_CAP_DEFAULT = 500;

export function appendLogEntry(log, entry, cap = LOG_CAP_DEFAULT) {
  const base = Array.isArray(log) ? log : [];
  const limit = Number.isInteger(cap) && cap > 0 ? cap : LOG_CAP_DEFAULT;
  const next = [...base, entry];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

export function pruneLog(log, cap = LOG_CAP_DEFAULT) {
  if (!Array.isArray(log)) return [];
  const limit = Number.isInteger(cap) && cap > 0 ? cap : LOG_CAP_DEFAULT;
  return log.length > limit ? log.slice(log.length - limit) : log;
}

/** Entries must only contain metadata, never cookie values. */
export function makeLogEntry({
  id,
  ts,
  action,
  providerId = null,
  ruleId = null,
  kind = null,
  host = null,
  cookieName = null,
  firstPartyDomain = null,
  storeId = null,
  reason = "",
}) {
  return {
    id,
    ts,
    action,
    providerId,
    ruleId,
    kind,
    host,
    cookieName,
    firstPartyDomain,
    storeId,
    reason,
  };
}
