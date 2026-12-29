const { readStudioRows } = require("./lib/studio-rows.cjs");
const { chromium } = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");

// Selects a brand channel by page id, or the owner (no page id) when omitted.
async function switchIdentity(page, pageId) {
  await page.goto("https://www.youtube.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator("#avatar-btn").first().click({ timeout: 30000 });
  await page.getByText("Switch account").first().click({ timeout: 15000 });
  const items = page.locator("ytd-account-item-renderer");
  await items.first().waitFor({ timeout: 15000 });
  const index = await items.evaluateAll((elements, target) => elements.findIndex(element => {
    const endpoint = JSON.stringify((element.data || element.__data?.data || {}).serviceEndpoint || {});
    const itemPageId = endpoint.match(/"pageId":"?(\d+)/)?.[1];
    return target ? itemPageId === target : !itemPageId;
  }), pageId || null);
  if (index < 0) throw Error("CHANNEL_ACCESS_REQUIRED");
  await items.nth(index).click();
  await page.waitForFunction(target => {
    const active = window.ytcfg?.get?.("DELEGATED_SESSION_ID");
    return target ? active === target : !active;
  }, pageId || null, { timeout: 30000 });
}

(async () => {
  const [channel, youtubeChannel, dataSyncId] = process.argv.slice(2);
  if (!/^[a-f\d]{24}$/i.test(channel || "") || !/^UC[\w-]{22}$/.test(youtubeChannel || "")) throw Error("INVALID_CHANNEL");
  if (dataSyncId && !/^\d+\|\|\d+$/.test(dataSyncId)) throw Error("INVALID_CHANNEL");
  const pageId = dataSyncId?.split("||")[0];
  const cookieFile = path.resolve("youtube-cookies.txt");
  const contents = await fs.readFile(cookieFile, "utf8");
  const hash = text => crypto.createHash("sha256").update(text).digest("hex");
  const cookies = contents.split(/\r?\n/).map(line => line.replace(/^#HttpOnly_/, "").split("\t"))
    .filter(fields => fields.length === 7 && /(^|\.)youtube\.com$/.test(fields[0].replace(/^\./, "")) && (!Number(fields[4]) || Number(fields[4]) * 1000 > Date.now()))
    .map(([domain, , cookiePath, secure, expires, name, value]) => ({ domain, path: cookiePath, secure: secure === "TRUE", expires: Number(expires) || -1, name, value }));
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ locale: "en-US", userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36` });
    await context.addCookies(cookies);
    const page = await context.newPage();
    // Brand channels share the owner login; Studio only lists the active identity.
    if (pageId) await switchIdentity(page, pageId);
    await page.goto(`https://studio.youtube.com/channel/${youtubeChannel}/videos/upload`, { waitUntil: "domcontentloaded", timeout: 60000 });
    try { await page.locator("ytcp-video-row").first().waitFor({ timeout: 45000 }); }
    catch { throw Error("STUDIO_ACCESS_REQUIRED"); }
    if (!page.url().includes(`/channel/${youtubeChannel}/`)) throw Error("CHANNEL_ACCESS_REQUIRED");
    const uploads = new Map();
    for (let pageNumber = 0; pageNumber < 500; pageNumber++) {
      const rows = await page.locator("ytcp-video-row").evaluateAll(readStudioRows);
      if (rows.some(row => !/^[\w-]{11}$/.test(row.videoId || "") || !row.title || /^\d+:\d{2}(?::\d{2})?$/.test(row.title))) throw Error("STUDIO_LAYOUT_CHANGED");
      for (const row of rows) uploads.set(row.videoId, row);
      console.log(JSON.stringify({ progress: uploads.size }));
      const next = page.locator('[aria-label="Navigate to the next page"]');
      const disabled = !(await next.count()) || await next.evaluate(element => element.hasAttribute("disabled") || element.getAttribute("aria-disabled") === "true" || element.disabled);
      if (disabled) break;
      if (pageNumber === 499) throw Error("SCAN_LIMIT_REACHED");
      const firstId = rows[0].videoId;
      await next.click();
      await page.waitForFunction(previous => {
        const row = document.querySelector("ytcp-video-row");
        const id = row?.video?.videoId || row?.video?.id || row?.querySelector("img")?.src.match(/\/vi(?:_webp)?\/([\w-]{11})\//)?.[1];
        return id && id !== previous;
      }, firstId, { timeout: 30000 });
    }
    // Keep rotated working cookies while preserving versioned export backups.
    // The saved file must stay on the owner identity, so switch back first.
    const ownerRestored = !pageId || await switchIdentity(page).then(() => true, () => false);
    if (ownerRestored && hash(await fs.readFile(cookieFile, "utf8")) === hash(contents)) {
      const refreshed = await context.cookies();
      const body = "# Netscape HTTP Cookie File\n" + refreshed.filter(cookie => /(^|\.)youtube\.com$/.test(cookie.domain.replace(/^\./, "")))
        .map(cookie => [cookie.domain, cookie.domain.startsWith(".") ? "TRUE" : "FALSE", cookie.path, cookie.secure ? "TRUE" : "FALSE", Math.max(0, Math.floor(cookie.expires)), cookie.name, cookie.value].join("\t")).join("\n") + "\n";
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), "trackfy-studio-"));
      try {
        const exportFile = path.join(directory, "cookies.txt");
        await fs.writeFile(exportFile, body, { mode: 0o600 });
        execFileSync(process.execPath, [path.resolve("scripts/import-youtube-cookies.cjs"), exportFile], { windowsHide: true, stdio: "pipe" });
      } finally {
        if (path.dirname(directory) === path.resolve(os.tmpdir())) await fs.rm(directory, { recursive: true, force: true });
      }
    }
    console.log(JSON.stringify({ rows: Array.from(uploads.values()) }));
  } finally { await browser.close(); }
})().catch(error => {
  const known = ["INVALID_CHANNEL", "STUDIO_ACCESS_REQUIRED", "CHANNEL_ACCESS_REQUIRED", "STUDIO_LAYOUT_CHANGED", "SCAN_LIMIT_REACHED"];
  console.log(JSON.stringify({ error: known.includes(error.message) ? error.message : "SCAN_FAILED" }));
  process.exitCode = 1;
});
