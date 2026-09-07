import { describe, expect, it } from "vitest";
import { OrderStatus } from "@prisma/client";
import { assertTransition } from "@/modules/order/order.service";
import { InvalidStateTransitionError } from "@/lib/errors";

/**
 * The order state machine.
 *
 * These are business rules with money and stock attached: PACKED → DISPATCHED
 * releases a reservation and deducts physical stock, so an illegal transition
 * is not a cosmetic bug. The table is the single source of truth and the UI
 * reads from it, so testing it here covers both.
 */

const legal: Array<[OrderStatus, OrderStatus]> = [
  [OrderStatus.PENDING, OrderStatus.CONFIRMED],
  [OrderStatus.PENDING, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED, OrderStatus.PACKED],
  [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.PACKED, OrderStatus.DISPATCHED],
  [OrderStatus.DISPATCHED, OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED, OrderStatus.RETURN_REQUESTED],
  [OrderStatus.RETURNED, OrderStatus.REFUNDED],
];

const illegal: Array<[OrderStatus, OrderStatus, string]> = [
  [OrderStatus.PENDING, OrderStatus.DISPATCHED, "cannot dispatch without packing"],
  [OrderStatus.CONFIRMED, OrderStatus.DISPATCHED, "must be packed first"],
  [OrderStatus.CONFIRMED, OrderStatus.CONFIRMED, "double-confirm would burn a second invoice number"],
  [OrderStatus.DISPATCHED, OrderStatus.CANCELLED, "goods have left; this is a return, not a cancel"],
  [OrderStatus.DELIVERED, OrderStatus.CANCELLED, "delivered orders cannot be cancelled"],
  [OrderStatus.CANCELLED, OrderStatus.CONFIRMED, "cancelled is terminal"],
  [OrderStatus.REFUNDED, OrderStatus.PENDING, "refunded is terminal"],
  [OrderStatus.PACKED, OrderStatus.CONFIRMED, "no going backwards"],
];

describe("order state machine — legal transitions", () => {
  it.each(legal)("allows %s -> %s", (from, to) => {
    expect(() => assertTransition(from, to)).not.toThrow();
  });
});

describe("order state machine — illegal transitions", () => {
  it.each(illegal)("rejects %s -> %s (%s)", (from, to) => {
    expect(() => assertTransition(from, to)).toThrow(InvalidStateTransitionError);
  });

  it("reports both states in the error details so a client can explain it", () => {
    try {
      assertTransition(OrderStatus.DELIVERED, OrderStatus.CANCELLED);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidStateTransitionError);
      const e = err as InvalidStateTransitionError;
      expect(e.code).toBe("INVALID_STATE_TRANSITION");
      expect(e.details).toMatchObject({ from: "DELIVERED", to: "CANCELLED" });
    }
  });
});

describe("terminal states", () => {
  it.each([OrderStatus.CANCELLED, OrderStatus.REFUNDED])(
    "%s permits no onward transition",
    (terminal) => {
      for (const to of Object.values(OrderStatus)) {
        expect(() => assertTransition(terminal, to)).toThrow(InvalidStateTransitionError);
      }
    },
  );
});
