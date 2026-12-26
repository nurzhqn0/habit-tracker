import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext

MIGRATION = Path(__file__).parents[3] / "alembic" / "versions" / "0009_add_habits_view.py"


def _upgrade(connection) -> None:
    spec = importlib.util.spec_from_file_location("migration_0009", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with Operations.context(MigrationContext.configure(connection)):
        module.upgrade()


def test_upgrade_leaves_existing_users_unasked_and_is_repeatable():
    engine = sa.create_engine("sqlite://", poolclass=sa.pool.StaticPool)
    with engine.begin() as connection:
        connection.execute(sa.text("CREATE TABLE user_preferences (user_id INTEGER PRIMARY KEY, theme TEXT)"))
        connection.execute(sa.text("INSERT INTO user_preferences VALUES (1, 'dark'), (2, 'light')"))
        _upgrade(connection)
        rows = connection.execute(sa.text("SELECT theme, habits_view FROM user_preferences ORDER BY user_id"))
        assert [tuple(row) for row in rows] == [("dark", None), ("light", None)]

        connection.execute(sa.text("UPDATE user_preferences SET habits_view = 'cards' WHERE user_id = 1"))
        _upgrade(connection)
        rows = connection.execute(sa.text("SELECT habits_view FROM user_preferences ORDER BY user_id"))
        assert [row[0] for row in rows] == ["cards", None]
