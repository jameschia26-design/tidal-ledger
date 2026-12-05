# Synthetic company attempt

- Verified Docker network mode `none`, no published port bindings. QEMU command included `-nic none`, one disposable disk, and local Unix VNC/monitor sockets; no guest folder-sharing device or option appeared in the command.
- Connected through the private local VNC socket. Cancelled Windows hardware wizard without enabling Windows Update.
- Selected the Peachtree Quantum 2010 Accountants' Edition desktop shortcut and pressed Enter. Peachtree automatically opened an existing company; no company was selected manually. Stopped immediately, closed the introductory screen and sent Alt+F4 to Peachtree. Closure was not verified. Do not repeat this launch without preventing automatic reopening of the existing company.
- No synthetic company, chart, journal, or trial balance created. No accounting data inspected or intentionally changed.

## Resumed attempt

- Rechecked Docker network `none`, empty port bindings, and QEMU `-nic none`; QEMU command showed no guest folder-sharing device or option.
- Dismissed What's New, File > Close Company; Peachtree returned to its no-company welcome screen. No real records inspected or intentionally changed.
- Ctrl+N started New Company. Chose Peachtree Premium Accounting 2010; company name `SYNTHETIC PARITY FIXTURE`, business type Corporation, other contact fields blank. Chose build own chart of accounts, no account masking, accrual, real-time posting, 12 monthly periods, fiscal year starting January 2026. Finished wizard.
- Peachtree displayed `SYNTHETIC PARITY FIXTURE` as current company, period 12, December 2026. Dismissed What's New and Setup Guide. Maintain menu is open with Chart of Accounts available.
- No accounts added, journal entered, or trial balance generated yet. Company remains open in the disposable clone; next create accounts before attempting a journal.

## Posting attempt

- Rechecked network `none`, no port bindings, QEMU `-nic none` and no guest share option. Confirmed synthetic company title before working.
- Maintain > Chart of Accounts: saved `1000` / `Synthetic Cash` / Cash and `3000` / `Synthetic Capital` / Equity-doesn't close. Opened Tasks > General Journal Entry.
- Entered December 5, 2026, description `Synthetic funding`, debit 1000 for 1,250.00 and credit 3000 for 1,250.00. Reference remained blank. Screen showed totals 1,250.00 each and out of balance 0.00.
- Save failed with `Unable to find the Retained Earnings Account.` The journal remains displayed, unsaved; posting not confirmed. Add a retained earnings account before retrying, and verify journal and trial balance afterward. No trial balance produced.

## Retained earnings and verified trial balance

- Rechecked Docker network `none`, no published ports, QEMU `-nic none` and no guest folder-sharing option; synthetic company title confirmed.
- Local Peachtree help topic `GL01_Account_Type_Equity_-_Retained_Earnings.htm` identifies `Equity - Retained Earnings` and states only one retained earnings account is allowed.
- Closed unsaved journal via File > Close > No (prior save had failed). Maintain > Chart of Accounts: added `3100`, `Synthetic Retained Earnings`, type `Equity-Retained Earnings`; saved.
- Tasks > General Journal Entry: re-entered Dec 5, 2026, blank reference, description `Synthetic funding`, debit 1000 1,250.00, credit 3000 1,250.00. Save cleared form without error.
- Reports & Forms > General Ledger > General Ledger Trial Balance > Display: as of Dec 31, 2026, displayed `1000 Synthetic Cash` debit 1,250.00, `3000 Synthetic Capital` credit 1,250.00; total debit 1,250.00 and credit 1,250.00. Account 3100 not displayed in this report. Totals match expected synthetic entry. Report displayed in clone, not exported.
