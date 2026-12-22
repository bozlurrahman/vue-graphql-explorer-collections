// HAR 1.2 files (browser DevTools "Save all as HAR", proxies such as Charles or Fiddler). No DOM, no Vue.
//
// This module only reads the HAR shape and returns `VendorRequest` objects; `toSavedRequest` (common.ts) applies the
// rules every vendor shares (COL-16, COL-18).
// - A HAR is a recording, not a collection: it holds live sessions. Cookies (`Cookie` headers and the `cookies`
//   list) are always dropped, never turned into placeholders. Responses are never read.
// - One collection; one folder per host when the requests go to more than one host. Requests are named
//   `METHOD /path`, in the order they were sent. Repeated requests (same method, URL, body) are imported once.
// - Page loads (documents, scripts, styles, images, fonts, media) are left out and counted: with Chrome's
//   `_resourceType` only `fetch` and `xhr` stay; without it, entries whose response is one of those types.
// - Only `http:` and `https:` URLs. HTTP/2 pseudo headers (`:authority`) and headers a browser sets itself
//   (`Host`, `Content-Length`, `Accept-Encoding`, `Sec-*`, ...) are dropped: `fetch` cannot send them.
// - Bodies: JSON, XML and text by MIME type (a JSON body with `query` becomes a GraphQL request), URL-encoded and
//   multipart rows from `params` (files by name only), any other type as text.
import type { PortableNode } from '../types';
import {
  addSecretVariables,
  cleanName,
  ImportError,
  ImportNotes,
  isObject,
  list,
  str,
  toSavedRequest,
  type ImportResult,
  type Json,
  type VendorBody,
} from './common';

export function isHar(data: unknown): data is { log: Json } {
  return isObject(data) && isObject(data.log) && Array.isArray(data.log.entries);
}

/** Request headers a browser sets itself (forbidden for `fetch`), or that describe the recorded connection. */
const BROWSER_HEADERS = new Set([
  'accept-charset',
  'accept-encoding',
  'access-control-request-headers',
  'access-control-request-method',
  'connection',
  'content-length',
  'cookie',
  'cookie2',
  'date',
  'dnt',
  'expect',
  'host',
  'keep-alive',
  'origin',
  'priority',
  'referer',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
]);

function browserHeader(name: string): boolean {
  const n = name.trim().toLowerCase();
  return n.startsWith(':') || n.startsWith('sec-') || n.startsWith('proxy-') || BROWSER_HEADERS.has(n);
}

const PAGE_RESOURCE_TYPES = new Set([
  'document',
  'stylesheet',
  'script',
  'image',
  'font',
  'media',
  'manifest',
  'texttrack',
  'ping',
  'preflight',
  'other',
]);
const PAGE_RESPONSE =
  /^(text\/(html|css|javascript)|image\/|font\/|audio\/|video\/|application\/(x-)?(javascript|font|wasm))/;

/** True for a page load (document, script, style, image, font, media) rather than an API call. */
function pageResource(entry: Json, typed: boolean): boolean {
  if (typed) {
    const type = str(entry._resourceType).toLowerCase();
    return type !== 'fetch' && type !== 'xhr' && (PAGE_RESOURCE_TYPES.has(type) || !type);
  }
  const response = isObject(entry.response) ? entry.response : {};
  const content = isObject(response.content) ? response.content : {};
  return PAGE_RESPONSE.test(str(content.mimeType).toLowerCase());
}

function body(postData: unknown, contentType: string): VendorBody {
  if (!isObject(postData)) return { mode: 'none' };
  const mime = (str(postData.mimeType) || contentType).toLowerCase().split(';')[0]!.trim();
  const text = str(postData.text);
  const params = list(postData.params).filter(isObject);
  if (mime === 'application/x-www-form-urlencoded') {
    const fields = params.length
      ? params.map(p => ({ key: str(p.name), value: str(p.value), enabled: true }))
      : [...new URLSearchParams(text)].map(([key, value]) => ({ key, value, enabled: true }));
    return { mode: 'urlencoded', fields };
  }
  if (mime === 'multipart/form-data') {
    // Browsers record the multipart text without file contents; the rows come from `params`.
    return {
      mode: 'formdata',
      fields: params.map(p =>
        str(p.fileName)
          ? { key: str(p.name), value: str(p.fileName), type: 'file' as const, enabled: true }
          : { key: str(p.name), value: str(p.value), type: 'text' as const, enabled: true },
      ),
    };
  }
  if (!text) return { mode: 'none' };
  if (/[/+]json$/.test(mime)) return { mode: 'raw', text, language: 'json' };
  if (/[/+]xml$/.test(mime)) return { mode: 'raw', text, language: 'xml' };
  if (mime.startsWith('text/')) return { mode: 'raw', text, language: 'text' };
  // A body that is not text (an upload recorded as bytes) cannot be held: the file name is not in a HAR.
  if (postData.encoding === 'base64' || /^(application\/octet-stream|image\/|audio\/|video\/)/.test(mime)) {
    return { mode: 'file', path: '' };
  }
  return { mode: 'raw', text, language: '' };
}

