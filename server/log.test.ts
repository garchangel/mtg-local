import { test } from "node:test";
import assert from "node:assert/strict";
import { otlpBody } from "./log.ts";

test("records encode as an OTLP/JSON logs request", () => {
  const body = otlpBody([{ timeUnixNano: "1700000000000000000", severityNumber: 17, severityText: "ERROR", body: "engine error", attributes: { "game.id": "g1", "game.seat": undefined, n: 2 } }], "svc") as any;
  assert.deepEqual(body.resourceLogs[0].resource.attributes, [{ key: "service.name", value: { stringValue: "svc" } }]);
  assert.deepEqual(body.resourceLogs[0].scopeLogs[0].logRecords[0], {
    timeUnixNano: "1700000000000000000", severityNumber: 17, severityText: "ERROR", body: { stringValue: "engine error" },
    attributes: [{ key: "game.id", value: { stringValue: "g1" } }, { key: "n", value: { intValue: "2" } }],
  });
});
