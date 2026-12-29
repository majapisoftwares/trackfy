const { test } = require("node:test");
const assert = require("node:assert/strict");
const { MEDIA_CHUNK_BYTES, chunkHeader, joinMediaChunks, parseByteRange } = require("../src/lib/video/chunked-media.ts");

const file = Buffer.alloc(MEDIA_CHUNK_BYTES * 2 + 1234);
for (let i = 0; i < file.length; i += 997) file[i] = i % 251;

function upstream({ shortBy = 0 } = {}) {
  const ranges = [];
  const fetchChunk = async (header) => {
    ranges.push(header);
    const [start, end] = header.slice(6).split("-").map(Number);
    const last = Math.min(end, file.length - 1);
    return new Response(file.subarray(start, last + 1 - (ranges.length === 1 ? shortBy : 0)), {
      status: 206,
      headers: { "Content-Range": `bytes ${start}-${last}/${file.length}` },
    });
  };
  return { ranges, fetchChunk };
}

async function read(header, options) {
  const { ranges, fetchChunk } = upstream(options);
  const range = parseByteRange(header);
  const media = joinMediaChunks(await fetchChunk(chunkHeader(range.start, range.end)), range, fetchChunk);
  return { media, ranges, bytes: Buffer.from(await new Response(media.body).arrayBuffer()) };
}

test("an open-ended range is fetched in chunks YouTube does not throttle and arrives whole", async () => {
  const { media, ranges, bytes } = await read("bytes=100-");
  assert.ok(bytes.equals(file.subarray(100)));
  assert.equal(media.end, file.length - 1);
  assert.equal(ranges.length, 3);
  for (const range of ranges) {
    const [start, end] = range.slice(6).split("-").map(Number);
    assert.ok(end - start < MEDIA_CHUNK_BYTES);
  }
});

test("a closed range stays within what the player asked for", async () => {
  const { ranges, bytes } = await read("bytes=5-20");
  assert.deepEqual(ranges, ["bytes=5-20"]);
  assert.ok(bytes.equals(file.subarray(5, 21)));
});

test("a chunk that ends early does not skip bytes", async () => {
  const { bytes } = await read(null, { shortBy: 500 });
  assert.ok(bytes.equals(file));
});

test("a refused chunk breaks the stream instead of ending it as complete", async () => {
  const { fetchChunk } = upstream();
  const media = joinMediaChunks(await fetchChunk(chunkHeader(0)), { start: 0 }, async () => new Response("", { status: 403 }));
  await assert.rejects(new Response(media.body).arrayBuffer(), /403/);
});

test("suffix and multiple ranges are left to the upstream server", () => {
  assert.equal(parseByteRange("bytes=-500"), undefined);
  assert.equal(parseByteRange("bytes=0-1,5-9"), undefined);
});