/** `GET /books/1?x=2` for a URL; the query string is left out of the name (it may hold a key). */
function requestName(method: string, url: URL): string {
  return cleanName(`${method} ${decodeURIComponentSafe(url.pathname) || '/'}`);
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function importHar(data: { log: Json }): ImportResult {
  const notes = new ImportNotes();
  const skipped: string[] = [];
  const entries = list(data.log.entries).filter(isObject);
  if (!entries.length) throw new ImportError('The HAR file has no requests.');
  const typed = entries.some(e => typeof e._resourceType === 'string');

  let pages = 0;
  let repeats = 0;
  let otherSchemes = 0;
  let cookies = 0;
  let browserSet = 0;
  let preflights = 0;
  const seen = new Set<string>();
  const byHost = new Map<string, PortableNode[]>();

  for (const entry of entries) {
    const req = isObject(entry.request) ? entry.request : null;
    if (!req) continue;
    let url: URL;
    try {
      url = new URL(str(req.url));
    } catch {
      otherSchemes++;
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      otherSchemes++;
      continue;
    }
    const method = str(req.method).toUpperCase() || 'GET';
    // The browser's own CORS check before a request: not something to send by hand.
    const reqHeaders = list(req.headers).filter(isObject);
    if (method === 'OPTIONS' && reqHeaders.some(h => str(h.name).toLowerCase() === 'access-control-request-method')) {
      preflights++;
      continue;
    }
    if (pageResource(entry, typed)) {
      pages++;
      continue;
    }
    const postData = isObject(req.postData) ? req.postData : null;
    const key = `${method} ${url.href} ${postData ? str(postData.text) : ''}`;
    if (seen.has(key)) {
      repeats++;
      continue;
    }
    seen.add(key);

    const headers: { name: string; value: string; enabled: boolean }[] = [];
    for (const h of reqHeaders) {
      const name = str(h.name);
      const lower = name.trim().toLowerCase();
      if (lower === 'cookie' || lower === 'cookie2') {
        cookies++;
        continue;
      }
      if (browserHeader(name)) {
        browserSet++;
        continue;
      }
      headers.push({ name, value: str(h.value), enabled: true });
    }
    if (list(req.cookies).length && !headers.some(h => h.name.toLowerCase() === 'cookie')) cookies++;
    const contentType = headers.find(h => h.name.trim().toLowerCase() === 'content-type')?.value ?? '';

    const name = requestName(method, url);
    const saved = toSavedRequest(
      {
        name,
        description: '',
        method,
        url: url.href,
        headers,
        auth: null,
        body: body(postData, contentType),
        captures: [],
      },
      notes,
    );
    if (saved === 'skip') {
      skipped.push(`${url.host} / ${name}`);
      continue;
    }
    if (!saved) continue;
    notes.countNode();
    const requests = byHost.get(url.host) ?? [];
    requests.push({ kind: 'request', name, request: saved });
    byHost.set(url.host, requests);
  }

  const hosts = [...byHost.keys()];
  const title = isObject(list(data.log.pages)[0]) ? str((list(data.log.pages)[0] as Json).title) : '';
  const collectionName = cleanName(hosts.length === 1 ? `HAR ${hosts[0]}` : title ? `HAR ${title}` : 'HAR import');
  notes.countNode();
  const children: PortableNode[] =
    hosts.length === 1
      ? byHost.get(hosts[0]!)!
      : hosts.map(host => {
          notes.countNode();
          return { kind: 'folder' as const, name: cleanName(host), children: byHost.get(host)! };
        });
  const collections: PortableNode[] = hosts.length ? [{ kind: 'collection', name: collectionName, children }] : [];

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  if (cookies) {
    notes.other.push(
      `Cookies of ${plural(cookies, 'request were', 'requests were')} left out: a HAR holds live sessions. Send ` +
        'credentials with an Authorization header and a {{token}} placeholder instead.',
    );
  }
  if (pages) {
    notes.other.push(
      `${plural(pages, 'page load was', 'page loads were')} left out (documents, scripts, styles, images, fonts); ` +
        'only API calls are imported.',
    );
  }
  if (preflights) {
    notes.other.push(`${plural(preflights, 'CORS preflight request was', 'CORS preflight requests were')} left out.`);
  }
  if (repeats) notes.other.push(`${plural(repeats, 'repeated request was', 'repeated requests were')} imported once.`);
  if (otherSchemes) {
    notes.other.push(
      `${plural(otherSchemes, 'request', 'requests')} with other URLs (data:, ws:, extensions) left out.`,
    );
  }
  if (browserSet) {
    notes.other.push('Headers the browser sets itself (Host, Origin, User-Agent, Sec-*, ...) were left out.');
  }
  const environments = addSecretVariables([], notes, `${collectionName} variables`);
  return { format: 'har', collections, environments, skipped, notes: notes.notes() };
}
