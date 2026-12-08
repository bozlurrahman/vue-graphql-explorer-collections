// Shared parts of the importers: the result shape, name and header clean-up, and the notes they collect.
// No DOM, no Vue. Values are never put into notes or errors: only names and counts.
import { isCredentialHeader } from '../credentials';
import { LIMITS, VARIABLE_NAME } from '../limits';
import { isPlaceholderOnly } from '../placeholders';
import type { EnvironmentVariable, PortableEnvironment, PortableNode, SavedRequest } from '../types';

export type ImportFormat = 'native' | 'postman' | 'postman-environment' | 'insomnia';

export interface ImportResult {
  format: ImportFormat;
  /** Top-level collections, each with its folders and requests. */
  collections: PortableNode[];
  /** Secret variables keep their value here; it goes to this browser only when the import is applied. */
  environments: PortableEnvironment[];
  /** Requests left out because they are not GraphQL, as `Collection / Folder / Request`. */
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

/** Counts of what an import left out or changed; `notes()` turns them into sentences. */
export class ImportNotes {
  credentialHeaders = 0;
  scripts = 0;
  unsupportedAuth = 0;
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

  notes(): string[] {
    const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    const out: string[] = [];
    if (this.credentialHeaders) {
      out.push(
        `${plural(this.credentialHeaders, 'credential header was', 'credential headers were')} left out ` +
          '(only placeholders such as "Bearer {{token}}" are saved).',
      );
    }
    if (this.unsupportedAuth) {
      out.push(
        `${plural(this.unsupportedAuth, 'request uses', 'requests use')} an auth type other than Bearer or API key; ` +
          'add an Authorization header with a placeholder instead.',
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

/** Header list (Postman `header`, Insomnia `headers`) as header editor text. Credential values are left out. */
export function headersText(entries: { name: string; value: string }[], notes: ImportNotes): string {
  const out: Record<string, string> = {};
  for (const { name, value } of entries) {
    const key = name.trim();
    if (!key) continue;
    if (isCredentialHeader(key) && !isPlaceholderOnly(value)) {
      notes.credentialHeaders++;
      continue;
    }
    out[key] = value;
  }
  return Object.keys(out).length ? JSON.stringify(out, null, 2) : '';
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
export function fitRequest(request: SavedRequest, notes: ImportNotes): SavedRequest | null {
  if (
    request.query.length > LIMITS.query ||
    request.variables.length > LIMITS.variables ||
    request.headers.length > LIMITS.headers
  ) {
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
