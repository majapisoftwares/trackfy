export type StreamingAccess = { userIds: string[]; videoIds: string[] };

export type StreamingGrant = { userId: string; titleId: string; videoIds: string[]; expiresAt: Date };

export const NO_ACCESS: StreamingAccess = { userIds: [], videoIds: [] };

/** `*` in the list stands for every signed-in account. */
export function allowsUser(access: StreamingAccess, userId: string): boolean {
  return access.userIds.includes("*") || access.userIds.includes(userId);
}

export function parseAccess(env: Record<string, string | undefined>): StreamingAccess {
  const list = (value: string | undefined, pattern: RegExp) => {
    const items = (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
    const invalid = items.find((item) => !pattern.test(item));
    if (invalid) throw new Error(`Invalid streaming access entry: ${invalid}`);
    return Array.from(new Set(items));
  };
  return {
    // Accounts are named by id: the sign-up doesn't confirm e-mails, so anyone could register an allowed one.
    userIds: list(env.STREAMING_ALLOWED_USERS, /^(\*|[a-f\d]{24})$/),
    videoIds: list(env.STREAMING_ALLOWED_VIDEOS, /^[\w-]{11}$/),
  };
}

export function grantAllows(
  grant: StreamingGrant | null,
  access: StreamingAccess,
  wanted: { titleId: string } | { videoId: string },
  now = Date.now(),
): boolean {
  if (!grant || grant.expiresAt.getTime() <= now || !allowsUser(access, grant.userId)) return false;
  return "titleId" in wanted ? grant.titleId === wanted.titleId : grant.videoIds.includes(wanted.videoId);
}
