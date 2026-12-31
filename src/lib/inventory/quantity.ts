export function truncateQuantityToSingleDecimal(value: number) {
  return Math.trunc(value * 10) / 10;
}

export function normalizeQuantityInput(raw: string) {
  const normalized = raw.trim().replace(",", ".");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("Qty harus lebih dari 0.");
  }
  return truncateQuantityToSingleDecimal(parsed);
}

export function formatQuantityForDisplay(value: number) {
  return truncateQuantityToSingleDecimal(value).toLocaleString("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
}

// Stock has at most one decimal. Rounding keeps float drift (0.3 - 0.1 = 0.19999...)
// from showing up as a wrong number on screen.
export function roundStock(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}
