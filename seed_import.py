"""Local seed import from a Peachtree .ptb backup.

Read-only: opens a copy of the backup, never writes to it. Produces a
gitignored JSON file that the local preview can load; nothing here ships
with the repository or the public build.

What is recovered, and why only this: the backup is a ZIP of Btrieve data
files plus DDF dictionaries. Record decoding is not solved (the DDF byte
layout is not confirmed against vendor documentation), so this importer
does not claim to read records. It recovers the printable runs that the
chart and party files carry, pairs account numbers with their headings,
and keeps party names. Balances, dates and transactions are NOT imported;
the preview keeps them synthetic and says so.

Privacy: output contains real company names and account headings. It must
stay untracked (`public/seed.local.json` is in .gitignore) and must never be
committed, published or attached to a report.
"""
from __future__ import annotations

import argparse
import csv
from datetime import date
import json
import re
import struct
import zipfile
from pathlib import Path

RUN = re.compile(rb'[ -~]{3,}')
ACCOUNT_ID = re.compile(r'\d{3,6}(?:-\d+)?')
NON_NAME = re.compile(r'[\d\W]+')


def printable_runs(data: bytes) -> list[str]:
    """Printable ASCII runs, latin-1 decoded. Length-bounded."""
    if type(data) is not bytes:
        raise TypeError('data must be bytes')
    out = []
    for m in RUN.finditer(data[:256 * 1024 * 1024]):
        text = m.group().decode('latin-1').strip()
        if text:
            out.append(text)
    return out


def pair_accounts(runs: list[str]) -> dict[str, str]:
    """Account number -> heading, from adjacent printable runs.

    The chart stores the number immediately before its heading, which is
    the only structure this importer relies on. First pairing wins; later
    copies of the same index entry are ignored.
    """
    found: dict[str, str] = {}
    for i in range(len(runs) - 1):
        number = runs[i].strip()
        heading = runs[i + 1].strip()
        if not ACCOUNT_ID.fullmatch(number) or number in found:
            continue
        if not (2 < len(heading) <= 60) or NON_NAME.fullmatch(heading):
            continue
        found[number] = heading
    return found


# Heading keywords to the account types the report views group by. Heuristic:
# the backup does not expose a type field that this importer can read, so a
# heading that matches nothing stays Unclassified rather than being guessed.
TYPE_HINTS = (
    (('accumulated depreciation',), 'Accumulated Depreciation'),
    (('cost of', 'purchase', 'freight', 'cogs'), 'Cost of Sales'),
    (('receivable', 'debtor', 'amount due from'), 'Accounts Receivable'),
    (('payable', 'creditor', 'amount due to'), 'Accounts Payable'),
    (('inventory', 'stock'), 'Inventory'),
    (('retained earnings', 'share capital', 'capital', 'equity', 'reserves'), 'Equity'),
    (('fixed asset', 'property', 'equipment', 'renovation', 'motor vehicle', 'furniture'), 'Fixed Assets'),
    (('loan', 'deferred tax', 'provision'), 'Long Term Liabilities'),
    (('tax',), 'Other Current Liabilities'),
    (('sales', 'revenue', 'turnover'), 'Income'),
    (('cash', 'bank'), 'Cash'),
    (('salary', 'rental', 'travelling', 'fee', 'expense', 'insurance', 'utilities', 'advertising',
      'depreciation', 'subscription', 'professional'), 'Expense'),
)


def infer_type(heading: str) -> str:
    text = heading.casefold()
    for words, account_type in TYPE_HINTS:
        if any(word in text for word in words):
            return account_type
    return 'Unclassified'


NAME_SYMBOL = re.compile(r'[#_=@^~|$`{}<>?\[\]\\]')
NAME_GLUE = re.compile(r'^[^A-Za-z0-9]+|[^A-Za-z0-9]+$')
LETTER = re.compile(r'[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u00ff]')


def clean_party_name(text: str) -> str:
    """Trim punctuation a page boundary glued onto an otherwise real name."""
    return NAME_GLUE.sub('', text.strip())


