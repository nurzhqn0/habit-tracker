"""Add room_habit_entries table.

Revision ID: 0003
Revises: 0002
Create Date: 2026-08-28
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "room_habit_entries" not in tables:
        op.create_table(
            "room_habit_entries",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True, nullable=False),
            sa.Column("room_habit_id", sa.Integer(), sa.ForeignKey("room_habits.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("date", sa.Date(), nullable=False),
            sa.Column("value", sa.Integer(), nullable=False),
            sa.Column("notes", sa.Text(), nullable=False, server_default=""),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
            sa.UniqueConstraint("room_habit_id", "user_id", "date", name="uq_room_habit_entries_habit_user_date"),
        )
        op.create_index("ix_room_habit_entries_room_habit_id", "room_habit_entries", ["room_habit_id"])
        op.create_index("ix_room_habit_entries_user_id", "room_habit_entries", ["user_id"])
        op.create_index(
            "ix_room_habit_entries_user_habit_date", "room_habit_entries", ["user_id", "room_habit_id", "date"]
        )


def downgrade() -> None:
    op.drop_table("room_habit_entries")
