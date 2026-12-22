// Shared parts of the importers: the result shape, the notes they collect, and the one pipeline every vendor goes
// through (COL-16). A vendor module only reads its own file shape and returns `VendorRequest` objects;
// `toSavedRequest` then applies the same rules to all of them: kind (GraphQL or REST), auth, credentials,
// disabled entries, files and limits. No DOM, no Vue. Values are never put into notes or errors: only names and
// counts.
import { isCredentialHeader } from '../credentials';
import { LIMITS, VARIABLE_NAME } from '../limits';
import { isPlaceholderOnly } from '../placeholders';
import { HTTP_METHODS, isHttpRequest, isLiteralCredential, rewriteQuery } from '../requests';
import type {
  EnvironmentVariable,
  FormField,
  HttpBodyType,
  HttpMethod,
  PortableEnvironment,
  PortableNode,
  ResponseCapture,
  SavedRequest,
} from '../types';

export type ImportFormat = 'native' | 'postman' | 'postman-environment' | 'insomnia' | 'insomnia-v5' | 'har';

export interface ImportResult {
  format: ImportFormat;
  /** Top-level collections, each with its folders and requests. */
  collections: PortableNode[];
  /** Secret variables keep their value here; it goes to this browser only when the import is applied. */
  environments: PortableEnvironment[];
  /**
   * Requests left out (an unknown body type or method, gRPC, WebSocket), as `Collection / Folder / Request`.
   * Requests over the size limits are only counted in `notes`.
   */
  skipped: string[];
  /** Other things left out or changed, one sentence each. */
  notes: string[];
}

/** A file this package cannot read. The message is for the user. */
export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

export type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A name as stored: trimmed, at most `LIMITS.name` characters, never empty. */
export function cleanName(value: unknown, fallback = 'Untitled'): string {
  const name = str(value).replace(/\s+/g, ' ').trim();
  return (name || fallback).slice(0, LIMITS.name);
}

/** Variable values that look like credentials are made secret, so they stay in this browser. */
export function looksSecret(key: string): boolean {
  return isCredentialHeader(key);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Counts of what an import left out or changed; `notes()` turns them into sentences. */
export class ImportNotes {
  /** Credential values replaced by placeholders (headers, URL query parameters, form fields). */
  credentialValues = 0;
  /** Names of those placeholders, for the note. */
  replacedNames = new Set<string>();
  /** Names of placeholders made by the import (replaced values, `basicAuth`): each becomes an empty secret variable in the imported environment. */
  secretNames = new Set<string>();
  /** Requests whose Basic auth became `Basic {{basicAuth}}`. */
  basicAuth = 0;
  /** Requests that lost their auth, by auth type (OAuth 2, Digest, ...). */
  authLost = new Map<string, number>();
  /** Requests that use vendor dynamic variables (`{{$guid}}`), which do not run here. */
  dynamicVariables = 0;
  /** Requests with a file row or a binary body: the user chooses the files again. */
  fileRequests = 0;
  scripts = 0;
  tooLarge = 0;
  invalidKeys = new Set<string>();
  other: string[] = [];
  nodes = 0;

  /** Counts one more item and stops the import when there are too many. */
  countNode() {
    if (++this.nodes > LIMITS.importNodes) {
      throw new ImportError(`The file has more than ${LIMITS.importNodes} items; split it into smaller files.`);
    }
  }

  /** A literal credential value was replaced by `{{name}}`. */
  replaced(name: string) {
    this.credentialValues++;
    this.replacedNames.add(name);
    this.secretNames.add(name);
  }

  lostAuth(type: string) {
    this.authLost.set(type, (this.authLost.get(type) ?? 0) + 1);
  }

  notes(): string[] {
    const out: string[] = [];
    if (this.credentialValues) {
      const names = [...this.replacedNames].slice(0, 5).map(n => `{{${n}}}`);
      out.push(
        `${plural(this.credentialValues, 'credential value was', 'credential values were')} replaced by ` +
          `placeholders (${names.join(', ')}${this.replacedNames.size > 5 ? ', …' : ''}). Put the values into the ` +
          'environment, where they stay secret in this browser.',
      );
    }
    if (this.basicAuth) {
      out.push(
        `${plural(this.basicAuth, 'request uses', 'requests use')} Basic auth: put the Base64 of ` +
          '"user:password" into the secret variable {{basicAuth}}.',
      );
    }
    for (const [type, n] of this.authLost) {
      out.push(
        `${plural(n, 'request lost its', 'requests lost their')} ${type} auth, which this explorer cannot run; ` +
          'add an Authorization header with a placeholder instead.',
      );
    }
    if (this.dynamicVariables) {
      out.push(
        `${plural(this.dynamicVariables, 'request uses', 'requests use')} dynamic variables such as {{$guid}}, ` +
          'which are sent as written; replace them with {{name}} placeholders.',
      );
    }
    if (this.fileRequests) {
      out.push(
        `${plural(this.fileRequests, 'request has', 'requests have')} file fields: only the file names were ` +
          'imported, choose the files again after opening them.',
      );
    }
    if (this.scripts) {
      out.push(
        `${plural(this.scripts, 'script was', 'scripts were')} not imported. Post-response scripts that only store ` +
          'a response value in the environment became post-response rules.',
      );
    }
    if (this.tooLarge) out.push(`${plural(this.tooLarge, 'request was', 'requests were')} too large and left out.`);
    if (this.invalidKeys.size) {
      out.push(
        `Variables with names that cannot be used as {{name}} were left out: ${[...this.invalidKeys].slice(0, 10).join(', ')}` +
          (this.invalidKeys.size > 10 ? ', …' : '') +
          '.',
      );
    }
    return [...new Set([...out, ...this.other])];
  }
}

/** Variables as JSON editor text: strings stay as they are (empty when blank), anything else is formatted. */
export function variablesText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value.trim() ? value : '';
  if (isObject(value) && !Object.keys(value).length) return '';
  return JSON.stringify(value, null, 2);
}

