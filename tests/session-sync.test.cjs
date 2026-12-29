const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { syncSession } = require("../src/lib/video/youtube/session-sync.ts");

const session = (value) => `.youtube.com\tTRUE\t/\tTRUE\t4102444800\tSID\t${value}\n`;
const setup = (local, remote) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "sync-")), "cookies.txt");
  if (local) fs.writeFileSync(file, local);
  const vault = {
    current: remote ? { value: remote, version: 1 } : null,
    read: async () => vault.current,
    write: async (value) => (vault.current = { value, version: (vault.current?.version ?? 0) + 1 }).version,
  };
  return { file, vault };
};

test("a new server restores the session and then saves the rotated cookies", async () => {
  const { file, vault } = setup(null, session("first"));
  assert.equal(await syncSession(file, vault), "restored");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(await syncSession(file, vault), "unchanged");
  fs.writeFileSync(file, session("rotated"));
  assert.equal(await syncSession(file, vault), "saved");
  assert.equal(vault.current.value, session("rotated"));
});

test("a new login replaces the session even when this server rotated the old one", async () => {
  const { file, vault } = setup(null, session("old"));
  await syncSession(file, vault);
  fs.writeFileSync(file, session("old-rotated"));
  await vault.write(session("new-login"));
  assert.equal(await syncSession(file, vault), "restored");
  assert.equal(fs.readFileSync(file, "utf8"), session("new-login"));
});

test("a file without a login never replaces the saved session", async () => {
  const { file, vault } = setup(null, session("good"));
  await syncSession(file, vault);
  fs.writeFileSync(file, "# Netscape HTTP Cookie File\n");
  assert.equal(await syncSession(file, vault), "unchanged");
  assert.equal(vault.current.value, session("good"));
});

test("a saved session without a login is refused and the working one stays", async () => {
  const { file, vault } = setup(session("good"), "garbage");
  await assert.rejects(syncSession(file, vault), /no login/);
  assert.equal(fs.readFileSync(file, "utf8"), session("good"));
});
