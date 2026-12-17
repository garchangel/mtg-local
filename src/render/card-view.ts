// One card sprite: drop shadow, rounded face, status glow. Shows a named
// placeholder until the Scryfall image loads; the image is drawn whole (never cropped).
import { Assets, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import type { CardView } from "../shared/game-types";
import { imageUrl } from "../net/api";
import { makeBody, type Body } from "./physics";
import { reminderChip } from "./reminders";

export const CARD_W = 96;
export const CARD_H = 134;
const RADIUS = 5;

const GLOW_PLAYABLE = 0xfbbf24;
const GLOW_ATTACK = 0xef4444;
/** A choosable target you control: told apart from opponents' cards so you don't aim at your own by mistake. */
const GLOW_OWN = 0x60a5fa;
/** Outline shared by a hovered permanent and everything attached to it. */
const LINK = 0x34d399;

const textureCache = new Map<string, Promise<Texture>>();
/** `key` is a Scryfall id, with "/1" for a card's back face. */
function loadTexture(key: string): Promise<Texture> {
  let p = textureCache.get(key);
  if (!p) {
    const [id, face] = key.split("/");
    // Mipmaps keep the image clean when drawn far below its native size.
    p = Assets.load<Texture>({
      src: imageUrl(id!, "normal", face === "1"),
      parser: "texture",
      data: { autoGenerateMipmaps: true, scaleMode: "linear" },
    });
    textureCache.set(key, p);
    // A failed load (server timeout) is retried the next time the card is drawn.
    p.catch(() => textureCache.get(key) === p && textureCache.delete(key));
  }
  return p;
}

export class CardSprite extends Container {
  readonly body: Body;
  private face: Sprite | null = null;
  private faceMask = new Graphics();
  private shadow = new Graphics();
  private frame = new Graphics();
  private glow = new Graphics();
  private nameText: Text;
  /** Power/toughness on a dark plate, bottom right. */
  private pt = new Container();
  private ptBg = new Graphics();
  private ptText = new Text({
    text: "",
    style: { fill: 0xffffff, fontFamily: "Inter Variable, sans-serif", fontSize: 14, fontWeight: "800" },
  });
  /** Net P/T change from effects other than counters (anthems, pumps, auras, equipment). */
  private modChip = new Container();
  /** One colored chip per counter kind, stacked bottom left, so counters never read as P/T. */
  private counters = new Container();
  /** Commander tax pill, shown while the commander waits in the command zone. */
  private tax = new Container();
  private taxBg = new Graphics();
  private taxText = new Text({
    text: "",
    style: { fill: 0x1a1204, fontFamily: "Inter Variable, sans-serif", fontSize: 12, fontWeight: "800" },
  });
  private pileChip = new Container();
  private pileBg = new Graphics();
  private pileText = new Text({
    text: "",
    style: { fill: 0x0b1020, fontFamily: "Inter Variable, system-ui, sans-serif", fontWeight: "800", fontSize: 15 },
  });
  private ring = new Graphics();
  private link = new Graphics();
  private frameKey = "";
  private reminder = new Container();
  private reminderBg = new Graphics();
  private reminderText = new Text({
    text: "",
    style: { fill: 0xddd6fe, fontFamily: "Inter Variable, system-ui, sans-serif", fontWeight: "800", fontSize: 10, letterSpacing: 0.6 },
  });
  private loadedId: string | undefined;
  private glowColor: number | null = null;
  card: CardView;

  constructor(card: CardView) {
    super();
    this.card = card;
    this.shadow.roundRect(-CARD_W / 2 + 3, -CARD_H / 2 + 5, CARD_W, CARD_H, RADIUS + 2).fill({ color: 0x000000, alpha: 0.45 });
    this.faceMask.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, RADIUS).fill(0xffffff);
    this.nameText = new Text({
      text: card.faceDown ? "" : card.name,
      style: {
        fill: 0xe2e8f0, fontFamily: "Cinzel, serif", fontWeight: "700", fontSize: 11,
        wordWrap: true, wordWrapWidth: CARD_W - 12, align: "center",
      },
    });
    this.nameText.anchor.set(0.5);
    this.ptText.anchor.set(0.5);
    this.pt.addChild(this.ptBg, this.ptText);
    this.glow.visible = false;
    this.taxText.anchor.set(0.5);
    this.tax.addChild(this.taxBg, this.taxText);
    this.tax.position.set(0, -CARD_H / 2 - 2);
    this.pileText.anchor.set(0.5);
    this.pileChip.addChild(this.pileBg, this.pileText);
    this.pileChip.position.set(-CARD_W / 2 + 18, -CARD_H / 2 + 16);
    this.pileChip.visible = false;
    this.reminderText.anchor.set(0.5);
    this.reminder.addChild(this.reminderBg, this.reminderText);
    this.reminder.position.set(0, -CARD_H / 2 + 14);
    this.addChild(this.glow, this.shadow, this.frame, this.nameText, this.counters, this.modChip, this.pt, this.tax, this.reminder, this.pileChip, this.ring, this.link);
    this.link.roundRect(-CARD_W / 2 - 2, -CARD_H / 2 - 2, CARD_W + 4, CARD_H + 4, RADIUS + 2).stroke({ width: 3, color: LINK });
    this.link.visible = false;
    this.eventMode = "static";
    this.cursor = "pointer";
    this.body = makeBody(this);
    this.update(card);
  }

  update(card: CardView): void {
    this.card = card;
    // Only creatures get a P/T badge: an uncrewed Vehicle or unstationed Spacecraft has printed
    // P/T but is not a creature and cannot attack or block.
    const creature = card.types.includes("Creature");
    const pt = creature && card.power !== undefined && card.toughness !== undefined ? `${card.power}/${card.toughness}` : "";
    this.drawPt(pt, creature ? ptModifier(card) : null);
    this.drawCounters(card.counters);
    this.drawTax(card);
    this.drawReminder(card);
    this.drawRing(!!card.ringBearer);
    this.body.target.rotation = card.tapped ? Math.PI / 2 : 0;
    this.alpha = card.tapped ? 0.92 : 1;
    // A face-down card shows its printed reminder card (Morph, Manifest, ...) or a plain back, never its face.
    const want = card.faceDown ? card.markerId : card.scryfallId && `${card.scryfallId}${card.backFace ? "/1" : ""}`;
    this.drawFrame(card.faceDown, !want);
    this.nameText.text = card.faceDown ? "" : card.name;
    if (want !== this.loadedId && !want) {
      this.loadedId = undefined;
      this.face?.destroy();
      this.face = null;
      this.faceMask.removeFromParent();
      this.nameText.visible = true;
    }
    if (want && want !== this.loadedId) {
      this.loadedId = want;
      const id = want;
      loadTexture(id).then((tex) => {
        if (this.destroyed || this.loadedId !== id) return;
        this.face?.destroy();
        this.face = new Sprite(tex);
        this.face.anchor.set(0.5);
        this.face.width = CARD_W;
        this.face.height = CARD_H;
        // The mask joins the display list only with an image: on its own it draws as a white card.
        if (!this.faceMask.parent) this.addChildAt(this.faceMask, this.getChildIndex(this.frame) + 1);
        this.face.mask = this.faceMask;
        this.addChildAt(this.face, this.getChildIndex(this.faceMask));
        this.nameText.visible = false;
      }).catch(() => {
        /* keep placeholder */
      });
    }
    this.setGlow(card.attacking ? GLOW_ATTACK : this.glowColor === GLOW_PLAYABLE || this.glowColor === GLOW_OWN ? this.glowColor : null);
  }

  setPlayable(on: boolean, own = false): void {
    if (this.card.attacking) return;
    this.setGlow(on ? (own ? GLOW_OWN : GLOW_PLAYABLE) : null);
  }

  /** Outlines a host and its Auras and Equipment while one of them is hovered. */
  setLinked(on: boolean): void {
    this.link.visible = on;
  }

  /** Count chip on the top card of a pile of identical permanents; 1 hides it. */
  setPileCount(n: number): void {
    this.pileChip.visible = n > 1;
    if (n <= 1 || this.pileText.text === `x${n}`) return;
    this.pileText.text = `x${n}`;
    const w = Math.max(28, this.pileText.width + 12);
    this.pileBg.clear().roundRect(-w / 2, -12, w, 24, 12).fill(0xfbbf24).stroke({ width: 1.5, color: 0x1a1204 });
  }

  /** Called every frame with a 0..1 pulse; only glowing cards change. */
  pulse(p: number): void {
    if (this.glow.visible) this.glow.alpha = 0.55 + 0.45 * p;
  }

  private setGlow(color: number | null): void {
    if (color === this.glowColor) return;
    this.glowColor = color;
    this.glow.clear();
    this.glow.visible = color !== null;
    if (color === null) return;
    // Layered strokes fake a soft outer glow without a filter pass.
    for (const [pad, width, alpha] of [[7, 6, 0.18], [4, 4, 0.35], [2, 2.5, 0.95]] as const) {
      this.glow
        .roundRect(-CARD_W / 2 - pad, -CARD_H / 2 - pad, CARD_W + pad * 2, CARD_H + pad * 2, RADIUS + pad)
        .stroke({ width, color, alpha });
    }
  }

  /** P/T plate: green when above printed, red when below; a chip above it shows non-counter buffs. */
  private drawPt(pt: string, mod: { power: number; toughness: number; net: number } | null): void {
    this.pt.visible = !!pt;
    this.modChip.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (!pt) return;
    const color = !mod || mod.net === 0 ? 0xe2e8f0 : mod.net > 0 ? 0x4ade80 : 0xf87171;
    this.ptText.text = pt;
    this.ptText.style.fill = color;
    const w = this.ptText.width + 12;
    const h = 20;
    this.ptBg.clear().roundRect(-w / 2, -h / 2, w, h, 5).fill({ color: 0x0b1020, alpha: 0.92 }).stroke({ width: 1.5, color });
    this.pt.position.set(CARD_W / 2 - w / 2 - 3, CARD_H / 2 - h / 2 - 3);
    if (mod && (mod.power || mod.toughness)) {
      const sign = (n: number) => (n >= 0 ? `+${n}` : String(n));
      const fg = mod.power + mod.toughness >= 0 ? 0x4ade80 : 0xf87171;
      const t = new Text({
        text: `${sign(mod.power)}/${sign(mod.toughness)}`,
        style: { fill: fg, fontFamily: "Inter Variable, sans-serif", fontSize: 10, fontWeight: "800" },
      });
      t.anchor.set(0.5);
      const cw = t.width + 10;
      this.modChip.addChild(new Graphics().roundRect(-cw / 2, -8, cw, 16, 8).fill({ color: 0x0b1020, alpha: 0.9 }).stroke({ width: 1, color: fg }), t);
      this.modChip.position.set(CARD_W / 2 - cw / 2 - 3, CARD_H / 2 - h - 13);
    }
  }

  private drawCounters(counters: Record<string, number>): void {
    this.counters.removeChildren().forEach((c) => c.destroy({ children: true }));
    let y = CARD_H / 2 - 13;
    for (const [kind, n] of Object.entries(counters)) {
      const style = counterStyle(kind);
      const text = new Text({
        text: style.short ? `${style.short}${n}` : `${n} ${style.name}`,
        style: { fill: style.fg, fontFamily: "Inter Variable, sans-serif", fontSize: 11, fontWeight: "800" },
      });
      text.anchor.set(0, 0.5);
      const w = text.width + 12;
      const chip = new Container();
      chip.addChild(new Graphics().roundRect(0, -9, w, 18, 9).fill(style.bg).stroke({ width: 1.5, color: style.fg }), text);
      text.position.set(6, 0);
      chip.position.set(-CARD_W / 2 + 3, y);
      this.counters.addChild(chip);
      y -= 21;
    }
  }

  /** CR 701.54: a gold ring on the Ring-bearer, top right. */
  private drawRing(on: boolean): void {
    this.ring.visible = on;
    if (!on || this.ring.children.length || this.ring.width) return;
    const x = CARD_W / 2 - 16, y = -CARD_H / 2 + 16;
    this.ring.circle(x, y, 12).fill({ color: 0x0b1020, alpha: 0.9 }).stroke({ width: 1.5, color: 0x1a1204 })
      .circle(x, y, 7).stroke({ width: 3.5, color: 0xfbbf24 });
  }

  /** CR 903.8: casting a commander from the command zone costs {2} more per earlier cast. */
  /** Card frame; a face-down card with no reminder art gets a card back. Redrawn only when that changes. */
  private drawFrame(faceDown: boolean, back: boolean): void {
    const key = `${faceDown}|${back}`;
    if (key === this.frameKey) return;
    this.frameKey = key;
    this.frame.clear()
      .roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, RADIUS)
      .fill(faceDown ? 0x3b2a1c : 0x1c2640)
      .stroke({ width: 1.5, color: faceDown ? 0x7c5a35 : 0x3b4a6b });
    if (faceDown && back) {
      this.frame.roundRect(-CARD_W / 2 + 6, -CARD_H / 2 + 6, CARD_W - 12, CARD_H - 12, RADIUS - 1).stroke({ width: 1, color: 0xd4a04a, alpha: 0.5 })
        .ellipse(0, 0, CARD_W * 0.3, CARD_H * 0.32).stroke({ width: 2, color: 0xd4a04a, alpha: 0.6 });
    }
  }

  /** Face-down and foretold cards: what put them there, so their owner remembers what they can do. */
  private drawReminder(card: CardView): void {
    const text = reminderChip(card);
    this.reminder.visible = !!text;
    if (!text || text === this.reminderText.text) return;
    this.reminderText.text = text;
    const w = this.reminderText.width + 12;
    this.reminderBg.clear().roundRect(-w / 2, -9, w, 18, 9).fill({ color: 0x0b1020, alpha: 0.9 }).stroke({ width: 1, color: 0xa78bfa });
  }

  private drawTax(card: CardView): void {
    const show = !!card.isCommander && card.zone === "command" && card.commanderTax !== undefined;
    this.tax.visible = show;
    if (!show) return;
    const tax = card.commanderTax!;
    this.taxText.text = tax ? `TAX +${tax}` : "TAX 0";
    this.taxText.style.fill = tax ? 0x1a1204 : 0xcbd5e1;
    const w = this.taxText.width + 14;
    this.taxBg.clear().roundRect(-w / 2, -10, w, 20, 10)
      .fill(tax ? 0xf59e0b : { color: 0x0b1020, alpha: 0.9 })
      .stroke({ width: 1, color: tax ? 0xfbbf24 : 0x475569 });
  }
}