/**
 * GraphQL request parts from a JSON body (`{ "query": ..., "variables": ..., "operationName": ... }`), or null when
 * the text is not such a body.
 */
export function graphqlFromJsonBody(
  text: string,
): { query: string; variables: string; operationName: string | null } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(parsed) || typeof parsed.query !== 'string') return null;
  return {
    query: parsed.query,
    variables: variablesText(parsed.variables),
    operationName: typeof parsed.operationName === 'string' && parsed.operationName ? parsed.operationName : null,
  };
}

/** The request when it fits the limits; counted and null otherwise. */
export function fitRequest<T extends SavedRequest>(request: T, notes: ImportNotes): T | null {
  const tooLarge = isHttpRequest(request)
    ? request.url.length > LIMITS.url ||
      request.body.length > LIMITS.query ||
      request.formFields.length > LIMITS.formFields ||
      request.formFields.some(f => f.key.length > LIMITS.formKey || f.value.length > LIMITS.value)
    : request.query.length > LIMITS.query || request.variables.length > LIMITS.variables;
  if (tooLarge || request.headers.length > LIMITS.headers) {
    notes.tooLarge++;
    return null;
  }
  return { ...request, description: request.description.slice(0, LIMITS.description) };
}

/** Variables as stored: valid names only, each once, values as text, credential-like names secret. */
export function cleanVariables(
  entries: { key: string; value: unknown; secret?: boolean }[],
  notes: ImportNotes,
): EnvironmentVariable[] {
  const seen = new Set<string>();
  const out: EnvironmentVariable[] = [];
  for (const entry of entries) {
    const key = entry.key.trim();
    if (!key || seen.has(key)) continue;
    if (!VARIABLE_NAME.test(key)) {
      notes.invalidKeys.add(key.slice(0, 40));
      continue;
    }
    if (out.length >= LIMITS.environmentVariables) {
      notes.other.push(`Only the first ${LIMITS.environmentVariables} variables of an environment were imported.`);
      break;
    }
    seen.add(key);
    const raw = entry.value;
    const value = typeof raw === 'string' ? raw : raw === undefined || raw === null ? '' : JSON.stringify(raw);
    out.push({ key, value: value.slice(0, LIMITS.value), secret: entry.secret === true || looksSecret(key) });
  }
  return out;
}

/** Number of requests in a tree. */
export function countRequests(nodes: PortableNode[]): number {
  let n = 0;
  for (const node of nodes) n += node.kind === 'request' ? 1 : countRequests(node.children ?? []);
  return n;
}

/**
 * The trees without their REST requests, for a storage that holds GraphQL requests only. `dropped` lists the
 * REST requests as `Collection / Folder / Request`.
 */
export function withoutHttpRequests(nodes: PortableNode[]): { collections: PortableNode[]; dropped: string[] } {
  const dropped: string[] = [];
  const walk = (node: PortableNode, path: string): PortableNode | null => {
    if (node.kind === 'request') {
      if (!isHttpRequest(node.request)) return node;
      dropped.push(`${path} / ${node.name}`);
      return null;
    }
    const here = path ? `${path} / ${node.name}` : node.name;
    const children = (node.children ?? []).map(c => walk(c, here)).filter((c): c is PortableNode => !!c);
    return { ...node, children };
  };
  return { collections: nodes.map(n => walk(n, '')).filter((n): n is PortableNode => !!n), dropped };
}