def plausible_party_name(text: str) -> bool:
    """A party name rather than binary noise.

    Raw pages carry fill, index pointers and RLE markers; a run of three or more
    printable bytes can decode as text without naming anything (v,O#4, z]A). A
    name has at least three letters, a vowel, no digits, and none of the
    code-like symbols that binary runs pick up.
    """
    name = clean_party_name(text)
    if not 3 <= len(name) <= 60:
        return False
    if NAME_SYMBOL.search(name) or any(c.isdigit() for c in name):
        return False
    if len(LETTER.findall(name)) < 3:
        return False
    return re.search(r'[aeiouy\u00e0-\u00e6\u00e8-\u00ef\u00f2-\u00f6\u00f9-\u00fc]', name, re.I) is not None


def party_names(runs: list[str]) -> list[str]:
    """Party names: printable runs that look like names, de-duplicated in order."""
    seen: dict[str, str] = {}
    for text in runs:
        if not plausible_party_name(text):
            continue
        name = clean_party_name(text)
        key = name.casefold()
        seen.setdefault(key, name)
    return list(seen.values())


def filter_stats(data: bytes) -> dict:
    """Scraped runs kept and rejected as names; for the CLI summary, never the seed."""
    runs = printable_runs(data)
    kept = party_names(runs)
    return {'runs': len(runs), 'kept': len(kept), 'rejected': len(runs) - len(kept)}


# Party lists are decoded from the file's own index pages, not scraped. Each party
# file carries one index family keyed by id (short key, one record number) and one
# keyed by name (long key, two record numbers). Slot terminators are ff ff ff ff on
# most pages and zero on a few, so slots are tiled by the page's own slot width.
# Joining both families on the record number rebuilds the file's id -> name map.
# Checked against the reference program's own Customer/Vendor list export: 29/29
# and 68/68 rows, exact names, no extra rows.
SKIP_PAGE = frozenset({0x43, 0x44, 0x50, 0x56, 0xff})


def _u16(b: bytes, o: int) -> int:
    return b[o] | (b[o + 1] << 8)


def _u32(b: bytes, o: int) -> int:
    return struct.unpack_from('<I', b, o)[0]


def _printable(c: int) -> bool:
    return 32 <= c < 127


def _longest_run(seg: bytes) -> str:
    best = cur = ''
    for c in seg:
        if _printable(c):
            cur += chr(c)
            if len(cur) > len(best):
                best = cur
        else:
            cur = ''
    return best.strip()


def _mode(values: list[int]) -> int:
    seen: dict[int, int] = {}
    for v in values:
        seen[v] = seen.get(v, 0) + 1
    best = best_n = 0
    for v, n in seen.items():
        if n > best_n:
            best, best_n = v, n
    return best


def _page_size(data: bytes) -> int:
    if len(data) < 48:
        raise ValueError('party file is too short to read its header')
    size = _u32(data, 42)
    if size < 512 or size > 65536 or size % 512:
        raise ValueError(f'party file has an unsupported page size: {size}')
    return size


def _keep_name(names: dict[int, str], number: int, name: str) -> None:
    prev = names.get(number)
    if prev is None or len(name) > len(prev):
        names[number] = name


