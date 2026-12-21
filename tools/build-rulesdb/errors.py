"""The one exception type the rules-DB build raises (name kept from the
retired ingest pipeline). Fails loudly with a message naming what broke and
where; ``build.py`` catches it at the top level and exits non-zero.
"""

from __future__ import annotations


class IngestError(Exception):
    """A structural or attribution failure that must stop the ingest."""