/** Number of GraphQL and REST requests in a tree. */
export function countByKind(nodes: PortableNode[], out = { graphql: 0, http: 0 }): { graphql: number; http: number } {
  for (const node of nodes) {
    if (node.kind !== 'request') countByKind(node.children ?? [], out);
    else if (isHttpRequest(node.request)) out.http++;
    else out.graphql++;
  }
  return out;
}

// The vendor-neutral request (COL-16). Vendor placeholders are already `{{name}}` in every text.

export type VendorAuth =
  | { type: 'none' }
  | { type: 'bearer'; token: string; prefix?: string }
  | { type: 'apikey'; key: string; value: string; in: 'header' | 'query' }
  | { type: 'basic' }
  /** Any other auth type; `name` is for the note ("OAuth 2"). */
  | { type: 'other'; name: string };

export type VendorBody =
  | { mode: 'none' }
  /** `language`: from the vendor (`json`, `xml`, `text`), or `''` when it gives none. */
  | { mode: 'raw'; text: string; language: 'json' | 'xml' | 'text' | '' }
  | { mode: 'urlencoded'; fields: { key: string; value: string; enabled: boolean }[] }
  /** File rows carry the vendor's file path or name in `value`. */
  | { mode: 'formdata'; fields: { key: string; value: string; type: 'text' | 'file'; enabled: boolean }[] }
  | { mode: 'file'; path: string }
  | { mode: 'graphql'; query: string; variables: string; operationName: string | null }
  /** A body this package cannot hold; the request is skipped. */
  | { mode: 'unknown' };

export interface VendorRequest {
  name: string;
  description: string;
  /** As in the file; upper-cased and checked here. */
  method: string;
  url: string;
  headers: { name: string; value: string; enabled: boolean }[];
  /** After inheritance from folders and the collection; null for none. */
  auth: VendorAuth | null;
  body: VendorBody;
  /** Post-response rules the vendor module read from its scripts. */
  captures: VendorCapture[];
}

/**
 * A post-response rule as a vendor script states it: a path in the response JSON (`data.login.token`), a
 * response header, or the status. Turned into a `ResponseCapture` once the request's kind is known.
 */
export interface VendorCapture {
  variable: string;
  from: 'body' | 'header' | 'status';
  /** For `body`: path in the response JSON. For `header`: the header name. Empty for `status`. */
  path: string;
  secret: boolean;
}

/** Rules for one kind. GraphQL rules read the result only: header and status rules count as scripts not imported. */
function capturesFor(kind: 'graphql' | 'http', rules: VendorCapture[], notes: ImportNotes): ResponseCapture[] {
  const out: ResponseCapture[] = [];
  let dropped = false;
  for (const rule of rules) {
    let path: string;
    if (rule.from === 'body') {
      path = kind === 'graphql' ? rule.path : rule.path.startsWith('[') ? `body${rule.path}` : `body.${rule.path}`;
    } else if (kind === 'graphql') {
      dropped = true;
      continue;
    } else {
      path = rule.from === 'status' ? 'status' : `headers.${rule.path.toLowerCase()}`;
    }
    out.push({ variable: rule.variable, path, secret: rule.secret });
  }
  if (dropped) notes.scripts++;
  return out.slice(0, LIMITS.captures);
}

/** `X-API-Key` as `x_api_key`: the placeholder name for a credential that had a literal value. */
export function placeholderNameFor(key: string): string {
  const name = key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100);
  return name || 'secret';
}

/** The base name of a file path (`pictures/avatar.png` gives `avatar.png`): never the exporter's folders. */
export function fileBaseName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? '').trim().slice(0, LIMITS.name);
}

const AUTH_SCHEMES = /^(bearer|token|jwt|digest|apikey)\s+/i;

/** A credential header with a literal value gets a placeholder: `Bearer abc` gives `Bearer {{token}}`. */
function credentialHeaderValue(name: string, value: string, notes: ImportNotes): string {
  const authorization = name.trim().toLowerCase() === 'authorization';
  const scheme = AUTH_SCHEMES.exec(value);
  let placeholder = placeholderNameFor(name);
  let prefix = '';
  if (authorization && /^basic\s+/i.test(value)) {
    placeholder = 'basicAuth';
    prefix = 'Basic ';
  } else if (authorization && scheme) {
    placeholder = 'token';
    prefix = `${value.slice(0, scheme[1]!.length)} `;
  } else if (authorization) {
    placeholder = 'token';
  }
  notes.replaced(placeholder);
  return `${prefix}{{${placeholder}}}`;
}

