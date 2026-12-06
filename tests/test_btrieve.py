import struct
import unittest

from btrieve import census, iter_fixed_slots


def header(pages=1, ps=4096, reclen=100, reccount=5):
    d = bytearray(ps * pages)
    d[:2] = b'\x46\x43'
    struct.pack_into('<H', d, 42, ps)
    struct.pack_into('<II', d, 24, reclen, reccount)
    d[4] = 0x44
    return bytes(d)


class BtrieveTests(unittest.TestCase):
    def test_census(self):
        c = census(header())
        self.assertEqual((c.page_size, c.record_length, c.record_count, c.pages, c.data_pages),
                         (4096, 100, 5, 1, 1))

    def test_slots(self):
        h = header(pages=2, reclen=100)
        h = bytearray(h)
        h[4096 + 4] = 0x44
        slots = iter_fixed_slots(bytes(h))
        self.assertEqual(len(slots), 2 * ((4096 - 16) // 100))
        self.assertTrue(all(len(s) == 100 for s in slots))
        with self.assertRaises(ValueError):
            iter_fixed_slots(bad_header := header(reclen=4096 * 2))

    def test_bad(self):
        for bad in [b'', b'\x00' * 4096, header()[:100], header(ps=4097),
                    header().replace(b'\x46\x43', b'\x00\x00', 1)]:
            with self.subTest(len=len(bad)), self.assertRaises(ValueError):
                census(bad)


if __name__ == '__main__':
    unittest.main()
