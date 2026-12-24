export type Candidate = { id: number; names: string[]; year?: number; votes?: number };
export function normalizeTitle(title: string) {
  return title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’']/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
}
// Candidates tied for the best name/year score, most voted first.
export function rankTitles(title: string, year: number | undefined, candidates: Candidate[], minimum = 0.88) {
  const query = normalizeTitle(title);
  const ranked = candidates.map(candidate => {
    const difference = year && candidate.year ? Math.abs(year - candidate.year) : 0;
    if (difference > 1 || (year && !candidate.year)) return { candidate, score: 0 };
    const score = Math.max(...candidate.names.map(name => {
      const normalized = normalizeTitle(name);
      if (normalized === query) return 1;
      if (query.length >= 3 && (normalized.startsWith(query + " ") || query.startsWith(normalized + " ")))
        return year ? 0.92 : 0.8;
      return 0;
    })) - difference * 0.04;
    return { candidate, score };
  }).sort((a, b) => b.score - a.score || (b.candidate.votes || 0) - (a.candidate.votes || 0));
  if (!query || !ranked[0] || ranked[0].score < minimum) return [];
  return ranked.filter(item => ranked[0].score - item.score < 0.03).map(item => item.candidate);
}
export function matchTitle(title: string, year: number | undefined, candidates: Candidate[], minimum?: number) {
  const [top, next] = rankTitles(title, year, candidates, minimum);
  if (!top) return undefined;
  if (next) {
    const topVotes = top.votes || 0;
    if (topVotes < 100 || topVotes < (next.votes || 0) * 10) return undefined;
  }
  return top.id;
}
