const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { isStreamingOpen } = require("../src/lib/video/streaming-origin.ts");

test("the Stremio add-on answers only in local development", () => {
  const route = readFileSync(path.join(__dirname, "../app/api/stremio/[...path]/route.ts"), "utf8");
  const handler = route.slice(route.indexOf("async function handle("));
  assert.ok(handler.indexOf("if (!isStreamingOpen()) return") > 0);
  assert.ok(handler.indexOf("if (!isStreamingOpen()) return") < handler.indexOf("json(manifest)"));
  assert.equal(isStreamingOpen({ NODE_ENV: "development" }), true);
  assert.equal(isStreamingOpen({ NODE_ENV: "production", VERCEL: "1" }), false);
  assert.equal(isStreamingOpen({ NODE_ENV: "production" }), false);
});
