// Paths into a response for post-response rules. GraphQL: into the result (`data.login.token`, `data.items[0].id`,
// `data.items.0.id`). REST: into `{ status, headers, body }` (`body.token`, `headers.x-request-id`, `status`).
// No DOM, no Vue.

const SEGMENT = /^[A-Za-z_$][\w$-]*$|^\d+$/;

/** The segments of `path`, or null when it is not a valid path. */
export function parsePath(path: string): string[] | null {
  const text = path.trim().replace(/\[(\d+)\]/g, '.$1');
  if (!text) return null;
  const parts = text.split('.');
  return parts.every(p => SEGMENT.test(p)) ? parts : null;
}

/** The value at `path`, or `found: false` when the path is invalid or leads nowhere. */
export function readPath(value: unknown, path: string): { found: boolean; value?: unknown } {
  const parts = parsePath(path);
  if (!parts) return { found: false };
  let current: unknown = value;
  for (const part of parts) {
    if (current === null || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, part)) {
      return { found: false };
    }
    current = (current as Record<string, unknown>)[part];
  }
  return current === undefined ? { found: false } : { found: true, value: current };
}

/** A captured value as an environment value: strings as they are, everything else as JSON. */
export function valueText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** What a REST rule reads: the status, the response headers (names in lower case) and the body (parsed JSON or text). */
export function restResponseRoot(response: {
  status?: number;
  responseHeaders?: Record<string, string>;
  result?: unknown;
}): { status: number | undefined; headers: Record<string, string>; body: unknown } {
  return { status: response.status, headers: response.responseHeaders ?? {}, body: response.result };
}

/** A REST path with the header name in lower case (`headers.X-Request-Id` reads `x-request-id`). */
export function restPath(path: string): string {
  const parts = parsePath(path);
  if (!parts || parts[0] !== 'headers' || parts.length < 2) return path;
  return ['headers', parts[1]!.toLowerCase(), ...parts.slice(2)].join('.');
}
