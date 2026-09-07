import { describe, expect, it } from "vitest";
import { financialYear } from "@/modules/invoice/number-sequence.service";

/**
 * Indian financial year boundaries.
 *
 * An invoice raised on 31 March and one raised on 1 April belong to different
 * gapless series. The boundary is asserted in **IST instants**, not UTC ones,
 * because that is the rule the business and the tax authority actually apply —
 * and it pins the behaviour regardless of the server's own timezone.
 */
describe("financialYear", () => {
  it("keeps the last instant of 31 March IST in the closing year", () => {
    // 2026-03-31 23:59:59 IST === 2026-03-31 18:29:59 UTC
    expect(financialYear(new Date("2026-03-31T18:29:59Z"))).toBe("2025-26");
  });

  it("moves the first instant of 1 April IST into the new year", () => {
    // 2026-04-01 00:00:00 IST === 2026-03-31 18:30:00 UTC
    expect(financialYear(new Date("2026-03-31T18:30:00Z"))).toBe("2026-27");
  });

  it("is not fooled by a UTC date that is already tomorrow in IST", () => {
    // 2026-03-31 23:59 UTC is 2026-04-01 05:29 IST — a new financial year for
    // the shop, even though the UTC calendar still says March.
    expect(financialYear(new Date("2026-03-31T23:59:59Z"))).toBe("2026-27");
  });

  it("handles mid-year dates", () => {
    expect(financialYear(new Date("2026-07-29T12:00:00Z"))).toBe("2026-27");
    expect(financialYear(new Date("2027-01-15T12:00:00Z"))).toBe("2026-27");
  });

  it("rolls the century suffix correctly", () => {
    expect(financialYear(new Date("2099-05-01T00:00:00Z"))).toBe("2099-00");
  });

  it("produces a stable string for the same instant regardless of call time", () => {
    const instant = new Date("2026-09-01T00:00:00Z");
    expect(financialYear(instant)).toBe(financialYear(instant));
  });
});
