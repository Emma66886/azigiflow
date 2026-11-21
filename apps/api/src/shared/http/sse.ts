import type { FastifyReply } from 'fastify';

const HEARTBEAT_MS = 15_000;

/**
 * Minimal Server-Sent Events writer over a hijacked reply. Writes after the
 * client disconnects are dropped, so producers can keep working and persist
 * their results without special-casing the socket.
 */
export class SseStream {
  private closed = false;
  private readonly heartbeat: NodeJS.Timeout;

  constructor(private readonly reply: FastifyReply) {
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    raw.flushHeaders();

    this.heartbeat = setInterval(() => this.write(': keep-alive\n\n'), HEARTBEAT_MS);
    raw.on('close', () => this.markClosed());
  }

  get isClosed() {
    return this.closed;
  }

  send(event: string, data: unknown) {
    this.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  end() {
    if (this.closed) return;
    this.markClosed();
    this.reply.raw.end();
  }

  private write(chunk: string) {
    if (this.closed) return;
    this.reply.raw.write(chunk);
  }

  private markClosed() {
    this.closed = true;
    clearInterval(this.heartbeat);
  }
}

export function wantsEventStream(accept: string | undefined): boolean {
  return Boolean(accept?.includes('text/event-stream'));
}
