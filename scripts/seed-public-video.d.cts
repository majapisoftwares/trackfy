import type { Db } from "mongodb";

export function seedPublicVideo(database: Db): Promise<{ inserted: number; url: string }>;
export const MOVIE_ID: string;
