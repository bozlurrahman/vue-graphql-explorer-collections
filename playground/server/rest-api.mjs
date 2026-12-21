// The demo server's REST API at /api, for REST requests (COL-14): books, login with a token, `me`, upload. Its own
// module so the component tests can run it on a real `node:http` server. Shares the book list and the tokens with
// the GraphQL API (a token from either login works for both). No content of uploads or credentials is logged.
import { randomUUID } from 'node:crypto';

/** The user name for an `Authorization: Bearer <token>` header from `login`, or undefined. */
export function signedIn(tokens, headers) {
  const match = /^Bearer\s+(.+)$/i.exec(String(headers.authorization ?? ''));
  return match ? tokens.get(match[1].trim()) : undefined;
}

/** The request body as bytes, or null when it is larger than `limit`. */
async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const API_HELP =
  'GET /api/books[?author=], GET /api/books/:id, POST /api/books (JSON, Bearer token), POST /api/login, ' +
  'GET /api/me (Bearer token), POST /api/upload (form-data, x-www-form-urlencoded or any binary body)';

/**
 * The REST API. JSON in and out; every response carries `x-request-id` (for post-response rules on headers). Upload
 * answers with names, sizes and types only, never content. Errors: `{ error }` with a 4xx status.
 */
export function createRestApi({ books, tokens }) {
  return async function api(req, res) {
    // CORS open, so the API also works cross-origin; `x-request-id` readable for post-response rules.
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('access-control-expose-headers', 'x-request-id');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/\/+$/, '');
    const send = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json', 'x-request-id': randomUUID() });
      res.end(JSON.stringify(value));
    };
    const json = async () => {
      const bytes = await readBody(req, 1_000_000);
      if (!bytes) return { error: [413, 'Body is larger than 1 MB.'] };
      try {
        return { value: JSON.parse(bytes.toString('utf8') || 'null') };
      } catch {
        return { error: [400, 'Body is not JSON. Choose body type JSON.'] };
      }
    };

    if (path === '/api/books' && req.method === 'GET') {
      const author = url.searchParams.get('author');
      return send(200, author ? books.filter(b => b.author.includes(author)) : books);
    }
    const one = /^\/api\/books\/([^/]+)$/.exec(path);
    if (one && req.method === 'GET') {
      const book = books.find(b => b.id === decodeURIComponent(one[1]));
      return book ? send(200, book) : send(404, { error: `No book with id ${one[1]}.` });
    }
    if (path === '/api/books' && req.method === 'POST') {
      if (!signedIn(tokens, req.headers))
        return send(401, { error: 'Send "Authorization: Bearer <token>" from POST /api/login.' });
      const body = await json();
      if (body.error) return send(...body.error);
      const { title, author, year } = body.value ?? {};
      if (typeof title !== 'string' || typeof author !== 'string') {
        return send(400, { error: 'Send { "title": "...", "author": "...", "year": 2000 }.' });
      }
      const book = { id: String(books.length + 1), title, author, year: Number.isInteger(year) ? year : null };
      books.push(book);
      return send(201, book);
    }
    if (path === '/api/login' && req.method === 'POST') {
      const body = await json();
      if (body.error) return send(...body.error);
      const { name, password } = body.value ?? {};
      if (typeof name !== 'string' || !name) return send(400, { error: 'Send { "name": "...", "password": "demo" }.' });
      if (password !== 'demo') return send(401, { error: 'Wrong password (the demo password is "demo").' });
      const token = randomUUID();
      tokens.set(token, name);
      return send(200, { token, user: { name } });
    }
    if (path === '/api/me' && req.method === 'GET') {
      const name = signedIn(tokens, req.headers);
      return name
        ? send(200, { name })
        : send(401, { error: 'Send "Authorization: Bearer <token>" from POST /api/login.' });
    }
    if (path === '/api/upload' && req.method === 'POST') {
      const type = String(req.headers['content-type'] ?? '');
      const bytes = await readBody(req, 5_000_000);
      if (!bytes) return send(413, { error: 'Body is larger than 5 MB.' });
      if (/^multipart\/form-data|^application\/x-www-form-urlencoded/i.test(type)) {
        const form = await new Request('http://localhost/', {
          method: 'POST',
          headers: { 'content-type': type },
          body: bytes,
        }).formData();
        const fields = [...form.entries()].map(([key, value]) =>
          typeof value === 'string'
            ? { key, type: 'text', length: value.length }
            : { key, type: 'file', fileName: value.name, size: value.size, contentType: value.type },
        );
        return send(200, { kind: type.startsWith('multipart') ? 'form-data' : 'x-www-form-urlencoded', fields });
      }
      return send(200, { kind: 'binary', contentType: type || null, size: bytes.length });
    }
    return send(404, { error: `Not found. Routes: ${API_HELP}.` });
  };
}
