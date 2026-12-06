"""Parser for the observed synthetic 2010 General Journal export, not an importer.

Only fixture-observed metadata and 2026 dates are accepted. Rows are not grouped:
one two-line example does not prove a transaction grouping rule or completeness.
Input is decoded text; export encoding was not observed.
"""

import csv
import io
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

HEADER = ('Date,Reference,Date Clear in Bank Rec,Number of Distributions,G/L Account,'
          'Description,Amount,Job ID,Used for Reimbursable Expenses,Transaction Period,'
          'Transaction Number,Consolidated Transaction,Recur Number,Recur Frequency').split(',')
# ponytail: Local safety ceilings, not Peachtree limits; revisit for measured exports.
MAX_TEXT = 1_000_000
MAX_ROWS = 10_000
MAX_AMOUNT_DIGITS = 100


@dataclass(frozen=True, slots=True)
class Row:
    date: date
    account: str
    description: str
    amount: Decimal


def parse(text: str) -> list[Row]:
    """Validate decoded CSV text and return signed rows; raise ValueError on rejection."""
    if type(text) is not str or len(text) > MAX_TEXT:
        raise ValueError('invalid or oversized input')
    # csv.strict still accepts quotes inside unquoted fields; reject those too.
    quoted = False
    field_start = True
    i = 0
    while i < len(text):
        c = text[i]
        if quoted:
            if c == '"':
                if i + 1 < len(text) and text[i + 1] == '"':
                    i += 1
                else:
                    quoted = False
        elif c == '"':
            if not field_start:
                raise ValueError('invalid quoting')
            quoted = True
            field_start = False
        elif c in ',\r\n':
            field_start = True
        else:
            field_start = False
        i += 1
    try:
        reader = csv.reader(io.StringIO(text, newline=''), strict=True)
        if next(reader, None) != HEADER:
            raise ValueError('unexpected header')
        result = []
        for fields in reader:
            if len(result) >= MAX_ROWS or len(fields) != len(HEADER):
                raise ValueError('too many rows or wrong field count')
            (day, ref, clear, count, account, description, amount, job, reimbursable,
             period, number, consolidated, recur, frequency) = fields
            # Only metadata combinations observed in the synthetic export are supported.
            if (ref, clear, count, job, reimbursable, period, number, consolidated, recur, frequency) != (
                    '', '', '2', '', 'FALSE', '26', '1', 'FALSE', '0', '0'):
                raise ValueError('unobserved metadata')
            match = re.fullmatch(r'(\d{1,2})/(\d{1,2})/26', day, re.ASCII)
            if not match:
                raise ValueError('unsupported date')
            parsed_date = date(2026, int(match[1]), int(match[2]))
            if not account.strip() or not description.strip():
                raise ValueError('missing account or description')
            if (not re.fullmatch(r'-?[0-9]+\.[0-9]{2}', amount)
                    or len(amount.lstrip('-').replace('.', '')) > MAX_AMOUNT_DIGITS):
                raise ValueError('invalid amount')
            value = Decimal(amount)
            if not value.is_finite():
                raise ValueError('non-finite amount')
            result.append(Row(parsed_date, account, description, value))
        return result
    except csv.Error as exc:
        raise ValueError('invalid CSV') from exc
