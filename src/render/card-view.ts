// One card sprite: drop shadow, rounded face, status glow. Shows a named
// placeholder until the Scryfall image loads; the image is drawn whole (never cropped).
import { Assets, Container, Graphics, Sprite, Text, Texture } from "pixi.js";
import type { CardView } from "../shared/game-types";
import { imageUrl } from "../net/api";
import { makeBody, type Body } from "./physics";

export const CARD_W = 96;
export const CARD_H = 134;
const RADIUS = 5;

const GLOW_PLAYABLE = 0xfbbf24;
const GLOW_ATTACK = 0xef4444;

const textureCache = new Map<string, Promise<Texture>>();
function loadTexture(id: string): Promise<Texture> {
  let p = textureCache.get(id);
  if (!p) {
    // Mipmaps keep the image clean when drawn far below its native size.
    p = Assets.load<Texture>({
      src: imageUrl(id, "normal"),
      parser: "texture",
      data: { autoGenerateMipmaps: true, scaleMode: "linear" },
    });
    textureCache.set(id, p);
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
  private badge = new Text({
    text: "",
    style: { fill: 0xffffff, fontFamily: "Inter Variable, sans-serif", fontSize: 13, fontWeight: "800", stroke: { color: 0x000000, width: 4 } },
  });
  private loadedId: string | undefined;
  private glowColor: number | null = null;
  card: CardView;

  constructor(card: CardView) {
    super();
    this.card = card;
    this.shadow.roundRect(-CARD_W / 2 + 3, -CARD_H / 2 + 5, CARD_W, CARD_H, RADIUS + 2).fill({ color: 0x000000, alpha: 0.45 });
    this.frame
      .roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, RADIUS)
      .fill(card.faceDown ? 0x3b2a1c : 0x1c2640)
      .stroke({ width: 1.5, color: card.faceDown ? 0x7c5a35 : 0x3b4a6b });
    this.faceMask.roundRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, RADIUS).fill(0xffffff);
    this.nameText = new Text({
      text: card.faceDown ? "" : card.name,
      style: {
        fill: 0xe2e8f0, fontFamily: "Cinzel, serif", fontWeight: "700", fontSize: 11,
        wordWrap: true, wordWrapWidth: CARD_W - 12, align: "center",
      },
    });
    this.nameText.anchor.set(0.5);
    this.badge.anchor.set(1, 1);
    this.badge.position.set(CARD_W / 2 - 5, CARD_H / 2 - 3);
    this.glow.visible = false;
    this.addChild(this.glow, this.shadow, this.frame, this.faceMask, this.nameText, this.badge);
    this.eventMode = "static";
    this.cursor = "pointer";
    this.body = makeBody(this);
    this.update(card);
  }

  update(card: CardView): void {
    this.card = card;
    const pt = card.power !== undefined && card.toughness !== undefined ? `${card.power}/${card.toughness}` : "";
    const counters = Object.entries(card.counters).map(([k, n]) => `${k === "P1P1" || k === "+1/+1" ? "+" : k[0]}${n}`).join(" ");
    this.badge.text = [counters, pt].filter(Boolean).join("  ");
    this.body.target.rotation = card.tapped ? Math.PI / 2 : 0;
    this.alpha = card.tapped ? 0.92 : 1;
    if (card.scryfallId && !card.faceDown && card.scryfallId !== this.loadedId) {
      this.loadedId = card.scryfallId;
      const id = card.scryfallId;
      loadTexture(id).then((tex) => {
        if (this.destroyed || this.loadedId !== id) return;
        this.face?.destroy();
        this.face = new Sprite(tex);
        this.face.anchor.set(0.5);
        this.face.width = CARD_W;
        this.face.height = CARD_H;
        this.face.mask = this.faceMask;
        this.addChildAt(this.face, this.getChildIndex(this.faceMask));
        this.nameText.visible = false;
      }).catch(() => {
        /* keep placeholder */
      });
    }
    this.setGlow(card.attacking ? GLOW_ATTACK : this.glowColor === GLOW_PLAYABLE ? GLOW_PLAYABLE : null);
  }

  setPlayable(on: boolean): void {
    if (this.card.attacking) return;
    this.setGlow(on ? GLOW_PLAYABLE : null);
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
}
