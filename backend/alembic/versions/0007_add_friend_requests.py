"""Add friend_requests and friend_request_notices.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-05
"""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(sa.inspect(bind).get_table_names())

    if "friend_requests" not in tables:
        op.create_table(
            "friend_requests",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "from_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column(
                "to_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False),
            sa.UniqueConstraint("from_user_id", "to_user_id", name="uq_friend_requests_pair"),
        )
        op.create_index("ix_friend_requests_from_user_id", "friend_requests", ["from_user_id"])
        op.create_index("ix_friend_requests_to_user_id", "friend_requests", ["to_user_id"])

    if "friend_request_notices" not in tables:
        op.create_table(
            "friend_request_notices",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column(
                "from_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column(
                "to_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
            ),
            sa.Column("last_sent_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint("from_user_id", "to_user_id", name="uq_friend_request_notices_pair"),
        )


def downgrade() -> None:
    op.drop_table("friend_request_notices")
    op.drop_index("ix_friend_requests_to_user_id", table_name="friend_requests")
    op.drop_index("ix_friend_requests_from_user_id", table_name="friend_requests")
    op.drop_table("friend_requests")
