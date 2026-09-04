"""Direct unit tests for ``pipe_tables.extract_pipe_table`` on synthetic
fixtures -- shared by every shape builder in ``parsers/random_table.py``."""

from __future__ import annotations

import pytest

from errors import IngestError
from pipe_tables import extract_pipe_table


def test_extracts_header_and_data_rows_dropping_the_separator():
    lines = [
        "intro text",
        "| A | B |",
        "|---|---|",
        "| 1 | 2 |",
        "| 3 | 4 |",
        "trailing text",
    ]
    assert extract_pipe_table(lines, 1) == [["A", "B"], ["1", "2"], ["3", "4"]]


def test_stops_at_the_first_non_pipe_line():
    lines = ["| A |", "|---|", "| 1 |", "", "not a row"]
    assert extract_pipe_table(lines, 0) == [["A"], ["1"]]


def test_accepts_left_aligned_separator_colons():
    lines = ["| A | B |", "|:---|:---|", "| 1 | 2 |"]
    assert extract_pipe_table(lines, 0) == [["A", "B"], ["1", "2"]]


def test_a_start_index_not_a_pipe_row_is_rejected():
    lines = ["not a table row", "| A |", "|---|"]
    with pytest.raises(IngestError, match="not a pipe-table header row"):
        extract_pipe_table(lines, 0)


def test_a_missing_separator_row_is_rejected():
    lines = ["| A |", "| 1 |"]  # no separator between header and data
    with pytest.raises(IngestError, match="separator row"):
        extract_pipe_table(lines, 0)


def test_handles_leading_and_trailing_whitespace_around_cells():
    lines = ["|  A  |  B  |", "| --- | --- |", "|  1  |  2  |"]
    assert extract_pipe_table(lines, 0) == [["A", "B"], ["1", "2"]]


def test_a_ragged_row_is_rejected_naming_the_mismatch():
    lines = ["| A | B |", "|---|---|", "| 1 | 2 | 3 |"]
    with pytest.raises(IngestError, match="3 cell"):
        extract_pipe_table(lines, 0)
