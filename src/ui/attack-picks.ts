// The attack being built on the client: which creature attacks which target (an index into the engine's targets).

/**
 * One rule: choose a target, then click creatures to send them at it. Changing the target never moves a creature
 * already sent somewhere. Clicking a creature sent at the selected target takes it out; clicking one sent elsewhere
 * moves it to the selected target.
 */
export class AttackPicks {
  readonly picked = new Map<number, number>();
  target = 0;

  /** `allowed` gives the target indexes a creature may attack. */
  constructor(private readonly allowed: (id: number) => number[]) {}

  /** Click on a creature. Returns false when it cannot attack the selected target (nothing changes). */
  toggle(id: number): boolean {
    if (this.picked.get(id) === this.target) {
      this.picked.delete(id);
      return true;
    }
    if (!this.allowed(id).includes(this.target)) return false;
    this.picked.set(id, this.target);
    return true;
  }

  setTarget(i: number): void {
    this.target = i;
  }

  /** Every creature that may attack the selected target does, including ones sent elsewhere. */
  all(ids: Iterable<number>): void {
    for (const id of ids) if (this.allowed(id).includes(this.target)) this.picked.set(id, this.target);
  }

  clear(): void {
    this.picked.clear();
  }
}
