export function createPosTransactionId(now = new Date(), sequence = 1) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `TRX-${y}${m}${d}-${String(sequence).padStart(5, "0")}`;
}

// Receipt number shown to the cashier and stored as short_id (unique on the server).
// The old format used the millisecond clock modulo 100000, so two sales could get
// the same number. This suffix is random: 32 symbols, 6 characters (about 1.07 billion
// values per day). Characters that are easy to mix up (0/O, 1/I) are left out.
const SHORT_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SHORT_ID_SUFFIX_LENGTH = 6;

export function createPosShortId(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const bytes = new Uint8Array(SHORT_ID_SUFFIX_LENGTH);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (const byte of bytes) {
    // 256 is a multiple of 32, so every symbol is equally likely.
    suffix += SHORT_ID_ALPHABET[byte % SHORT_ID_ALPHABET.length];
  }
  return `TRX-${y}${m}${d}-${suffix}`;
}
