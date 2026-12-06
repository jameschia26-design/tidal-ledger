"""Structural .ptb inventory. Counts and headers only, no record contents.

Reuses inspector.py safety limits. Reads DAT/DDF members in memory,
runs btrieve.census on each. Never extracts to disk. Never decodes
names, amounts, descriptions.
"""

import io
import zipfile

from btrieve import census
from inspector import MAX_MEMBER, MAX_TOTAL, inspect

MAX_INVENTORY_FILES = 2000


def inventory_backup(data: bytes) -> dict:
    summary = inspect(data)
    data = bytes(data)
    files = []
    total = 0
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for item in archive.infolist():
            if item.is_dir():
                continue
            base = item.filename.rsplit('/', 1)[-1].lower()
            if not (base.endswith('.dat') or base.endswith('.ddf')):
                continue
            if len(files) >= MAX_INVENTORY_FILES:
                raise ValueError('too many data files')
            if item.file_size > MAX_MEMBER:
                raise ValueError('archive expansion limit exceeded')
            total += item.file_size
            if total > MAX_TOTAL:
                raise ValueError('archive expansion limit exceeded')
            with archive.open(item) as stream:
                raw = stream.read(MAX_MEMBER + 1)
            if len(raw) != item.file_size:
                raise ValueError('archive member size mismatch')
            c = census(raw)
            files.append({
                'name': base,
                'page_size': c.page_size,
                'record_length': c.record_length,
                'record_count': c.record_count,
                'pages': c.pages,
                'data_pages': c.data_pages,
            })
    files.sort(key=lambda f: f['name'])
    return {
        'memberCount': summary['memberCount'],
        'version': summary['version'],
        'files': files,
    }
