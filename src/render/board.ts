// Lays out a 4-seat Commander board from the engine view. The viewer sits at
// the bottom; opponents share the top band. Each snapshot only moves spring
// targets: positions are cosmetic, the engine view is the source of truth.
import { Application, Container, FillGradient, Graphics, Text, type FederatedPointerEvent } from "pixi.js";
import type { ActionOption, CardView, GameView, PlayerEffect, PlayerView, Target } from "../shared/game-types";
import { CARD_H, CARD_W, CardSprite } from "./card-view";
import { step } from "./physics";
import { attachmentsByHost, pileUp } from "./piles";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Region {
  rect: Rect;
  /** Card scale for the battlefield. */
  scale: number;
  mine: boolean;
  /** Nameplate width: narrower in tight opponent columns so the commander does not cover it. */
  plateW: number;
}

export interface BoardHandlers {
  /** Plain click on a card. */
  click(card: CardView, actions: ActionOption[], x: number, y: number): void;
  /** A hand card dragged up onto the battlefield and released. */
  drop(card: CardView, actions: ActionOption[], x: number, y: number): void;
  /** Pointer rested on a card (null when it leaves). */
  hover(card: CardView | null, x: number, y: number): void;
  /** A graveyard or exile pile was clicked: browse every card in it. */
  pile(seat: number, zone: PileZone, cards: CardView[]): void;
  /** Pointer on a player-effect chip (null when it leaves). */
  effect(effect: PlayerEffect | null, x: number, y: number): void;
  /** A player-effect chip was clicked: list all of that player's effects. */
  effects(seat: number, list: PlayerEffect[]): void;
  /** A chip with legal actions (an emblem with an activated ability) was clicked. */
  effectActions(effect: PlayerEffect, actions: ActionOption[], x: number, y: number): void;
  /** A player's nameplate was clicked. */
  player?(seat: number): void;
}

/** Chip colour per effect kind. */
const EFFECT_COLORS: Record<PlayerEffect["kind"], number> = {
  ring: 0xfbbf24, emblem: 0xc4b5fd, monarch: 0xf59e0b, initiative: 0xf59e0b, dungeon: 0xfdba74,
  "city-blessing": 0x86efac, counter: 0x67e8f9, speed: 0xfca5a5,
};
const CHIP_H = 20;

export type PileZone = "graveyard" | "exile";
const PILES: PileZone[] = ["graveyard", "exile"];
/** Cards drawn per pile; the rest are only listed when the pile is opened. */
const PILE_SHOWN = 5;
/** Vertical offset between cascaded pile cards: enough to show each card's name bar (piles are public). */
const PILE_STEP = 0.16;

/** Offset between cards in a battlefield pile, at scale 1. */
const PILE_OFFSET = 7;

/** Pixels the pointer must travel before a press becomes a drag. */
const DRAG_START = 6;
const HOVER_MS = 350;
const SEAT_COLORS = [0xfbbf24, 0x38bdf8, 0xa78bfa, 0xfb7185];
const GOLD = 0xf59e0b;
const PLATE_W = 230;
const PLATE_H = 58;
const DISPLAY = "Cinzel, Georgia, serif";
const BODY = "Inter Variable, system-ui, sans-serif";

interface DragState {
  sprite: CardSprite;
  startX: number;
  startY: number;
  offX: number;
  offY: number;
  moved: boolean;
}

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Arrow colours: attacks, blocks, the top stack item's targets, older stack items' targets. */
const ARROW = { attack: 0xf87171, block: 0x60a5fa, target: 0xfbbf24, older: 0x94a3b8 };

interface Arrow {
  from: number;
  to: Target;
  color: number;
  alpha: number;
}

export class Board {
  private sprites = new Map<number, CardSprite>();
  private backdrop = new Graphics();
  private chrome = new Container();
  private cardLayer = new Container();
  /** Player-effect chips, above the cards so a full row never hides them. */
  private hud = new Container();
  /** Combat and targeting arrows, redrawn each frame while any exist so they follow the springs. */
  private arrows = new Graphics();
  private arrowList: Arrow[] = [];
  private cardSize = 1;
  private speed = 1;
  private view: GameView | null = null;
  private actions: ActionOption[] = [];
  private regions = new Map<number, Region>();
  private drag: DragState | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private hovered: number | null = null;
  /** Land piles per seat; lands sit in a tight fan at the start of the back row. */
  private landPiles = new Map<number, number>();
  private handTop = Infinity;
  private time = 0;
  /** The AI seat taking a while over its move (server "thinking" message), and its spinning arc. */
  private thinking: number | null = null;
  private attackKey = "";
  private attackSeats = new Set<number>();
  private attackSelected: number | null = null;
  private spinner: Graphics | null = null;
  private onResize = () => this.view && this.render(this.view, this.actions);
  private bgFill = new FillGradient({
    type: "linear",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [{ offset: 0, color: "#0d1530" }, { offset: 0.5, color: "#0b1226" }, { offset: 1, color: "#060a16" }],
  });
  private feltFill = new FillGradient({
    type: "radial",
    center: { x: 0.5, y: 0.3 },
    innerRadius: 0,
    outerCenter: { x: 0.5, y: 0.3 },
    outerRadius: 0.8,
    colorStops: [{ offset: 0, color: "rgba(22, 101, 52, 0.55)" }, { offset: 1, color: "rgba(20, 83, 45, 0.18)" }],
  });
  private oppFill = new FillGradient({
    type: "linear",
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [{ offset: 0, color: "rgba(28, 38, 64, 0.55)" }, { offset: 1, color: "rgba(21, 29, 49, 0.25)" }],
  });

