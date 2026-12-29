const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  getPlaybackQualities,
} = require("../src/lib/video/playback-qualities.ts");
const {
  rewriteHlsPlaylist,
} = require("../src/lib/video/rewrite-hls-playlist.ts");
const format = (id, height, protocol = "https", acodec = "aac") => ({
  format_id: id,
  height,
  protocol,
  acodec,
  vcodec: "h264",
  url: `/media/${id}`,
  ext: "mp4",
  format_note: `${height}p`,
});
test("adaptive video qualities retain audio", () => {
  const audio = { ...format("audio", 0), vcodec: "none", ext: "m4a", abr: 128 };
  const choices = getPlaybackQualities([
    format("360", 360),
    format("hls720", 720, "m3u8_native"),
    format("dash1080", 1080, "https", "none"),
    audio,
  ]);
  assert.deepEqual(
    choices.map((c) => c.label),
    ["1080p", "720p", "360p"]
  );
  assert.equal(choices[0].audio.format_id, "audio");
});
test("duplicate quality prefers combined audio/video; audio and storyboards aren't video qualities", () => {
  const choices = getPlaybackQualities([
    format("hls360", 360, "m3u8_native"),
    format("mp4360", 360),
    { ...format("audio", 0), vcodec: "none" },
    format("storyboard", 90, "mhtml", "none"),
  ]);
  assert.deepEqual(
    choices.map((c) => c.id),
    ["mp4360"]
  );
});
test("cinematic formats retain all YouTube quality names", () => {
  const audio = { ...format("audio", 0), vcodec: "none", ext: "m4a", abr: 128 };
  const sizes = [[256,128,144], [426,178,240], [640,266,360],
    [854,356,480], [1280,534,720], [1920,800,1080]];
  const choices = getPlaybackQualities([
    audio,
    ...sizes.flatMap(([width,height,quality]) => [
      { ...format(`dash${quality}`, height, "https", "none"), width, format_note: `${quality}p` },
      { ...format(`hls${quality}`, height, "m3u8_native"), width, format_note: undefined },
    ]),
  ]);
  assert.deepEqual(choices.map(c => c.label), ["1080p", "720p", "480p", "360p", "240p", "144p"]);
  assert.equal(choices.length, sizes.length);
});
test("HLS segments and URI attributes use the authenticated media route", () => {
  const body =
    '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\nsegment.ts\nhttps://rr.googlevideo.com/videoplayback?id=test\n';
  const rewritten = rewriteHlsPlaylist(
    body,
    "https://www.youtube.com/api/manifest/list.m3u8",
    "video-id"
  );
  assert.ok(rewritten.includes('#EXT-X-MAP:URI="/api/media/video-id?source='));
  const urls = rewritten
    .split("\n")
    .filter((line) => line && !line.startsWith("#"));
  assert.equal(urls.length, 2);
  assert.ok(
    urls.every((line) => line.startsWith("/api/media/video-id?source="))
  );
  assert.equal(
    new URL(urls[0], "https://trackfy.localhost").searchParams.get("source"),
    "https://www.youtube.com/api/manifest/segment.ts"
  );
});

const { ExtractionCache } = require("../src/lib/video/extraction-cache.ts");
test("concurrent and repeated requests share extraction; replacing cookies bypasses old results", async () => {
  let calls = 0; let now = 0;
  const cache = new ExtractionCache(() => now);
  const extract = async () => ++calls;
  assert.deepEqual(await Promise.all([cache.get("video:export1", extract), cache.get("video:export1", extract)]), [1, 1]);
  assert.equal(await cache.get("video:export1", extract), 1);
  assert.equal(await cache.get("video:export2", extract), 2);
  now = 600001;
  assert.equal(await cache.get("video:export1", extract), 3);
});
test("failed sessions have a bounded cooldown without blocking a replacement export", async () => {
  let calls = 0; let now = 0;
  const cache = new ExtractionCache(() => now);
  const fail = async () => { calls++; throw Error("session rejected"); };
  await assert.rejects(cache.get("old-export", fail));
  await assert.rejects(cache.get("old-export", fail));
  assert.equal(calls, 1);
  assert.equal(await cache.get("fresh-export", async () => "works"), "works");
  now = 30001;
  await assert.rejects(cache.get("old-export", fail));
  assert.equal(calls, 2);
});

const { parseYoutubeCookies, cookieHeaderFor } = require("../src/lib/video/youtube/cookie-file.ts");
test("media proxy sends only unexpired YouTube cookies that match the upstream host", () => {
  const file = [
    "# Netscape HTTP Cookie File",
    ".youtube.com\tTRUE\t/\tTRUE\t0\tSID\tsession",
    "#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t0\tLOGIN_INFO\tlogin",
    ".youtube.com\tTRUE\t/\tTRUE\t1\tOLD\texpired",
    ".google.com\tTRUE\t/\tTRUE\t0\tNID\tother",
  ].join("\n");
  const cookies = parseYoutubeCookies(file, 10_000);
  assert.deepEqual(cookies.map((cookie) => cookie.name), ["SID", "LOGIN_INFO"]);
  assert.equal(cookieHeaderFor(cookies, new URL("https://www.youtube.com/api/manifest/x")), "SID=session; LOGIN_INFO=login");
  assert.equal(cookieHeaderFor(cookies, new URL("https://rr1.googlevideo.com/videoplayback")), undefined);
});
