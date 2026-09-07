import type { OrderStatus } from "@/lib/types";

/**
 * Status → badge tone, mirroring the order state machine in the API.
 *
 * Lives here rather than in a page module because Next.js only permits a fixed
 * set of exports from a `page.tsx`; anything shared has to be its own module.
 */
export const STATUS_TONE: Record<OrderStatus, "default" | "accent" | "success" | "outline"> = {
  DRAFT: "outline",
  PENDING: "accent",
  CONFIRMED: "accent",
  PACKED: "accent",
  DISPATCHED: "accent",
  DELIVERED: "success",
  CANCELLED: "default",
  RETURN_REQUESTED: "outline",
  RETURNED: "outline",
  REFUNDED: "default",
};
