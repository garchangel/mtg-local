// A socket whose peer vanished (Wi-Fi drop, sleep) sends no close frame and would hold its seat until
// TCP gives up. Pinging on a timer and dropping sockets that miss a pong frees the seat in one interval.

export const HEARTBEAT_MS = 15_000;

/** Terminates sockets that did not answer since the last sweep, and pings the rest. */
export function sweep<W extends { ping(): void; terminate(): void }>(sockets: Iterable<W>, answered: Set<W>): void {
  for (const ws of sockets) {
    if (!answered.delete(ws)) ws.terminate();
    else ws.ping();
  }
}
