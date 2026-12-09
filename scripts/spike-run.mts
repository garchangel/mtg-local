// Engine spike: four stored decks (default ids 1-4, override with ORDER=2,3,4,1), all seats
// driven by phase.rs AI. Usage: node --stack-size=60000 --import tsx scripts/spike-run.mts [seed] [difficulty] [cap]
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { getDb } from "../server/db.ts";
import { getDeck } from "../server/decks/repo.ts";
const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const w = createRequire(import.meta.url)(`${ROOT}/engine/build/engine_wasm.js`);
w.load_card_database(readFileSync(`${ROOT}/engine/phase/client/public/card-data.json`));
const fmt = (w.getFormatRegistry() as any[]).find((f) => f.format === "Commander").default_config;
const db = getDb();
const lists = (process.env.ORDER ?? "1,2,3,4").split(",").map(Number).map((id) => {
  const d = getDeck(db, id)!;
  return {
    commander: d.cards.filter((c) => c.board === "commander").map((c) => c.name),
    main_deck: d.cards.filter((c) => c.board === "main").flatMap((c) => Array(c.qty).fill(c.name)),
  };
});
const seed = Number(process.argv[2] ?? 42);
const difficulty = process.argv[3] ?? "Medium";
const cap = Number(process.argv[4] ?? 20000);
w.initialize_game({ player: lists[0], opponent: lists[1], ai_decks: [lists[2], lists[3]] }, seed, fmt, null, 4, null);

const actor = (wf: any, st: any): number | null => wf?.data?.player ?? st.priority_player ?? null;
const t0 = Date.now();
let steps = 0, lastTurn = 0, nulls = 0, rejects = 0;
const kinds = new Map<string, number>();
let slowest = { ms: 0, kind: "" };
let turnStart = Date.now();
let end = "cap";
for (; steps < cap; steps++) {
  const st = w.get_game_state().state;
  const wf = st.waiting_for;
  if (wf.type === "GameOver" || st.game_over || wf.type?.includes("GameOver")) { end = JSON.stringify(wf).slice(0, 200); break; }
  if (st.turn_number !== lastTurn) {
    const lives = st.players.map((p: any) => `${p.life}${p.is_eliminated ? "x" : ""}`).join("/");
    if (lastTurn) console.log(`turn ${lastTurn} done in ${((Date.now() - turnStart) / 1000).toFixed(1)}s; life ${lives}`);
    lastTurn = st.turn_number; turnStart = Date.now();
  }
  const hint = actor(wf, st);
  const order = [...new Set([...(Array.isArray(wf?.data?.pending) ? wf.data.pending.map((x: any) => x.player) : []), hint, 0, 1, 2, 3].filter((x) => x !== null && x !== undefined))];
  const ta = Date.now();
  let p: any = null, seat = -1;
  for (const s of order) { p = w.get_ai_action_proposal(difficulty, s); if (p) { seat = s; break; } }
  const ms = Date.now() - ta;
  if (ms > slowest.ms) slowest = { ms, kind: wf.type };
  if (!p) { nulls++; if (nulls > 20) { end = `stuck: no proposal for seat ${seat} at ${JSON.stringify(wf).slice(0, 300)}`; break; } continue; }
  nulls = 0;
  if (steps === 0) console.log("proposal keys:", Object.keys(p));
  const res = w.submit_ai_action_proposal(p.token, seat, p.action);
  if (res?.type && res.type !== "Applied" && res.error) { rejects++; }
  kinds.set(p.action?.type, (kinds.get(p.action?.type) ?? 0) + 1);
}
const st = w.get_game_state().state;
console.log("END:", end);
console.log(`steps ${steps}, turns ${st.turn_number}, ${((Date.now() - t0) / 1000).toFixed(1)}s total; slowest AI decision ${slowest.ms}ms (${slowest.kind}); rejects ${rejects}`);
console.log("final life:", st.players.map((p: any) => `${p.id}:${p.life}${p.is_eliminated ? " out" : ""}`).join("  "));
console.log("unimplemented hits:", (st.unimplemented_oracle_ids ?? []).length);
console.log("action mix:", JSON.stringify(Object.fromEntries([...kinds].sort((a, b) => b[1] - a[1]).slice(0, 12))));
console.log("summary:", JSON.stringify({ end, steps, turns: st.turn_number, unimpl: st.unimplemented_oracle_ids ?? [] }));
