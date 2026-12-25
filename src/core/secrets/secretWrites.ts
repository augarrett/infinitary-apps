/** Each secret's own count of writes and removals, so a use bound to it sees one at once, even one that reuses a version. */
export class SecretWrites {
  private readonly counts = new Map<string, number>();

  wrote(...refs: string[]): void {
    for (const ref of refs) this.counts.set(ref, this.of(ref) + 1);
  }

  of(ref: string): number {
    return this.counts.get(ref) ?? 0;
  }
}
