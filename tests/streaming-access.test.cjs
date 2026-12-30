const { test } = require("node:test");
const assert = require("node:assert/strict");
const { NO_ACCESS, allowsUser, grantAllows, parseAccess } = require("../src/lib/video/access-rules.ts");
const { isStreamingOpen, streamingOrigin } = require("../src/lib/video/streaming-origin.ts");
const { rewriteHlsPlaylist } = require("../src/lib/video/rewrite-hls-playlist.ts");

const user = "a".repeat(24);
const access = { userIds: [user], videoIds: ["aqz-KE-bpKQ"] };
const grant = { userId: user, titleId: "t1", videoIds: ["v1"], expiresAt: new Date(Date.now() + 1000) };

test("nobody watches anything until access is set", () => {
  assert.deepEqual(parseAccess({}), NO_ACCESS);
  assert.equal(grantAllows(grant, NO_ACCESS, { titleId: "t1" }), false);
});

test("a grant opens only its own title and videos, for an account still allowed", () => {
  assert.equal(grantAllows(grant, access, { titleId: "t1" }), true);
  assert.equal(grantAllows(grant, access, { videoId: "v1" }), true);
  assert.equal(grantAllows(grant, access, { titleId: "t2" }), false);
  assert.equal(grantAllows(grant, access, { videoId: "v2" }), false);
  assert.equal(grantAllows(null, access, { titleId: "t1" }), false);
  assert.equal(grantAllows({ ...grant, expiresAt: new Date(0) }, access, { titleId: "t1" }), false);
});

test("an e-mail or a malformed video id is refused instead of ignored", () => {
  assert.throws(() => parseAccess({ STREAMING_ALLOWED_USERS: "someone@example.com" }), /Invalid/);
  assert.throws(() => parseAccess({ STREAMING_ALLOWED_VIDEOS: "https://youtu.be/x" }), /Invalid/);
  assert.deepEqual(parseAccess({ STREAMING_ALLOWED_USERS: ` ${user}, ${user}`, STREAMING_ALLOWED_VIDEOS: "aqz-KE-bpKQ" }), access);
});

test("every signed-in account can be allowed, still only for the listed videos and granted title", () => {
  const everyone = parseAccess({ STREAMING_ALLOWED_USERS: "*", STREAMING_ALLOWED_VIDEOS: "aqz-KE-bpKQ" });
  assert.equal(allowsUser(everyone, "b".repeat(24)), true);
  assert.equal(allowsUser(access, "b".repeat(24)), false);
  assert.deepEqual(everyone.videoIds, ["aqz-KE-bpKQ"]);
  assert.equal(grantAllows(grant, everyone, { titleId: "t1" }), true);
  assert.equal(grantAllows(grant, everyone, { titleId: "t2" }), false);
  assert.equal(grantAllows(null, everyone, { titleId: "t1" }), false);
  assert.throws(() => parseAccess({ STREAMING_ALLOWED_VIDEOS: "*" }), /Invalid/);
});

test("only local development plays without the login", () => {
  assert.equal(isStreamingOpen({ NODE_ENV: "development" }), true);
  assert.equal(isStreamingOpen({ NODE_ENV: "production" }), false);
  assert.equal(isStreamingOpen({ NODE_ENV: "development", STREAMING_SERVER: "1" }), false);
  assert.equal(isStreamingOpen({ NODE_ENV: "development", STREAMING_ORIGIN: "http://localhost:1" }), false);
  assert.equal(streamingOrigin({ VERCEL: "1" }), "https://stream.trackfy.com");
});

test("HLS segments keep the grant of their playlist", () => {
  const playlist = rewriteHlsPlaylist("#EXTM3U\nseg.ts", "https://manifest.googlevideo.com/api/manifest/x", "v1", "tok");
  assert.match(playlist, /^\/api\/media\/v1\?source=.*seg\.ts&grant=tok$/m);
});
