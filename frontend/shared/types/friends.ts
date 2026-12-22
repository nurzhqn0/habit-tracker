export interface Friend {
  id: number;
  first_name: string;
  username: string | null;
  photo_url: string;
  since: string;
}

export interface FriendInvite {
  invite_code: string;
  link: string;
}

export interface FriendInviteCard {
  id: number;
  first_name: string;
  username: string | null;
  photo_url: string;
  is_self: boolean;
  already_friends: boolean;
}

export interface SharedHabit {
  id: number;
  name: string;
  color: number;
  score: number;
  streak: number;
  last7: number[];
  last7_done: boolean[];
  last7_skipped: boolean[];
}

export interface FriendSummary {
  habits: number;
  best_streak: number;
  today_percent: number;
}

export interface FriendProfile {
  id: number;
  first_name: string;
  username: string | null;
  photo_url: string;
  friend_count: number;
  summary: FriendSummary | null;
  shared_habits: SharedHabit[];
}

export interface FriendShare {
  habit_id: number;
  name: string;
  color: number;
  shared: boolean;
  all_friends: boolean;
}

export type FriendRequestStatus =
  | "sent"
  | "not_registered"
  | "self"
  | "already_friends"
  | "already_sent"
  | "accepted";

export interface FriendRequestResult {
  status: FriendRequestStatus;
  username: string;
}

export interface FriendRequest {
  request_id: number;
  id: number;
  first_name: string;
  username: string | null;
  photo_url: string;
  created_at: string;
}

export interface FriendRequests {
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}