def decode_parties(data: bytes, name_offset: int) -> list[dict]:
    """Party id and name from the file's own index pages."""
    try:
        page = _page_size(data)
    except ValueError:
        return []
    ids: dict[str, int] = {}
    names: dict[int, str] = {}
    for p in range(0, len(data) - page + 1, page):
        if data[p + 4] in SKIP_PAGE:
            continue
        first = None
        for i in range(p + 16, p + page - 1):
            if _printable(data[i]) and _printable(data[i + 1]):
                first = i
                break
        if first is None:
            continue
        marks: list[int] = []
        j = p
        while j + 3 < p + page:
            if data[j:j + 4] == b'\xff\xff\xff\xff':
                if not marks or j > marks[-1] + 3:
                    marks.append(j)
                j += 4
            else:
                j += 1
        if len(marks) < 2:
            continue
        width = _mode([marks[k + 1] - marks[k] for k in range(len(marks) - 1)])
        by_id = 26 <= width <= 34
        by_name = 46 <= width <= 56
        if not (by_id or by_name):
            continue
        start = first - 1
        while start + width <= p + page:
            key = _longest_run(data[start:start + width - 8])
            if by_id:
                n = _u32(data, start + width - 8)
                if key and 0 < n < 1000000:
                    ids.setdefault(key, n)
            elif key:
                n1 = _u32(data, start + width - 12)
                n2 = _u32(data, start + width - 8)
                if 0 < n1 < 1000000 and 0 < n2 < 1000000:
                    _keep_name(names, n1, key)
                    _keep_name(names, n2, key)
            start += width
    # Some name slots carry no usable terminator; a long run right before a known
    # record number, or before the number pair, is that party's name.
    known = set(ids.values())
    for off in range(0, len(data) - 4):
        n = _u32(data, off)
        if n not in known or n in names:
            continue
        end = off
        skip = 0
        while end > 0 and skip < 3 and not _printable(data[end - 1]):
            end -= 1
            skip += 1
        begin = end
        while begin > 0 and end - begin < 40 and _printable(data[begin - 1]):
            begin -= 1
        name = _longest_run(data[begin:end])
        if 20 < len(name) <= 40:
            _keep_name(names, n, name)
        end = off - 8
        if end <= 0:
            continue
        begin = end
        skip = 0
        while begin > 0 and skip < 3 and not _printable(data[begin - 1]):
            begin -= 1
            skip += 1
        run = begin
        while run > 0 and begin - run < 40 and _printable(data[run - 1]):
            run -= 1
        pair = _longest_run(data[run:begin])
        if 20 < len(pair) <= 40:
            _keep_name(names, n, pair)
    # An id can point at a slot whose name sits elsewhere; its key appears again
    # next to a number that does carry a name.
    for key, n in list(ids.items()):
        if n in names:
            continue
        needle = key.encode('latin-1', 'replace')
        at = data.find(needle)
        while at >= 0:
            fixed = None
            for off in range(at + len(needle), min(len(data) - 3, at + len(needle) + 26)):
                v = _u32(data, off)
                if v in names:
                    fixed = v
                    break
            if fixed is not None:
                ids[key] = fixed
                break
            at = data.find(needle, at + 1)
    # The index can hold a shortened name while the record keeps the full one.
    for record in _runs(data, page):
        if len(record) <= name_offset:
            continue
        raw = record[:21].split(b'\x00')[0]
        party_id = raw.decode('cp1252', 'replace').strip()
        number = ids.get(party_id)
        if number is None:
            continue
        end = name_offset
        while end < len(record) and end - name_offset < 40 and record[end]:
            end += 1
        name = _longest_run(record[name_offset:end])
        if name:
            _keep_name(names, number, name)
    return [{'id': i, 'name': names[n]} for i, n in ids.items() if n in names]


def _runs(data: bytes, page: int):
    """Inflated record payloads, one per live page slot, newest page version only."""
    newest: dict[int, int] = {}
    for p in range(0, len(data) - page + 1, page):
        if data[p + 4] == 0x56:
            logical, version = _u32(data, p), _u16(data, p + 6)
            if _u16(data, p + 14):
                newest[logical] = max(newest.get(logical, -1), version)
    out = []
    for p in range(0, len(data) - page + 1, page):
        if data[p + 4] != 0x56:
            continue
        logical, version, count = _u32(data, p), _u16(data, p + 6), _u16(data, p + 14)
        if not count or newest.get(logical) != version:
            continue
        table = p + page - 2 * (count + 1)
        free = _u16(data, table)
        slots = []
        for i in range(count):
            st = _u16(data, table + 2 * (i + 1))
            if st != 0xffff and 16 <= st < page:
                slots.append((st, i))
        slots.sort()
        for k, (st, _) in enumerate(slots):
            end = slots[k + 1][0] if k + 1 < len(slots) else free
            if end <= st + 6 or end > page:
                continue
            out.append(_inflate(data[p + st + 6:p + end]))
    return out


def _inflate(payload: bytes) -> bytes:
    out = bytearray()
    i = 0
    while i + 2 <= len(payload):
        n = _u16(payload, i)
        i += 2
        if n == 0xffff:
            break
        out += payload[i:i + n]
        i += n
        if i + 3 <= len(payload):
            run = _u16(payload, i)
            out += bytes([payload[i + 2]]) * run
            i += 3
    return bytes(out)


MONEY = re.compile(r'-?[\d,]*\.?\d+')


