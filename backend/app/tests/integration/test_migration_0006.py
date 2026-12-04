import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext

MIGRATION = Path(__file__).parents[3] / "alembic" / "versions" / "0006_add_friendships.py"


def _upgrade(connection) -> None:
    spec = importlib.util.spec_from_file_location("migration_0006", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with Operations.context(MigrationContext.configure(connection)):
        module.upgrade()


def _legacy_users(connection) -> None:
    connection.execute(sa.text("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)"))
    connection.execute(sa.text("INSERT INTO users (id, username) VALUES (1, 'a'), (2, 'b')"))


def _migrated_engine():
    engine = sa.create_engine("sqlite://", poolclass=sa.pool.StaticPool)
    with engine.begin() as connection:
        _legacy_users(connection)
        _upgrade(connection)
    return engine


def test_upgrade_adds_code_column_and_friendships_keeping_users():
    engine = _migrated_engine()
    with engine.connect() as connection:
        inspector = sa.inspect(connection)
        assert "friend_code" in {c["name"] for c in inspector.get_columns("users")}
        assert "friendships" in inspector.get_table_names()
        assert connection.execute(sa.text("SELECT COUNT(*) FROM users")).scalar() == 2


def test_upgrade_is_a_no_op_when_schema_exists():
    engine = _migrated_engine()
    with engine.begin() as connection:
        connection.execute(sa.text("UPDATE users SET friend_code = 'keep' WHERE id = 1"))
        connection.execute(
            sa.text("INSERT INTO friendships (user_low_id, user_high_id) VALUES (1, 2)")
        )
        _upgrade(connection)
        assert connection.execute(sa.text("SELECT friend_code FROM users WHERE id = 1")).scalar() == "keep"
        assert connection.execute(sa.text("SELECT COUNT(*) FROM friendships")).scalar() == 1


@pytest.mark.parametrize("pair", [(2, 1), (1, 1)])
def test_friendship_pair_must_be_ordered(pair):
    engine = _migrated_engine()
    with pytest.raises(sa.exc.IntegrityError), engine.begin() as connection:
        connection.execute(
            sa.text("INSERT INTO friendships (user_low_id, user_high_id) VALUES (:a, :b)"),
            {"a": pair[0], "b": pair[1]},
        )


def test_friendship_pair_is_unique():
    engine = _migrated_engine()
    insert = sa.text("INSERT INTO friendships (user_low_id, user_high_id) VALUES (1, 2)")
    with engine.begin() as connection:
        connection.execute(insert)
    with pytest.raises(sa.exc.IntegrityError), engine.begin() as connection:
        connection.execute(insert)