/**
 * Header list as header editor text. Disabled and nameless headers are left out. A credential header with a
 * literal value keeps its place with a placeholder value; one with an empty value is left out.
 */
export function headersText(entries: { name: string; value: string; enabled?: boolean }[], notes: ImportNotes): string {
  const out: Record<string, string> = {};
  for (const { name, value, enabled } of entries) {
    const key = name.trim();
    if (!key || enabled === false) continue;
    if (isCredentialHeader(key) && !isPlaceholderOnly(value)) {
      if (value.trim()) out[key] = credentialHeaderValue(key, value, notes);
      continue;
    }
    out[key] = value;
  }
  return Object.keys(out).length ? JSON.stringify(out, null, 2) : '';
}

/** Header editor text (from this package's own export) through the same rule as `headersText`. */
export function headersTextFromJson(text: string, notes: ImportNotes): string {
  if (!text.trim()) return '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return '';
  }
  if (!isObject(parsed)) return '';
  const entries = Object.entries(parsed).map(([name, value]) => ({
    name,
    value: typeof value === 'string' ? value : JSON.stringify(value),
  }));
  const result = headersText(entries, notes);
  // Unchanged: keep the text as written.
  return result && JSON.stringify(JSON.parse(result)) === JSON.stringify(parsed) ? text : result;
}

/** A credential-like URL query parameter with a literal value gets a placeholder: `api_key={{api_key}}`. */
export function urlText(url: string, notes: ImportNotes): string {
  return rewriteQuery(url, (key, value) => {
    if (!isLiteralCredential(key, value)) return undefined;
    const name = placeholderNameFor(key);
    notes.replaced(name);
    return `${encodeURIComponent(key)}={{${name}}}`;
  });
}

/** Form rows: text rows with a credential-like name and a literal value get a placeholder; files keep base names. */
export function formFieldsText(
  fields: { key: string; value: string; type: 'text' | 'file'; enabled: boolean }[],
  notes: ImportNotes,
): FormField[] {
  return fields
    .filter(f => f.key.trim() || f.value)
    .map(f => {
      if (f.type === 'file') {
        return { key: f.key, value: fileBaseName(f.value), type: 'file' as const, enabled: f.enabled };
      }
      if (!isLiteralCredential(f.key, f.value)) {
        return { key: f.key, value: f.value, type: 'text' as const, enabled: f.enabled };
      }
      const name = placeholderNameFor(f.key);
      notes.replaced(name);
      return { key: f.key, value: `{{${name}}}`, type: 'text' as const, enabled: f.enabled };
    });
}

/** Adds `key=value` to the URL's query, before any `#fragment`. */
function addQueryParam(url: string, key: string, value: string): string {
  const pair = `${encodeURIComponent(key)}=${isPlaceholderOnly(value) ? value : encodeURIComponent(value)}`;
  const hash = url.indexOf('#');
  const base = hash < 0 ? url : url.slice(0, hash);
  const glue = !base.includes('?') ? '?' : base.endsWith('?') || base.endsWith('&') ? '' : '&';
  return base + glue + pair + (hash < 0 ? '' : url.slice(hash));
}

/** Auth as a header, or as a URL query parameter for an API key in the query. */
function applyAuth(
  auth: VendorAuth | null,
  headers: VendorRequest['headers'],
  url: string,
  notes: ImportNotes,
): { headers: VendorRequest['headers']; url: string } {
  if (!auth || auth.type === 'none') return { headers, url };
  if (auth.type === 'bearer') {
    if (!auth.token.trim()) return { headers, url };
    const value = `${auth.prefix?.trim() || 'Bearer'} ${auth.token.trim()}`;
    return { headers: [{ name: 'Authorization', value, enabled: true }, ...headers], url };
  }
  if (auth.type === 'apikey') {
    if (!auth.key.trim()) return { headers, url };
    if (auth.in === 'header') {
      return { headers: [{ name: auth.key, value: auth.value, enabled: true }, ...headers], url };
    }
    return { headers, url: addQueryParam(url, auth.key, auth.value) };
  }
  if (auth.type === 'basic') {
    notes.basicAuth++;
    notes.secretNames.add('basicAuth');
    return { headers: [{ name: 'Authorization', value: 'Basic {{basicAuth}}', enabled: true }, ...headers], url };
  }
  notes.lostAuth(auth.name);
  return { headers, url };
}

