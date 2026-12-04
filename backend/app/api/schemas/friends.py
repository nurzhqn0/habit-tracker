from datetime import datetime

from pydantic import BaseModel


class FriendOut(BaseModel):
    id: int
    first_name: str
    username: str | None
    photo_url: str
    since: datetime


class FriendInviteOut(BaseModel):
    invite_code: str
    link: str


class FriendInviteCardOut(BaseModel):
    id: int
    first_name: str
    username: str | None
    photo_url: str
    is_self: bool
    already_friends: bool


class FriendProfileOut(BaseModel):
    id: int
    first_name: str
    username: str | None
    photo_url: str
    friend_count: int
