import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { hasYoutubeLogin } from "./cookie-file.ts";

/** The encrypted copy of the YouTube session, with a version that grows on every write. */
export type SessionVault = {
  read(): Promise<{ value: string; version: number } | null>;
  write(value: string): Promise<number>;
};

const readOptional = (file: string) =>
  readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });

async function replaceFile(file: string, content: string) {
  const staging = `${file}.${randomUUID()}.tmp`;
  await writeFile(staging, content, { flag: "wx", mode: 0o600 });
  await rename(staging, file);
}

/**
 * Brings the session file and its encrypted copy to the same content. A copy written
 * by someone else (a new login) always wins; otherwise the cookies YouTube rotated on
 * this server go to the copy.
 */
export async function syncSession(file: string, vault: SessionVault): Promise<"unchanged" | "restored" | "saved"> {
  const stateFile = `${file}.sync`;
  const [remote, local, saved] = await Promise.all([vault.read(), readOptional(file), readOptional(stateFile)]);
  const knownVersion = saved === null ? null : Number(saved);

  if (remote && remote.version !== knownVersion && remote.value !== local) {
    if (!hasYoutubeLogin(remote.value)) throw new Error("The saved YouTube session has no login");
    await replaceFile(file, remote.value);
    await replaceFile(stateFile, String(remote.version));
    return "restored";
  }
  if (!local || local === remote?.value || !hasYoutubeLogin(local)) return "unchanged";
  await replaceFile(stateFile, String(await vault.write(local)));
  return "saved";
}
