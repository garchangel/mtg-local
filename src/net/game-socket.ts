import type { ClientMessage, PassingRequest, ServerMessage } from "../shared/game-types";

/** Retry delay after the connection drops; the server keeps an unwatched game for GAME_IDLE_MS. */
const RECONNECT_MS = 2000;

export class GameSocket {
  private ws!: WebSocket;
  private queue: ClientMessage[] = [];
  private closed = false;
  private dropped = false;

  constructor(private gameId: string, private seat: number | null, private onMessage: (m: ServerMessage) => void) {
    this.connect();
  }

  private connect(): void {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.addEventListener("open", () => {
      // Joining (again) makes the server send the current state.
      this.dropped = false;
      this.ws.send(JSON.stringify({ type: "join", gameId: this.gameId, seat: this.seat } satisfies ClientMessage));
      for (const m of this.queue.splice(0)) this.ws.send(JSON.stringify(m));
    });
    this.ws.addEventListener("message", (e) => this.onMessage(JSON.parse(String(e.data)) as ServerMessage));
    this.ws.addEventListener("close", () => {
      if (this.closed) return;
      if (!this.dropped) this.onMessage({ type: "error", message: "Disconnected from server, reconnecting" });
      this.dropped = true;
      // Clicks made while offline would act on an old state; drop them.
      this.queue = [];
      setTimeout(() => !this.closed && this.connect(), RECONNECT_MS);
    });
  }

  act(actionId: string): void {
    this.send({ type: "action", actionId });
  }

  attack(revision: number, attacks: [number, number][]): void {
    this.send({ type: "attack", revision, attacks });
  }

  block(revision: number, blocks: [number, number][]): void {
    this.send({ type: "block", revision, blocks });
  }

  passing(req: PassingRequest): void {
    this.send({ type: "passing", req });
  }

  undo(): void {
    this.send({ type: "undo" });
  }

  /** Pause between shown AI moves, in ms. */
  pace(ms: number): void {
    this.send({ type: "pace", ms });
  }

  private send(m: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
    else if (!this.dropped) this.queue.push(m);
  }

  close(): void {
    this.closed = true;
    this.ws.close();
  }
}
