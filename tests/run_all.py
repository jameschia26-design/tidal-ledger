"""Run the Python suite and fail on any leaked file or socket (card 286).

    python3 tests/run_all.py                # every test file, a few at a time, in parallel
    python3 tests/run_all.py test_x.py ...  # just these files, in this process

A plain `python3 -m unittest discover -s tests` only prints ResourceWarning, so a leak
never fails a run and nobody notices it come back. Here every ResourceWarning is an error
that is collected and fails the run, and the slowest tests are listed so a test that
quietly becomes slow is visible too. Each test file starts its own server and browser, so
files are independent and can run side by side; RUN_ALL_JOBS sets how many (default 4).
"""
import concurrent.futures
import gc
import glob
import os
import subprocess
import sys
import time
import unittest
import warnings

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
leaks = []
durations = []


def collect(unraisable):
    # A ResourceWarning raised as an error inside __del__ lands here, not in the test.
    if unraisable.exc_type is ResourceWarning:
        leaks.append(str(unraisable.exc_value))
    else:
        sys.__unraisablehook__(unraisable)


class Timed(unittest.TextTestResult):
    def startTest(self, test):
        self._t0 = time.perf_counter()
        super().startTest(test)

    def stopTest(self, test):
        durations.append((time.perf_counter() - self._t0, test.id()))
        super().stopTest(test)
        gc.collect()  # surface this test's leaks now, while the culprit is known


def run_files(files):
    """Run these test files here. Prints a summary and the slowest tests; returns an exit code."""
    warnings.simplefilter('error', ResourceWarning)
    sys.unraisablehook = collect
    sys.path[:0] = [ROOT, HERE]  # same as `python3 -m unittest` run from the repo root
    suite = unittest.TestSuite()
    for f in files:
        suite.addTests(unittest.defaultTestLoader.loadTestsFromName(os.path.basename(f)[:-3]))
    result = unittest.TextTestRunner(resultclass=Timed, verbosity=1).run(suite)
    gc.collect()
    for secs, name in sorted(durations, reverse=True)[:5]:
        print(f'SLOW {secs:5.1f}s {name}')
    for line in leaks:
        print('LEAK ' + line)
    return 0 if result.wasSuccessful() and not leaks else 1


def run_parallel(files):
    jobs = int(os.environ.get('RUN_ALL_JOBS', '4'))
    started = time.perf_counter()

    def one(path):
        t0 = time.perf_counter()
        p = subprocess.run([sys.executable, os.path.abspath(__file__), path], cwd=ROOT, capture_output=True, text=True)
        return path, p.returncode, p.stdout + p.stderr, time.perf_counter() - t0

    # Slow files first so the pool finishes together instead of waiting on one long tail.
    ordered = sorted(files, key=lambda f: -os.path.getsize(f))
    with concurrent.futures.ThreadPoolExecutor(max_workers=jobs) as pool:
        results = list(pool.map(one, ordered))
    bad, slow, leaked, ran = 0, [], [], 0
    for path, code, out, secs in results:
        name = os.path.basename(path)
        for line in out.splitlines():
            if line.startswith('Ran '):
                ran += int(line.split()[1])
            if line.startswith('SLOW '):
                slow.append(line[5:])
            if line.startswith('LEAK '):
                leaked.append(f'{name}: {line[5:]}')
        if code:
            bad += 1
            print(f'===== FAILED {name} =====\n{out}')
    print(f'\n{ran} tests in {len(files)} files, {time.perf_counter() - started:.0f}s with {jobs} at a time.')
    print('Slowest tests:')
    for line in sorted(slow, key=lambda s: -float(s.split('s ')[0]))[:8]:
        print('  ' + line)
    if leaked:
        print(f'\n{len(leaked)} leaked file(s) or socket(s):')
        for line in leaked:
            print('  ' + line)
    print('OK' if not bad else f'{bad} file(s) failed')
    return 1 if bad else 0


if __name__ == '__main__':
    args = sys.argv[1:]
    if args:
        sys.exit(run_files(args))
    sys.exit(run_parallel(sorted(glob.glob(os.path.join(HERE, 'test_*.py')))))
