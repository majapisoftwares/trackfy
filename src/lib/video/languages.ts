export const VIDEO_LANGUAGES = [
  "UNKNOWN",
  "ENGLISH",
  "PORTUGUESE",
  "JAPANESE",
  "CHINESE",
  "KOREAN",
  "SWEDISH",
  "GERMAN",
  "SPANISH",
  "FRENCH",
] as const;

export type VideoLanguage = (typeof VIDEO_LANGUAGES)[number];

const TMDB_LANGUAGES: Record<string, VideoLanguage> = {
  en: "ENGLISH",
  pt: "PORTUGUESE",
  zh: "CHINESE",
  ko: "KOREAN",
  ja: "JAPANESE",
  sv: "SWEDISH",
  de: "GERMAN",
  es: "SPANISH",
  fr: "FRENCH",
};

const LANGUAGE_NAMES: Record<VideoLanguage, string> = {
  UNKNOWN: "Desconhecido",
  PORTUGUESE: "Português",
  ENGLISH: "Inglês",
  JAPANESE: "Japonês",
  KOREAN: "Coreano",
  CHINESE: "Chinês",
  SWEDISH: "Sueco",
  GERMAN: "Alemão",
  SPANISH: "Espanhol",
  FRENCH: "Francês",
};

export function convertTmdbLanguage(language: string): VideoLanguage | undefined {
  return TMDB_LANGUAGES[language];
}

export function translateLanguage(language: VideoLanguage): string {
  return LANGUAGE_NAMES[language] ?? LANGUAGE_NAMES.UNKNOWN;
}

export function isVideoLanguage(value: unknown): value is VideoLanguage {
  return typeof value === "string" && (VIDEO_LANGUAGES as readonly string[]).includes(value);
}
