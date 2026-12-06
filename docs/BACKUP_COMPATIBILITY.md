# Peachtree backup and compatibility evidence

Status: **evidence inventory, not a compatibility guarantee**. Vendor documentation describes Peachtree 2010; it does not establish support by this project. This project offers bounded local ZIP inspection, not Peachtree backup creation, restoration, conversion or accounting import. No backup version is established as supported for import or restore here. See [README](../README.md#local-backup-inspection).

## Sources and scope

- *User's Guide Peachtree 2010*, printed pp. 28–30 and 311–314, from the local CD's `pawug.pdf`; provenance and edition caveats: [help inventory](HELP_INVENTORY.md#sources-and-method). Printed pages, not PDF indexes.
- CD help `pchquan.chm` (`Q`), SHA-256 `54032a81cf62e4a48b36b04a03282ad9a08c272ab70fc090d661f998adef9827`; exact case-sensitive topic paths below are inside the help file, not repository links. CD version `17.0.00.0724`; extracted member's installed edition mapping is unresolved. See [compiled help inventory](CHM_INVENTORY.md#evidence-and-limits).
- Prior archive and runtime observations: [RESEARCH.md](../RESEARCH.md) and [initial inventory](INITIAL_PARITY_INVENTORY.md#sources-and-handling). No private backup content was inspected for this inventory. Prior findings are not independently rechecked here.

## Backup and restore documented by vendor

| Claim in 2010 documentation | Evidence and limits |
|---|---|
| Back up within Peachtree; backup can include customized forms. Archived companies and attachments are optional; archive option is Premium and higher and unavailable without archives. | `Q:ADMIN/ADMIN_Back_Up_Company.htm`. Inclusion is not guaranteed merely because a backup exists. |
| Restore wizard selects a `.ptb`, then an existing or new company, options and confirmation. | `Q:ADMIN/Restore_Wizard_-_Select_Backup_File.htm`, `Q:ADMIN/Restore_Wizard_-_Select_Company.htm`, `Q:ADMIN/Restore_Wizard_-_Confirmation.htm`; guide pp. 313–314. Extension alone does not prove validity. |
| Options include Company Data, Customized Forms and Web Transactions. New company requires Company Data. | `Q:ADMIN/Restore_Wizard_-_Restore_Options.htm`. `Q:ADMIN/Restore_Options.htm` describes company data excluding customized forms, while `Q:COMPANY/Restore_a_Peachtree_Company_Backup_after_a_Failed_Data_Conversion_from_a_Previous_Version.htm` says including them. Exact form behavior remains unresolved; do not assume selection or overwrite scope. |
| Restore overwrites destination information; choosing the wrong existing company can destroy its data. Post-backup unprocessed web transactions may be lost. Different customized forms may prompt for overwrite. | `Q:ADMIN/Restore_Wizard_-_Select_Company.htm`, `Q:ADMIN/Restore_Wizard_-_Confirmation.htm`, `Q:ADMIN/Restore_Wizard_-_Restore_Options.htm`, `Q:ADMIN/Confirm_Overwrite_of_Customized_Forms_Restore_Company_Data.htm`. Guide p. 313 warns that individual interrelated data files cannot be restored separately. No atomicity or rollback established. |
| After failed conversion, help describes restoring the pre-conversion backup into a new temporary company using the updated release, then converting again. Interrupting restore or conversion can damage data. | `Q:COMPANY/Restore_a_Peachtree_Company_Backup_after_a_Failed_Data_Conversion_from_a_Previous_Version.htm`; `Q:COMPANY/Convert_Peachtree_Company_Data_to_a_New_Release_Format.htm`. This is a documented recovery procedure, not a tested recovery guarantee. |

## Version evidence

- Guide pp. 28–29 says First Accounting 2003 and earlier cannot convert to First Accounting 2010, while First Accounting 2004 can. These are vendor statements about **company data conversion**, not a tested `.ptb` compatibility matrix.
- Guide p. 29 and `Q:COMPANY/Convert_Peachtree_Company_Data_to_a_New_Release_Format.htm` restrict the conversion wizard to prior-release company data of equal or lesser product tier; for example, Complete cannot convert to Pro even when Pro is newer. This does not specify every release, edition, patch, archive format or conversion path.
- Reverse compatibility with older releases was not established in this targeted review. Preserve pre-conversion backups; do not assume converted data can be opened in an older release.
- Prior inspection of **one** working-copy `.ptb` identified ZIP, Btrieve DAT files, DDF dictionaries and `Details.ini` dictionary version `17.0.00.0724`; prior Windows observation recorded a restored company opening and a trial balance displayed. Source: [RESEARCH.md](../RESEARCH.md). That observation does not prove all files restored, accounting correctness, compatibility of other archives, or this project's ability to restore. A dictionary version is not proof of backup origin, authenticity, product edition or compatibility.
- Other releases, service packs, editions, cross-edition conversions, newer backups, old-format backups, attachments, archives, custom forms and damaged or incomplete backups remain untested here. No exhaustive vendor support matrix was found in this targeted review.

## Security and validation limits

Backups may contain sensitive company data, attachments and custom forms. Neither a `.ptb` extension nor ZIP integrity check proves authenticity, safe contents, completeness or correct accounting. Vendor help's automatic-backup permission requirement (`Q:ADMIN/Automatic_Backup_Security.htm`) is not evidence of encryption, confidentiality or modern security. Encryption, password protection, access controls, integrity verification and malware safety across Peachtree versions are unverified. Protect backup copies and restrict access; do not expose names or records in logs or documentation.

Use a disposable, isolated environment and synthetic data for any future testing. Keep originals unchanged; verify destination and independent recovery copies before any restore or conversion. Test each claimed version and edition, optional content, failures and recovery separately, then reconcile records and reports independently. Do not treat inspection or a displayed report as a successful import or complete restore. No production changes, restore or conversion were performed for this inventory.
