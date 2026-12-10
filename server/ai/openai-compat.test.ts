import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createOpenAiAdvisor, openaiModels } from "./openai-compat.ts";

test("asks an OpenAI-compatible server for a schema-bound decision", async () => {
  let sent: Record<string, unknown> = {};
  const srv = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "local-model" }] }));
      sent = JSON.parse(body);
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ choice: "b", reason: "test" }) } }] }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`;
  try {
    assert.deepEqual(await openaiModels(url), ["local-model"]);
    const advisor = createOpenAiAdvisor({ system: "sys", user: "{{options}}" }, url, "local-model", { temperature: 0.2 });
    const d = await advisor.decide({ seat: 1, persona: "p", kind: "cast", situation: "s", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] }, AbortSignal.timeout(5000));
    assert.equal(d.choice, "b");
    assert.equal(sent.model, "local-model");
    assert.equal(sent.temperature, 0.2);
    assert.equal((sent.response_format as { type: string }).type, "json_schema");
  } finally {
    srv.close();
  }
});
