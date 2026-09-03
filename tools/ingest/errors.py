"""The one exception type the ingest pipeline raises.

Every module here fails loudly with a human-readable message naming what
broke and where -- there is no recovery path, so one exception class is
enough. ``ingest.py`` catches it at the top level and exits non-zero.
"""

from __future__ import annotations


class IngestError(Exception):
    """A structural or attribution failure that must stop the ingest."""
