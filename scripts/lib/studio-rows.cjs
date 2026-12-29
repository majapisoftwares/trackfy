function readStudioRows(elements) {
  return elements.map(row => {
    const lines = row.innerText.split("\n").map(line => line.trim()).filter(Boolean);
    const thumbnail = row.querySelector("img")?.src || "";
    const videoId = row.video?.videoId || row.video?.id || thumbnail.match(/\/vi(?:_webp)?\/([\w-]{11})\//)?.[1];
    const title = (typeof row.video?.title === "string" ? row.video.title : row.querySelector("#video-title")?.textContent)?.trim();
    return { videoId, title, duration: lines.find(line => /^\d+:\d{2}(?::\d{2})?$/.test(line)),
      visibility: lines.find(line => /^(Draft|Private|Public|Unlisted)$/.test(line)) || "Unknown",
      restriction: lines.find(line => /^(Blocked|Partially blocked|Copyright|None)$/.test(line)) || "" };
  });
}
module.exports = { readStudioRows };
