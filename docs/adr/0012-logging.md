# 0012: Server logs are OpenTelemetry log records, silent by default

Date: 2026-12-13. Status: Accepted.

## Context
The server printed to stdout, which cluttered the terminal of a player running `npm start`. Anyone who
wants logs should be able to send them to a standard collector.

## Decision
- `server/log.ts` writes OpenTelemetry log records (severity, body, attributes, `exception.*` for errors).
- Nothing is printed unless `OTEL_LOGS_EXPORTER` asks: `console` (JSON lines on stdout), `otlp` (OTLP/HTTP
  JSON to the standard `OTEL_EXPORTER_OTLP_*` endpoint and headers), or both.
- The OTLP payload is written by hand, not with the OpenTelemetry SDK: one small module and no
  dependencies. Switch to the SDK if we need traces or metrics.
- The startup line with the URL still prints. CLI scripts keep their console output.

## Consequences
- Failed exports are dropped, never retried; logs are for debugging, not records.
