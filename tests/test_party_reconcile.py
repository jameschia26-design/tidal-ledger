"""Opt-in reconciliation: decoded party map must equal the program's own export.

Set FIG_PTB to a local .ptb copy and FIG_PARTY_EXPORT to a folder holding the
reference program's Customer.CSV and Vendor.CSV. The test prints counts only and
skips when the files are absent, so no company data enters the repository.
"""

import csv
import os
import unittest
import zipfile

import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import seed_import as S

PTB = os.environ.get("FIG_PTB")
EXPORT = os.environ.get("FIG_PARTY_EXPORT")


def csv_map(folder, name):
    with open(os.path.join(folder, name), encoding="latin-1", newline="") as fh:
        rows = csv.reader(fh)
        next(rows)
        return {r[0].strip().lower(): r[1].strip().lower() for r in rows if r and r[0].strip()}


@unittest.skipUnless(
    PTB and EXPORT and os.path.isfile(PTB) and os.path.isdir(EXPORT),
    "set FIG_PTB and FIG_PARTY_EXPORT to reconcile against a list export",
)
class PartyReconcile(unittest.TestCase):
    def check(self, member, name_offset, csv_name):
        assert PTB is not None and EXPORT is not None
        with zipfile.ZipFile(PTB) as archive:
            data = archive.read(member)
        decoded = {
            r["id"].strip().lower(): r["name"].strip().lower()
            for r in S.decode_parties(data, name_offset)
        }
        exported = csv_map(EXPORT, csv_name)
        missing = sorted(set(exported) - set(decoded))
        extra = sorted(set(decoded) - set(exported))
        wrong = sorted(k for k in exported if k in decoded and decoded[k] != exported[k])
        print(
            f"{member}: decoded {len(decoded)}, export {len(exported)}, "
            f"missing {len(missing)}, extra {len(extra)}, differing {len(wrong)}"
        )
        self.assertEqual(missing, [])
        self.assertEqual(extra, [])
        self.assertEqual(wrong, [])

    def test_customers_match_export(self):
        self.check("CUSTOMER.DAT", 1284, "CUSTOMER.CSV")

    def test_vendors_match_export(self):
        self.check("VENDOR.DAT", 37, "VENDOR.CSV")


if __name__ == "__main__":
    unittest.main()
