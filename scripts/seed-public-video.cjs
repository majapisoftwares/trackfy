const { isDeepStrictEqual } = require("node:util");
const { MongoClient, ObjectId } = require("mongodb");

const MOVIE_ID = "747261636b66797075620003";
const CHANNEL_ID = "747261636b66797075620001";
const VIDEO_ID = "747261636b66797075620002";

class SeedError extends Error {}

function documents() {
  return [
    ["channels", {
      _id: new ObjectId(CHANNEL_ID),
      channelName: "Blender",
    }],
    ["videos", {
      _id: new ObjectId(VIDEO_ID),
      id: "aqz-KE-bpKQ",
      channelId: new ObjectId(CHANNEL_ID),
      titleType: "MOVIE",
      titleId: new ObjectId(MOVIE_ID),
      language: "UNKNOWN",
    }],
    ["movies", {
      _id: new ObjectId(MOVIE_ID),
      title: "Big Buck Bunny",
      originalTitle: "Big Buck Bunny",
      originalLanguage: "UNKNOWN",
      tmdbId: 12690,
      imdbId: "tt1254207",
      published: true,
      videos: [new ObjectId(VIDEO_ID)],
    }],
  ];
}

function checkExisting(collection, existing, expected) {
  if (!existing) return;
  const fields = Object.fromEntries(Object.keys(expected).map((key) => [key, existing[key]]));
  if (!isDeepStrictEqual(fields, expected) || (collection === "channels" && existing.dataSyncId)) {
    throw new SeedError(`Conflito em ${collection}/${expected._id}: nenhum registro existente foi alterado. ` +
      "Não apague o registro; confira o conflito antes de tentar novamente.");
  }
}

async function seedPublicVideo(database) {
  const entries = documents();
  // Check every reserved ID before writing so a collision cannot publish broken links.
  for (const [name, document] of entries) {
    checkExisting(name, await database.collection(name).findOne({ _id: document._id }), document);
  }

  let inserted = 0;
  // Publish the movie last; an interrupted run can safely resume without updates.
  for (const [name, document] of entries) {
    const collection = database.collection(name);
    const existing = await collection.findOne({ _id: document._id });
    checkExisting(name, existing, document);
    if (existing) continue;
    try {
      await collection.insertOne({ ...document, createdAt: new Date() });
      inserted++;
    } catch (error) {
      if (error.code !== 11000) throw error;
      const concurrent = await collection.findOne({ _id: document._id });
      if (!concurrent) throw new SeedError(`Conflito de índice em ${name}; os dados existentes foram preservados.`);
      checkExisting(name, concurrent, document);
    }
  }
  return { inserted, url: `http://localhost:3000/assistir/${MOVIE_ID}` };
}

async function main() {
  require("@next/env").loadEnvConfig(process.cwd(), true);
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new SeedError("Configure MONGODB_URI no .env.local antes de rodar o seed.");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const database = client.db(process.env.MONGODB_DB?.trim() || "trackfy");
    const result = await seedPublicVideo(database);
    console.log(`Big Buck Bunny: ${result.inserted} registro(s) adicionado(s) em ${database.databaseName}.`);
    console.log("Nenhum registro existente foi alterado ou apagado. Pode rodar novamente.");
    console.log(`Com npm run dev em execução, abra ${result.url} e clique em Play.`);
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof SeedError ? error.message :
      "Seed não concluído. Confira a conexão, as permissões de inserção e os índices do MongoDB. " +
      "Nenhum registro existente foi alterado ou apagado; é seguro tentar novamente.");
    process.exitCode = 1;
  });
}

module.exports = { seedPublicVideo, MOVIE_ID };
