from datetime import datetime

from sqlalchemy import DateTime, Integer, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database import Base


class RnaSwitch(Base):
    __tablename__ = "rna_switch"

    switch_id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    switch_name: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    species: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    sequence: Mapped[str] = mapped_column(Text, nullable=False)
    length: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    category: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)

    state_1_name: Mapped[str] = mapped_column(Text, nullable=False, default="on_state")
    state_1_dot_bracket: Mapped[str] = mapped_column(Text, nullable=False)
    state_2_name: Mapped[str] = mapped_column(Text, nullable=False, default="off_state")
    state_2_dot_bracket: Mapped[str] = mapped_column(Text, nullable=False)

    inducer: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    inducer_type: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    function: Mapped[str | None] = mapped_column(Text, nullable=True)

    doi: Mapped[str | None] = mapped_column(Text, nullable=True)
    publication_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    journal: Mapped[str | None] = mapped_column(Text, nullable=True)

    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

