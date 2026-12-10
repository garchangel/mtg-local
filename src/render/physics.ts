// Cosmetic motion only: springs toward engine-assigned targets, tilt from
// velocity, smooth tap rotation. Never feeds back into game state.
import type { Container } from "pixi.js";

export interface Body {
  view: Container;
  vx: number;
  vy: number;
  target: { x: number; y: number; rotation: number; scale: number };
  dragging: boolean;
}

export function makeBody(view: Container): Body {
  return { view, vx: 0, vy: 0, target: { x: view.x, y: view.y, rotation: 0, scale: 1 }, dragging: false };
}

/** Advance springs one frame. With `instant` (reduced motion), snap to targets. */
export function step(bodies: Iterable<Body>, deltaTime: number, instant = false): void {
  const dt = Math.min(deltaTime, 2);
  for (const b of bodies) {
    const v = b.view;
    if (instant) {
      v.position.set(b.target.x, b.target.y);
      v.rotation = b.target.rotation;
      v.scale.set(b.target.scale);
      b.vx = b.vy = 0;
      continue;
    }
    const k = b.dragging ? 0.35 : 0.12;
    b.vx = (b.vx + (b.target.x - v.x) * k * dt) * 0.6;
    b.vy = (b.vy + (b.target.y - v.y) * k * dt) * 0.6;
    v.x += b.vx * dt;
    v.y += b.vy * dt;
    // Tilt only under the pointer: layout reflows would otherwise swing whole rows like a tap.
    const tilt = b.dragging ? Math.max(-0.35, Math.min(0.35, b.vx * 0.02)) : 0;
    v.rotation += (b.target.rotation + tilt - v.rotation) * 0.2 * dt;
    const s = v.scale.x + (b.target.scale - v.scale.x) * 0.25 * dt;
    v.scale.set(s);
  }
}
