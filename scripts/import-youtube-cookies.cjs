const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

async function main() {
  // All Trackfy brand channels share this owner login (see src/lib/video/youtube/cookie-file.ts).
  const [source] = process.argv.slice(2);
  if (!source) throw Error("Usage: node scripts/import-youtube-cookies.cjs <export.txt>");
  const entries = new Map();
  for (const line of (await fs.readFile(source, "utf8")).split(/\r?\n/)) {
    const fields = line.replace(/^#HttpOnly_/, "").split("\t");
    if (fields.length !== 7) continue;
    const [domain, , cookiePath, secure, expires, name] = fields;
    if (!/(^|\.)youtube\.com$/.test(domain.replace(/^\./, ""))) continue;
    if (!cookiePath.startsWith("/") || !["TRUE", "FALSE"].includes(secure) || !/^\d+$/.test(expires)) {
      throw Error("Invalid YouTube cookie attributes");
    }
    if (Number(expires) && Number(expires) * 1000 <= Date.now()) continue;
    entries.set(`${domain}|${cookiePath}|${name}`, line);
  }
  const names = Array.from(entries.values()).map(line => line.split("\t")[5]);
  if (!names.includes("LOGIN_INFO") || !names.some(name => /^(SID|__Secure-3PSID)$/.test(name))) {
    throw Error("Export has no unexpired YouTube login session; existing cookies were preserved");
  }
  const content = "# Netscape HTTP Cookie File\n" + Array.from(entries.values()).join("\n") + "\n";
  const backupDirectory = path.join(process.env.LOCALAPPDATA || require("node:os").homedir(), "Trackfy", "credentials");
  await fs.mkdir(backupDirectory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  await fs.writeFile(path.join(backupDirectory, `youtube.${stamp}.export.txt`), content, { flag: "wx", mode: 0o600 });
  const destination = path.resolve("youtube-cookies.txt");
  const temporary = `${destination}.${crypto.randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, content, { flag: "wx", mode: 0o600 });
    await fs.rename(temporary, destination);
  } finally { await fs.rm(temporary, { force: true }); }
  console.log(JSON.stringify({ importedCookies: entries.size, backupCreated: true }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
