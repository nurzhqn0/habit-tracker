"""Add reminder fields to room_habits table.

Revision ID: 0004
Revises: 0003
Create Date: 2026-08-28
"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    columns = {col["name"] for col in inspector.get_columns("room_habits")}

    if "question" not in columns:
        op.add_column("room_habits", sa.Column("question", sa.Text(), nullable=False, server_default=""))
    if "reminder_hour" not in columns:
        op.add_column("room_habits", sa.Column("reminder_hour", sa.Integer(), nullable=True))
    if "reminder_min" not in columns:
        op.add_column("room_habits", sa.Column("reminder_min", sa.Integer(), nullable=True))
    if "reminder_days" not in columns:
        op.add_column("room_habits", sa.Column("reminder_days", sa.Integer(), nullable=False, server_default="127"))


def downgrade() -> None:
    op.drop_column("room_habits", "reminder_days")
    op.drop_column("room_habits", "reminder_min")
    op.drop_column("room_habits", "reminder_hour")
    op.drop_column("room_habits", "question")
