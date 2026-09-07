import { z } from "zod";

/**
 * Cursor pagination, not offset.
 *
 * OFFSET degrades linearly — `OFFSET 100000` makes Postgres walk and discard
 * 100,000 rows — and it silently skips or repeats records when rows are
 * inserted mid-scroll, which for an order list under live traffic is constant.
 * A keyset cursor is O(log n) and stable.
 */
export const cursorPaginationSchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CursorPagination = z.infer<typeof cursorPaginationSchema>;

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

/**
 * Fetch limit+1 rows, then use the presence of the extra row to decide
 * `hasMore` without a second COUNT query.
 */
export function buildPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  return {
    data,
    hasMore,
    nextCursor: hasMore ? (data[data.length - 1]?.id ?? null) : null,
  };
}

/** Prisma cursor args. `skip: 1` excludes the cursor row itself. */
export function cursorArgs(cursor: string | undefined, limit: number) {
  return {
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  };
}
