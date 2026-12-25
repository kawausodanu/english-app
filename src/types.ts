export interface Env {
  ASSETS: Fetcher;
  OPENAI_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
  OPENAI_MODEL?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUDIENCE?: string;
  LOCAL_DEV?: string;
  MOCK_MODE?: string;
}

export const partsOfSpeech = [
  "noun", "verb", "adjective", "adverb", "pronoun", "preposition",
  "conjunction", "interjection", "determiner", "article", "auxiliary",
  "numeral", "particle", "phrase", "abbreviation", "other",
] as const;

export interface Meaning {
  part_of_speech: (typeof partsOfSpeech)[number];
  translation: string;
  nuance: string;
}

export interface BilingualText {
  english: string;
  japanese: string;
}

export interface Definition {
  word: string;
  meanings: Meaning[];
  examples: BilingualText[];
  collocations: BilingualText[];
}

export interface SearchImage {
  title: string;
  thumbnailUrl: string;
  sourceUrl: string;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
