"""Party-name filter for imported .ptb files (unit level).

Junk comes from scraping raw Btrieve pages: v,O#4 sat in page fill before the
first vendor and became V001 because ids follow list order.
"""
import json
import os
import random
import sys
import unittest
import string
import zipfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import seed_import as S

# Opt-in: point FIG_PTB at a local .ptb copy; the path never enters the repo.
REAL_BACKUP = os.environ.get('FIG_PTB') or ''

with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'party_names_cases.json'), encoding='utf-8') as _cases:
    CASES = json.load(_cases)
JUNK, REAL, TRIM = CASES['junk'], CASES['real'], CASES['trim']


class PartyNameFilter(unittest.TestCase):
    def test_junk_is_rejected(self):
        for name in JUNK:
            self.assertFalse(S.plausible_party_name(name), f'junk kept: {name}')

    def test_real_names_are_kept(self):
        for name in REAL:
            self.assertTrue(S.plausible_party_name(name), f'real name dropped: {name}')

    def test_page_boundary_punctuation_is_trimmed(self):
        for raw, clean in TRIM:
            self.assertEqual(S.clean_party_name(raw), clean)
            self.assertTrue(S.plausible_party_name(raw), raw)

    def test_order_and_dedup(self):
        order = CASES['order']
        self.assertEqual(S.party_names(order['input']), order['keep'])

    def test_random_byte_runs_are_almost_all_rejected(self):
        """Guards future files: a shifted field must not turn noise into names."""
        rng = random.Random(12345)
        chars = string.printable[:94]
        accepted = 0
        for _ in range(20000):
            run = ''.join(rng.choice(chars) for _ in range(rng.randint(3, 20)))
            if S.plausible_party_name(run):
                accepted += 1
        self.assertLess(accepted / 20000, 0.10, 'random byte runs passing as names')

    @unittest.skipUnless(REAL_BACKUP and os.path.isfile(REAL_BACKUP), 'FIG_PTB not set')
    def test_real_backup_has_no_junk(self):
        with zipfile.ZipFile(REAL_BACKUP) as z:
            for member in ('VENDOR.DAT', 'CUSTOMER.DAT'):
                kept = S.party_names(S.printable_runs(z.read(member)))
                self.assertTrue(kept, member)
                bad = [n for n in kept if not S.plausible_party_name(n)]
                self.assertEqual(bad, [], f'{member}: {bad[:5]}')


if __name__ == '__main__':
    unittest.main()
