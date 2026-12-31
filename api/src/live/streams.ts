import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from '../common/http-error.js';
import type { Live } from './live.js';

const HEARTBEAT_MS = 25_000;
const LIFETIME_MS = 15 * 60_000;
const MAX_PER_CLIENT = 12;

export class Streams {
  private readonly open = new Map<() => void, string>();

  constructor(private readonly live: Live | null) {}

  start(request: FastifyRequest, reply: FastifyReply, villageId: string): void {
    if (!this.live) {
      void reply.code(204).send();
      return;
    }
    const client = request.ip;
    const used = [...this.open.values()].filter((other) => other === client).length;
    if (used >= MAX_PER_CLIENT) throw new HttpError(429, 'Há abas demais abertas. Feche uma e recarregue.');

    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'close',
      'x-accel-buffering': 'no',
    });
    raw.write('retry: 3000\n\n');

    const unsubscribe = this.live.subscribe(villageId, (event) => {
      raw.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => raw.write(':\n\n'), HEARTBEAT_MS);
    const end = () => {
      clearInterval(heartbeat);
      clearTimeout(expiry);
      unsubscribe();
      this.open.delete(end);
      raw.end();
    };
    const expiry = setTimeout(end, LIFETIME_MS);
    this.open.set(end, client);
    raw.on('close', end);
  }

  closeAll(): void {
    for (const end of this.open.keys()) end();
  }
}
