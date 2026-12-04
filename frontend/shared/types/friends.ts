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

export interface FriendProfile {
  id: number;
  first_name: string;
  username: string | null;
  photo_url: string;
  friend_count: number;
}
