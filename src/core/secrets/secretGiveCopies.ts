import type { SecretVault, VaultEntry } from "./vault";

/**
 * The copies connections hold of a kept secret (docs/secrets.md, "Handing a
 * kept secret to a connection"): each is a hidden entry naming its source.
 * Both run inside the protected owner's one writer turn.
 */
export function copiesOf(
  entries: readonly VaultEntry[],
  ref: string,
): (VaultEntry & { source: NonNullable<VaultEntry["source"]> })[] {
  return entries.flatMap((entry) =>
    entry.source?.ref === ref ? [{ ...entry, source: entry.source }] : [],
  );
}

/** Write a replaced secret's value into every copy; answers the copies written, one that fails keeping its earlier version. */
export async function replaceCopies(
  vault: SecretVault,
  saved: VaultEntry,
  value: Buffer,
): Promise<string[]> {
  const written: string[] = [];
  for (const copy of copiesOf(await vault.list(), saved.ref)) {
    try {
      await vault.put(copy.ref, copy.label, value, {
        source: { ref: saved.ref, version: saved.version },
      });
      written.push(copy.ref);
    } catch {
      // The secret itself is saved; the copy still names the version it holds.
    }
  }
  return written;
}

/** Copies of a forgotten secret stop naming it; false when one could not be, so its reference must not be used again. */
export async function detachCopies(vault: SecretVault, ref: string): Promise<boolean> {
  for (const copy of copiesOf(await vault.list(), ref)) {
    const opened = await vault.open(copy.ref);
    if (!opened) return false;
    try {
      await vault.put(copy.ref, copy.label, opened.value);
    } finally {
      opened.value.fill(0);
    }
  }
  return true;
}
