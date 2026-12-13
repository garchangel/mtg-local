// Server logs as OpenTelemetry log records (OTel log data model). Silent unless OTEL_LOGS_EXPORTER asks:
//   console  one JSON record per line on stdout
//   otlp     batches to an OTLP/HTTP collector, JSON encoding: OTEL_EXPORTER_OTLP_LOGS_ENDPOINT, else
//            OTEL_EXPORTER_OTLP_ENDPOINT + /v1/logs, else http://localhost:4318/v1/logs; OTEL_EXPORTER_OTLP_HEADERS
//            ("key=value,key2=value2") are sent with each batch
// Comma-separate to use both. OTEL_SERVICE_NAME names the service (default mtg-commander-sim).
// shortcut: hand-written OTLP/JSON instead of the OTel SDK packages; switch to @opentelemetry/sdk-logs if traces or
// metrics are ever wanted.

export type Severity = "DEBUG" | "INFO" | "WARN" | "ERROR";
type Attrs = Record<string, string | number | boolean | undefined>;

export interface LogRecord {
  timeUnixNano: string;
  severityNumber: number;
  severityText: Severity;
  body: string;
  attributes: Attrs;
}

const SEVERITY: Record<Severity, number> = { DEBUG: 5, INFO: 9, WARN: 13, ERROR: 17 };
const SERVICE = process.env.OTEL_SERVICE_NAME || "mtg-commander-sim";
const exporters = new Set((process.env.OTEL_LOGS_EXPORTER ?? "none").split(",").map((x) => x.trim().toLowerCase()));

function value(v: string | number | boolean): Record<string, unknown> {
  if (typeof v === "boolean") return { boolValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
  return { stringValue: v };
}

const kv = (a: Attrs) => Object.entries(a).filter(([, v]) => v !== undefined).map(([key, v]) => ({ key, value: value(v!) }));

/** An OTLP/JSON ExportLogsServiceRequest for these records. */
export function otlpBody(records: LogRecord[], service = SERVICE): unknown {
  return {
    resourceLogs: [{
      resource: { attributes: kv({ "service.name": service }) },
      scopeLogs: [{
        scope: { name: service },
        logRecords: records.map((r) => ({
          timeUnixNano: r.timeUnixNano, severityNumber: r.severityNumber, severityText: r.severityText,
          body: { stringValue: r.body }, attributes: kv(r.attributes),
        })),
      }],
    }],
  };
}

function endpoint(): string {
  const logs = process.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;
  if (logs) return logs;
  return `${(process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://localhost:4318").replace(/\/$/, "")}/v1/logs`;
}

function headers(): Record<string, string> {
  const out: Record<string, string> = { "Content-Type": "application/json" };
  for (const pair of (process.env.OTEL_EXPORTER_OTLP_HEADERS ?? "").split(",")) {
    const i = pair.indexOf("=");
    if (i > 0) out[decodeURIComponent(pair.slice(0, i).trim())] = decodeURIComponent(pair.slice(i + 1).trim());
  }
  return out;
}

let batch: LogRecord[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush(): Promise<void> {
  timer = null;
  const records = batch;
  batch = [];
  if (!records.length) return;
  // A collector that is down must not take the game with it; the batch is dropped.
  await fetch(endpoint(), { method: "POST", headers: headers(), body: JSON.stringify(otlpBody(records)), signal: AbortSignal.timeout(5000) }).catch(() => undefined);
}

export function log(severity: Severity, body: string, attributes: Attrs = {}): void {
  if (!exporters.has("console") && !exporters.has("otlp")) return;
  const r: LogRecord = { timeUnixNano: `${BigInt(Date.now()) * 1_000_000n}`, severityNumber: SEVERITY[severity], severityText: severity, body, attributes };
  if (exporters.has("console")) {
    process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), severityText: severity, severityNumber: r.severityNumber, body, attributes, resource: { "service.name": SERVICE } })}\n`);
  }
  if (exporters.has("otlp")) {
    batch.push(r);
    if (batch.length >= 100) void flush();
    else timer ??= setTimeout(() => void flush(), 2000).unref();
  }
}

/** An error as an OTel exception event (semantic conventions: exception.type, exception.message, exception.stacktrace). */
export function logError(body: string, e: unknown, attributes: Attrs = {}): void {
  const err = e instanceof Error ? e : new Error(String(e));
  log("ERROR", body, { ...attributes, "exception.type": err.name, "exception.message": err.message, "exception.stacktrace": err.stack });
}

process.once("beforeExit", () => void flush());
