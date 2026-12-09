// Thin fetch wrappers for the local server's REST API.
async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const err = new Error((data as { error?: string } | null)?.error ?? `${method} ${url}: ${res.status}`);
    (err as Error & { data?: unknown }).data = data;
    throw err;
  }
  return data as T;
}

export interface Validation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  total: number;
  colorIdentity: string[];
}

export interface DeckSummary {
  id: number;
  name: string;
  notes: string | null;
  commanders: string[];
  cardCount: number;
  updatedAt: string;
  commanderImages: string[];
  colors: string[];
}

export interface ParsePreview {
  unresolved: { line: number; name: string }[];
  ignored: { line: number; text: string }[];
  inferredCommander: boolean;
  validation: Validation;
}

export interface Precon {
  fileName: string;
  name: string;
  setCode: string;
  setName?: string;
  releaseDate: string;
  imported: boolean;
}

export const api = {
  decks: () => req<DeckSummary[]>("GET", "/api/decks"),
  parse: (text: string) => req<ParsePreview>("POST", "/api/decks/parse", { text }),
  saveDeck: (name: string, text: string) => req<{ id: number; validation: Validation }>("POST", "/api/decks", { name, text }),
  deleteDeck: (id: number) => req<null>("DELETE", `/api/decks/${id}`),
  precons: () => req<Precon[]>("GET", "/api/precons"),
  importPrecon: (fileName: string) => req<{ id: number }>("POST", `/api/precons/${fileName}/import`),
  newGame: (deckIds: number[], humanSeat: number | null) =>
    req<{ id: string }>("POST", "/api/games", { deckIds, humanSeat }),
};

export function imageUrl(scryfallId: string, size: "small" | "normal" | "large" = "normal"): string {
  return `/api/img/${scryfallId}/${size}`;
}
