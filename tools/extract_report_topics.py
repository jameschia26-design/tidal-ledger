#!/usr/bin/env python3
"""Extract help-topic title metadata; never extract topic bodies."""
import argparse
import csv
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import re

ARCHIVES = {
    'peachw': ('fa28561db9a6975a7d8818cbf88a9df0fe38f6133238555d675608e0652554b4', 2822),
    'pchquan': ('54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827', 2942),
    'business': ('52cd0e26d539275317658f38bb0b5d562c87330e76c75b41405c9e7d5fc8afd2', 770),
    'pcrystal': ('dbd7cebf06ce22497474d5a94ef00ec99e15b2d78e9866b06c6a04ffc9ad1a80', 59),
}
PATTERN = re.compile(r'\breports?\b|\breporting\b|\bfinancial\s+statements?\b', re.I)
FIELDS = ['archive', 'archive_sha256', 'source_path', 'title', 'title_present', 'candidate_reasons']


class Title(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.in_title = False
        self.found = False
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag == 'title' and not self.found:
            self.in_title = self.found = True

    def handle_endtag(self, tag):
        if tag == 'title':
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.parts.append(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tmp', type=Path, default=Path('/tmp'), help='directory containing sagehelp_*.chm and sage-chm-*')
    parser.add_argument('--output', type=Path, default=Path('docs'))
    args = parser.parse_args()
    rows = []
    for name, (expected, count) in ARCHIVES.items():
        archive = args.tmp / f'sagehelp_{name}.chm'
        if archive.is_symlink():
            raise ValueError(f'{archive}: symlink not allowed')
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        if digest != expected:
            raise ValueError(f'{archive}: unexpected SHA-256 {digest}')
        root = args.tmp / f'sage-chm-{name}'
        if root.is_symlink() or not root.is_dir():
            raise ValueError(f'{root}: expected a non-symlink directory')
        entries = list(root.rglob('*'))
        for path in entries:
            if path.is_symlink():
                raise ValueError(f'{path}: symlink not allowed')
        files = sorted((p for p in entries if p.is_file() and p.suffix.lower() in ('.htm', '.html')), key=lambda p: p.relative_to(root).as_posix())
        if len(files) != count:
            raise ValueError(f'{root}: expected {count} HTML files, got {len(files)}')
        for path in files:
            rel = path.relative_to(root).as_posix()
            title = Title()
            title.feed(path.read_bytes().decode('cp1252'))
            text = ''.join(title.parts)
            reasons = []
            if rel.split('/')[0].upper() in ('REP01', 'REP02', 'FINSTAT'):
                reasons.append('report_directory')
            if PATTERN.search(text.replace('_', ' ')):
                reasons.append('title_keyword')
            if PATTERN.search(rel.replace('_', ' ')):
                reasons.append('path_keyword')
            rows.append({'archive': name + '.chm', 'archive_sha256': digest, 'source_path': rel,
                         'title': text, 'title_present': str(title.found).lower(),
                         'candidate_reasons': ';'.join(reasons)})
    args.output.mkdir(parents=True, exist_ok=True)
    for filename in ('help_topic_titles.csv', 'report_topic_candidates.csv'):
        if (args.output / filename).is_symlink():
            raise ValueError(f'{args.output / filename}: symlink not allowed')
    for filename, selected in [('help_topic_titles.csv', rows),
                               ('report_topic_candidates.csv', [r for r in rows if r['candidate_reasons']])]:
        with (args.output / filename).open('w', encoding='utf-8', newline='') as out:
            writer = csv.DictWriter(out, fieldnames=FIELDS, lineterminator='\n')
            writer.writeheader()
            writer.writerows(selected)
        print(f'{filename}: {len(selected)} rows')


if __name__ == '__main__':
    main()
