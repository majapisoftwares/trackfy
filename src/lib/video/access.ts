import { createHash, randomBytes } from "node:crypto";
import { getDatabase } from "@/src/lib/server/mongodb";
import { NO_ACCESS, type StreamingAccess, type StreamingGrant } from "./access-rules";

type AccessDocument = StreamingAccess & { _id: "access"; updatedAt: Date };
type GrantDocument = StreamingGrant & { tokenHash: string };

const GRANT_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const CACHE_MS = 30_000;

declare global {
  var _trackfyStreamingGrantIndexesPromise: Promise<unknown> | undefined;
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");

async function getGrants() {
  const grants = (await getDatabase()).collection<GrantDocument>("streaming_grants");
  global._trackfyStreamingGrantIndexesPromise ??= Promise.all([
    grants.createIndex({ tokenHash: 1 }, { unique: true }),
    grants.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]);
  await global._trackfyStreamingGrantIndexesPromise;
  return grants;
}

const getSettings = async () => (await getDatabase()).collection<AccessDocument>("streaming_settings");

export async function readStreamingAccess(): Promise<StreamingAccess> {
  const document = await (await getSettings()).findOne({ _id: "access" });
  return document ? { userIds: document.userIds, videoIds: document.videoIds } : NO_ACCESS;
}

/** The streaming server's environment is where access is set; the site reads this copy. */
export async function publishStreamingAccess(access: StreamingAccess): Promise<void> {
  await (await getSettings()).updateOne({ _id: "access" }, { $set: { ...access, updatedAt: new Date() } }, { upsert: true });
}

export async function createStreamingGrant(grant: Omit<StreamingGrant, "expiresAt">): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await (await getGrants()).insertOne({
    ...grant,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + GRANT_MAX_AGE_MS),
  });
  return token;
}

// The player makes dozens of media requests per video, so both lookups are kept for a moment.
const cache = new Map<string, { until: number; value: Promise<unknown> }>();

function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.until > now) return hit.value as Promise<T>;
  for (const [other, entry] of cache) if (entry.until <= now) cache.delete(other);
  const value = load();
  cache.set(key, { until: now + CACHE_MS, value });
  value.catch(() => cache.delete(key));
  return value;
}

export async function readGrant(token: string | null): Promise<{ grant: StreamingGrant | null; access: StreamingAccess }> {
  if (!token || !/^[\w-]{43}$/.test(token)) return { grant: null, access: NO_ACCESS };
  const tokenHash = hashToken(token);
  const [grant, access] = await Promise.all([
    cached(`grant:${tokenHash}`, async () => (await getGrants()).findOne({ tokenHash })),
    cached("access", readStreamingAccess),
  ]);
  return { grant, access };
}
