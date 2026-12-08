// Input checks for the handler. Every value that reaches a store went through one of these functions, so stores
// can trust shapes and sizes. Errors carry a message for the client; they never echo values back.
import { headersForStorage } from '../shared/credentials';
import type {
  EnvironmentChanges,
  EnvironmentVariable,
  NodeChanges,
  NodeKind,
  ResponseCapture,
  SavedRequest,
} from '../shared/types';

export class InputError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'InputError';
    this.status = status;
  }
}

export const LIMITS = {
  name: 200,
  query: 256 * 1024,
  variables: 64 * 1024,
  headers: 16 * 1024,
  description: 16 * 1024,
  captures: 50,
  path: 500,
  environmentVariables: 500,
  value: 64 * 1024,
};

/** Names a placeholder can use (`{{name}}`). */
const VARIABLE_NAME = /^[A-Za-z0-9_.-]{1,100}$/;
const KINDS: NodeKind[] = ['collection', 'folder', 'request'];

type Json = Record<string, unknown>;

export function object(value: unknown, what = 'The body'): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError(`${what} must be an object.`);
  return value as Json;
}

function text(value: unknown, field: string, max: number, { required = false } = {}): string {
  if (value === undefined || value === null) {
    if (required) throw new InputError(`\`${field}\` is required.`);
    return '';
  }
  if (typeof value !== 'string') throw new InputError(`\`${field}\` must be a string.`);
  if (value.length > max) throw new InputError(`\`${field}\` is longer than ${max} characters.`);
  return value;
}

export function name(value: unknown, field = 'name'): string {
  const result = text(value, field, LIMITS.name, { required: true }).trim();
  if (!result) throw new InputError(`\`${field}\` must not be empty.`);
  return result;
}

export function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value || value.length > 100) throw new InputError(`\`${field}\` must be an id.`);
  return value;
}

export function optionalId(value: unknown, field: string): string | null {
  return value === null ? null : id(value, field);
}

export function version(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1)
    throw new InputError('`version` must be a positive integer.');
  return n;
}

function position(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new InputError('`position` must be a number.');
  return value;
}

export function kind(value: unknown): NodeKind {
  if (!KINDS.includes(value as NodeKind)) throw new InputError('`kind` must be collection, folder or request.');
  return value as NodeKind;
}

function captures(value: unknown): ResponseCapture[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value) || value.length > LIMITS.captures) {
    throw new InputError(`\`request.captures\` must be a list of at most ${LIMITS.captures} rules.`);
  }
  return value.map((item, i) => {
    const rule = object(item, `\`request.captures[${i}]\``);
    const variable = text(rule.variable, `request.captures[${i}].variable`, 100, { required: true });
    if (!VARIABLE_NAME.test(variable)) throw new InputError(`\`request.captures[${i}].variable\` is not a valid name.`);
    const path = text(rule.path, `request.captures[${i}].path`, LIMITS.path, { required: true });
    return { variable, path, secret: rule.secret === true };
  });
}

/** A saved request, with credential headers removed (placeholder-only values stay). */
export function request(value: unknown): SavedRequest {
  const r = object(value, '`request`');
  const operationName = r.operationName === null || r.operationName === undefined ? null : r.operationName;
  const rules = captures(r.captures);
  return {
    query: text(r.query, 'request.query', LIMITS.query),
    variables: text(r.variables, 'request.variables', LIMITS.variables),
    headers: headersForStorage(text(r.headers, 'request.headers', LIMITS.headers)),
    operationName: operationName === null ? null : text(operationName, 'request.operationName', LIMITS.name),
    description: text(r.description, 'request.description', LIMITS.description),
    ...(rules && rules.length ? { captures: rules } : {}),
  };
}

export interface NodeInput {
  workspaceId: string;
  parentId: string | null;
  kind: NodeKind;
  name: string;
  position?: number;
  request?: SavedRequest;
}

export function newNode(body: unknown): NodeInput {
  const b = object(body);
  const k = kind(b.kind);
  const input: NodeInput = {
    workspaceId: id(b.workspaceId, 'workspaceId'),
    parentId: b.parentId === undefined ? null : optionalId(b.parentId, 'parentId'),
    kind: k,
    name: name(b.name),
  };
  if (b.position !== undefined) input.position = position(b.position);
  if (k === 'request') input.request = request(b.request ?? {});
  return input;
}

export function nodeChanges(body: unknown): NodeChanges {
  const b = object(body);
  const changes: NodeChanges = {};
  if (b.name !== undefined) changes.name = name(b.name);
  if (b.parentId !== undefined) changes.parentId = optionalId(b.parentId, 'parentId');
  if (b.position !== undefined) changes.position = position(b.position);
  if (b.request !== undefined) changes.request = request(b.request);
  return changes;
}

/** Environment variables, with secret values blanked: secret values stay in the browser. */
export function variables(value: unknown): EnvironmentVariable[] {
  if (!Array.isArray(value) || value.length > LIMITS.environmentVariables) {
    throw new InputError(`\`variables\` must be a list of at most ${LIMITS.environmentVariables} entries.`);
  }
  const seen = new Set<string>();
  return value.map((item, i) => {
    const v = object(item, `\`variables[${i}]\``);
    const key = text(v.key, `variables[${i}].key`, 100, { required: true });
    if (!VARIABLE_NAME.test(key)) throw new InputError(`\`variables[${i}].key\` is not a valid name.`);
    if (seen.has(key)) throw new InputError(`\`variables\` has the name "${key}" twice.`);
    seen.add(key);
    const secret = v.secret === true;
    const val = text(v.value, `variables[${i}].value`, LIMITS.value);
    return { key, value: secret ? '' : val, secret };
  });
}

export function environmentChanges(body: unknown): EnvironmentChanges {
  const b = object(body);
  const changes: EnvironmentChanges = {};
  if (b.name !== undefined) changes.name = name(b.name);
  if (b.variables !== undefined) changes.variables = variables(b.variables);
  return changes;
}