def parse_money(text: str) -> float | None:
    """Money cell to float. Blank, dash and text cells give None."""
    cleaned = (text or '').replace('$', '').replace(' ', '').strip()
    if not cleaned or cleaned in {'-', '—'}:
        return None
    if cleaned.startswith('(') and cleaned.endswith(')'):
        cleaned = '-' + cleaned[1:-1]
    if not MONEY.fullmatch(cleaned):
        return None
    try:
        return round(float(cleaned.replace(',', '')), 2)
    except ValueError:
        return None


def _pick(header: list[str], *keys: str) -> str | None:
    for name in header:
        low = name.casefold()
        if all(k in low for k in keys):
            return name
    return None


def balances_from_csv(path: Path) -> dict[str, float]:
    """Account balances from a Peachtree list export.

    Accepts a chart export with a balance column, or a trial balance with
    debit/credit columns (net = debit - credit). Header names vary between
    report types, so columns are matched on substrings rather than exact
    titles; an unreadable file raises instead of importing silent zeros.
    """
    with path.open(newline='', encoding='utf-8-sig', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if not rows:
        raise SystemExit(f'balances CSV is empty: {path}')
    header = [h.strip() for h in rows[0]]
    id_col = _pick(header, 'account', 'id') or _pick(header, 'id') or _pick(header, 'account')
    debit_col = _pick(header, 'debit')
    credit_col = _pick(header, 'credit')
    balance_col = _pick(header, 'balance')
    if id_col is None or (balance_col is None and debit_col is None and credit_col is None):
        raise SystemExit('balances CSV needs an account ID column and a balance or debit/credit columns')
    def cell(row: list[str], column: str | None, row_no: int) -> float:
        raw = (dict(zip(header, row)).get(column) or '') if column is not None else ''
        value = parse_money(raw)
        if value is None:
            if not raw.strip() or raw.strip() in {'-', '—'}:
                return 0.0
            raise SystemExit(f'balances CSV row {row_no} has an unreadable {column} cell')
        return value

    out: dict[str, float] = {}
    for row_no, row in enumerate(rows[1:], start=2):
        cells = dict(zip(header, row))
        account = (cells.get(id_col) or '').strip()
        if not account:
            continue
        if balance_col is not None:
            amount = cell(row, balance_col, row_no)
        else:
            amount = round(cell(row, debit_col, row_no) - cell(row, credit_col, row_no), 2)
        out[account] = amount
    return out


def types_from_csv(path: Path) -> dict[str, str]:
    """Account type per account id, from a chart export that spells the type out.

    Numeric type codes are skipped: their meaning is not documented here, and the
    heading keywords already give an honest fallback. Text types reuse the same
    keyword table, so an unrecognised label stays Unclassified.
    """
    with path.open(newline='', encoding='utf-8-sig', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if not rows:
        return {}
    header = [h.strip() for h in rows[0]]
    id_col = _pick(header, 'account', 'id') or _pick(header, 'id')
    type_col = _pick(header, 'account', 'type') or _pick(header, 'type')
    if id_col is None or type_col is None:
        return {}
    out: dict[str, str] = {}
    for row in rows[1:]:
        cells = dict(zip(header, row))
        account = (cells.get(id_col) or '').strip()
        label = (cells.get(type_col) or '').strip()
        if not account or not label or MONEY.fullmatch(label.replace(',', '')):
            continue
        out[account] = infer_type(label)
    return out


def parties_from_csv(path: Path) -> list[dict]:
    """Parties and their balances from a customer or vendor list export.

    Columns are matched on substrings because the reference titles vary by list;
    a file without a name column fails closed instead of inventing parties.
    """
    with path.open(newline='', encoding='utf-8-sig', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if not rows:
        raise SystemExit(f'party CSV is empty: {path}')
    header = [h.strip() for h in rows[0]]
    id_col = _pick(header, 'customer', 'id') or _pick(header, 'vendor', 'id') or _pick(header, 'id')
    name_col = _pick(header, 'name')
    balance_col = _pick(header, 'balance')
    if name_col is None:
        raise SystemExit(f'party CSV needs a name column: {path}')
    out: list[dict] = []
    for row in rows[1:]:
        cells = dict(zip(header, row))
        name = (cells.get(name_col) or '').strip()
        if not name:
            continue
        party: dict = {'name': name}
        identifier = (cells.get(id_col) or '').strip() if id_col else ''
        if id_col and not identifier:
            continue  # a party without an id cannot be matched to anything
        if identifier:
            party['id'] = identifier
        amount = parse_money(cells.get(balance_col) or '') if balance_col else None
        if amount is not None:
            party['balance'] = amount
        out.append(party)
    return out


def reconciliation_checks(seed: dict) -> list[tuple[str, bool, float, float]]:
    """Compare control-account totals with the party balances that should match them.

    Returns (label, agrees, control total, party total) without printing amounts,
    so a terminal log cannot leak a company's figures.
    """
    checks: list[tuple[str, bool, float, float]] = []
    for label, account_type, parties in (
        ('accounts receivable', 'Accounts Receivable', seed['customers']),
        ('accounts payable', 'Accounts Payable', seed['vendors']),
    ):
        control = [a.get('balance') for a in seed['accounts']
                   if a.get('type') == account_type and 'balance' in a]
        money = [p.get('balance') for p in parties if 'balance' in p]
        if not control or not money:
            continue
        # Receivables sit as debits, payables as credits, so compare magnitudes.
        control_total = round(sum(control), 2)
        party_total = round(sum(money), 2)
        checks.append((label, round(abs(control_total) - abs(party_total), 2) == 0,
                       control_total, party_total))
    return checks


def items_from_csv(path: Path) -> list[dict]:
    """Item id, description, class and price/cost from an item list export."""
    with path.open(newline='', encoding='utf-8-sig', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if not rows:
        raise SystemExit(f'item CSV is empty: {path}')
    header = [h.strip() for h in rows[0]]
    id_col = _pick(header, 'item', 'id') or _pick(header, 'id')
    desc_col = _pick(header, 'description') or _pick(header, 'name')
    cls_col = _pick(header, 'class')
    price_col = _pick(header, 'price')
    cost_col = _pick(header, 'cost')
    if desc_col is None:
        raise SystemExit('item CSV needs a description column')
    out: list[dict] = []
    for row in rows[1:]:
        cells = dict(zip(header, row))
        desc = (cells.get(desc_col) or '').strip()
        if not desc:
            continue
        item: dict = {'desc': desc}
        identifier = (cells.get(id_col) or '').strip() if id_col else ''
        if id_col and not identifier:
            continue  # an item without an id cannot be matched to anything
        if identifier:
            item['id'] = identifier
        if cls_col and (cells.get(cls_col) or '').strip():
            item['cls'] = cells[cls_col].strip()
        for key, column in (('price', price_col), ('cost', cost_col)):
            amount = parse_money(cells.get(column) or '') if column else None
            if amount is not None:
                item[key] = amount
        out.append(item)
    return out


DATE_RE = re.compile(r'(\d{1,4})[-/](\d{1,2})[-/](\d{1,4})')


def _export_date(text: str) -> str:
    """M/D/YY, M/D/YYYY or YYYY-MM-DD to ISO. Raises instead of guessing."""
    match = DATE_RE.fullmatch((text or '').strip())
    if not match:
        raise SystemExit(f'journal CSV has an unreadable date: {text!r}')
    a, b, c = match.groups()
    if len(a) == 4:
        year, month, day = int(a), int(b), int(c)
    else:
        month, day, year = int(a), int(b), int(c)
        year += 2000 if year < 100 else 0
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        raise SystemExit(f'journal CSV has an invalid date: {text!r}') from None


def entries_from_csv(path: Path) -> list[dict]:
    """Dated journal rows from a General Journal export, grouped per transaction.

    Peachtree's export carries one row per distribution and a signed amount, so a
    group is balanced when its amounts sum to zero. Grouping uses the transaction
    number when the export has one, else the reference and date.
    """
    with path.open(newline='', encoding='utf-8-sig', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if not rows:
        raise SystemExit(f'journal CSV is empty: {path}')
    header = [h.strip() for h in rows[0]]
    cols = {
        'date': _pick(header, 'date'),
        'account': _pick(header, 'account'),
        'desc': _pick(header, 'description') or _pick(header, 'memo'),
        'amount': _pick(header, 'amount'),
        'ref': _pick(header, 'reference'),
        'num': _pick(header, 'transaction', 'number'),
    }
    for need in ('date', 'account', 'amount'):
        if cols[need] is None:
            raise SystemExit(f'journal CSV needs a {need} column')
    groups: dict[tuple, list[dict]] = {}
    for row in rows[1:]:
        cells = dict(zip(header, row))
        if not any((v or '').strip() for v in row):
            continue
        day = _export_date(cells.get(cols['date']) or '')
        account = (cells.get(cols['account']) or '').strip()
        amount = parse_money(cells.get(cols['amount']) or '')
        if not account or amount is None or amount == 0:
            raise SystemExit(f'journal CSV row has no account or a zero/unreadable amount: {row}')
        ref = (cells.get(cols['ref']) or '').strip() if cols['ref'] else ''
        num = (cells.get(cols['num']) or '').strip() if cols['num'] else ''
        desc = (cells.get(cols['desc']) or '').strip() if cols['desc'] else ''
        key = (day, num or ref)
        groups.setdefault(key, []).append({
            'account': account,
            'desc': desc or ref or 'Imported journal entry',
            'debit': amount if amount > 0 else 0.0,
            'credit': -amount if amount < 0 else 0.0,
        })
    out: list[dict] = []
    for (day, ref), lines in groups.items():
        if round(sum(l['debit'] - l['credit'] for l in lines), 2) != 0:
            raise SystemExit(f'journal rows for {day} {ref or ""} do not balance; fix the export before importing')
        out.append({'date': day, 'ref': ref, 'memo': lines[0]['desc'], 'lines': lines})
    return out


def employees_from_csv(path: Path) -> list[dict]:
    """Employee id, name and pay method from an employee list export."""
    with path.open(newline='', encoding='utf-8-sig', errors='replace') as handle:
        rows = list(csv.reader(handle))
    if not rows:
        raise SystemExit(f'employee CSV is empty: {path}')
    header = [h.strip() for h in rows[0]]
    id_col = _pick(header, 'employee', 'id') or _pick(header, 'id')
    name_col = _pick(header, 'employee', 'name') or _pick(header, 'name')
    pay_col = _pick(header, 'pay', 'method')
    if name_col is None:
        raise SystemExit('employee CSV needs a name column')
    out: list[dict] = []
    for row in rows[1:]:
        cells = dict(zip(header, row))
        name = (cells.get(name_col) or '').strip()
        if not name:
            continue
        identifier = (cells.get(id_col) or '').strip() if id_col else ''
        if id_col and not identifier:
            continue  # an employee without an id cannot be matched to anything
        employee: dict = {'name': name}
        if identifier:
            employee['id'] = identifier
        method = (cells.get(pay_col) or '').strip() if pay_col else ''
        if method:
            employee['payMethod'] = method
        out.append(employee)
    return out


def company_name(backup: Path) -> str:
    """The backup's own file name carries the company name."""
    stem = Path(backup).stem
    stem = re.sub(r'[-_ ]*\d{6}$', '', stem)
    return re.sub(r'\s+', ' ', stem.replace('_', ' ')).strip() or 'Imported company'


def read_member(archive: zipfile.ZipFile, name: str) -> bytes | None:
    for entry in archive.namelist():
        if entry.rsplit('/', 1)[-1].upper() == name:
            return archive.read(entry)
    return None


def build(backup: Path, balances_csv: Path | None = None,
          customers_csv: Path | None = None, vendors_csv: Path | None = None,
          employees_csv: Path | None = None, items_csv: Path | None = None,
          journal_csv: Path | None = None) -> dict:
    if not backup.is_file():
        raise SystemExit(f'backup not found: {backup}')
    with zipfile.ZipFile(backup) as archive:
        chart = read_member(archive, 'CHART.DAT')
        customers = read_member(archive, 'CUSTOMER.DAT')
        vendors = read_member(archive, 'VENDOR.DAT')
    if chart is None or customers is None or vendors is None:
        raise SystemExit('backup lacks CHART.DAT, CUSTOMER.DAT or VENDOR.DAT')
    accounts = pair_accounts(printable_runs(chart))
    amounts = balances_from_csv(balances_csv) if balances_csv else {}
    # Decode both party lists from the files' own index pages; only an old backup
    # without those pages falls back to filtered text runs.
    decoded_customers = decode_parties(customers, 1284) if not customers_csv else []
    decoded_vendors = decode_parties(vendors, 37) if not vendors_csv else []
    decoded = bool(decoded_customers and decoded_vendors)
    customers_out = (parties_from_csv(customers_csv) if customers_csv
                     else (decoded_customers or [{'id': '', 'name': n}
                                                 for n in party_names(printable_runs(customers))]))
    vendors_out = (parties_from_csv(vendors_csv) if vendors_csv
                   else (decoded_vendors or [{'id': '', 'name': n}
                                             for n in party_names(printable_runs(vendors))]))
    spelled_types = types_from_csv(balances_csv) if balances_csv else {}
    return {
        'source': backup.name,
        'company': company_name(backup),
        'accounts': [{'id': k, 'desc': v, 'type': spelled_types.get(k) or infer_type(v),
                      **({'balance': amounts[k]} if k in amounts else {})}
                     for k, v in accounts.items()],
        'customers': customers_out,
        'vendors': vendors_out,
        # CLI summary only: scraped runs the fallback filter threw away.
        'filter': {} if decoded else {
            'customers': filter_stats(customers),
            'vendors': filter_stats(vendors),
        },
        'employees': employees_from_csv(employees_csv) if employees_csv else [],
        'items': items_from_csv(items_csv) if items_csv else [],
        'entries': entries_from_csv(journal_csv) if journal_csv else [],
        'balances': 'imported' if amounts else 'not-imported',
        'note': ('Chart headings, party names and balances from a list export.'
                 if amounts else
                 'Chart headings and party names only; balances and transactions are not decoded.'),
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('backup', type=Path, help='path to a copy of the .ptb backup')
    ap.add_argument('--out', type=Path, default=Path('public/seed.local.json'))
    ap.add_argument('--balances-csv', type=Path, default=None,
                    help='chart or trial balance export (.csv) supplying account balances')
    ap.add_argument('--customers-csv', type=Path, default=None,
                    help='customer list export (.csv) supplying customer ids and balances')
    ap.add_argument('--vendors-csv', type=Path, default=None,
                    help='vendor list export (.csv) supplying vendor ids and balances')
    ap.add_argument('--employees-csv', type=Path, default=None,
                    help='employee list export (.csv) supplying employee ids, names and pay methods')
    ap.add_argument('--items-csv', type=Path, default=None,
                    help='item list export (.csv) supplying item ids, descriptions, classes and prices')
    ap.add_argument('--journal-csv', type=Path, default=None,
                    help='General Journal export (.csv) supplying dated, balanced transactions')
    args = ap.parse_args()
    seed = build(args.backup, args.balances_csv, args.customers_csv, args.vendors_csv,
                 args.employees_csv, args.items_csv, args.journal_csv)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    stats = seed.pop('filter', {})
    for kind, counts in stats.items():
        print(f'{kind}: {counts["kept"]} names kept, {counts["rejected"]} scraped runs rejected')
    if stats:
        print('this backup has no party index pages, so names were scraped; '
              'pass --vendors-csv/--customers-csv for ids and balances')
    args.out.write_text(json.dumps(seed, ensure_ascii=False, indent=1) + '\n')
    # Counts only: the values themselves must not reach a log or a commit message.
    priced = sum(1 for a in seed['accounts'] if 'balance' in a)
    party_priced = sum(1 for p in seed['customers'] + seed['vendors'] if 'balance' in p)
    checks = reconciliation_checks(seed)
    print(f'accounts={len(seed["accounts"])} customers={len(seed["customers"])} '
          f'vendors={len(seed["vendors"])} employees={len(seed["employees"])} '
          f'items={len(seed["items"])} entries={len(seed["entries"])} '
          f'balances={priced} party_balances={party_priced} '
          f'-> {args.out} (untracked)')
    for label, agrees, _, _ in checks:
        print(f'reconciles {label}: {"yes" if agrees else "no - check the exports cover the same date range"}')


if __name__ == '__main__':
    main()
