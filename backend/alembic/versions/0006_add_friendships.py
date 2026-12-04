"""Add users.friend_code and the friendships table.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-05
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if "friend_code" not in {col["name"] for col in inspector.get_columns("users")}:
        op.add_column("users", sa.Column("friend_code", sa.Text(), nullable=True))
        op.create_index("ix_users_friend_code", "users", ["friend_code"], unique=True)

    if "friendships" not in inspector.get_table_names():
        op.create_table(
            "friendships",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "user_low_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column(
                "user_high_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("user_low_id", "user_high_id", name="uq_friendships_pair"),
            sa.CheckConstraint("user_low_id < user_high_id", name="ck_friendships_ordered"),
        )
        op.create_index("ix_friendships_user_high_id", "friendships", ["user_high_id"])


def downgrade() -> None:
    op.drop_table("friendships")
    op.drop_index("ix_users_friend_code", table_name="users")
    op.drop_column("users", "friend_code")
