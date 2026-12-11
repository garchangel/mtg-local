// Player-wide effects as display chips: the Ring, emblems, designations and player counters.
// Reads the engine's state JSON; the engine stays the authority on what each one does.
import type { PlayerEffect } from "./adapter.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** CR 701.54c: what the Ring gives your Ring-bearer at each level. */
export const RING_LEVELS = [
  "legendary, and can't be blocked by creatures with greater power.",
  "When it attacks, you draw a card, then discard a card.",
  "When it becomes blocked by a creature, that creature's controller sacrifices it at end of combat.",
  "When it deals combat damage to a player, each opponent loses 3 life.",
];

const DUNGEONS: Record<string, string> = {
  LostMineOfPhandelver: "Lost Mine of Phandelver",
  DungeonOfTheMadMage: "Dungeon of the Mad Mage",
  TombOfAnnihilation: "Tomb of Annihilation",
  Undercity: "Undercity",
  BaldursGateWilderness: "Baldur's Gate Wilderness",
};

/** Engine maps keyed by player arrive as an object or as [key, value] pairs. */
export function mapGet(m: Any, key: number): Any {
  if (!m) return undefined;
  if (Array.isArray(m)) return m.find((e: Any) => e[0] === key)?.[1];
  return m[String(key)];
}

/** What an emblem does: its abilities' descriptions, as the engine wrote them. */
function emblemText(o: Any): string {
  const defs = [...(o.static_definitions ?? []), ...(o.trigger_definitions ?? []), ...(o.abilities ?? [])];
  return defs.map((d: Any) => d?.description ?? d?.definition?.description).filter(Boolean)
    .map((t: string) => t.replace(/([^.!?"])$/, "$1.")).join(" ");
}

export function playerEffects(st: Any, seat: number, name: (id: number) => string, art: (oracleId: string) => string | undefined): PlayerEffect[] {
  const out: PlayerEffect[] = [];
  const p = st.players?.find((x: Any) => x.id === seat) ?? {};

  // CR 701.54: the Ring is an emblem the game tracks per player, not an object.
  const level = Number(mapGet(st.ring_level, seat) ?? 0);
  if (level > 0) {
    const bearer = mapGet(st.ring_bearer, seat);
    const tempted = Number(mapGet(st.ring_tempt_count, seat) ?? level);
    out.push({
      kind: "ring",
      label: `Ring ${level}`,
      detail: `The Ring, level ${level} of 4 (tempted ${tempted} time${tempted === 1 ? "" : "s"}). ` +
        `Ring-bearer: ${typeof bearer === "number" ? name(bearer) : "none"}. Your Ring-bearer is ${RING_LEVELS.slice(0, level).join(" ")}`,
      ...(typeof bearer === "number" ? { sourceId: bearer } : {}),
    });
  }

  // CR 114: emblems sit in the command zone; identical ones are grouped.
  const emblems = new Map<string, PlayerEffect>();
  for (const id of st.command_zone ?? []) {
    const o = st.objects?.[id];
    if (!o?.is_emblem || o.controller !== seat) continue;
    const source = String(o.emblem_source?.name ?? o.name ?? "Emblem");
    const text = emblemText(o) || "No rules text available.";
    const key = `${source}|${text}`;
    const known = emblems.get(key);
    if (known) {
      known.count = (known.count ?? 1) + 1;
      continue;
    }
    const oracle = o.emblem_source?.printed_ref?.oracle_id;
    const scryfallId = oracle ? art(oracle) : undefined;
    emblems.set(key, {
      kind: "emblem",
      label: `${source.split(",")[0]!.slice(0, 16)} emblem`,
      detail: `Emblem from ${source}: ${text}`,
      sourceId: id,
      ...(scryfallId ? { scryfallId } : {}),
    });
  }
  for (const e of emblems.values()) {
    if (e.count) e.label = `${e.label} x${e.count}`;
    out.push(e);
  }

  // CR 725.1: the monarch.
  if (st.monarch === seat) {
    out.push({ kind: "monarch", label: "Monarch", detail: "You are the monarch: draw a card at the beginning of your end step. A player who deals combat damage to you becomes the monarch." });
  }
  // CR 726.3: the initiative.
  if (st.initiative === seat) {
    out.push({ kind: "initiative", label: "Initiative", detail: "You have the initiative: venture into Undercity when you take it and at your upkeep. A player who deals combat damage to you takes it." });
  }
  const dungeon = mapGet(st.dungeon_progress, seat);
  if (dungeon?.current_dungeon) {
    const dname = DUNGEONS[dungeon.current_dungeon] ?? String(dungeon.current_dungeon);
    const done = (dungeon.completed ?? []).length;
    out.push({ kind: "dungeon", label: `${dname.split(" ")[0]} room ${Number(dungeon.current_room) + 1}`, detail: `In ${dname}, room ${Number(dungeon.current_room) + 1}.${done ? ` Dungeons completed: ${done}.` : ""}` });
  }
  // CR 702.131a: the city's blessing lasts the rest of the game.
  const blessed = st.city_blessing ?? [];
  if (Array.isArray(blessed) && blessed.includes(seat)) {
    out.push({ kind: "city-blessing", label: "City's blessing", detail: "You have the city's blessing for the rest of the game." });
  }
  if (p.energy) out.push({ kind: "counter", label: `Energy ${p.energy}`, detail: `${p.energy} energy counter${p.energy === 1 ? "" : "s"} ({E}).` });
  for (const [k, v] of Object.entries<Any>(p.player_counters ?? {})) {
    if (k === "Poison" || !v) continue; // poison already shows on the nameplate
    out.push({ kind: "counter", label: `${k} ${v}`, detail: `${v} ${k.toLowerCase()} counter${v === 1 ? "" : "s"}.` });
  }
  // CR 702.179a: Start your engines! speed.
  if (typeof p.speed === "number") {
    out.push({ kind: "speed", label: `Speed ${p.speed}`, detail: `Speed ${p.speed} of 4. It goes up once each turn when an opponent loses life during your turn.` });
  }
  return out;
}
