// Random names for AI seats, so table talk reads like people at a table. Plain first names that are not
// card names (checked against the card data when the list changed), so a log line never reads like a card.
export const AI_NAMES = [
  "Ada", "Arlo", "Abe", "Bryn", "Cleo", "Cora", "Della", "Dov", "Edie", "Eli", "Ezra", "Fenn", "Flo", "Hal",
  "Hugo", "Ike", "Ines", "Jory", "Jude", "Lars", "Lior", "Lotte", "Lou", "Mae", "Milo", "Mira", "Nell", "Nia",
  "Noor", "Otto", "Quinn", "Remy", "Rudy", "Sadie", "Tess", "Tova", "Uri", "Wes", "Wren", "Zoe",
];

/** `count` distinct names in random order, none of them in `taken`. */
export function aiNames(count: number, taken: readonly string[] = [], rand: () => number = Math.random): string[] {
  const pool = AI_NAMES.filter((n) => !taken.includes(n));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, count);
}
