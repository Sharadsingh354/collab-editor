const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed UUID. Checked before querying so a malformed id is a 404, not a DB error. */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
