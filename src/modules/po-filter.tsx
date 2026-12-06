import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

/* Captured from p-82-select-for-purchase-orders.png. Three group boxes, the
   right-hand button column and the control order follow the capture. Nothing
   is computed, filtered or stored. */

const S: Record<string, CSSProperties> = {
  win: { width: 700, maxWidth: '100%', border: '1px solid #6b7d68', borderRadius: '6px 6px 0 0', margin: '12px 0 18px', background: '#f4f1e6', font: '12px Tahoma, Verdana, sans-serif', color: '#1c2733', overflow: 'hidden' },
  title: { display: 'flex', alignItems: 'center', gap: 8, background: 'linear-gradient(#3c5c44,#2c4632)', color: '#fff', padding: '4px 8px', fontWeight: 700 },
  tbBtn: { marginLeft: 4, border: '1px solid #dfeade', background: '#dceadb', color: '#1f3325', width: 16, height: 14, lineHeight: '11px', fontSize: 9, cursor: 'pointer', padding: 0 },
  body: { padding: '10px 12px 12px', display: 'flex', gap: 14, alignItems: 'flex-start' },
  main: { flex: 1, minWidth: 0, order: 1 },
  buttons: { display: 'flex', flexDirection: 'column', gap: 6, width: 46, marginTop: 4, order: 2 },
  btn: { border: '1px solid #7f8c9b', background: '#e4e0cf', color: '#1c2733', height: 22, padding: '0 2px', textAlign: 'center', font: '11px Tahoma, Verdana, sans-serif', cursor: 'pointer' },
  group: { position: 'relative', border: '1px solid #9aa59a', background: '#f7f5ea', padding: '12px 12px 10px', marginTop: 12 },
  legend: { position: 'absolute', top: -8, left: 10, background: '#f7f5ea', padding: '0 4px', fontSize: 11 },
  inp: { border: '1px solid #7f8c9b', background: '#fff', padding: '1px 3px', height: 20, boxSizing: 'border-box', font: '11px Tahoma, Verdana, sans-serif', color: '#1c2733' },
  lookup: { border: '1px solid #7f8c9b', background: '#e4e0cf', color: '#1c2733', width: 20, height: 20, padding: 0, font: '11px Tahoma, Verdana, sans-serif', cursor: 'pointer' },
  radio: { display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11, whiteSpace: 'nowrap' },
  check: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, marginBottom: 3 },
  note: { margin: '8px 0 0', fontSize: 11, lineHeight: '15px', color: '#7a7666' },
  closed: { padding: '6px 10px', fontSize: 11, color: '#3b3a33' },
};

const PICKER_TITLE = 'Date picker: type the date directly; the calendar is not modelled in this preview';
const HELP_TITLE = 'Help: captured help topics are not wired into this preview';

function Radio({ group, value, checked, onChange, wrap, children }: { group: string; value: string; checked: boolean; onChange: (v: string) => void; wrap?: boolean; children: ReactNode }) {
  return (
    <label style={wrap ? { ...S.radio, whiteSpace: 'normal' } : S.radio}>
      <input type="radio" name={group} value={value} checked={checked} onChange={() => onChange(value)} />
      <span>{children}</span>
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={S.group} role="group" aria-label={title}>
      <span style={S.legend}>{title}</span>
      {children}
    </div>
  );
}

