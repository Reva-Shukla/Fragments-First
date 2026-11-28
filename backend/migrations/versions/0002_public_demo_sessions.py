"""Track isolated, expiring public demo sessions."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "public_demo_sessions",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("patient_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, unique=True),
        sa.Column("professional_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed", sa.Boolean(), nullable=False),
        sa.Column("writes", sa.Integer(), nullable=False),
        sa.Column("simulations", sa.Integer(), nullable=False),
    )
    op.create_index("ix_public_demo_sessions_expires_at", "public_demo_sessions", ["expires_at"])


def downgrade():
    raise RuntimeError("Public demo records are retained. Restore a verified backup to downgrade.")
