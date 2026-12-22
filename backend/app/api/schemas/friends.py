from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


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


class SharedHabitOut(BaseModel):
    id: int
    name: str
    color: int
    score: float
    streak: int
    last7: list[int]
    last7_done: list[bool]
    last7_skipped: list[bool]


class FriendSummaryOut(BaseModel):
    habits: int
    best_streak: int
    today_percent: int


class FriendProfileOut(BaseModel):
    id: int
    first_name: str
    username: str | None
    photo_url: str
    friend_count: int
    summary: FriendSummaryOut | None
    shared_habits: list[SharedHabitOut]


class FriendShareOut(BaseModel):
    habit_id: int
    name: str
    color: int
    shared: bool
    all_friends: bool


class FriendRequestIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)


class FriendRequestResultOut(BaseModel):
    status: Literal["sent", "not_registered", "self", "already_friends", "already_sent", "accepted"]
    username: str


class FriendRequestOut(BaseModel):
    request_id: int
    id: int
    first_name: str
    username: str | None
    photo_url: str
    created_at: datetime


class FriendRequestsOut(BaseModel):
    incoming: list[FriendRequestOut]
    outgoing: list[FriendRequestOut]
