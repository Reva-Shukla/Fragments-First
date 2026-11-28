"""Add private supporting documents and saved PDF storage."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "binary_files",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("owner_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("evidence_id", sa.Integer(), sa.ForeignKey("evidence.id", ondelete="CASCADE"), unique=True),
        sa.Column("report_id", sa.Integer(), sa.ForeignKey("reports.id", ondelete="CASCADE"), unique=True),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.CheckConstraint(
            "(evidence_id IS NOT NULL AND report_id IS NULL) OR (evidence_id IS NULL AND report_id IS NOT NULL)",
            name="ck_binary_files_single_parent",
        ),
        sa.CheckConstraint(
            "size_bytes BETWEEN 1 AND 2097152 AND length(content) = size_bytes",
            name="ck_binary_files_size",
        ),
    )
    op.create_index("ix_binary_files_owner_id", "binary_files", ["owner_id"])


def downgrade():
    raise RuntimeError("Stored files are retained. Restore a verified backup to downgrade.")
