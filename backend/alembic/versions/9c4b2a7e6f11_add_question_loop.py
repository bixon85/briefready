"""Add question loop session table and question category/created_at columns

Revision ID: 9c4b2a7e6f11
Revises: 81522447d1dd
Create Date: 2026-12-26 22:10:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '9c4b2a7e6f11'
down_revision: Union[str, None] = '81522447d1dd'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Guard each operation: `Base.metadata.create_all` (init_db) may already
    # have created the new table on a database that was started before this
    # migration existed, while older tables still lack the new columns.
    inspector = sa.inspect(op.get_bind())

    question_cols = {c["name"] for c in inspector.get_columns("questions")}
    if "category" not in question_cols:
        op.add_column(
            'questions',
            sa.Column('category', sa.String(length=40), nullable=False, server_default='general'),
        )
    if "created_at" not in question_cols:
        op.add_column(
            'questions',
            sa.Column('created_at', sa.String(length=40), nullable=False, server_default=''),
        )

    if not inspector.has_table("question_sessions"):
        op.create_table(
            'question_sessions',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('request_id', sa.String(length=36), nullable=False),
            sa.Column('analysis_id', sa.String(length=36), nullable=True),
            sa.Column('current_round', sa.Integer(), nullable=False, server_default='0'),
            sa.Column('total_questions_asked', sa.Integer(), nullable=False, server_default='0'),
            sa.Column('status', sa.String(length=30), nullable=False, server_default='active'),
            sa.Column('categories_covered_json', sa.Text(), nullable=False, server_default='[]'),
            sa.Column('created_at', sa.String(length=40), nullable=False, server_default=''),
            sa.Column('updated_at', sa.String(length=40), nullable=False, server_default=''),
            sa.Column('stopped_reason', sa.String(length=200), nullable=True),
            sa.ForeignKeyConstraint(['request_id'], ['requests.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )

    index_names = {
        idx["name"] for idx in sa.inspect(op.get_bind()).get_indexes("question_sessions")
    }
    if "ix_question_sessions_request_id" not in index_names:
        op.create_index(
            op.f('ix_question_sessions_request_id'), 'question_sessions', ['request_id'], unique=False
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("question_sessions"):
        index_names = {idx["name"] for idx in inspector.get_indexes("question_sessions")}
        if "ix_question_sessions_request_id" in index_names:
            op.drop_index(op.f('ix_question_sessions_request_id'), table_name='question_sessions')
        op.drop_table('question_sessions')
    question_cols = {c["name"] for c in inspector.get_columns("questions")}
    if "created_at" in question_cols:
        op.drop_column('questions', 'created_at')
    if "category" in question_cols:
        op.drop_column('questions', 'category')
