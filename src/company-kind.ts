// One answer for what kind of company is open. Kept out of the company screen module so
// the app entry can ask without pulling the whole Company module into the first chunk.
export type CompanyKind = 'sample' | 'blank' | 'imported';

export function companyKind(input: { saved: boolean; imported: boolean; entries: number }): CompanyKind {
  if (!input.saved) return input.imported ? 'imported' : 'sample';
  return input.imported || input.entries > 0 ? 'imported' : 'blank';
}
