# Tidal Ledger: investigation notes

Working name; trademark availability not checked. Goal: reproduce Peachtree 2010 workflows and import historical backups, with verified accounting results. No parity is established yet.

## Evidence

- REA inspected a working copy of the supplied `.ptb`. It identifies a ZIP archive; its complete central-directory inventory is retained as REA evidence `ev_5515f11b63d49cb1f72806577f3dd6ab0c18e6039e4adcae976ab7deb7b1bc63`. REA's inventory alone does not establish record meanings, behavior or support for other backups.
- The extracted copy contains Btrieve DAT files and DDF dictionaries. `Details.ini` identifies dictionary version 17.0.00.0724. Dictionary presence does not prove complete or accurate interpretation of accounting rules.
- In the isolated Windows working environment a restored company opened and its September 2026 trial balance displayed. That observation is not a reconciliation against imported data.

## Proposed stack

React + TypeScript + Vite for a keyboard-friendly interface; Rust + Axum for the application service, PostgreSQL for durable data and transactional consistency. Exact decimal arithmetic, balanced posting, period locks, audit history, authorization, and safe backup handling are requirements, not outcomes already achieved. Rust is suitable, but performance is not evidence of accounting correctness. Avoid an extra TypeScript backend until genuinely needed.

## Hosting and sign-in target

Target `tidal-ledger.goodsoil.cc` on the Tencent VPS; no deployment, DNS, production configuration or Google OAuth changes have been made. Source inspection of `tidal-opensource` shows email/password followed by an emailed one-time code, plus Google sign-in, signup and password reset. Its Google flow uses OIDC, PKCE, state, nonce and browser binding, and validates identity tokens. Reproduce and test those safeguards, session management, rate limits, account linking, authorization and recovery; do not merely copy the appearance. Confirm the current production Tidal flow before claiming equivalence. Google OAuth callback and email delivery require explicit configuration and separate production approval. Define who may access company accounts and ensure company-level authorization before exposing real books.

## Milestones

1. Preserve source backups unchanged, inventory versions and document every screen, field, workflow, report and permission against the installed application. Use REA static inspection where it can produce evidence; observe behavior in an isolated environment.
2. Build a bounded, fail-closed backup inspector. Validate archive paths, sizes, duplicates, encryption and formats before extraction. Support no unknown version implicitly. Do not label an archive listing as a successful accounting import.
3. Determine reliable Btrieve extraction and DDF interpretation, including historical periods, attachments, custom forms and encodings. Compare each imported entity and transaction to Peachtree; establish a repeatable reconciliation fixture and traceable exceptions.
4. Build double-entry GL and immutable posting, then accounts receivable, accounts payable, banking and reports; compare actual results to Peachtree across representative cases. Add inventory, jobs, payroll, fixed assets and remaining features only with evidenced behavior and explicit regional requirements.
5. Test every inventoried feature for parity before claiming completion. Maintain an evidence-backed feature matrix covering each screen, field, validation, keyboard action, permission, workflow, report, setting, import/export and supported backup version. For each, record Peachtree steps and expected outcomes, web-app test, result and unresolved differences. Include create/edit/delete, posting and reversals, historical periods, rounding, tax, multi-user concurrency, security, recovery, and failure paths. Reconcile transaction counts, source documents, opening balances, trial balance, GL, financial statements and aged receivables/payables to Peachtree for representative backups and dates. Test customer-specific forms and data separately. No untested item counts as parity.
6. Run automated regression tests, independent accounting review and parallel operation across at least one agreed accounting period before any production cutover. Treat third-party services, payroll jurisdictions, and unsupported versions as explicit exceptions until tested and accepted.

## Safety

Do not expose Windows XP, VNC, accounting data, or a development server to untrusted networks. VM isolation must block forwarded guest traffic as well as container-originated traffic and must persist across restarts. Current manually inserted firewall rules do not persist automatically. Do not run updates. Do not rely on the previous claim that the original OUTPUT rule alone isolated the guest. The previous claim that CSV column order mirrors database field order was not established and must not be used as a schema assumption.
