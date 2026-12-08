// Paths into a GraphQL result for post-response rules: `data.login.token`, `data.items[0].id`, `data.items.0.id`.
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
