"""Party lists decoded from CUSTOMER.DAT / VENDOR.DAT index pages.

The files keep one index family keyed by party id (30-byte slots) and one keyed
by party name (52-byte slots). Joining both on the record number gives the
file's own id -> name map. Slots are tiled by width because a few pages zero the
`ff ff ff ff` terminator instead of writing it.
"""
import os
import struct
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import seed_import as S

PAGE = 2048


def _u32(v):
    return struct.pack('<I', v)


def _header(kind, count):
    blk = bytearray(PAGE)
    blk[0:4] = _u32(1)
    blk[4] = kind
    blk[6:8] = struct.pack('<H', count)
    return blk


def id_page(rows, zeroed=()):
    blk = _header(0x00, len(rows))
    off = 18
    for index, (key, num) in enumerate(rows):
        blk[off] = 0
        blk[off + 1:off + 21] = key.encode('latin-1').ljust(20, b'\x00')[:20]
        blk[off + 22:off + 26] = _u32(num)
        blk[off + 26:off + 30] = b'\x00' * 4 if index in zeroed else b'\xff' * 4
        off += 30
    return bytes(blk)


def name_page(rows, zeroed=()):
    blk = _header(0x01, len(rows))
    off = 18
    for index, (name, num) in enumerate(rows):
        blk[off] = 0
        blk[off + 1:off + 40] = name.encode('latin-1').ljust(39, b'\x00')[:39]
        blk[off + 40:off + 44] = _u32(num)
        blk[off + 44:off + 48] = _u32(num)
        blk[off + 48:off + 52] = b'\x00' * 4 if index in zeroed else b'\xff' * 4
        off += 52
    return bytes(blk)


def party_file(ids, names, zeroed=()):
    head = bytearray(PAGE)
    head[0:2] = b'FC'
    head[42:46] = _u32(PAGE)
    return bytes(head) + id_page(ids, zeroed) + name_page(names, zeroed)


IDS = [('ACME', 101), ('BETA', 102), ('GAMMA', 103)]
NAMES = [('Acme Trading Pte Ltd', 101), ('Beta Supplies', 102), ('Gamma Works', 103)]
WANT = [
    {'id': 'ACME', 'name': 'Acme Trading Pte Ltd'},
    {'id': 'BETA', 'name': 'Beta Supplies'},
    {'id': 'GAMMA', 'name': 'Gamma Works'},
]


class PartyDecode(unittest.TestCase):
    def test_id_and_name_indexes_join_on_record_number(self):
        self.assertEqual(S.decode_parties(party_file(IDS, NAMES), 0), WANT)

    def test_zero_terminator_slots_are_still_read(self):
        # Real pages zero the terminator on a few slots instead of writing it.
        self.assertEqual(S.decode_parties(party_file(IDS, NAMES, zeroed=(2,)), 0), WANT)

    def test_parties_without_index_pages_decode_nothing(self):
        """Callers must fall back rather than invent parties."""
        self.assertEqual(S.decode_parties(bytes(bytearray(PAGE)) + bytes(bytearray(PAGE)), 0), [])

    def test_ids_are_the_files_own_codes_not_list_positions(self):
        rows = S.decode_parties(party_file(IDS, NAMES), 0)
        self.assertEqual([r['id'] for r in rows], ['ACME', 'BETA', 'GAMMA'])


if __name__ == '__main__':
    unittest.main()
