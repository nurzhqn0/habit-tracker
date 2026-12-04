"""Add habits.share_all_friends and habit_shares.

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-05
"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    if "share_all_friends" not in {c["name"] for c in inspector.get_columns("habits")}:
        op.add_column(
            "habits",
            sa.Column("share_all_friends", sa.Boolean(), nullable=False, server_default=sa.false()),
        )

    if "habit_shares" not in inspector.get_table_names():
        op.create_table(
            "habit_shares",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("habit_id", sa.Integer(), sa.ForeignKey("habits.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.UniqueConstraint("habit_id", "user_id", name="uq_habit_shares_pair"),
        )
        op.create_index("ix_habit_shares_user_id", "habit_shares", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_habit_shares_user_id", table_name="habit_shares")
    op.drop_table("habit_shares")
    op.drop_column("habits", "share_all_friends")
