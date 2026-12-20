// The two kinds of saved request (COL-12): helpers to tell them apart, and the credential rule for REST requests.
// No DOM, no Vue: used by the browser entry, the server validation, the importers and the export.
import { headersForStorage } from './credentials';
import { isPlaceholderOnly } from './placeholders';
import type { FormField, GraphqlRequest, HttpBodyType, HttpMethod, HttpRequest, SavedRequest } from './types';

export const HTTP_METHODS: readonly HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export const HTTP_BODY_TYPES: readonly HttpBodyType[] = [
  'none',
  'json',
  'text',
  'xml',
  'form-data',
  'x-www-form-urlencoded',
  'binary',
];

export function isHttpRequest(request: SavedRequest | null | undefined): request is HttpRequest {
  return request?.type === 'http';
}

export function isGraphqlRequest(request: SavedRequest | null | undefined): request is GraphqlRequest {
  return !!request && request.type !== 'http';
}

/** An empty REST request: `GET`, no body. */
export function emptyHttpRequest(changes: Partial<HttpRequest> = {}): HttpRequest {
  return {
    type: 'http',
    method: 'GET',
    url: '',
    headers: '',
    bodyType: 'none',
    body: '',
    formFields: [],
    fileName: '',
    description: '',
    ...changes,
  };
}

// Words that mark a URL query parameter or a form field as a credential. Matched against whole words of the name
// (`access_token`, `apiKey`, `client-secret`), not inside words, so `author` or `keyword` are not credentials.
const CREDENTIAL_WORDS = new Set([
  'token',
  'secret',
  'password',
  'passwd',
  'pwd',
  'apikey',
  'auth',
  'authorization',
  'session',
  'sessionid',
  'sid',
  'jwt',
  'bearer',
  'credential',
  'credentials',
  'signature',
  'sig',
]);

/** True for URL query parameters and form fields that hold credentials (`api_key`, `access_token`, `key`). */
export function isCredentialParam(name: string): boolean {
  const words = name
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length === 1 && words[0] === 'key') return true;
  if (words.some(w => CREDENTIAL_WORDS.has(w))) return true;
  // `api_key`, `api-key`, `x-api-key`: two words that only together mean a credential.
  return words.some((w, i) => w === 'api' && words[i + 1] === 'key');
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

/**
 * The URL's query parameters, as `{ key, value, start, end }` with the position of each `key=value` pair in the
 * text. Works on URLs with placeholders (`{{baseUrl}}/x?id={{id}}`), which `new URL()` cannot read.
 */
export function queryParams(url: string): { key: string; value: string; start: number; end: number }[] {
  const q = url.indexOf('?');
  if (q < 0) return [];
  const hash = url.indexOf('#', q);
  const end = hash < 0 ? url.length : hash;
  const out: { key: string; value: string; start: number; end: number }[] = [];
  let at = q + 1;
  for (const pair of url.slice(q + 1, end).split('&')) {
    if (pair) {
      const eq = pair.indexOf('=');
      out.push({
        key: decode(eq < 0 ? pair : pair.slice(0, eq)),
        value: decode(eq < 0 ? '' : pair.slice(eq + 1)),
        start: at,
        end: at + pair.length,
      });
    }
    at += pair.length + 1;
  }
  return out;
}

/**
 * Rewrites the URL's query pairs: `change` returns `undefined` to keep a pair as written, `null` to drop it, or
 * the new `key=value` text. The rest of the URL keeps its text.
 */
export function rewriteQuery(url: string, change: (key: string, value: string) => string | null | undefined): string {
  const params = queryParams(url);
  if (!params.length) return url;
  const q = url.indexOf('?');
  const hash = url.indexOf('#', q);
  const end = hash < 0 ? url.length : hash;
  const kept: string[] = [];
  let changed = false;
  for (const p of params) {
    const next = change(p.key, p.value);
    if (next === undefined) {
      kept.push(url.slice(p.start, p.end));
    } else {
      changed = true;
      if (next !== null) kept.push(next);
    }
  }
  if (!changed) return url;
  return url.slice(0, q) + (kept.length ? '?' + kept.join('&') : '') + url.slice(end);
}

/** A literal credential: a credential-like name whose value is not empty and not only placeholders. */
export function isLiteralCredential(key: string, value: string): boolean {
  return isCredentialParam(key) && value.trim() !== '' && !isPlaceholderOnly(value);
}

/** The URL as it may be stored: credential-like query parameters with a literal value removed. */
export function urlForStorage(url: string): string {
  return rewriteQuery(url, (key, value) => (isLiteralCredential(key, value) ? null : undefined));
}

/** Form rows as they may be stored: text rows with a credential-like name and a literal value removed. */
export function formFieldsForStorage(fields: FormField[]): FormField[] {
  return fields.filter(f => f.type === 'file' || !isLiteralCredential(f.key, f.value));
}

/** True when storing would change the request (a literal credential in the headers, URL or form rows). */
export function hasLiteralCredentials(request: SavedRequest): boolean {
  const stored = requestForStorage(request);
  return JSON.stringify(stored) !== JSON.stringify(request);
}

/** The request as it may be stored, of either kind: literal credentials removed, placeholders kept. */
export function requestForStorage<T extends SavedRequest>(request: T): T {
  const headers = headersForStorage(request.headers);
  if (!isHttpRequest(request)) return headers === request.headers ? request : { ...request, headers };
  const url = urlForStorage(request.url);
  const formFields = formFieldsForStorage(request.formFields);
  if (headers === request.headers && url === request.url && formFields.length === request.formFields.length) {
    return request;
  }
  return { ...request, headers, url, formFields };
}
