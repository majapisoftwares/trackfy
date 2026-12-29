const test = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { seedPublicVideo, MOVIE_ID } = require("../scripts/seed-public-video.cjs");

function memoryDatabase() {
  const collections = new Map();
  return {
    collection(name) {
      if (!collections.has(name)) collections.set(name, new Map());
      const records = collections.get(name);
      return {
        records,
        async findOne({ _id }) { return records.get(_id.toHexString()) || null; },
        async insertOne(document) {
          const id = document._id.toHexString();
          if (records.has(id)) throw Object.assign(new Error("Duplicate ID"), { code: 11000 });
          records.set(id, document);
        },
      };
    },
  };
}

test("seed is additive, links the public video, and is idempotent", async () => {
  const database = memoryDatabase();
  const original = { _id: new ObjectId(), title: "Existing movie", videos: [] };
  await database.collection("movies").insertOne(original);
  const first = await seedPublicVideo(database);
  assert.equal(first.inserted, 3);
  const movie = await database.collection("movies").findOne({ _id: new ObjectId(MOVIE_ID) });
  const video = await database.collection("videos").findOne({ _id: movie.videos[0] });
  const channel = await database.collection("channels").findOne({ _id: video.channelId });
  assert.equal(video.id, "aqz-KE-bpKQ");
  assert.ok(video.titleId.equals(movie._id));
  assert.equal(channel.dataSyncId, undefined);
  assert.equal(first.url, `http://localhost:3000/assistir/${movie._id}`);
  const before = [...database.collection("movies").records.values()];
  assert.equal((await seedPublicVideo(database)).inserted, 0);
  assert.deepEqual([...database.collection("movies").records.values()], before);
  assert.equal(await database.collection("movies").findOne({ _id: original._id }), original);
});

test("a reserved ID collision aborts before any insertion", async () => {
  const database = memoryDatabase();
  const original = { _id: new ObjectId(MOVIE_ID), title: "Someone else's movie" };
  await database.collection("movies").insertOne(original);
  await assert.rejects(seedPublicVideo(database), /Conflito em movies/);
  assert.equal(database.collection("channels").records.size, 0);
  assert.equal(database.collection("videos").records.size, 0);
  assert.equal(await database.collection("movies").findOne({ _id: original._id }), original);
});

test("an interrupted seed resumes without overwriting or duplicating", async () => {
  const database = memoryDatabase();
  const collection = database.collection.bind(database);
  let interrupted = false;
  database.collection = (name) => {
    const result = collection(name);
    if (name === "videos" && !interrupted) {
      result.insertOne = async () => {
        interrupted = true;
        throw new Error("Connection lost");
      };
    }
    return result;
  };
  await assert.rejects(seedPublicVideo(database), /Connection lost/);
  assert.equal(collection("channels").records.size, 1);
  assert.equal(collection("movies").records.size, 0);
  const channel = [...collection("channels").records.values()][0];
  assert.equal((await seedPublicVideo(database)).inserted, 2);
  assert.equal([...collection("channels").records.values()][0], channel);
});

test("a movie changed after the first run is preserved", async () => {
  const database = memoryDatabase();
  await seedPublicVideo(database);
  const movie = await database.collection("movies").findOne({ _id: new ObjectId(MOVIE_ID) });
  movie.videos.push(new ObjectId());
  await assert.rejects(seedPublicVideo(database), /Conflito em movies/);
  assert.equal(movie.videos.length, 2);
});

test("concurrent seeds do not duplicate records", async () => {
  const database = memoryDatabase();
  const results = await Promise.all([seedPublicVideo(database), seedPublicVideo(database)]);
  assert.equal(results.reduce((sum, result) => sum + result.inserted, 0), 3);
  for (const name of ["channels", "videos", "movies"]) {
    assert.equal(database.collection(name).records.size, 1);
  }
});