  constructor(
    private app: Application,
    private handlers: BoardHandlers,
  ) {
    app.stage.addChild(this.backdrop, this.chrome, this.cardLayer, this.arrows, this.hud);
    this.arrows.eventMode = "none";
    this.cardLayer.sortableChildren = true;
    app.stage.eventMode = "static";
    app.stage.hitArea = app.screen;
    app.stage.on("globalpointermove", (e) => this.onMove(e));
    app.stage.on("pointerup", (e) => this.onUp(e));
    app.stage.on("pointerupoutside", (e) => this.onUp(e));
    app.ticker.add((t) => {
      const instant = reducedMotion.matches || this.speed === 0;
      step([...this.sprites.values()].map((s) => s.body), t.deltaTime * this.speed, instant);
      if (this.arrowList.length) this.drawArrows();
      this.time += t.deltaMS;
      const p = instant ? 1 : 0.5 + 0.5 * Math.sin(this.time / 380);
      for (const s of this.sprites.values()) s.pulse(p);
      if (this.spinner && !this.spinner.destroyed) this.spinner.rotation = instant ? 0 : this.time / 150;
    });
    // Pixi resizes the canvas a frame after the window event; lay out once it has.
    app.renderer.on("resize", this.onResize);
  }

  /** Detach window listeners and timers; the Pixi app itself is destroyed by the owner. */
  destroy(): void {
    this.app.renderer.off("resize", this.onResize);
    this.cancelHover();
    this.view = null;
  }

  /** Players that can be attacked now (their nameplates take clicks) and the one selected; null clears. */
  setAttackTargets(seats: number[] | null, selected: number | null): void {
    const key = seats ? `${seats.join()}:${selected}` : "";
    if (key === this.attackKey) return;
    this.attackKey = key;
    this.attackSeats = new Set(seats ?? []);
    this.attackSelected = selected;
    if (this.view) this.drawChrome(this.view);
  }

  setThinking(seat: number | null): void {
    if (seat === this.thinking) return;
    this.thinking = seat;
    if (this.view) this.drawChrome(this.view);
  }

  render(view: GameView, actions: ActionOption[]): void {
    this.view = view;
    this.actions = actions;
    this.layoutRegions(view);
    this.drawChrome(view);
    this.layoutCards();
    this.arrowList = arrowsFor(view);
    this.drawArrows();
  }

  /** Table settings: card size multiplier and animation speed (0 snaps). */
  setPrefs(p: { cardSize: number; animSpeed: number }): void {
    this.cardSize = p.cardSize;
    this.speed = p.animSpeed;
    if (this.view) this.render(this.view, this.actions);
  }

  private drawArrows(): void {
    const g = this.arrows.clear();
    for (const a of this.arrowList) {
      const s = this.sprites.get(a.from);
      const end = this.targetPoint(a.to);
      if (!s || !end || s.scale.x < 0.05) continue;
      const dx = end.x - s.x;
      const dy = end.y - s.y;
      const len = Math.hypot(dx, dy);
      if (len < 20) continue;
      // Bow the line sideways so arrows between the same rows don't overlap exactly.
      const cx = (s.x + end.x) / 2 - (dy / len) * len * 0.12;
      const cy = (s.y + end.y) / 2 + (dx / len) * len * 0.12;
      // Stop short of the target's centre so the head stays visible.
      const tx = end.x - ((end.x - cx) / Math.hypot(end.x - cx, end.y - cy)) * 14;
      const ty = end.y - ((end.y - cy) / Math.hypot(end.x - cx, end.y - cy)) * 14;
      g.moveTo(s.x, s.y).quadraticCurveTo(cx, cy, tx, ty).stroke({ width: 4, color: a.color, alpha: a.alpha, cap: "round" });
      const ang = Math.atan2(ty - cy, tx - cx);
      const head = 13;
      g.poly([
        tx + Math.cos(ang) * head * 0.6, ty + Math.sin(ang) * head * 0.6,
        tx + Math.cos(ang + 2.5) * head, ty + Math.sin(ang + 2.5) * head,
        tx + Math.cos(ang - 2.5) * head, ty + Math.sin(ang - 2.5) * head,
      ]).fill({ color: a.color, alpha: a.alpha });
      g.circle(s.x, s.y, 5).fill({ color: a.color, alpha: a.alpha });
    }
  }

  /** A card's sprite centre, or a player's life orb. */
  private targetPoint(t: Target): { x: number; y: number } | null {
    if ("card" in t) {
      const s = this.sprites.get(t.card);
      return s && s.scale.x > 0.05 ? { x: s.x, y: s.y } : null;
    }
    const region = this.regions.get(t.seat);
    if (!region) return null;
    const p = this.platePos(region);
    return { x: p.x + PLATE_H / 2, y: p.y + PLATE_H / 2 };
  }

  // ---- interaction ----

  private cardActions(card: CardView): ActionOption[] {
    return this.actions.filter((a) => a.cardId === card.id || a.viaId === card.id);
  }

  private onDown(s: CardSprite, e: FederatedPointerEvent): void {
    this.cancelHover();
    this.handlers.hover(null, 0, 0);
    this.drag = { sprite: s, startX: e.global.x, startY: e.global.y, offX: s.x - e.global.x, offY: s.y - e.global.y, moved: false };
  }

  private onMove(e: FederatedPointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const draggable = d.sprite.card.zone === "hand" && d.sprite.card.controller === (this.view?.viewer ?? -1);
    if (!d.moved && draggable && Math.hypot(e.global.x - d.startX, e.global.y - d.startY) > DRAG_START) {
      d.moved = true;
      d.sprite.body.dragging = true;
      d.sprite.zIndex = 5000;
    }
    if (d.moved) {
      d.sprite.body.target.x = e.global.x + d.offX;
      d.sprite.body.target.y = e.global.y + d.offY;
      d.sprite.body.target.rotation = 0;
      d.sprite.body.target.scale = (this.regions.get(d.sprite.card.controller)?.scale ?? 1) * 1.15;
    }
  }

