import { connect, type Socket } from 'node:net';
import type { FastifyInstance } from 'fastify';

// M22-01: a request written by hand on a real socket, so a test can send the head and only part of the body and see
// whether the api answers without the rest. `app.inject` cannot show that.

export async function listen(app: FastifyInstance) {
  const sockets: Socket[] = [];
  app.server.on('connection', (s) => sockets.push(s));
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('not listening');
  return { port: address.port, sockets };
}

export type RawAnswer = {
  status: number;
  headers: Record<string, string>;
  body: string;
  /** The server closed (or reset) the connection within the wait. */
  closed: boolean;
};

export type RawRequest = {
  method: string;
  path: string;
  headers?: Record<string, string>;
  /** Announced in content-length. Absent with `chunked`, or when the request has no body. */
  length?: number;
  /** What is really sent of the body, right after the head. */
  send?: Buffer | string;
  /** The rest of the body, sent when this resolves. */
  later?: Promise<Buffer | string>;
  chunked?: boolean;
  /** Keep writing zero bytes, as fast as the server takes them, until `length` is sent or the connection ends. */
  flood?: boolean;
  /** How long to wait for an answer (and then for the close). */
  waitMs?: number;
};

/** The answer as far as it has arrived, or null while the head or the announced body is incomplete. */
function parse(data: string): Omit<RawAnswer, 'closed'> | null {
  // `Expect: 100-continue` gets an interim answer first; it is not the answer.
  const text = data.replace(/^(HTTP\/1\.1 100 [^\r]*\r\n\r\n)+/, '');
  const end = text.indexOf('\r\n\r\n');
  if (end < 0) return null;
  const [first = '', ...lines] = text.slice(0, end).split('\r\n');
  const headers = Object.fromEntries(
    lines.map((l) => {
      const at = l.indexOf(':');
      return [l.slice(0, at).toLowerCase(), l.slice(at + 1).trim()];
    }),
  );
  const body = text.slice(end + 4);
  if (body.length < Number(headers['content-length'] ?? 0)) return null;
  return { status: Number(first.split(' ')[1]), headers, body };
}

/** Resolves with the answer, or null when none came within `waitMs` (the server is still reading). */
export function rawRequest(port: number, r: RawRequest): Promise<RawAnswer | null> {
  const waitMs = r.waitMs ?? 5000;
  return new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    let data = '';
    let closed = false;
    let answer: Omit<RawAnswer, 'closed'> | null = null;
    const done = () => {
      clearTimeout(timer);
      socket.destroy();
      resolve(answer && { ...answer, closed });
    };
    let timer = setTimeout(done, waitMs);
    socket.on('data', (d) => {
      data += d.toString('utf8');
      if (answer) return;
      answer = parse(data);
      if (!answer) return;
      // A closing answer: wait to see the close. A kept-alive one is complete now.
      if (answer.headers.connection !== 'close') return done();
      clearTimeout(timer);
      timer = setTimeout(done, waitMs);
    });
    socket.on('error', () => {}); // a reset: 'close' follows
    socket.on('close', () => {
      closed = true;
      done();
    });
    const head = [
      `${r.method} ${r.path} HTTP/1.1`,
      'host: 127.0.0.1',
      ...Object.entries(r.headers ?? {}).map(([k, v]) => `${k}: ${v}`),
      ...(r.chunked ? ['transfer-encoding: chunked'] : []),
      ...(r.length === undefined ? [] : [`content-length: ${r.length}`]),
    ];
    socket.write(`${head.join('\r\n')}\r\n\r\n`);
    if (r.send !== undefined) socket.write(r.send);
    void r.later?.then((rest) => socket.write(rest));
    if (!r.flood) return;
    const block = Buffer.alloc(64 * 1024);
    let left = (r.length ?? 0) - Buffer.byteLength(r.send ?? '');
    const pump = () => {
      while (left > 0 && !socket.destroyed && socket.writable) {
        const part = left < block.length ? block.subarray(0, left) : block;
        left -= part.length;
        if (!socket.write(part)) return void socket.once('drain', pump);
      }
    };
    pump();
  });
}
