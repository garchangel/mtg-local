// The attack being built on the client: which creature attacks which target (an index into the engine's targets).

/**
 * Creatures and the target can be picked in either order. Choosing a target moves the creatures picked since the
 * last split to it, so "click creatures, then the player" works. Clicking a creature after a target change starts a
 * new group, which is how one attack is split between players.
 */
export class AttackPicks {
  readonly picked = new Map<number, number>();
  target = 0;
  private group = new Set<number>();
  private split = false;

  /** `allowed` gives the target indexes a creature may attack. */
  constructor(private readonly allowed: (id: number) => number[]) {}

  /** Click on a creature: add it at the current target, or remove it if it is already attacking that target. */
  toggle(id: number): void {
    const can = this.allowed(id);
    if (this.picked.get(id) === this.target || !can.length) {
      this.picked.delete(id);
      this.group.delete(id);
      return;
    }
    if (this.split) { this.group.clear(); this.split = false; }
    this.picked.set(id, can.includes(this.target) ? this.target : can[0]!);
    this.group.add(id);
  }

  setTarget(i: number): void {
    this.target = i;
    for (const id of this.group) if (this.allowed(id).includes(i)) this.picked.set(id, i);
    this.split = true;
  }

  /** Every creature that may attack the current target does. */
  all(ids: Iterable<number>): void {
    this.group.clear();
    this.split = false;
    for (const id of ids) if (this.allowed(id).includes(this.target)) { this.picked.set(id, this.target); this.group.add(id); }
  }

  clear(): void {
    this.picked.clear();
    this.group.clear();
    this.split = false;
  }
}
