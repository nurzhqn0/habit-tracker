const FRIEND_START_PARAM = /^friend_([A-Za-z0-9_-]+)$/;

export function friendInviteTarget(startParam: string | undefined): string | null {
  const code = startParam?.match(FRIEND_START_PARAM)?.[1];
  return code ? `/app/friends/join/${code}` : null;
}
