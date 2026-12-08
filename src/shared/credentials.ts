// Credential header rule for the server entry, which cannot import the explorer (it needs Vue). Same names and
// pattern as `isCredentialHeader` in vue-graphql-explorer `src/lib/credentials.ts` (core EXP-06); keep them equal.
// The browser uses the explorer's own function; the server applies this one again, so a client that skips the
// browser part still cannot store a credential.
import { isPlaceholderOnly } from './placeholders';

const CREDENTIAL_NAMES = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie']);
const CREDENTIAL_PATTERN = /token|secret|passw(or)?d|api[-_]?key|session|auth|jwt|bearer|credential/i;

export function isCredentialHeader(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return CREDENTIAL_NAMES.has(lower) || CREDENTIAL_PATTERN.test(lower);
}

/**
 * Header editor text as it may be stored: credential headers removed unless their value is only a placeholder
 * (`"Authorization": "Bearer {{token}}"`). Text that is not a JSON object is dropped (`''`), since it cannot be
 * checked. Unchanged text keeps its formatting.
 */
export function headersForStorage(text: string): string {
  if (!text.trim()) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return '';
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '';
  const entries = Object.entries(parsed as Record<string, unknown>);
  const kept = entries.filter(([name, value]) => !isCredentialHeader(name) || isPlaceholderOnly(value));
  if (kept.length === entries.length) return text;
  return kept.length ? JSON.stringify(Object.fromEntries(kept), null, 2) : '';
}
