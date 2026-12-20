// Name-pattern matching for cookie names.
// Patterns: plain name (exact, case-sensitive), '*' glob, or 're:<regex>' (anchored full match).

export function compilePattern(pattern) {
  if (typeof pattern !== "string" || pattern.length === 0) {
    throw new Error(`Invalid pattern: ${JSON.stringify(pattern)}`);
  }
  if (pattern.startsWith("re:")) {
    const body = pattern.slice(3);
    if (body.length === 0) throw new Error(`Empty regex pattern: ${pattern}`);
    // Anchored full match: user regex must match the whole cookie name.
    let regex;
    try {
      regex = new RegExp(`^(?:${body})$`);
    } catch (err) {
      throw new Error(`Invalid regex pattern ${pattern}: ${err.message}`);
    }
    return { source: pattern, kind: "regex", regex, match: (name) => regex.test(name) };
  }
  if (pattern.includes("*")) {
    const escaped = pattern
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    const regex = new RegExp(`^${escaped}$`);
    return { source: pattern, kind: "glob", regex, match: (name) => regex.test(name) };
  }
  return { source: pattern, kind: "exact", match: (name) => name === pattern };
}

export function compilePatterns(patterns) {
  if (!Array.isArray(patterns) || patterns.length === 0) {
    throw new Error("names must be a non-empty array of patterns");
  }
  return patterns.map(compilePattern);
}

export function matchName(name, compiledPatterns) {
  if (typeof name !== "string") return null;
  for (const pattern of compiledPatterns) {
    if (pattern.match(name)) return pattern;
  }
  return null;
}

export function isAnyHostName(name) {
  return typeof name === "string" && !name.startsWith("re:");
}
