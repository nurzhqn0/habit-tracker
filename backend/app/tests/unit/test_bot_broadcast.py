"""Unit tests for bot admin broadcast authorization."""

from unittest.mock import MagicMock

from app.workers.bot.handlers import is_admin_user


def test_is_admin_user_nurzhqn0():
    user = MagicMock()
    user.username = "nurzhqn0"
    assert is_admin_user(user) is True

    user.username = "@Nurzhqn0"
    assert is_admin_user(user) is True


def test_is_admin_user_non_admin():
    user = MagicMock()
    user.username = "some_random_user"
    assert is_admin_user(user) is False

    user.username = None
    assert is_admin_user(user) is False

    assert is_admin_user(None) is False
