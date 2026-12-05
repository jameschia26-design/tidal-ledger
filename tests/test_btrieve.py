import struct
import unittest

from btrieve import census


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

    def test_bad(self):
        for bad in [b'', b'\x00' * 4096, header()[:100],
                    header(ps=4097) if False else header().replace(b'\x46\x43', b'\x00\x00', 1)]:
            with self.subTest(len=len(bad)), self.assertRaises(ValueError):
                census(bad)


if __name__ == '__main__':
    unittest.main()
