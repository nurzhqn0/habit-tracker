import importlib.util
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext

MIGRATION = Path(__file__).parents[3] / "alembic" / "versions" / "0008_add_habit_sharing.py"


def _upgrade(connection) -> None:
    spec = importlib.util.spec_from_file_location("migration_0008", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with Operations.context(MigrationContext.configure(connection)):
        module.upgrade()


def _legacy_schema(connection) -> None:
    connection.execute(sa.text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
    connection.execute(sa.text("CREATE TABLE habits (id INTEGER PRIMARY KEY, name TEXT)"))
    connection.execute(sa.text("INSERT INTO users (id) VALUES (1), (2)"))
    connection.execute(sa.text("INSERT INTO habits (id, name) VALUES (1, 'Run')"))


def _migrated_engine():
    engine = sa.create_engine("sqlite://", poolclass=sa.pool.StaticPool)
    with engine.begin() as connection:
        _legacy_schema(connection)
        _upgrade(connection)
    return engine


def test_upgrade_adds_column_defaulting_to_private_and_share_table():
    engine = _migrated_engine()
    with engine.connect() as connection:
        inspector = sa.inspect(connection)
        assert "share_all_friends" in {c["name"] for c in inspector.get_columns("habits")}
        assert "habit_shares" in inspector.get_table_names()
        assert connection.execute(sa.text("SELECT share_all_friends FROM habits WHERE id = 1")).scalar() == 0


def test_upgrade_is_a_no_op_when_schema_exists():
    engine = _migrated_engine()
    with engine.begin() as connection:
        connection.execute(sa.text("UPDATE habits SET share_all_friends = 1 WHERE id = 1"))
        connection.execute(sa.text("INSERT INTO habit_shares (habit_id, user_id) VALUES (1, 2)"))
        _upgrade(connection)
        assert connection.execute(sa.text("SELECT share_all_friends FROM habits WHERE id = 1")).scalar() == 1
        assert connection.execute(sa.text("SELECT COUNT(*) FROM habit_shares")).scalar() == 1


def test_share_pair_is_unique():
    engine = _migrated_engine()
    insert = sa.text("INSERT INTO habit_shares (habit_id, user_id) VALUES (1, 2)")
    with engine.begin() as connection:
        connection.execute(insert)
    with pytest.raises(sa.exc.IntegrityError), engine.begin() as connection:
        connection.execute(insert)
