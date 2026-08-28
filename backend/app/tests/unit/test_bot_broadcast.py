"""Unit tests for bot admin broadcast authorization."""

from unittest.mock import MagicMock

from app.workers.bot.handlers import is_broadcast_admin


def test_is_broadcast_admin_nurzhqn0():
    user = MagicMock()
    user.username = "nurzhqn0"
    assert is_broadcast_admin(user) is True

    user.username = "@Nurzhqn0"
    assert is_broadcast_admin(user) is True


def test_is_broadcast_admin_non_admin():
    user = MagicMock()
    user.username = "some_random_user"
    assert is_broadcast_admin(user) is False

    user.username = None
    assert is_broadcast_admin(user) is False

    assert is_broadcast_admin(None) is False

