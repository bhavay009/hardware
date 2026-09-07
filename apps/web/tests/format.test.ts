import { describe, expect, it } from "vitest";
import { formatPaise, formatCompact, cn } from "@/lib/utils";
import { ApiError, userMessage } from "@/lib/api-error";

/**
 * Frontend formatting and error mapping.
 *
 * Small surface, but it is the last hop before a number reaches a customer —
 * a paise/rupee mix-up here shows a ₹395 bag of cement as ₹39,500.
 */

describe("formatPaise", () => {
  it("renders paise as rupees with the Indian symbol", () => {
    expect(formatPaise(39500)).toContain("395");
    expect(formatPaise(39500)).toContain("₹");
  });

  it("uses the Indian digit grouping — lakh, not thousand-thousand", () => {
    // 10,00,000 paise = ₹10,000 → grouped as "10,000"
    expect(formatPaise(1000000)).toBe("₹10,000");
    // ₹1,00,000 in Indian grouping, not ₹100,000
    expect(formatPaise(10000000)).toBe("₹1,00,000");
  });

  it("handles zero and negatives (refunds, round-off)", () => {
    expect(formatPaise(0)).toBe("₹0");
    expect(formatPaise(-4900)).toContain("49");
  });
});

describe("formatCompact", () => {
  it("abbreviates large counts", () => {
    expect(formatCompact(1500)).toMatch(/1\.5|2/);
  });
});

describe("cn", () => {
  it("resolves conflicting Tailwind classes, last one winning", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });

  it("drops falsy values", () => {
    expect(cn("a", false && "b", undefined, "c")).toBe("a c");
  });
});

describe("ApiError", () => {
  it("exposes field-level issues from a 422", () => {
    const err = new ApiError("bad", 422, "VALIDATION_FAILED", {
      issues: [{ field: "email", message: "Invalid", code: "invalid_string" }],
    });
    expect(err.isValidation).toBe(true);
    expect(err.issues[0]!.field).toBe("email");
  });

  it("treats 5xx and 429 as retryable, 4xx as not", () => {
    expect(new ApiError("x", 500, "INTERNAL_ERROR").isRetryable).toBe(true);
    expect(new ApiError("x", 429, "RATE_LIMITED").isRetryable).toBe(true);
    expect(new ApiError("x", 404, "NOT_FOUND").isRetryable).toBe(false);
    expect(new ApiError("x", 422, "VALIDATION_FAILED").isRetryable).toBe(false);
  });
});

describe("userMessage", () => {
  it("rewrites domain codes into actionable copy", () => {
    const msg = userMessage(new ApiError("raw", 409, "INSUFFICIENT_STOCK"));
    expect(msg).toContain("reducing");
  });

  it("falls through to the API message for unmapped codes", () => {
    expect(userMessage(new ApiError("Order not found", 404, "NOT_FOUND"))).toBe("Order not found");
  });

  it("handles a plain Error and an unknown throw", () => {
    expect(userMessage(new Error("boom"))).toBe("boom");
    expect(userMessage("just a string")).toBe("Something went wrong.");
  });
});
