"""Parser for observed synthetic 2010 Chart of Accounts export, not an importer.

Only fixture-observed header and value shapes accepted.
Input is decoded text; export encoding was not observed.
"""

import csv
import io
import re
from dataclasses import dataclass
from decimal import Decimal

HEADER = ('Account ID,Account Description,Account Type,Inactive,Tax Code,'
          'Next Check Number,Current Balance,1099 Settings').split(',')
# ponytail: Local safety ceilings, not Peachtree limits; revisit for measured exports.
MAX_TEXT = 1_000_000
MAX_ROWS = 10_000
MAX_AMOUNT_DIGITS = 100


@dataclass(frozen=True, slots=True)
class Account:
    id: str
    description: str
    balance: Decimal


def parse(text: str) -> list[Account]:
    """Validate decoded CSV text and return accounts; raise ValueError on rejection."""
    if type(text) is not str or len(text) > MAX_TEXT:
        raise ValueError('invalid or oversized input')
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
        seen = set()
        for fields in reader:
            if len(result) >= MAX_ROWS or len(fields) != len(HEADER):
                raise ValueError('too many rows or wrong field count')
            (acct, desc, atype, inactive, tax, nxt, balance, settings) = fields
            if not acct.strip() or not desc.strip():
                raise ValueError('missing account or description')
            if acct.strip() in seen:
                raise ValueError('duplicate account')
            seen.add(acct.strip())
            if not re.fullmatch(r'[0-9]+', atype):
                raise ValueError('invalid account type')
            if inactive not in ('TRUE', 'FALSE'):
                raise ValueError('invalid inactive flag')
            # Only blank tax/check observed in synthetic fixture.
            if tax != '' or nxt != '':
                raise ValueError('unobserved metadata')
            if (not re.fullmatch(r'-?[0-9]+\.[0-9]{2}', balance)
                    or len(balance.lstrip('-').replace('.', '')) > MAX_AMOUNT_DIGITS):
                raise ValueError('invalid balance')
            value = Decimal(balance)
            if not value.is_finite():
                raise ValueError('non-finite balance')
            if not re.fullmatch(r'[0-9]+', settings):
                raise ValueError('invalid 1099 setting')
            result.append(Account(acct, desc, value))
        return result
    except csv.Error as exc:
        raise ValueError('invalid CSV') from exc
