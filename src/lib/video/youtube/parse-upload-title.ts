const audioTags = /\b(?:dubbed|dublado|dublada|dub|legendado|legendada|leg|original|DUAL)\b/gi;

export function parseUploadTitle(original: string) {
  const normalized = original.replace(/[._]/g, " ").replace(/\s+/g, " ").trim();
  const episode = normalized.match(/\bS(\d{1,3})\s*E(\d{1,5})\b/i) || normalized.match(/\b(\d{1,2})x(\d{1,5})\b/i)
    || normalized.match(/\b()E(\d{1,5})\b/i);
  const technical = normalized.search(/\b(?:\d{3,4}p|WEB\s*(?:DL|Rip)|BluRay|BRRip|HDR|HEVC|x26[45])\b/i);
  const years = Array.from(normalized.matchAll(/\b((?:19|20)\d{2})\b/g)).filter(match => (match.index || 0) > 0 && (technical < 0 || (match.index || 0) < technical));
  const year = years[years.length - 1];
  let end = technical < 0 ? normalized.length : technical;
  if (episode) end = Math.min(end, episode.index ?? end);
  if (year) end = Math.min(end, year.index ?? end);
  const clean = (text: string) => text.replace(/\(\s*low quality\s*\)/gi, "").replace(audioTags, "").replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
  const title = clean(normalized.slice(0, end));
  // "Name 35", "Name - 09", "Name Capitulo 07": an absolute episode number, tried
  // only when the whole name does not match a movie ("Rocky 2" stays a movie first).
  const trailing = !episode && !year ? clean(normalized).match(/^(.+?)(?:\s*-\s*|\s+)(?:(?:cap[ií]tulo|epis[oó]dio|ep)\s*)?(\d{1,4})$/i) : null;
  return { title: title || normalized, kind: episode ? "episode" : year && title.length > 2 ? "movie" : "unknown",
    year: year ? Number(year[1]) : undefined, season: episode?.[1] ? Number(episode[1]) : undefined,
    episode: episode ? Number(episode[2]) : undefined,
    seriesGuess: trailing && trailing[1].replace(/[\s:-]+$/, "").length > 1 ? { title: trailing[1].replace(/[\s:-]+$/, ""), episode: Number(trailing[2]) } : undefined,
    audio: /\b(?:dubbed|dublado|dublada|dub)\b/i.test(normalized) ? "dubbed" : /\b(?:original|legendado|legendada|leg)\b/i.test(normalized) ? "original" : "unknown" };
}
