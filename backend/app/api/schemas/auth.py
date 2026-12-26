from typing import Literal

from pydantic import BaseModel, ConfigDict, model_validator


class TelegramLoginRequest(BaseModel):
    id_token: str


class TelegramMiniAppLoginRequest(BaseModel):
    init_data: str


class TelegramCodeLoginRequest(BaseModel):
    code: str
    code_verifier: str
    redirect_uri: str


class RefreshRequest(BaseModel):
    refresh_token: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    telegram_id: int
    username: str | None
    first_name: str
    photo_url: str | None
    bot_linked: bool

    @model_validator(mode="after")
    def _avatar_proxy_url(self) -> "UserOut":
        self.photo_url = f"/api/v1/avatars/{self.id}"
        return self


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    user: UserOut


class PreferencesOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    theme: str
    show_question_marks: bool
    skip_days_enabled: bool
    first_weekday: int
    timezone: str
    reminders_enabled: bool
    room_notifications: bool
    habits_view: Literal["table", "cards"] | None


class PreferencesPatch(BaseModel):
    theme: str | None = None
    show_question_marks: bool | None = None
    skip_days_enabled: bool | None = None
    first_weekday: int | None = None
    timezone: str | None = None
    reminders_enabled: bool | None = None
    room_notifications: bool | None = None
    habits_view: Literal["table", "cards"] | None = None
