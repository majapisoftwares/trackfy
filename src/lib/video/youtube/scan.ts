import { spawn } from "node:child_process";
import path from "node:path";
import { ObjectId } from "mongodb";
import { getDatabase } from "@/src/lib/server/mongodb";
import { getVideoCatalog, type ChannelDocument } from "../catalog";
import { importUploads, type ImportRow } from "./import-uploads";
import { parseUploadTitle } from "./parse-upload-title";

export type ScanRow = ImportRow;
type StudioRow = Omit<ScanRow, "suggestion" | "linked">;

export type ScanDocument = {
  _id: ObjectId;
  channelId: ObjectId;
  youtubeChannelId: string;
  status: "running" | "complete" | "failed";
  progress: number;
  rows: ScanRow[];
  phase?: string;
  importProgress?: number;
  error?: string;
  createdAt: Date;
  updatedAt: Date;
};

async function scans() {
  return (await getDatabase()).collection<ScanDocument>("youtubeScans");
}

async function updateScan(_id: ObjectId, set: Partial<ScanDocument>, filter: Record<string, unknown> = {}) {
  await (await scans()).updateOne({ _id, ...filter }, { $set: { ...set, updatedAt: new Date() } });
}

async function importRows(scanId: ObjectId, channelId: ObjectId, rows: StudioRow[]) {
  const catalog = await getVideoCatalog();
  const linked = await catalog.videos
    .find({ id: { $in: rows.map((row) => row.videoId) } }, { projection: { id: 1 } })
    .toArray();
  const linkedIds = new Set(linked.map((video) => video.id));
  const results: ScanRow[] = rows.map((row) => ({
    videoId: row.videoId,
    title: row.title,
    duration: row.duration,
    visibility: row.visibility,
    restriction: row.restriction,
    suggestion: parseUploadTitle(row.title),
    linked: linkedIds.has(row.videoId),
  }));
  await updateScan(scanId, { status: "running", phase: "importing", progress: results.length, rows: results, importProgress: 0 });
  await importUploads(results, channelId, async (done) => {
    await updateScan(scanId, { importProgress: done, rows: results });
  });
  await updateScan(scanId, { status: "complete", phase: "complete", progress: results.length, rows: results });
}

function runScan(scanId: ObjectId, channel: ChannelDocument) {
  const args = [
    path.resolve("scripts/scan-youtube-studio.cjs"),
    channel._id.toHexString(),
    channel.youtubeChannelId || "",
    ...(channel.dataSyncId ? [channel.dataSyncId] : []),
  ];
  return new Promise<void>((finish) => {
    void updateScan(scanId, { phase: "scanning" });
    const child = spawn(process.execPath, args, {
      cwd: process.cwd(),
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let pending = "";
    let rows: StudioRow[] | undefined;
    let error = "SCAN_FAILED";
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (data: string) => {
      pending += data;
      if (pending.length > 16 * 1024 * 1024) {
        child.kill();
        return;
      }
      let newline: number;
      while ((newline = pending.indexOf("\n")) !== -1) {
        const line = pending.slice(0, newline);
        pending = pending.slice(newline + 1);
        try {
          const message = JSON.parse(line);
          if (Number.isFinite(message.progress))
            void updateScan(scanId, { progress: message.progress }, { status: "running", progress: { $lt: message.progress } }).catch(
              () => undefined,
            );
          if (Array.isArray(message.rows)) rows = message.rows;
          if (message.error) error = message.error;
        } catch {
          error = "SCAN_FAILED";
        }
      }
    });
    child.on("error", () => {
      error = "SCAN_FAILED";
    });
    child.on("close", async (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0 || !rows) {
          await updateScan(scanId, { status: "failed", error });
          return;
        }
        await importRows(scanId, channel._id, rows);
      } catch {
        await updateScan(scanId, { status: "failed", error: "SCAN_FAILED" }).catch(() => undefined);
      } finally {
        finish();
      }
    });
  });
}

// Active scans update progress continuously; queued ones may wait for others.
function isStale(scan: Pick<ScanDocument, "phase" | "updatedAt">) {
  return Date.now() - scan.updatedAt.getTime() > (scan.phase === "queued" ? 3 * 60 : 16) * 60 * 1000;
}

async function recentlyRunning(channelId: ObjectId) {
  const scan = await (await scans()).findOne({ channelId, status: "running" }, { sort: { createdAt: -1 } });
  return scan && !isStale(scan) ? scan : undefined;
}

// Channels share one login, so "scan all" runs them one after another.
const queueGlobal = globalThis as typeof globalThis & { trackfyScanQueue?: Promise<void> };

async function enqueueScan(channel: ChannelDocument): Promise<ScanDocument> {
  const now = new Date();
  const document = {
    channelId: channel._id,
    youtubeChannelId: channel.youtubeChannelId || "",
    status: "running" as const,
    phase: "queued",
    progress: 0,
    rows: [],
    createdAt: now,
    updatedAt: now,
  };
  const { insertedId } = await (await scans()).insertOne(document as never);
  queueGlobal.trackfyScanQueue = (queueGlobal.trackfyScanQueue ?? Promise.resolve()).then(() =>
    runScan(insertedId, channel),
  );
  return { ...document, _id: insertedId };
}

export async function listScanChannels() {
  const catalog = await getVideoCatalog();
  return catalog.channels
    .find({}, { projection: { channelName: 1, youtubeChannelId: 1 }, sort: { channelName: 1 } })
    .toArray();
}

export async function readScan(query: { id?: string; channelId?: string }) {
  const collection = await scans();
  const scan = query.id
    ? await collection.findOne({ _id: new ObjectId(query.id) })
    : await collection.findOne(query.channelId ? { channelId: new ObjectId(query.channelId) } : {}, {
        sort: { createdAt: -1 },
      });
  if (scan?.status === "running" && isStale(scan)) {
    await updateScan(scan._id, { status: "failed", error: "SCAN_INTERRUPTED" });
    return { ...scan, status: "failed" as const, error: "SCAN_INTERRUPTED" };
  }
  return scan;
}

export async function scanAllChannels() {
  const catalog = await getVideoCatalog();
  const channels = await catalog.channels
    .find({ youtubeChannelId: { $exists: true } }, { sort: { channelName: 1 } })
    .toArray();
  const started: ScanDocument[] = [];
  for (const channel of channels) started.push((await recentlyRunning(channel._id)) || (await enqueueScan(channel)));
  return started;
}

export type StartScanResult = { status: "not_found" } | { status: "started"; scan: ScanDocument };

export async function startChannelScan(channelId: string, reimport: boolean): Promise<StartScanResult> {
  const catalog = await getVideoCatalog();
  const channel = await catalog.channels.findOne({ _id: new ObjectId(channelId) });
  if (!channel?.youtubeChannelId) return { status: "not_found" };
  const running = await recentlyRunning(channel._id);
  if (running) return { status: "started", scan: running };
  if (reimport) {
    // Re-matches the saved inventory without opening Studio again.
    const previous = await (await scans()).findOne(
      { channelId: channel._id, status: "complete" },
      { sort: { createdAt: -1 } },
    );
    if (!previous) return { status: "not_found" };
    void importRows(previous._id, channel._id, previous.rows).catch(() =>
      updateScan(previous._id, { status: "failed", error: "SCAN_FAILED" }),
    );
    return { status: "started", scan: { ...previous, status: "running", phase: "importing" } };
  }
  return { status: "started", scan: await enqueueScan(channel) };
}
