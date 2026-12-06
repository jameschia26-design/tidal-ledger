import io
import struct
import unittest
import zipfile

from ptb_inventory import inventory_backup


def btrieve_file(ps=4096, reclen=100, reccount=5, pages=2, n44=1):
    d = bytearray(ps * pages)
    d[:2] = b'\x46\x43'
    struct.pack_into('<H', d, 42, ps)
    struct.pack_into('<II', d, 24, reclen, reccount)
    for i in range(n44):
        d[i * ps + 4] = 0x44
    return bytes(d)


def make_ptb(**files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr('Details.ini', 'DDFVersion=17.0.00.0724\n')
        for name, raw in files.items():
            z.writestr(name, raw)
    return buf.getvalue()


class InventoryTests(unittest.TestCase):
    def test_inventory(self):
        data = make_ptb(**{
            'CHART.DAT': btrieve_file(reccount=149),
            'FILE.DDF': btrieve_file(reclen=107, reccount=96),
        })
        result = inventory_backup(data)
        self.assertEqual(result['version'], '17.0.00.0724')
        self.assertEqual([f['name'] for f in result['files']], ['chart.dat', 'file.ddf'])
        chart = result['files'][0]
        self.assertEqual((chart['record_count'], chart['data_pages']), (149, 1))

    def test_bad_member(self):
        data = make_ptb(**{'CHART.DAT': b'\x00' * 4096})
        with self.assertRaises(ValueError):
            inventory_backup(data)

    def test_ignores_nondata(self):
        data = make_ptb(**{'note.txt': b'x' * 100})
        result = inventory_backup(data)
        self.assertEqual(result['files'], [])


if __name__ == '__main__':
    unittest.main()
