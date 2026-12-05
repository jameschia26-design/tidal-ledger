"""Read-only Btrieve v9.5-style file census. Structural metadata only.

Parses only the File Control Record header and per-page type bytes.
Never decodes record field contents, names, amounts or descriptions.
All inputs bounded; file bytes supplied by caller (e.g. read from a
working copy, never the original backup).
"""

import struct
from dataclasses import dataclass

# ponytail: Offsets inferred from observed Pervasive v10 working-copy
# headers (FC magic, page size at +42, record length at +24, record
# count at +28). Treat as untrusted until corroborated against vendor
# documentation; parser rejects anything outside these shapes.
MAGIC = b'\x46\x43'
PAGE_SIZES = (512, 1024, 1536, 2048, 2560, 3072, 3584, 4096, 8192, 16384, 32768)
MAX_FILE = 256 * 1024 * 1024
MAX_PAGES = 65536


@dataclass(frozen=True, slots=True)
class Census:
    page_size: int
    record_length: int
    record_count: int
    pages: int
    data_pages: int
    page_types: tuple


def census(data: bytes) -> Census:
    if type(data) is not bytes or not (4096 <= len(data) <= MAX_FILE):
        raise ValueError('invalid file size')
    if data[:2] != MAGIC:
        raise ValueError('not a Btrieve file')
    page_size = struct.unpack_from('<H', data, 42)[0]
    record_length, record_count = struct.unpack_from('<II', data, 24)
    if page_size not in PAGE_SIZES or len(data) % page_size != 0:
        raise ValueError('unsupported page size')
    pages = len(data) // page_size
    if pages > MAX_PAGES:
        raise ValueError('too many pages')
    if not (0 < record_length <= page_size) or record_count > 10_000_000:
        raise ValueError('implausible header counts')
    types = []
    data_pages = 0
    for i in range(pages):
        t = data[i * page_size + 4]
        types.append(t)
        if t == 0x44:
            data_pages += 1
    from collections import Counter
    counts = Counter(types)
    return Census(page_size, record_length, record_count, pages, data_pages,
                  tuple(sorted(counts.items())))