export function SelectForPurchaseOrders({ onClose }: { onClose?: () => void } = {}) {
  const [closed, setClosed] = useState(false);
  const [itemId, setItemId] = useState('all');
  const [itemIdText, setItemIdText] = useState('');
  const [classes, setClasses] = useState<Record<string, boolean>>({ Stock: true, Assembly: false, 'Non-stock': false, Service: false, Labor: false });
  const [itemType, setItemType] = useState('all');
  const [typeFrom, setTypeFrom] = useState('');
  const [typeTo, setTypeTo] = useState('');
  const [vendorId, setVendorId] = useState('all');
  const [vendorText, setVendorText] = useState('');
  const [buyerId, setBuyerId] = useState('all');
  const [buyerText, setBuyerText] = useState('');
  const [basedOn, setBasedOn] = useState('available');
  const [asOf, setAsOf] = useState('2026-12-05');
  const [stockStatus, setStockStatus] = useState('');
  const [orderQty, setOrderQty] = useState('');
  const [done, setDone] = useState(false);

  const close = () => (onClose ? onClose() : setClosed(true));

  if (closed) {
    return (
      <section style={S.win} aria-label="Select for Purchase Orders - Filter Selection">
        <div style={S.title}><span>Select for Purchase Orders - Filter Selection</span></div>
        <div style={S.closed}>Window closed. <button className="btn sm" onClick={() => setClosed(false)}>Reopen</button> No item list is produced.</div>
      </section>
    );
  }

  return (
    <section style={S.win} aria-label="Select for Purchase Orders - Filter Selection">
      <div style={S.title}>
        <span>Select for Purchase Orders - Filter Selection</span><span style={{ flex: 1 }} />
        <button type="button" style={S.tbBtn} onClick={close} aria-label="Close" title="Close this window; nothing is stored">✕</button>
      </div>
      <div style={S.body}>
        <div style={S.buttons}>
          <button type="button" style={S.btn} onClick={() => setDone(true)} title="OK: the filtered item list is not produced in this preview">OK</button>
          <button type="button" style={S.btn} onClick={close} title="Cancel: no selection is made or stored in this preview">Cancel</button>
          <button type="button" style={{ ...S.btn, opacity: 0.5 }} disabled title={HELP_TITLE}>Help</button>
        </div>
        <div style={S.main}>
          <Group title="Select items with">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', columnGap: 24, rowGap: 6, alignItems: 'start', alignContent: 'start', minHeight: 122 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, gridColumn: 1, gridRow: 1 }}>
                <span style={{ fontSize: 11, width: 50, textAlign: 'right' }}>Item ID:</span>
                <Radio group="po-item-id" value="all" checked={itemId === 'all'} onChange={setItemId}>All</Radio>
                <Radio group="po-item-id" value="select" checked={itemId === 'select'} onChange={setItemId}>Select:</Radio>
                <input style={{ ...S.inp, width: 118 }} value={itemIdText} onChange={e => setItemIdText(e.target.value)} aria-label="Item ID" />
                <button type="button" style={S.lookup} aria-label="Look up item" title="Lookup: the captured company has no item list to look up in this preview">⌕</button>
              </div>
              {/* Item Class sits beside the item rows in the capture, so it is taken out of flow to keep the two rows one line apart. */}
              <div style={{ gridColumn: 2, gridRow: 1, position: 'relative', height: 0 }}>
                <div style={{ position: 'absolute', top: 0, left: 0 }}>
                  <div style={{ fontSize: 11, marginBottom: 4 }}>Item Class:</div>
                  {Object.keys(classes).map(name => (
                    <label key={name} style={S.check}>
                      <input type="checkbox" checked={classes[name]} onChange={e => setClasses({ ...classes, [name]: e.target.checked })} />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, gridColumn: 1, gridRow: 2 }}>
                <span style={{ fontSize: 11, width: 50, textAlign: 'right', whiteSpace: 'nowrap' }}>Item Type:</span>
                <Radio group="po-item-type" value="all" checked={itemType === 'all'} onChange={setItemType}>All</Radio>
                <Radio group="po-item-type" value="from" checked={itemType === 'from'} onChange={setItemType}>From:</Radio>
                <select id="po-type-from" style={{ ...S.inp, width: 92, padding: 0 }} value={typeFrom} onChange={e => setTypeFrom(e.target.value)} aria-label="Item Type From">
                  <option value="">&nbsp;</option>
                </select>
                <label htmlFor="po-type-to" style={{ fontSize: 11 }}>To:</label>
                <select id="po-type-to" style={{ ...S.inp, width: 92, padding: 0 }} value={typeTo} onChange={e => setTypeTo(e.target.value)} aria-label="Item Type To">
                  <option value="">&nbsp;</option>
                </select>
              </div>
            </div>
          </Group>

          <Group title="And items with">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <span style={{ fontSize: 11, width: 60, textAlign: 'right' }}>Vendor ID:</span>
              <Radio group="po-vendor-id" value="all" checked={vendorId === 'all'} onChange={setVendorId}>All</Radio>
              <Radio group="po-vendor-id" value="select" checked={vendorId === 'select'} onChange={setVendorId}>Select:</Radio>
              <input style={{ ...S.inp, width: 118 }} value={vendorText} onChange={e => setVendorText(e.target.value)} aria-label="Vendor ID" />
              <button type="button" style={S.lookup} aria-label="Look up vendor" title="Lookup: the captured company has no vendor list to look up in this preview">⌕</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, width: 60, textAlign: 'right' }}>Buyer ID:</span>
              <Radio group="po-buyer-id" value="all" checked={buyerId === 'all'} onChange={setBuyerId}>All</Radio>
              <Radio group="po-buyer-id" value="select" checked={buyerId === 'select'} onChange={setBuyerId}>Select:</Radio>
              <input style={{ ...S.inp, width: 118 }} value={buyerText} onChange={e => setBuyerText(e.target.value)} aria-label="Buyer ID" />
              <button type="button" style={S.lookup} aria-label="Look up buyer" title="Lookup: the captured company has no buyer list to look up in this preview">⌕</button>
            </div>
          </Group>

          <Group title="Display a list of items">
            <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start', fontSize: 11 }}>
              <div style={{ width: 140 }}>
                <div style={{ marginBottom: 4 }}>Based on:</div>
                <Radio group="po-based-on" value="available" checked={basedOn === 'available'} onChange={setBasedOn}>Quantity Available</Radio>
                <div />
                <Radio group="po-based-on" value="onhand" checked={basedOn === 'onhand'} onChange={setBasedOn}>Quantity On Hand</Radio>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 12 }}>
                  <label htmlFor="po-as-of" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>As of:</label>
                  <input id="po-as-of" type="date" style={{ ...S.inp, width: 120 }} value={asOf} onChange={e => setAsOf(e.target.value)} aria-label="As of" />
                  <button type="button" style={S.lookup} aria-label="Choose as-of date" title={PICKER_TITLE}>▦</button>
                </div>
              </div>
              <div style={{ width: 155 }}>
                <div style={{ marginBottom: 4 }}>And stock status:</div>
                <Radio group="po-stock-status" value="out" checked={stockStatus === 'out'} onChange={setStockStatus}>Out of stock</Radio>
                <div />
                <Radio group="po-stock-status" value="below" checked={stockStatus === 'below'} onChange={setStockStatus}>Below minimum stock</Radio>
                <div />
                <Radio group="po-stock-status" value="atabove" checked={stockStatus === 'atabove'} onChange={setStockStatus}>At or above minimum stock</Radio>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ marginBottom: 4 }}>And set order quantity to:</div>
                <Radio group="po-order-qty" value="greater" checked={orderQty === 'greater'} onChange={setOrderQty} wrap>Greater of reorder quantity and quantity needed to bring to minimum</Radio>
                <div />
                <Radio group="po-order-qty" value="minimum" checked={orderQty === 'minimum'} onChange={setOrderQty} wrap>Bring quantity up to minimum stock</Radio>
                <div />
                <Radio group="po-order-qty" value="reorder" checked={orderQty === 'reorder'} onChange={setOrderQty} wrap>Reorder quantity</Radio>
                <div />
                <Radio group="po-order-qty" value="fill" checked={orderQty === 'fill'} onChange={setOrderQty} wrap>Quantity needed to fill SOs and accepted Proposals only</Radio>
              </div>
            </div>
          </Group>

          {done && <p style={S.note}>The filtered item list is not produced in this preview; nothing is stored.</p>}
        </div>
      </div>
    </section>
  );
}
