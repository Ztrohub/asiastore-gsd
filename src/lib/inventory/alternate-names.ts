const MAX_NAMES = 20;
const MAX_LENGTH = 120;

// Trims, drops empty and repeated names, and drops a name equal to the main one.
export function normalizeAlternateNames(names: string[], mainName = "") {
  const seen = new Set([mainName.trim().toLowerCase()]);
  const result: string[] = [];
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, " ");
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

export function isValidAlternateNames(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_NAMES &&
    value.every((name) => typeof name === "string" && name.length <= MAX_LENGTH)
  );
}

export function parseAlternateNames(text: string, mainName = "") {
  const names = normalizeAlternateNames(text.split(/[,\n]/), mainName);
  if (!isValidAlternateNames(names)) {
    throw new Error(`Nama lain maksimal ${MAX_NAMES} nama, masing-masing ${MAX_LENGTH} karakter.`);
  }
  return names;
}
