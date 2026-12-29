import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * M22-01: a refused phone request is not read to its end. `connection: close` makes Node send the answer and then
 * close the socket; without it Node would take in (and throw away) the rest of the body to keep the connection alive.
 * A request whose body has already arrived, and one without a body, keep their connection.
 */
export function stopReading(req: FastifyRequest, reply: FastifyReply): void {
  // `complete` is false only for a real socket with body bytes still to come (`app.inject` has no such field).
  if (req.raw.complete === false) reply.header('connection', 'close');
}
