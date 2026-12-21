// Demo server for the playgrounds: a small GraphQL API, so contributors need nothing else.
//
//   npm run playground:server          # http://localhost:4100/graphql (PORT=... to change)
//
// HTTP POST /graphql only (no subscriptions), a small REST API at /api (for REST requests, COL-14: books, login,
// upload; CORS open, so it also works cross-origin), plus the collections handler (this repository's server entry,
// from `dist/server`: run `npm run build` first) at /collections. Everything is in memory and resets on restart;
// GX_DATABASE_URL=sqlite:./collections.db keeps the collections in a file. Uses only the root dev dependencies.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { buildSchema, graphql } from 'graphql';
import { createCollectionsHandler, createStore } from '../../dist/server/index.js';

const PORT = Number(process.env.PORT ?? 4100);

// Demo only: everyone may read and write. A real host checks its own session here.
const collections = createCollectionsHandler({
  store: createStore(process.env.GX_DATABASE_URL ?? 'sqlite::memory:'),
  authorize: () => true,
  basePath: '/collections',
});

const schema = buildSchema(`
  """A book in the demo library."""
  type Book {
    id: ID!
    title: String!
    author: String!
    year: Int
  }

  type Query {
    books(author: String): [Book!]!
    book(id: ID!): Book
    """Names (never values) of the request headers the server got."""
    requestHeaders: [String!]!
    """The signed-in user. Needs the header \`Authorization: Bearer <token>\` from \`login\`."""
    me: User!
  }

  type User {
    name: String!
  }

  type LoginResult {
    token: String!
    user: User!
  }

  type Mutation {
    addBook(title: String!, author: String!, year: Int): Book!
    """Demo sign-in: any name, password \`demo\`. Returns a token for \`me\` (kept in memory)."""
    login(name: String!, password: String!): LoginResult!
  }
`);

const books = [
  { id: '1', title: 'The Pragmatic Programmer', author: 'Hunt and Thomas', year: 1999 },
  { id: '2', title: 'Refactoring', author: 'Martin Fowler', year: 1999 },
  { id: '3', title: 'Domain-Driven Design', author: 'Eric Evans', year: 2003 },
];

/** Demo tokens: token -> user name. In memory, reset on restart. */
const tokens = new Map();

const rootValue = {
  login: ({ name, password }) => {
    if (password !== 'demo') throw new Error('Wrong password (the demo password is "demo").');
    const token = randomUUID();
    tokens.set(token, name);
    return { token, user: { name } };
  },
  me: (_args, context) => {
    const name = signedIn(context.headers);
    if (!name) throw new Error('Not signed in: send "Authorization: Bearer <token>" with a token from login.');
    return { name };
  },
  books: ({ author }) => (author ? books.filter(b => b.author.includes(author)) : books),
  book: ({ id }) => books.find(b => b.id === id) ?? null,
  requestHeaders: (_args, context) => Object.keys(context.headers).sort(),
  addBook: ({ title, author, year }) => {
    const book = { id: String(books.length + 1), title, author, year: year ?? null };
    books.push(book);
    return book;
  },
};

/** The user name for an `Authorization: Bearer <token>` header from `login`, or undefined. */
function signedIn(headers) {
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
async function api(req, res) {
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
    if (!signedIn(req.headers))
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
    const name = signedIn(req.headers);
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
}

const server = createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('access-control-expose-headers', 'x-request-id');
  if (req.method === 'OPTIONS') return res.end();
  if (req.url === '/collections' || req.url?.startsWith('/collections/')) return collections(req, res);
  if (req.url === '/api' || req.url?.startsWith('/api/') || req.url?.startsWith('/api?')) return api(req, res);
  if (req.url?.split('?')[0] !== '/graphql' || req.method !== 'POST') {
    res.statusCode = 404;
    return res.end('POST /graphql, /api, /collections');
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1_000_000) return res.writeHead(413).end();
  }
  let params;
  try {
    params = JSON.parse(body);
  } catch {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ errors: [{ message: 'Body is not JSON' }] }));
  }
  const result = await graphql({
    schema,
    source: String(params.query ?? ''),
    rootValue,
    contextValue: { headers: req.headers },
    variableValues: params.variables ?? undefined,
    operationName: params.operationName ?? undefined,
  });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(result));
});

server.listen(PORT, () =>
  console.log(
    `Demo server: http://localhost:${PORT}/graphql, REST http://localhost:${PORT}/api, ` +
      `collections: http://localhost:${PORT}/collections`,
  ),
);
