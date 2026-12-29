import { execFile } from "node:child_process";
import { chmod, copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { seedPublicVideo } from "@/scripts/seed-public-video.cjs";
import { logger } from "@/src/lib/server/logger";
import { getDatabase } from "@/src/lib/server/mongodb";
import { publishStreamingAccess } from "./access";
import { parseAccess } from "./access-rules";
import { extract } from "./watch-info";
import { appDataDirectory, youtubeCookieFile } from "./youtube/cookie-file";
import { syncSession } from "./youtube/session-sync";
import { parameterVault } from "./youtube/session-vault";
import { installedYtDlpPath, setYtDlp, updatableYtDlpPath } from "./youtube/yt-dlp";

const TICK_MS = 15 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

export type SessionCheck = { ok: boolean; checkedAt: string };

const checkFile = () => path.join(appDataDirectory() ?? process.cwd(), "session-check.json");

export async function readSessionCheck(): Promise<SessionCheck | null> {
  return readFile(checkFile(), "utf8").then((text) => JSON.parse(text) as SessionCheck, () => null);
}

function fail(step: string) {
  // Only the name: yt-dlp's message carries the command line and the video's address.
  return (error: unknown) => logger.error({ step, error: error instanceof Error ? error.name : "Error" }, "Falha no servidor de streaming");
}

async function sync() {
  const parameter = process.env.YOUTUBE_SESSION_PARAMETER;
  if (!parameter) return;
  const result = await syncSession(youtubeCookieFile(), parameterVault(parameter));
  if (result !== "unchanged") logger.info({ result }, "Sessão do YouTube sincronizada");
}

async function updateYtDlp() {
  const binary = updatableYtDlpPath();
  if (!binary) return;
  await copyFile(installedYtDlpPath, binary, 1).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "EEXIST") throw error;
  });
  await chmod(binary, 0o755);
  setYtDlp(binary);
  await promisify(execFile)(binary, ["-U"], { timeout: 120_000 });
}

async function checkSession() {
  const video = process.env.STREAMING_CHECK_VIDEO;
  if (!video) return;
  const last = await readSessionCheck();
  if (last && Date.now() - Date.parse(last.checkedAt) < (last.ok ? DAY_MS : RETRY_MS)) return;
  await updateYtDlp().catch(fail("yt-dlp"));
  const ok = await extract(video, undefined).then(() => true, () => false);
  if (!ok) logger.error("A sessão do YouTube não abre mais vídeos privados");
  await writeFile(checkFile(), JSON.stringify({ ok, checkedAt: new Date().toISOString() } satisfies SessionCheck));
}

async function tick() {
  await sync().catch(fail("session"));
  await checkSession().catch(fail("check"));
  await sync().catch(fail("session"));
}

export async function startStreamingServer(): Promise<void> {
  await publishStreamingAccess(parseAccess(process.env));
  if (process.env.STREAMING_TEST_TITLE === "1") await seedPublicVideo(await getDatabase()).catch(fail("test-title"));
  const binary = updatableYtDlpPath();
  if (binary) await chmod(binary, 0o755).then(() => setYtDlp(binary), () => undefined);
  void tick();
  setInterval(() => void tick(), TICK_MS).unref();
}
