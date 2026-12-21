const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { keepRotatedCookies } = require("../src/lib/video/youtube/cookie-file.ts");

const line = (name, value) => `.youtube.com\tTRUE\t/\tTRUE\t4102444800\t${name}\t${value}`;
const setup = (saved, rotated) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rot-"));
  const savedFile = path.join(dir, "saved.txt");
  const copy = path.join(dir, "copy.txt");
  fs.writeFileSync(savedFile, saved);
  fs.writeFileSync(copy, rotated);
  return { savedFile, copy, mtime: fs.statSync(savedFile).mtimeMs };
};

test("saves the rotated login and keeps the modification time", async () => {
  const { savedFile, copy, mtime } = setup(line("SID", "old"), line("SID", "new"));
  assert.equal(await keepRotatedCookies(copy, savedFile, mtime), true);
  assert.match(fs.readFileSync(savedFile, "utf8"), /new/);
  assert.equal(Math.floor(fs.statSync(savedFile).mtimeMs), Math.floor(mtime));
});

test("keeps a file that was replaced by a fresh import meanwhile", async () => {
  const { savedFile, copy, mtime } = setup(line("SID", "old"), line("SID", "new"));
  assert.equal(await keepRotatedCookies(copy, savedFile, mtime - 5000), false);
  assert.match(fs.readFileSync(savedFile, "utf8"), /old/);
});

test("does not overwrite with a session that lost its login", async () => {
  const { savedFile, copy, mtime } = setup(line("SID", "old"), line("VISITOR_INFO1_LIVE", "x"));
  assert.equal(await keepRotatedCookies(copy, savedFile, mtime), false);
  assert.match(fs.readFileSync(savedFile, "utf8"), /old/);
});