/**
 * Power/toughness change against the printed values. `power`/`toughness` exclude +1/+1 and -1/-1
 * counters (those have their own chips); `net` includes them, for coloring the P/T plate.
 */
function ptModifier(card: CardView): { power: number; toughness: number; net: number } | null {
  if (card.basePower === undefined || card.baseToughness === undefined || card.power === undefined || card.toughness === undefined) return null;
  const plus = card.counters["P1P1"] ?? 0;
  const minus = card.counters["M1M1"] ?? 0;
  const dp = card.power - card.basePower;
  const dt = card.toughness - card.baseToughness;
  return { power: dp - plus + minus, toughness: dt - plus + minus, net: Math.sign(dp + dt) };
}

/** Chip look per counter kind: +1/+1 green, -1/-1 red, loyalty gold, charge cyan, anything else violet. */
function counterStyle(kind: string): { bg: number; fg: number; short?: string; name: string } {
  if (/^(P1P1|\+1\/\+1)$/i.test(kind)) return { bg: 0x052e16, fg: 0x4ade80, short: "+", name: "+1/+1" };
  if (/^(M1M1|-1\/-1)$/i.test(kind)) return { bg: 0x450a0a, fg: 0xf87171, short: "-", name: "-1/-1" };
  const name = kind.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  if (name === "loyalty") return { bg: 0x422006, fg: 0xfbbf24, name };
  if (name === "charge") return { bg: 0x083344, fg: 0x22d3ee, name };
  return { bg: 0x2e1065, fg: 0xc4b5fd, name };
}
