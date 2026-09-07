/**
 * Global BigInt JSON serialisation.
 *
 * `JSON.stringify` throws "Do not know how to serialize a BigInt", so *any*
 * endpoint that returns a model carrying a BigInt column — `Supplier.totalPurchased`,
 * `CustomerProfile.lifetimeValue` — 500s. Fixing that per call site is a losing
 * game: the next model with a BigInt field reintroduces the bug, and it only
 * shows up at runtime on the one endpoint nobody tested.
 *
 * So it is handled once, globally, at boot.
 *
 * **Why Number and not String.** Every BigInt in this schema is money in paise
 * or a row count. `Number.MAX_SAFE_INTEGER` paise is roughly ₹90 trillion —
 * beyond any plausible lifetime value for a hardware shop — and returning a
 * number means clients can do arithmetic without parsing. Values that somehow
 * exceed the safe range fall back to a string rather than silently losing
 * precision: a wrong number is far worse than a type the client has to handle.
 */

declare global {
  interface BigInt {
    toJSON(): number | string;
  }
}

export function installBigIntSerializer(): void {
  // eslint-disable-next-line no-extend-native
  BigInt.prototype.toJSON = function toJSON(this: bigint): number | string {
    return this >= BigInt(Number.MIN_SAFE_INTEGER) && this <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(this)
      : this.toString();
  };
}
