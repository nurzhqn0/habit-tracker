import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext

MIGRATION = Path(__file__).parents[3] / "alembic" / "versions" / "0005_add_room_habit_position.py"


def _upgrade(connection) -> None:
    spec = importlib.util.spec_from_file_location("migration_0005", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    with Operations.context(MigrationContext.configure(connection)):
        module.upgrade()


def _legacy_schema(connection) -> None:
    connection.execute(sa.text("CREATE TABLE room_habits (id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL, name TEXT)"))
    rows = [(1, 1, "r1-a"), (2, 2, "r2-a"), (3, 1, "r1-b"), (4, 2, "r2-b"), (5, 1, "r1-c")]
    for row in rows:
        connection.execute(
            sa.text("INSERT INTO room_habits (id, room_id, name) VALUES (:i, :r, :n)"),
            {"i": row[0], "r": row[1], "n": row[2]},
        )


def test_upgrade_backfills_positions_in_id_order_per_room():
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        _legacy_schema(connection)
        _upgrade(connection)
        rows = connection.execute(
            sa.text("SELECT id, room_id, position FROM room_habits ORDER BY room_id, position")
        ).all()
    assert rows == [(1, 1, 0), (3, 1, 1), (5, 1, 2), (2, 2, 0), (4, 2, 1)]


def test_upgrade_skips_when_column_exists():
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        _legacy_schema(connection)
        connection.execute(sa.text("ALTER TABLE room_habits ADD COLUMN position INTEGER NOT NULL DEFAULT 0"))
        connection.execute(sa.text("UPDATE room_habits SET position = 9 WHERE id = 1"))
        _upgrade(connection)
        positions = dict(connection.execute(sa.text("SELECT id, position FROM room_habits")).all())
    assert positions[1] == 9
