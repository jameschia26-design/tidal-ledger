import contextlib
import csv
import hashlib
import io
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from tools import extract_report_topics as tool


class ReportTopicsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / 'sage-chm-test'
        self.root.mkdir()
        archive = b'synthetic archive'
        (self.base / 'sagehelp_test.chm').write_bytes(archive)
        self.archives = {'test': (hashlib.sha256(archive).hexdigest(), 3)}
        (self.root / 'REP01').mkdir()
        (self.root / 'REP01' / 'z.HTM').write_bytes(b'<TITLE>Sales &amp; Caf\xe9</TITLE><title>ignored</title>')
        (self.root / 'a_report.html').write_text('<title>Ordinary</title>', encoding='ascii')
        (self.root / 'b.htm').write_text('<p>No title; reporting body ignored</p>', encoding='ascii')
        (self.base / 'outside.html').write_text('<title>Secret Report</title>')
        self.output = self.base / 'out'

    def run_tool(self):
        with patch.object(tool, 'ARCHIVES', self.archives), patch.object(
            sys, 'argv', ['extract', '--tmp', str(self.base), '--output', str(self.output)]
        ), contextlib.redirect_stdout(io.StringIO()):
            tool.main()

    def test_titles_candidates_and_determinism(self):
        self.run_tool()
        paths = [self.output / 'help_topic_titles.csv', self.output / 'report_topic_candidates.csv']
        first = [p.read_bytes() for p in paths]
        with paths[0].open(encoding='utf-8', newline='') as f:
            rows = list(csv.DictReader(f))
        self.assertEqual([r['source_path'] for r in rows], ['REP01/z.HTM', 'a_report.html', 'b.htm'])
        self.assertEqual(rows[0]['title'], 'Sales & Café')
        self.assertEqual(rows[0]['candidate_reasons'], 'report_directory')
        self.assertEqual(rows[1]['candidate_reasons'], 'path_keyword')
        self.assertEqual(rows[2]['title_present'], 'false')
        with paths[1].open(encoding='utf-8', newline='') as f:
            self.assertEqual(len(list(csv.DictReader(f))), 2)
        self.run_tool()
        self.assertEqual(first, [p.read_bytes() for p in paths])

    def test_title_keyword_and_first_title(self):
        parser = tool.Title()
        parser.feed('<title>Financial &amp; reporting</title><title>Report</title>')
        self.assertEqual(''.join(parser.parts), 'Financial & reporting')
        self.assertTrue(tool.PATTERN.search(''.join(parser.parts)))

    def test_symlinks_rejected(self):
        for name, target in [('leak.html', self.base / 'outside.html'), ('linked', self.base)]:
            link = self.root / name
            link.symlink_to(target, target_is_directory=target.is_dir())
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'symlink'):
                self.run_tool()
            link.unlink()
        self.output.mkdir(exist_ok=True)
        (self.output / 'help_topic_titles.csv').symlink_to(self.base / 'outside.html')
        with self.assertRaisesRegex(ValueError, 'symlink'):
            self.run_tool()
        self.assertEqual((self.base / 'outside.html').read_text(), '<title>Secret Report</title>')

    def test_bad_hash_and_count_rejected(self):
        self.archives['test'] = ('0' * 64, 3)
        with self.assertRaisesRegex(ValueError, 'SHA-256'):
            self.run_tool()
        self.archives['test'] = (hashlib.sha256(b'synthetic archive').hexdigest(), 4)
        with self.assertRaisesRegex(ValueError, 'expected 4 HTML files'):
            self.run_tool()


if __name__ == '__main__':
    unittest.main()
