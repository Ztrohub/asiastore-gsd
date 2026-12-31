export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;

export function findUsernameError(value: unknown) {
  return typeof value === "string" && USERNAME_PATTERN.test(value)
    ? null
    : "Username harus 3-32 karakter: huruf, angka, titik, garis bawah, atau strip.";
}

export function findPasswordError(value: unknown) {
  return typeof value === "string" &&
    value.length >= MIN_PASSWORD_LENGTH &&
    value.length <= MAX_PASSWORD_LENGTH
    ? null
    : `Password minimal ${MIN_PASSWORD_LENGTH} karakter.`;
}
