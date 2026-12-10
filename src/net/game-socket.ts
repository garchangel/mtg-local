import type { ClientMessage, PassingRequest, ServerMessage } from "../shared/game-types";

export class GameSocket {
  private ws: WebSocket;
  private queue: ClientMessage[] = [];

  constructor(gameId: string, seat: number | null, private onMessage: (m: ServerMessage) => void) {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.addEventListener("open", () => {
      this.ws.send(JSON.stringify({ type: "join", gameId, seat } satisfies ClientMessage));
      for (const m of this.queue.splice(0)) this.ws.send(JSON.stringify(m));
    });
    this.ws.addEventListener("message", (e) => this.onMessage(JSON.parse(String(e.data)) as ServerMessage));
    this.ws.addEventListener("close", () => this.onMessage({ type: "error", message: "Disconnected from server" }));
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

  private send(m: ClientMessage): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
    else this.queue.push(m);
  }

  close(): void {
    this.ws.close();
  }
}
