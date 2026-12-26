"""Add user_preferences.habits_view.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-26
"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    if "habits_view" not in {c["name"] for c in inspector.get_columns("user_preferences")}:
        op.add_column("user_preferences", sa.Column("habits_view", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("user_preferences", "habits_view")
