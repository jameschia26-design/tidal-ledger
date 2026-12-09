"""A production build must not copy the ignored private seed, must keep the favicon,
and must keep the entry chunk small enough to load quickly."""
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
VITE = ROOT / 'node_modules' / '.bin' / 'vite'
ENTRY_LIMIT = 250 * 1024


@unittest.skipUnless(VITE.exists(), 'node_modules not installed')
class BuildArtifact(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = pathlib.Path(tempfile.mkdtemp(prefix='figtree-build-'))
        cls.result = subprocess.run([str(VITE), 'build', '--outDir', str(cls.out)], cwd=ROOT,
                                    capture_output=True, text=True)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.out, ignore_errors=True)

    def build(self):
        self.assertEqual(self.result.returncode, 0, self.result.stderr[-800:])
        return self.out

    def test_build_excludes_private_seed_and_keeps_favicon(self):
        out = self.build()
        self.assertFalse((out / 'seed.local.json').exists(), 'private seed copied into build')
        self.assertEqual(list(out.glob('seed*.json')), [], 'private seed copied into build')
        self.assertTrue(list((out / 'assets').glob('favicon-*.svg')), 'favicon missing from build')
        self.assertNotIn('/seed.local.json', (out / 'index.html').read_text())

    def test_entry_chunk_stays_under_limit(self):
        out = self.build()
        html = (out / 'index.html').read_text()
        match = re.search(r'<script[^>]+src="(/assets/[^"]+\.js)"', html)
        self.assertIsNotNone(match, 'index.html has no entry script')
        entry = out / match.group(1).lstrip('/')
        size = entry.stat().st_size
        self.assertLessEqual(size, ENTRY_LIMIT,
                             f'entry chunk {entry.name} is {size} bytes; limit is {ENTRY_LIMIT}. '
                             'A screen may have stopped loading with React.lazy.')
        # Screens are their own chunks; one un-split barrel import would fold them back in.
        self.assertGreaterEqual(len(list((out / 'assets').glob('*.js'))), 10,
                                'expected several lazy screen chunks in the build')


if __name__ == '__main__':
    unittest.main()