  private onUp(e: FederatedPointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    d.sprite.body.dragging = false;
    const card = d.sprite.card;
    const actions = this.cardActions(card);
    if (!d.moved) {
      if (card.zone === "graveyard" || card.zone === "exile") this.openPile(card.owner, card.zone);
      else this.handlers.click(card, actions, e.global.x, e.global.y);
      return;
    }
    // Re-layout snaps the card home; if the drop starts a play, the next
    // engine snapshot moves it to its real zone.
    this.layoutCards();
    if (e.global.y < this.handTop) this.handlers.drop(card, actions, e.global.x, e.global.y);
  }

  private pileCards(seat: number, zone: PileZone): CardView[] {
    return (this.view?.cards ?? []).filter((c) => c.zone === zone && c.owner === seat);
  }

  private openPile(seat: number, zone: PileZone): void {
    this.handlers.pile(seat, zone, this.pileCards(seat, zone));
  }

  private cancelHover(): void {
    clearTimeout(this.hoverTimer);
    this.hoverTimer = undefined;
  }

  private setHovered(id: number | null): void {
    if (this.hovered === id) return;
    this.hovered = id;
    this.layoutCards();
  }

  /** Pixi hit-tests on document-level moves, so a pointer over a DOM window above the canvas still "hovers" sprites. */
  private onCanvas(e: FederatedPointerEvent): boolean {
    return e.nativeEvent.target === this.app.canvas;
  }

  private attach(sprite: CardSprite): void {
    sprite.on("pointerdown", (e) => this.onDown(sprite, e));
    sprite.on("pointerover", (e) => {
      if (this.drag || !this.onCanvas(e)) return;
      this.cancelHover();
      if (sprite.card.zone === "hand" || sprite.card.zone === "battlefield") this.setHovered(sprite.card.id);
      const { x, y } = e.global;
      this.hoverTimer = setTimeout(() => this.handlers.hover(sprite.card, x, y), HOVER_MS);
    });
    sprite.on("pointerout", () => {
      this.cancelHover();
      if (this.hovered === sprite.card.id) this.setHovered(null);
      this.handlers.hover(null, 0, 0);
    });
  }

  // ---- layout ----

  private layoutRegions(view: GameView): void {
    // The canvas fills only the board cell; the side panel and action bar are outside it.
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    const me = view.viewer ?? 0;
    const n = view.players.length;
    const topH = Math.round(H * 0.42);
    const opponents = view.players.filter((p) => p.seat !== me);
    const colW = W / Math.max(1, opponents.length);
    const oppScale = Math.min(0.62, Math.max(0.35, (topH - PLATE_H - 34) / (2 * CARD_H))) * this.cardSize;
    const myH = H - topH;
    const myScale = Math.min(1, Math.max(0.5, (myH - 40) / (2.75 * CARD_H))) * this.cardSize;
    this.regions.clear();
    this.regions.set(me, { rect: { x: 0, y: topH, w: W, h: myH }, scale: myScale, mine: true, plateW: PLATE_W });
    // Plate runs from x+14 to just left of the command zone card (see slot "command").
    const cmdW = CARD_W * oppScale * 0.85;
    const oppPlateW = Math.round(Math.max(150, Math.min(PLATE_W, colW - 14 - 16 - CARD_W * oppScale * 0.65 - cmdW / 2 - 8)));
    // Seat order runs clockwise from the viewer: left, across, right.
    opponents
      .sort((a, b) => ((a.seat - me + n) % n) - ((b.seat - me + n) % n))
      .forEach((p, i) => this.regions.set(p.seat, { rect: { x: i * colW, y: 0, w: colW, h: topH }, scale: oppScale, mine: false, plateW: oppPlateW }));
    const mine = this.regions.get(me)!;
    this.handTop = mine.rect.y + mine.rect.h - CARD_H * mine.scale * 1.1;
  }

