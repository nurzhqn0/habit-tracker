"""Add position to room_habits table.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-05
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("room_habits")}

    if "position" not in columns:
        op.add_column(
            "room_habits", sa.Column("position", sa.Integer(), nullable=False, server_default="0")
        )
        op.execute(
            "UPDATE room_habits SET position = ("
            "SELECT COUNT(*) FROM room_habits earlier "
            "WHERE earlier.room_id = room_habits.room_id AND earlier.id < room_habits.id)"
        )


def downgrade() -> None:
    op.drop_column("room_habits", "position")
