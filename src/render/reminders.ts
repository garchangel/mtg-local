// Reminders for cards in play that hide what they are (CR 708: face-down permanents; CR 702.143: foretold
// cards in exile). The chip names what put it there; the hover text says what its owner can do with it.
import type { CardView } from "../shared/game-types";

const CAUSE: Record<string, { chip: string; text: string }> = {
  Morph: { chip: "MORPH", text: "Turned face up any time its controller has priority, for its morph cost." },
  Disguise: { chip: "DISGUISE", text: "Has ward {2}. Turned face up any time its controller has priority, for its disguise cost." },
  Manifest: { chip: "MANIFEST", text: "If it is a creature card, turned face up any time its controller has priority, for its mana cost." },
  Cloak: { chip: "CLOAKED", text: "Has ward {2}. If it is a creature card, turned face up any time its controller has priority, for its mana cost." },
  TurnedFaceDown: { chip: "FACE DOWN", text: "Turned face down by an effect." },
};

/** Short chip text for the board, or null for an ordinary face-up card. */
export function reminderChip(c: CardView): string | null {
  if (c.foretold) return "FORETOLD";
  if (!c.faceDown) return null;
  return (c.faceDownCause && CAUSE[c.faceDownCause]?.chip) || "FACE DOWN";
}

/** Hover lines: what the card is, what is underneath (when the viewer may look) and what can be done with it. */
export function reminderLines(c: CardView): string[] {
  if (c.foretold) {
    return [c.hiddenName ? `Foretold: ${c.hiddenName}` : "A foretold card",
      "Its owner can cast it on a later turn for its foretell cost."];
  }
  if (!c.faceDown) return [];
  const cause = c.faceDownCause ? CAUSE[c.faceDownCause] : undefined;
  return [
    c.zone === "battlefield" ? "Face-down 2/2 creature with no name, mana cost or abilities." : "Face-down card.",
    ...(c.hiddenName ? [`Underneath: ${c.hiddenName}`] : []),
    ...(cause ? [cause.text] : []),
  ];
}
