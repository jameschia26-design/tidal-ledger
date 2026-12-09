// The Forms menu is built from this list at startup, so it lives outside the lazy Forms
// module. The module re-exports it, and the layouts stay in modules/forms.tsx.
export type FormName = 'invoice' | 'credit' | 'statement' | 'check';
export type FormGroup = { name: string; forms: { form: FormName; label: string }[] };

export const FORM_GROUPS: FormGroup[] = [
  { name: 'Accounts Receivable', forms: [{ form: 'invoice', label: 'Invoice' }, { form: 'credit', label: 'Credit Memo' }, { form: 'statement', label: 'Customer Statement' }] },
  { name: 'Accounts Payable', forms: [{ form: 'check', label: 'Check' }] },
];