const DYNAMIC_VARIABLE = /\{\{\s*\$[A-Za-z]/;

function bodyTypeFor(language: string, headers: VendorRequest['headers']): HttpBodyType {
  if (language === 'json' || language === 'xml' || language === 'text') return language;
  const type = headers.find(h => h.enabled && h.name.trim().toLowerCase() === 'content-type')?.value.toLowerCase();
  if (type && /[/+]json\b/.test(type)) return 'json';
  if (type && /[/+]xml\b/.test(type)) return 'xml';
  return 'text';
}

/**
 * One vendor request as a saved request, through the same rules for every vendor. Returns `'skip'` when the
 * request cannot be held (unknown body or method), and null when it is over the size limits (counted).
 */
export function toSavedRequest(source: VendorRequest, notes: ImportNotes): SavedRequest | 'skip' | null {
  const body = source.body;
  const description = source.description;

  // Kind: a GraphQL body, or a JSON body with a `query` string, is a GraphQL request (no URL, as before).
  const graphql =
    body.mode === 'graphql'
      ? { query: body.query, variables: body.variables, operationName: body.operationName }
      : body.mode === 'raw'
        ? graphqlFromJsonBody(body.text)
        : null;
  // Auth to headers (or a query parameter), inherited auth included.
  const authed = applyAuth(source.auth, source.headers, source.url, notes);
  if (graphql) {
    const rules = capturesFor('graphql', source.captures, notes);
    const captures = rules.length ? { captures: rules } : {};
    if ([graphql.query, graphql.variables, ...authed.headers.map(h => h.value)].some(t => DYNAMIC_VARIABLE.test(t))) {
      notes.dynamicVariables++;
    }
    return fitRequest(
      {
        query: graphql.query,
        variables: graphql.variables,
        // Credentials as placeholders; disabled headers left out.
        headers: headersText(authed.headers, notes),
        operationName: graphql.operationName,
        description,
        ...captures,
      },
      notes,
    );
  }

  const method = source.method.trim().toUpperCase() || 'GET';
  if (body.mode === 'unknown' || !HTTP_METHODS.includes(method as HttpMethod)) return 'skip';

  let bodyType: HttpBodyType = 'none';
  let text = '';
  let formFields: FormField[] = [];
  let fileName = '';
  if (body.mode === 'raw' && body.text) {
    bodyType = bodyTypeFor(body.language, authed.headers);
    text = body.text;
  } else if (body.mode === 'urlencoded') {
    bodyType = 'x-www-form-urlencoded';
    formFields = formFieldsText(
      body.fields.map(f => ({ ...f, type: 'text' as const })),
      notes,
    );
  } else if (body.mode === 'formdata') {
    bodyType = 'form-data';
    formFields = formFieldsText(body.fields, notes);
  } else if (body.mode === 'file') {
    bodyType = 'binary';
    fileName = fileBaseName(body.path);
  }
  // Files: only base names were kept; the user chooses the files again.
  if (bodyType === 'binary' || formFields.some(f => f.type === 'file')) notes.fileRequests++;

  const url = urlText(authed.url.trim(), notes);
  const texts = [url, text, ...authed.headers.map(h => h.value), ...formFields.map(f => f.value)];
  if (texts.some(t => DYNAMIC_VARIABLE.test(t))) notes.dynamicVariables++;
  const rules = capturesFor('http', source.captures, notes);
  const captures = rules.length ? { captures: rules } : {};

  return fitRequest(
    {
      type: 'http',
      method: method as HttpMethod,
      url,
      headers: headersText(authed.headers, notes),
      bodyType,
      body: text,
      formFields,
      fileName,
      description,
      ...captures,
    },
    notes,
  );
}

/**
 * Adds every placeholder name that the import created for a credential (`notes.secretNames`) as an empty secret
 * variable: to each environment that lacks it, or to a new environment `fallbackName` when there is none.
 */
export function addSecretVariables(
  environments: PortableEnvironment[],
  notes: ImportNotes,
  fallbackName: string,
): PortableEnvironment[] {
  const names = [...notes.secretNames].filter(n => VARIABLE_NAME.test(n));
  if (!names.length) return environments;
  if (!environments.length) {
    return [{ name: cleanName(fallbackName), variables: names.map(key => ({ key, value: '', secret: true })) }];
  }
  return environments.map(env => {
    const have = new Set(env.variables.map(v => v.key));
    const extra = names
      .filter(n => !have.has(n))
      .slice(0, Math.max(0, LIMITS.environmentVariables - env.variables.length));
    return extra.length
      ? { ...env, variables: [...env.variables, ...extra.map(key => ({ key, value: '', secret: true }))] }
      : env;
  });
}
