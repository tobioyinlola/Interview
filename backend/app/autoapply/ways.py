"""The ways to work a box on a form, and which of them has worked best on each hiring system.

A box can be pressed with the mouse, with the keyboard, or by the page's own script. The usual way
comes first until a system's pages stop taking it; then the way that works there comes first for
everyone, without anybody changing the code. What is counted is kinds of boxes and ways, never an
answer (`lessons.py` keeps the counts)."""

from collections import defaultdict
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

WAYS = ("mouse", "keys", "script")
NOW: ContextVar[str] = ContextVar("way", default="mouse")
TIRED = 3  # failures in a row after which a way is tried last


@dataclass
class Count:
    worked: int = 0
    failed: int = 0
    in_a_row: int = 0  # failures since it last worked


@dataclass
class Ways:
    """What is known when an application starts, and what it saw itself."""

    known: dict[str, dict[str, Count]] = field(default_factory=dict)
    seen: dict[tuple[str, str], list[bool]] = field(default_factory=lambda: defaultdict(list))

    def order(self, control: str) -> list[str]:
        def rank(way: str) -> tuple[bool, float, int]:
            c = self.known.get(control, {}).get(way) or Count()
            rate = (c.worked + 1) / (c.worked + c.failed + 2)
            # one never tried is not better than one that mostly works
            return c.in_a_row >= TIRED, -(rate if c.worked or c.failed else 0.5), WAYS.index(way)

        return sorted(WAYS, key=rank)

    def note(self, control: str, way: str, worked: bool) -> None:
        self.seen[(control, way)].append(worked)
        c = self.known.setdefault(control, {}).setdefault(way, Count())
        c.worked, c.failed = c.worked + worked, c.failed + (not worked)
        c.in_a_row = 0 if worked else c.in_a_row + 1


async def press(where: Any, most: int = 8000) -> None:
    """Press something on the page, in the way that is being tried."""
    way = NOW.get()
    if way == "mouse":
        await where.click(timeout=most)
        return
    await where.scroll_into_view_if_needed(timeout=most)
    if way == "keys":
        # the space bar presses a button, ticks a box and opens a list, and never sends a form
        await where.focus(timeout=most)
        await where.press("Space", timeout=most)
        return
    await where.evaluate(
        "el => { el.focus && el.focus(); for (const t of ['pointerdown', 'mousedown', 'pointerup',"
        " 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }));"
        " el.click(); }",
        timeout=most,
    )
