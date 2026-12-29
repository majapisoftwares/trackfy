import { getDatabase } from "@/src/lib/server/mongodb";
import type { VideoLanguage } from "./languages";

type UserSettingsDocument = {
  userId: string;
  preferredLanguage?: VideoLanguage;
  updatedAt: Date;
};

declare global {
  var _trackfyUserSettingsIndexPromise: Promise<unknown> | undefined;
}

async function getUserSettings() {
  const collection = (await getDatabase()).collection<UserSettingsDocument>("user_settings");
  global._trackfyUserSettingsIndexPromise ??= collection.createIndex({ userId: 1 }, { unique: true });
  await global._trackfyUserSettingsIndexPromise;
  return collection;
}

export async function getPreferredLanguage(userId: string): Promise<VideoLanguage | null> {
  const settings = await (await getUserSettings()).findOne({ userId });
  return settings?.preferredLanguage ?? null;
}

export async function setPreferredLanguage(userId: string, preferredLanguage: VideoLanguage): Promise<void> {
  await (await getUserSettings()).updateOne(
    { userId },
    { $set: { preferredLanguage, updatedAt: new Date() } },
    { upsert: true },
  );
}
