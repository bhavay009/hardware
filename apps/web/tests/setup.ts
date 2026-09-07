/**
 * Runs before any test module is imported.
 *
 * `localStorage` has to exist *before* the enquiry store module is evaluated:
 * zustand's `createJSONStorage` resolves the backing store once, at creation.
 * Assigning the shim inside a test file does not work, because ES `import`
 * statements are hoisted above it — the store would already have decided that
 * no storage is available and silently stopped persisting.
 */
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

globalThis.localStorage = new MemoryStorage();
