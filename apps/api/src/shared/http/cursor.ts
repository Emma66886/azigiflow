import { z } from 'zod';
import { unprocessable } from '../errors/app-error.js';

export interface Cursor {
  createdAt: Date;
  id: string;
}

const cursorSchema = z.object({ t: z.iso.datetime(), i: z.uuid() });

/** Opaque keyset cursor over (created_at, id), stable under concurrent inserts. */
export function encodeCursor(cursor: Cursor): string {
  const payload = JSON.stringify({ t: cursor.createdAt.toISOString(), i: cursor.id });
  return Buffer.from(payload).toString('base64url');
}

export function decodeCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return { createdAt: new Date(parsed.t), id: parsed.i };
  } catch {
    throw unprocessable('The pagination cursor is invalid.', [
      { field: 'cursor', message: 'Invalid cursor' },
    ]);
  }
}

/** Splits a `limit + 1` result into a page and the cursor for the next one. */
export function paginate<T extends { createdAt: Date; id: string }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  return {
    items: page,
    page: {
      next_cursor: hasMore && last ? encodeCursor(last) : null,
      has_more: hasMore,
    },
  };
}
