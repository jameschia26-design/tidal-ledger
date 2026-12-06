"""A production build must not copy the ignored private seed, and must keep the favicon."""
import os
import pathlib
import shutil
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
VITE = ROOT / 'node_modules' / '.bin' / 'vite'


@unittest.skipUnless(VITE.exists(), 'node_modules not installed')
class BuildArtifact(unittest.TestCase):
    def test_build_excludes_private_seed_and_keeps_favicon(self):
        out = pathlib.Path(tempfile.mkdtemp(prefix='figtree-build-'))
        try:
            result = subprocess.run([str(VITE), 'build', '--outDir', str(out)], cwd=ROOT,
                                    capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr[-800:])
            self.assertFalse((out / 'seed.local.json').exists(), 'private seed copied into build')
            self.assertEqual(list(out.glob('seed*.json')), [], 'private seed copied into build')
            self.assertTrue(list((out / 'assets').glob('favicon-*.svg')), 'favicon missing from build')
            self.assertNotIn('/seed.local.json', (out / 'index.html').read_text())
        finally:
            shutil.rmtree(out, ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
