# Administration help inventory

Status: **partial help-body review; documented claims only, no parity established**. Installed-edition availability, actual behavior and completeness remain unverified. No private records or application workflows inspected for this inventory.

## Source

Exact case-sensitive paths below identify topics in `pchquan.chm`, locally extracted under `/tmp/sage-chm-pchquan/`; archive SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`. Extraction is temporary; provenance and reconstruction: [compiled help inventory](CHM_INVENTORY.md). These historical topics are not operational or security advice.

## Users and security

| Workflow and source topics | Help describes | Unknowns |
|---|---|---|
| Setup: `USERS/Set_Up_Company_Users_Passwords_and_User_Roles.htm` | Maintain → Users → Set Up Security. First user must be administrator with full rights and user-management capability; subsequent users receive roles. Users with access to other companies can be added to current company. Help ties user count to licenses. | License enforcement, initial unsecured state, administrator recovery and cross-company identity behavior. |
| Roles: `USERS/User_Roles.htm`, `USERS/User_Security_Access_Levels.htm` | User may receive multiple reusable roles; new role has name, description and rights. Access levels: No Access, View Only, Add, Edit and Full Access; Full includes deletion and specified system functions. Inactive user cannot open that company; only administrator can reactivate. | Multiple-role conflict resolution, complete permission matrix, inheritance, role edits on existing sessions and bypasses. |
| Credentials and audit: `USERS/User_Roles.htm`, `USERS/Peachtree_Security_Overview.htm` | Help says passwords are case-sensitive, at least seven characters and contain letters and numbers. Audit trail records entry, changes and removal; report can associate user IDs with activity. Help describes audit trail as Complete and higher. | Storage, reset, lockout, actual coverage, retention, tamper resistance and edition entitlement. Historical password rules are not a modern security standard. |

## Company management

| Workflow and source topics | Help describes | Unknowns |
|---|---|---|
| Create: `COMPANY/NCS_Set_Up_a_New_Company.htm`, `COMPANY/NCS_Accounting_Periods_(Select_Setup_Method).htm` | Wizard topics include company information, chart setup, accounting and posting methods, and periods. Period structure permits up to 13 per fiscal year: 12 calendar-month periods or custom periods. | Required fields, defaults, copy scope, validation, duplicate handling and failure recovery. |
| Maintain: `COMPANY/COMP_Maintain_Company_Information.htm` | Basic company details, identifiers, directory, accounting and posting methods appear in Company Information. Help says posting method can change, accounting method cannot; changing accounting method requires deleting and setting up company again. | Exact deletion workflow, consequences, permissions, method-change restrictions and data migration. Do not treat deletion as a safe procedure. |

## Backup and restore

| Workflow and source topics | Help describes | Unknowns |
|---|---|---|
| Scheduled backup: `ADMIN/ADMIN_Unattended_Backup.htm` | Automatic Backup uses saved configurations and scheduler; optional attachments and archived companies, filename collision choices and log. Secured companies require a user with backup access. All users must be logged out; optional automatic logout, otherwise backup does not run while users remain. | Manual backup options, backup consistency, encryption, credential storage, scheduler reliability and failure recovery. |
| Restore: `ADMN_HDI/ADMIN_HDI_Restore_Company_Data_Files.htm`, `ADMIN/Restore_Wizard_-_Restore_Options.htm` | File → Restore selects a `.ptb`, existing or new company, and any combination of company data, customized forms and web transactions. Company data restores as a set, not individual data files; new company requires Company Data. Confirmation precedes restore. Help warns existing data is overwritten and later entries lost; interrupting restore may damage data. | Version compatibility, exact overwrite scope for each option, permissions, integrity checks, interrupted restore and rollback. Never assume restore is reversible. |

## Fiscal periods and year-end

| Workflow and source topics | Help describes | Unknowns |
|---|---|---|
| Change period: `GL01/GL01_Change_Accounting_Periods_HDI.htm` | Tasks → System → Change Accounting Period selects any period in one or two open fiscal years. Network users must exit; batch transactions must be posted. Help recommends backup and printing invoices/checks, and describes print prompts and unposted-transaction checks. | Enforcement, transaction date restrictions, locks, concurrency and behavior on failed checks. |
| Close year: `YEAREND/CloseFiscalYear_739.htm` | Help describes two open GL years; first must close before advancing beyond second. Closed-year GL transactions cannot be accessed or edited, though ending balances and limited history remain in reports. Year-End Wizard prompts for outstanding tasks and backup. Calendar-year fiscal companies must close payroll tax year first. | Exact close entries, retained history, purge effects, payroll interactions, permissions and failure recovery. |
| Next-year dates: `YEAREND/Year_End_Wizard_New_Open_Fiscal_Years.htm` | Current-year periods are read-only in wizard; next-year end dates can be changed, with following start date adjusted automatically. Help notes governing rules without specifying them here. | Date validation, allowed restructuring, leap years and effect on transactions. |

## Evidence still needed

Review remaining user, company, manual backup, restore and year-end topics; test only with confirmed synthetic companies. Verify authorization combinations, backup integrity and recovery, period boundaries, year-close accounting and audit coverage independently. Help presence does not establish functionality, security or parity.
