// YouTube throttles a media request larger than this to roughly the speed of
// playback (sometimes below it), while smaller ones arrive at full speed.
export const MEDIA_CHUNK_BYTES = 10 * 1024 * 1024;

export type ByteRange = { start: number; end?: number };

export function parseByteRange(header: string | null): ByteRange | undefined {
  if (!header) return { start: 0 };
  const match = header.match(/^bytes=(\d+)-(\d*)$/);
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : undefined;
  return end !== undefined && end < start ? undefined : { start, end };
}

export function chunkHeader(start: number, end = Infinity): string {
  return `bytes=${start}-${Math.min(start + MEDIA_CHUNK_BYTES - 1, end)}`;
}

export type ChunkedMedia = { body: ReadableStream<Uint8Array>; start: number; end: number; total: number };

export function joinMediaChunks(
  first: Response,
  range: ByteRange,
  fetchChunk: (range: string) => Promise<Response>,
): ChunkedMedia | undefined {
  const total = Number(first.headers.get("content-range")?.match(/^bytes \d+-\d+\/(\d+)$/)?.[1]);
  if (first.status !== 206 || !first.body || !total) return undefined;
  const end = Math.min(range.end ?? Infinity, total - 1);
  let reader = first.body.getReader();
  let position = range.start;
  let chunkStart = position;

  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (!done) {
          position += value.length;
          controller.enqueue(value);
          return;
        }
        if (position > end) {
          controller.close();
          return;
        }
        // Continue from the bytes received, since a chunk can end early.
        if (position === chunkStart) throw new Error("Empty media chunk");
        chunkStart = position;
        const next = await fetchChunk(chunkHeader(position, end));
        if (next.status !== 206 || !next.body) {
          await next.body?.cancel();
          throw new Error(`Media chunk failed with status ${next.status}`);
        }
        reader = next.body.getReader();
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
  return { body, start: range.start, end, total };
}
