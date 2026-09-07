import { hash, verify, Algorithm } from "@node-rs/argon2";

/**
 * argon2id — memory-hard, so a GPU/ASIC attacker gains far less than with
 * bcrypt. Parameters follow the OWASP baseline (19 MiB, t=2, p=1).
 *
 * @node-rs/argon2 ships prebuilt native binaries, avoiding the node-gyp
 * toolchain requirement that makes the reference `argon2` package painful in CI
 * and slim Docker images.
 */
const OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTIONS);
}

/**
 * Never throws on a malformed stored hash — a corrupt row should read as
 * "wrong password", not as a 500 that tells an attacker the account exists.
 */
export async function verifyPassword(plain: string, storedHash: string): Promise<boolean> {
  try {
    return await verify(storedHash, plain, OPTIONS);
  } catch {
    return false;
  }
}