  private layoutCards(): void {
    const view = this.view;
    if (!view) return;
    const seen = new Set<number>();
    const playable = new Set(this.actions.flatMap((a) => [a.cardId, a.viaId]).filter((id) => id !== undefined));
    const groups = new Map<string, CardView[]>();
    const out = new Set(view.players.filter((p) => p.lost).map((p) => p.seat));
    // Auras and Equipment are tucked behind their host, not laid out in a row.
    const docked = attachmentsByHost(view.cards);
    const dockedIds = new Set([...docked.values()].flat().map((c) => c.id));
    const solo = new Set([...playable, ...docked.keys()]);
    const linked = new Set<number>();
    for (const [host, gear] of docked) {
      if (host !== this.hovered && !gear.some((g) => g.id === this.hovered)) continue;
      linked.add(host);
      gear.forEach((g) => linked.add(g.id));
    }
    const targeting = /Target/.test(view.waiting.kind);
    const hostSlots = new Map<number, { x: number; y: number; scale: number; z: number }>();
    for (const c of view.cards) {
      if (dockedIds.has(c.id)) continue;
      if (out.has(c.owner) && (c.zone === "graveyard" || c.zone === "exile")) continue;
      // Creatures (creature lands too) in front; lands and other permanents behind.
      const row = c.zone === "battlefield" ? (c.types.includes("Creature") ? "creature" : c.types.includes("Land") ? "land" : "back") : "";
      // Graveyard and exile piles belong to the card's owner, whoever controlled it last.
      const seat = c.zone === "graveyard" || c.zone === "exile" ? c.owner : c.controller;
      const key = `${seat}:${c.zone}:${row}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(c);
    }
    // Only the top of each pile gets sprites (the newest card is last, on top).
    for (const [key, cards] of groups) {
      if (/:(graveyard|exile):/.test(key) && cards.length > PILE_SHOWN) groups.set(key, cards.slice(-PILE_SHOWN));
    }

    this.landPiles.clear();
    for (const [key, cards] of groups) {
      const [seatStr, zone, row] = key.split(":");
      if (zone === "battlefield" && row === "land") this.landPiles.set(Number(seatStr), pileUp(cards, solo).length);
    }
    for (let [key, cards] of groups) {
      const [seatStr, zone, row] = key.split(":") as [string, string, string];
      const seat = Number(seatStr);
      const region = this.regions.get(seat);
      if (!region) continue;
      // Battlefield rows: identical permanents share one slot as a pile; cards you can act on stay single.
      const piles = zone === "battlefield" ? pileUp(cards, solo) : cards.map((c) => [c]);
      const wide = zone === "battlefield" && cards.some((c) => docked.has(c.id));
      const where = new Map<number, { pile: number; depth: number; size: number }>();
      piles.forEach((pile, p) => pile.forEach((c, d) => where.set(c.id, { pile: p, depth: d, size: pile.length })));
      if (zone === "battlefield") cards = piles.flat();
      cards.forEach((c, i) => {
        seen.add(c.id);
        const s = this.spriteFor(c, region, zone);
        s.setPlayable(playable.has(c.id), targeting && c.controller === view.viewer && c.zone === "battlefield");
        s.setLinked(linked.has(c.id));
        const at = where.get(c.id)!;
        s.setPileCount(at.depth === at.size - 1 ? at.size : 1);
        if (this.drag?.moved && this.drag.sprite === s) return;
        const t = zone === "battlefield"
          ? this.slot(region, zone, row, at.pile, piles.length, c.id === this.hovered, wide)
          // Spells fan out in stack order across all players, newest on top.
          : zone === "stack"
            ? this.slot(region, zone, row, Math.max(0, view.stack.findIndex((x) => x.sourceId === c.id)), view.stack.length, c.id === this.hovered)
            : this.slot(region, zone, row, i, cards.length, c.id === this.hovered);
        if (zone === "battlefield") {
          // Each card under the top of a pile peeks out up and to the left.
          const back = at.size - 1 - at.depth;
          const step = Math.min(PILE_OFFSET, (CARD_W * region.scale * 0.5) / Math.max(1, at.size - 1));
          t.x -= back * step;
          t.y -= back * step * 0.6;
          if (c.id !== this.hovered) t.z = at.pile * 50 + at.depth;
          // Attackers step out toward the middle of the table.
          if (c.attacking) t.y += (region.mine ? -1 : 1) * CARD_H * region.scale * 0.22;
          if (docked.has(c.id)) hostSlots.set(c.id, t);
        }
        s.body.target.x = t.x;
        s.body.target.y = t.y;
        s.body.target.scale = t.scale;
        if (zone !== "battlefield") s.body.target.rotation = t.rotation;
        s.zIndex = t.z;
      });
    }

    // Each attachment peeks out up and to the right from behind its host (piles peek up and left).
    for (const [hostId, gear] of docked) {
      const host = this.sprites.get(hostId);
      const region = host && this.regions.get(host.card.controller);
      if (!host || !region) continue;
      const base = hostSlots.get(hostId) ?? { x: host.x, y: host.y, scale: host.scale.x, z: host.zIndex };
      const f = Math.min(1, 2.5 / gear.length);
      gear.forEach((c, k) => {
        seen.add(c.id);
        const s = this.spriteFor(c, region, "battlefield");
        s.setPlayable(playable.has(c.id), targeting && c.controller === view.viewer);
        s.setLinked(linked.has(c.id));
        s.setPileCount(1);
        if (this.drag?.moved && this.drag.sprite === s) return;
        const n = (k + 1) * f;
        const up = c.id === this.hovered;
        s.body.target.x = base.x + CARD_W * base.scale * 0.24 * n;
        s.body.target.y = base.y - CARD_H * base.scale * 0.14 * n;
        s.body.target.scale = up ? base.scale * 1.1 : base.scale;
        s.zIndex = up ? 2600 : base.z - 1 - k;
      });
    }

    for (const [id, s] of this.sprites) {
      if (!seen.has(id)) {
        if (this.drag?.sprite === s) this.drag = null;
        if (this.hovered === id) this.hovered = null;
        s.destroy({ children: true });
        this.sprites.delete(id);
      }
    }
  }

  private spawnPoint(region: Region, zone: string): { x: number; y: number } {
    const r = region.rect;
    if (zone === "hand") return { x: r.x + r.w / 2, y: r.y + r.h + CARD_H };
    // New permanents fly in from the player's nameplate.
    const p = this.platePos(region);
    return { x: p.x + region.plateW / 2, y: p.y + PLATE_H / 2 };
  }

  private platePos(region: Region): { x: number; y: number } {
    const r = region.rect;
    return region.mine ? { x: r.x + 14, y: r.y + r.h - PLATE_H - 14 } : { x: r.x + 14, y: r.y + 12 };
  }

  /** Centered row of `count` cards inside [x0, x1], overlapping when crowded. */
  private spread(x0: number, x1: number, cw: number, i: number, count: number): number {
    const width = x1 - x0;
    const gap = count > 1 ? Math.min(cw * 1.08, (width - cw) / (count - 1)) : 0;
    const total = gap * (count - 1) + cw;
    return x0 + (width - total) / 2 + cw / 2 + gap * i;
  }

  private slot(
    region: Region,
    zone: string,
    row: string,
    i: number,
    count: number,
    hovered: boolean,
    /** The row holds a card with attachments: space slots out so they show. */
    wide = false,
  ): { x: number; y: number; scale: number; rotation: number; z: number } {
    const r = region.rect;
    const sc = region.scale;
    const cw = CARD_W * sc;
    const ch = CARD_H * sc;
    const plate = this.platePos(region);
    const hidden = { x: plate.x + 28, y: plate.y + PLATE_H / 2, scale: 0.01, rotation: 0, z: 0 };
    switch (zone) {
      case "hand": {
        if (!region.mine) return hidden;
        const hs = sc * 1.12;
        const hw = CARD_W * hs;
        const hh = CARD_H * hs;
        const x = this.spread(r.x + PLATE_W + 40, r.x + r.w - 150, hw * 0.92, i, count);
        const mid = (count - 1) / 2;
        const peek = r.y + r.h - hh * 0.38 + Math.abs(i - mid) * 4;
        if (hovered) return { x, y: r.y + r.h - hh * 0.55, scale: hs * 1.12, rotation: 0, z: 3000 };
        return { x, y: peek, scale: hs, rotation: (i - mid) * 0.035, z: 1000 + i };
      }
      case "command":
        return {
          x: r.x + r.w - cw * 0.65 - 16 - i * 14,
          y: region.mine ? r.y + 18 + ch / 2 : r.y + 14 + ch * 0.85 / 2,
          scale: sc * 0.85,
          rotation: 0,
          z: 500 + i,
        };
      case "stack": {
        // Right of the table, on the line between your side and the opponents': rows and piles leave it free.
        // The newest spell is in front; older ones step up and left so their name bars show.
        const back = count - 1 - i;
        const seam = this.regions.get(this.view?.viewer ?? 0)?.rect.y ?? this.app.screen.height * 0.42;
        return { x: this.app.screen.width - 240 - back * 34, y: seam - back * 34, scale: 0.95, rotation: 0, z: 4000 + i };
      }
      case "graveyard":
      case "exile": {
        const p = this.pileSlot(region, zone);
        return { x: p.x, y: p.y + i * p.h * PILE_STEP, scale: p.scale, rotation: 0, z: 400 + i };
      }
      case "library": {
        // Only a top card you may see arrives here; it sits left of the graveyard.
        const p = this.pileSlot(region, "graveyard");
        return { x: p.x - p.w - 12, y: p.y, scale: p.scale, rotation: 0, z: 400 };
      }
      default: {
        const right = r.x + r.w - cw * 1.3 - 30; // leave room for the command zone and piles
        const lift = hovered ? { scale: sc * 1.1, z: 2500 } : { scale: sc, z: i };
        const left = r.x + (region.mine ? 20 : 12);
        // Lands fan tightly from the left (a third of a card apart); other permanents spread after them.
        const lands = this.landPiles.get(this.seatOf(region)) ?? 0;
        const landStep = lands > 1 ? Math.min(cw * 0.34, ((right - left) * 0.4 - cw) / (lands - 1)) : 0;
        // A tapped land lies sideways, card-height wide; leave room so the first one stays on the table.
        const landEnd = lands ? left + ch + landStep * (lands - 1) + 14 : left;
        const x = row === "land" ? left + ch / 2 + landStep * i : this.spread(row === "back" ? landEnd : left, right, wide ? cw * 1.3 : cw, i, count);
        const backRow = row === "back" || row === "land";
        if (region.mine) {
          const y = backRow ? r.y + 30 + ch * 1.5 : r.y + 18 + ch / 2;
          return { x, y, rotation: 0, ...lift };
        }
        const top = r.y + PLATE_H + 22;
        const y = backRow ? top + ch / 2 : top + ch * 1.5 + 8;
        return { x, y, rotation: 0, ...lift };
      }
    }
  }

  /** The card's sprite, made at the zone's spawn point the first time it is seen. */
  private spriteFor(c: CardView, region: Region, zone: string): CardSprite {
    let s = this.sprites.get(c.id);
    if (s) {
      s.update(c);
      return s;
    }
    s = new CardSprite(c);
    const start = this.spawnPoint(region, zone);
    s.position.set(start.x, start.y);
    s.scale.set(region.scale);
    this.attach(s);
    this.cardLayer.addChild(s);
    this.sprites.set(c.id, s);
    return s;
  }

  private seatOf(region: Region): number {
    for (const [seat, r] of this.regions) if (r === region) return seat;
    return -1;
  }

  /** Graveyard and exile sit side by side under the command zone. */
  private pileSlot(region: Region, zone: PileZone): { x: number; y: number; scale: number; w: number; h: number } {
    const r = region.rect;
    const sc = region.scale;
    const scale = sc * 0.62;
    const w = CARD_W * scale;
    const h = CARD_H * scale;
    const cmdBottom = (region.mine ? r.y + 18 : r.y + 14) + CARD_H * sc * 0.85;
    const right = r.x + r.w - 18;
    const x = zone === "exile" ? right - w / 2 : right - w * 1.5 - 12;
    return { x, y: cmdBottom + 14 + h / 2, scale, w, h };
  }

  /** Outline, label and click target for each pile, drawn under the cards. */
  private drawPiles(p: PlayerView, region: Region): void {
    // A knocked-out player's cards have left the game; no piles to show ("Ex 100").
    if (p.lost) return;
    for (const zone of PILES) {
      const slot = this.pileSlot(region, zone);
      const count = zone === "graveyard" ? p.graveyardCount : p.exileCount;
      // Only the top cards are drawn, so a choosable card deeper in (a Reanimate target) lights the whole pile.
      const ids = new Set(this.pileCards(p.seat, zone).map((c) => c.id));
      const live = this.actions.some((a) => a.cardId !== undefined && ids.has(a.cardId));
      const outline = new Graphics()
        .roundRect(slot.x - slot.w / 2, slot.y - slot.h / 2, slot.w, slot.h, 4)
        .fill({ color: 0x000000, alpha: 0.18 })
        .stroke(live ? { width: 2.5, color: 0xfbbf24 } : { width: 1, color: 0xffffff, alpha: 0.14 });
      outline.eventMode = "static";
      outline.cursor = count ? "pointer" : "default";
      outline.on("pointertap", () => count && this.openPile(p.seat, zone));
      const label = new Text({
        // Short labels when the two piles are too narrow for the words side by side.
        text: `${zone === "graveyard" ? (slot.w < 56 ? "GY" : "Graveyard") : (slot.w < 56 ? "Ex" : "Exile")} ${count}`,
        style: { fill: count ? 0xcbd5e1 : 0x64748b, fontFamily: BODY, fontSize: 10, fontWeight: "600" },
      });
      label.anchor.set(0.5, 0);
      const shown = Math.max(1, Math.min(count, PILE_SHOWN));
      label.position.set(slot.x, slot.y + slot.h / 2 + (shown - 1) * slot.h * PILE_STEP + 3);
      this.chrome.addChild(outline);
      // The label goes above the cards so a neighbouring pile never covers it.
      this.hud.addChild(label);
    }
    if (this.view?.cards.some((c) => c.zone === "library" && c.owner === p.seat)) {
      const slot = this.pileSlot(region, "graveyard");
      const label = new Text({ text: slot.w < 56 ? "Top" : "Library top", style: { fill: 0xcbd5e1, fontFamily: BODY, fontSize: 10, fontWeight: "600" } });
      label.anchor.set(0.5, 0);
      label.position.set(slot.x - slot.w - 12, slot.y + slot.h / 2 + 3);
      this.hud.addChild(label);
    }
  }

  // ---- chrome ----

  private drawChrome(view: GameView): void {
    const W = this.app.screen.width;
    const H = this.app.screen.height;
    this.backdrop.clear().rect(0, 0, W, H).fill(this.bgFill);
    this.chrome.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.hud.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.spinner = null;
    for (const p of view.players) {
      const region = this.regions.get(p.seat);
      if (!region) continue;
      const r = region.rect;
      const active = p.seat === view.activePlayer;
      const panel = new Graphics()
        .roundRect(r.x + 6, r.y + 6, r.w - 12, r.h - 12, 14)
        .fill(region.mine ? this.feltFill : this.oppFill)
        .stroke({ width: active ? 2 : 1, color: active ? GOLD : 0xffffff, alpha: active ? 0.85 : 0.07 });
      if (p.lost) panel.alpha = 0.4;
      this.chrome.addChild(panel);
      this.drawPiles(p, region);
      // Drawn before the nameplate so the cards peek out from behind it.
      if (!region.mine && p.handCount) this.chrome.addChild(this.handBacks(p.handCount, region));
      // Above the cards (in the HUD) so permanents never hide hand size, Open or commander damage.
      this.hud.addChild(this.nameplate(view, p, region));
      if (p.effects.length) this.hud.addChild(this.effectChips(p, region));
    }
  }

  /** An opponent's hand as a small fan of card backs under their nameplate, one per card (at most 12). */
  private handBacks(count: number, region: Region): Container {
    const pos = this.platePos(region);
    const fan = new Container();
    const shown = Math.min(count, 12);
    const w = 15;
    const hgt = 21;
    const step = Math.min(9, (region.plateW - PLATE_H - 20) / Math.max(1, shown));
    for (let i = 0; i < shown; i++) {
      const mid = (shown - 1) / 2;
      const back = new Graphics()
        .roundRect(-w / 2, -hgt / 2, w, hgt, 2.5).fill(0x334155).stroke({ width: 1, color: GOLD, alpha: 0.8 })
        .ellipse(0, 0, w * 0.28, hgt * 0.3).stroke({ width: 1, color: GOLD, alpha: 0.5 });
      back.position.set(pos.x + PLATE_H + 12 + i * step, pos.y + PLATE_H + 2 + Math.abs(i - mid) * 0.6);
      back.rotation = (i - mid) * 0.05;
      fan.addChild(back);
    }
    return fan;
  }

  /** Opponents: chips right of the nameplate. You: chips just above it. Overflow collapses into "+N". */
  private effectChips(p: PlayerView, region: Region): Container {
    const pos = this.platePos(region);
    const r = region.rect;
    const row = new Container();
    const x0 = region.mine ? pos.x + 6 : pos.x + region.plateW + 8;
    row.position.set(x0, region.mine ? pos.y - CHIP_H - 6 : pos.y + (PLATE_H - CHIP_H) / 2);
    // Opponents stop before their commander and piles; your chips may run over the empty felt.
    const maxX = region.mine ? PLATE_W + 200 : r.x + r.w - CARD_W * region.scale * 1.3 - 30 - x0;
    const open = () => this.handlers.effects(p.seat, p.effects);
    let x = 0;
    for (const [i, e] of p.effects.entries()) {
      // CR 114.4: emblem abilities can be activated; the engine names the emblem as the action's card.
      const acts = e.sourceId !== undefined && e.kind === "emblem" ? this.actions.filter((a) => a.cardId === e.sourceId) : [];
      const chip = this.chip(e.label, EFFECT_COLORS[e.kind], acts.length > 0);
      const rest = p.effects.length - i - 1;
      // Keep room for a "+N" chip after this one unless it is the last.
      if (i > 0 && x + chip.width + (rest ? 46 : 0) > maxX) {
        chip.destroy({ children: true });
        const more = this.chip(`+${p.effects.length - i}`, 0xcbd5e1);
        more.position.set(x, 0);
        more.on("pointertap", open);
        row.addChild(more);
        break;
      }
      chip.position.set(x, 0);
      chip.on("pointerover", (ev) => this.onCanvas(ev) && this.handlers.effect(e, ev.global.x, ev.global.y));
      chip.on("pointermove", (ev) => this.onCanvas(ev) && this.handlers.effect(e, ev.global.x, ev.global.y));
      chip.on("pointerout", () => this.handlers.effect(null, 0, 0));
      chip.on("pointertap", (ev) => acts.length ? this.handlers.effectActions(e, acts, ev.global.x, ev.global.y) : open());
      row.addChild(chip);
      x += chip.width + 6;
    }
    return row;
  }

  /** A chip; `ready` gets the gold ring that playable cards get. */
  private chip(text: string, color: number, ready = false): Container {
    const c = new Container();
    const t = new Text({ text, style: { fill: color, fontFamily: BODY, fontSize: 11, fontWeight: "700" } });
    t.position.set(10, (CHIP_H - t.height) / 2);
    c.addChild(new Graphics().roundRect(0, 0, t.width + 20, CHIP_H, CHIP_H / 2)
      .fill({ color: 0x0b1020, alpha: 0.92 })
      .stroke(ready ? { width: 2, color: GOLD, alpha: 1 } : { width: 1, color, alpha: 0.7 }));
    c.addChild(new Graphics().circle(5, CHIP_H / 2, 2.5).fill(color));
    c.addChild(t);
    c.eventMode = "static";
    c.cursor = "pointer";
    return c;
  }

  private nameplate(view: GameView, p: PlayerView, region: Region): Container {
    const pos = this.platePos(region);
    const color = SEAT_COLORS[p.seat % SEAT_COLORS.length]!;
    const active = p.seat === view.activePlayer;
    // The server says when an AI is past a moment over its move; between broadcasts the view can lag.
    const thinking = this.thinking === p.seat && !region.mine && !view.over;
    const deciding = (view.waiting.seat === p.seat || thinking) && !view.over;
    const c = new Container();
    c.position.set(pos.x, pos.y);
    // Declaring attackers: a plate is a target button; the selected target gets a thick ring in its seat colour.
    const attackable = this.attackSeats.has(p.seat);
    const selected = attackable && this.attackSelected === p.seat;
    if (attackable) {
      c.eventMode = "static";
      c.cursor = "pointer";
      c.on("pointertap", () => this.handlers.player?.(p.seat));
    }
    c.addChild(new Graphics()
      .roundRect(0, 0, region.plateW, PLATE_H, PLATE_H / 2)
      .fill({ color: 0x0b1020, alpha: 0.88 })
      .stroke(selected ? { width: 4, color, alpha: 1 } : { width: 1.5, color: deciding && region.mine ? GOLD : color, alpha: deciding ? 1 : 0.55 }));
    // Life orb
    const orb = new Graphics()
      .circle(PLATE_H / 2, PLATE_H / 2, PLATE_H / 2 - 5)
      .fill({ color: 0x151d31 })
      .stroke({ width: 3, color: active ? GOLD : color });
    c.addChild(orb);
    const life = new Text({
      text: String(p.life),
      style: { fill: p.life <= 10 ? 0xfca5a5 : 0xf8fafc, fontFamily: DISPLAY, fontWeight: "700", fontSize: p.life >= 100 ? 15 : 19 },
    });
    life.anchor.set(0.5);
    life.position.set(PLATE_H / 2, PLATE_H / 2 + 1);
    c.addChild(life);
    const name = new Text({
      text: `${p.name}${p.lost ? "  (out)" : ""}`,
      style: { fill: color, fontFamily: DISPLAY, fontWeight: "700", fontSize: 14 },
    });
    name.position.set(PLATE_H + 4, 9);
    c.addChild(name);
    // The commander closest to 21, with whose it is ("Cmdr 14/21 AI 3"); the hover lists them all.
    const [cmdId, cmd] = Object.entries(p.commanderDamage).sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
    const cmdOwner = view.cards.find((x) => x.id === Number(cmdId))?.owner;
    const cmdFrom = cmdOwner === undefined ? "" : cmdOwner === view.viewer ? " yours" : ` ${view.players.find((x) => x.seat === cmdOwner)?.name ?? ""}`;
    // Untapped mana sources: roughly what the player can still cast or respond with this turn.
    const open = boardOf(view, p.seat).open;
    // CR 903.10a: 21 combat damage from one commander loses the game.
    const extras = [`Open ${open}`, p.poison ? `Poison ${p.poison}/10` : "", cmd ? `Cmdr ${cmd}/21${cmdFrom}` : ""].filter(Boolean).join("  ");
    const danger = cmd >= 15 || p.poison >= 7;
    // Narrow plates break the stats over two lines instead of running past the edge.
    const compact = region.plateW < 200;
    const piles = `GY ${p.graveyardCount}${p.exileCount ? `  Ex ${p.exileCount}` : ""}`;
    const stats = new Text({
      // A knocked-out player's cards have left the game; their counts would only confuse.
      text: p.lost ? `Out: ${p.lostNote ?? "left the game"}` : compact
        ? `Hand ${p.handCount}  Lib ${p.libraryCount}\n${[piles, extras].filter(Boolean).join("  ")}`
        : `Hand ${p.handCount}  Lib ${p.libraryCount}  ${piles}${extras ? `\n${extras}` : ""}`,
      style: {
        fill: danger && !p.lost ? 0xfca5a5 : 0x94a3b8, fontFamily: BODY, fontSize: 11, fontWeight: "500", lineHeight: 14,
        // A long knockout reason ("from your Kotis, the Fangkeeper") wraps inside the plate.
        ...(p.lost ? { wordWrap: true, wordWrapWidth: Math.max(80, region.plateW - PLATE_H - 12) } : {}),
      },
    });
    stats.position.set(PLATE_H + 4, 29);
    c.addChild(stats);
    if (deciding) {
      // Gold is reserved for your own decisions. An opponent holding priority gets a quiet
      // pill in their seat colour, so priority passing around the table does not flash.
      const mine = region.mine;
      const tag = new Text({
        text: mine ? "YOUR MOVE" : thinking ? "thinking" : "deciding",
        style: { fill: mine ? 0x1a1204 : color, fontFamily: BODY, fontSize: mine ? 9 : 10, fontWeight: mine ? "800" : "600", letterSpacing: mine ? 1 : 0.5 },
      });
      const lead = thinking ? 14 : 0;
      const bg = new Graphics().roundRect(0, 0, tag.width + 12 + lead, 16, 8);
      if (mine) bg.fill(GOLD);
      else bg.fill({ color: 0x0b1020, alpha: 0.9 }).stroke({ width: 1, color, alpha: thinking ? 1 : 0.6 });
      const tagBox = new Container();
      tagBox.addChild(bg, tag);
      if (thinking) {
        // A faint ring with a bright arc turning on it (the board ticker spins it).
        const ring = new Graphics().circle(0, 0, 4.5).stroke({ width: 1.5, color, alpha: 0.25 });
        const arc = new Graphics().arc(0, 0, 4.5, 0, Math.PI * 1.2).stroke({ width: 1.8, color, cap: "round" });
        ring.position.set(11, 8);
        arc.position.set(11, 8);
        tagBox.addChild(ring, arc);
        this.spinner = arc;
      }
      tag.position.set(6 + lead, mine ? 2 : 1);
      tagBox.position.set(region.plateW - tag.width - 22 - lead, -8);
      c.addChild(tagBox);
    }
    // Hover explains the short labels, with commander damage per commander.
    const detail = plateDetail(view, p);
    c.eventMode = "static";
    c.on("pointerover", (ev) => this.onCanvas(ev) && this.handlers.effect(detail, ev.global.x, ev.global.y));
    c.on("pointermove", (ev) => this.onCanvas(ev) && this.handlers.effect(detail, ev.global.x, ev.global.y));
    c.on("pointerout", () => this.handlers.effect(null, 0, 0));
    return c;
  }
}

/** A player's board at a glance: creatures and their total power, lands and how many are untapped. */
export function boardOf(view: GameView, seat: number): { creatures: number; power: number; sources: number; open: number } {
  const mine = view.cards.filter((c) => c.zone === "battlefield" && c.controller === seat);
  const creatures = mine.filter((c) => c.types.includes("Creature"));
  // Lands, mana rocks, Treasures, mana creatures. Each counts once; a Sol Ring makes two.
  const sources = mine.filter((c) => c.manaSource || c.types.includes("Land"));
  return {
    creatures: creatures.length,
    power: creatures.reduce((n, c) => n + Math.max(0, c.power ?? 0), 0),
    sources: sources.length,
    open: sources.filter((c) => !c.tapped).length,
  };
}

/** Nameplate hover text: what Hand, Lib, GY, Ex and Cmdr mean for this player, commander damage by source. */
export function plateDetail(view: GameView, p: PlayerView): PlayerEffect {
  const name = (id: string) => view.cards.find((c) => c.id === Number(id))?.name ?? "a commander";
  const owner = (id: string) => view.players.find((x) => x.seat === view.cards.find((c) => c.id === Number(id))?.owner)?.name;
  const cmd = Object.entries(p.commanderDamage).filter(([, n]) => n > 0)
    .map(([id, n]) => `Commander damage: ${n} of 21 from ${name(id)}${owner(id) ? ` (${owner(id)})` : ""}.`);
  const b = boardOf(view, p.seat);
  const lines = [
    `Life ${p.life}. Hand ${p.handCount} cards, library (Lib) ${p.libraryCount}, graveyard (GY) ${p.graveyardCount}, exile (Ex) ${p.exileCount}.`,
    `Board: ${b.creatures} creature${b.creatures === 1 ? "" : "s"} with ${b.power} total power; ${b.open} of ${b.sources} mana sources untapped (Open; lands, mana rocks, Treasures).`,
    ...(p.poison ? [`Poison counters: ${p.poison} of 10.`] : []),
    ...(cmd.length ? cmd : ["No commander damage taken. 21 combat damage from one commander knocks a player out."]),
    "TAX on a commander: extra mana its next cast from the command zone costs, 2 more per earlier cast.",
  ];
  return { kind: "counter", label: p.lost ? `${p.name} (out)` : p.name, detail: lines.join(" ") };
}

/** Attack arrows (to the attacked player or permanent), block lines, and stack targets (top item brightest). */
export function arrowsFor(view: GameView): Arrow[] {
  const out: Arrow[] = [];
  for (const c of view.cards) {
    if (c.attackTarget) out.push({ from: c.id, to: c.attackTarget, color: ARROW.attack, alpha: 0.85 });
    for (const a of c.blocking ?? []) out.push({ from: c.id, to: { card: a }, color: ARROW.block, alpha: 0.85 });
  }
  view.stack.forEach((item, i) => {
    const top = i === view.stack.length - 1;
    if (item.sourceId === undefined) return;
    for (const t of item.targets ?? []) out.push({ from: item.sourceId, to: t, color: top ? ARROW.target : ARROW.older, alpha: top ? 0.9 : 0.45 });
  });
  return out;
}
