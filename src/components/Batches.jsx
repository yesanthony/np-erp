import { fmt } from '../supabase'

/* 交貨日期／分批出貨
   batch = { id?, planned_date, ship_method, destination, item_qty: { 款式: 數量 }, qty, date_note, actual_date? } */

export const variantsOf = items => [...new Set(items.map(i => (i.description || '').trim()).filter(Boolean))]
export const batchQty = (b, variants) => variants.length ? variants.reduce((s, v) => s + (Number(b.item_qty?.[v]) || 0), 0) : (Number(b.qty) || 0)

export function BatchEditor({ batches, onChange, items, qtyTotal, methods = [] }) {
  const variants = [...new Set([...variantsOf(items), ...batches.flatMap(b => Object.keys(b.item_qty || {}))])]
  const set = (i, patch) => onChange(batches.map((b, j) => j === i ? { ...b, ...patch } : b))
  const setV = (i, v, val) => set(i, { item_qty: { ...(batches[i].item_qty || {}), [v]: val } })
  const add = () => {
    const last = batches.at(-1) || {}
    onChange([...batches, { planned_date: '', ship_method: last.ship_method || '', destination: last.destination || '', item_qty: {}, qty: '' }])
  }
  const del = i => onChange(batches.filter((_, j) => j !== i))

  // 檢查：每個款式各批加總 = 品項數量
  const warns = []
  if (batches.length > 1 || variants.length) {
    for (const v of variantsOf(items)) {
      const need = items.filter(x => (x.description || '').trim() === v).reduce((s, x) => s + (Number(x.qty) || 0), 0)
      const got = batches.reduce((s, b) => s + (Number(b.item_qty?.[v]) || 0), 0)
      if (batches.length > 1 && got !== need) warns.push(`「${v}」各批合計 ${got}，品項數量是 ${need}`)
    }
    const tot = batches.reduce((s, b) => s + batchQty(b, variants), 0)
    if (batches.length > 1 && qtyTotal && tot !== Number(qtyTotal)) warns.push(`各批合計 ${tot}，製作數量是 ${qtyTotal}`)
  }

  return (
    <div>
      <table className="tbl edit batches">
        <thead><tr>
          <th>批</th><th>交貨日期</th><th>出貨方式</th><th>送貨地點</th>
          {variants.length ? variants.map(v => <th key={v} className="num">{v}</th>) : <th className="num">數量</th>}
          <th className="num">小計</th><th></th>
        </tr></thead>
        <tbody>{batches.map((b, i) => (
          <tr key={i} className={b.actual_date ? 'shipped' : ''}>
            <td>{i + 1}</td>
            <td><input type="date" value={b.planned_date || ''} disabled={!!b.actual_date} onChange={e => set(i, { planned_date: e.target.value })} />
              {b.date_note && <div className="hint">{b.date_note}</div>}</td>
            <td><input list="bmethods" value={b.ship_method || ''} onChange={e => set(i, { ship_method: e.target.value })} placeholder="香港空運" /></td>
            <td><input value={b.destination || ''} onChange={e => set(i, { destination: e.target.value })} placeholder="深圳儒將" /></td>
            {variants.length
              ? variants.map(v => <td key={v}><input type="number" className="num" value={b.item_qty?.[v] ?? ''} onChange={e => setV(i, v, e.target.value)} /></td>)
              : <td><input type="number" className="num" value={b.qty ?? ''} placeholder={batches.length === 1 ? qtyTotal || '' : ''} onChange={e => set(i, { qty: e.target.value })} /></td>}
            <td className="num"><b>{fmt(batchQty(b, variants) || (batches.length === 1 ? qtyTotal : 0), 0)}</b></td>
            <td>{b.actual_date ? <span className="tag">已出貨 {b.actual_date.slice(5)}</span> : batches.length > 1 && <button className="link danger" onClick={() => del(i)}>刪除</button>}</td>
          </tr>))}</tbody>
      </table>
      <datalist id="bmethods">{['香港空運', '香港海運', '深圳儒將', '中山弘力笙（併貨）', '送緯茂', ...methods].map(m => <option key={m} value={m} />)}</datalist>
      <div className="batchbar">
        <button onClick={add}>＋ 加一批交期</button>
        <span className="hint">一個交期填一列就好；分批出貨時每批一列，{variants.length ? '依款式填數量' : '填各批數量'}，系統會自動加總檢查。</span>
      </div>
      {warns.map(w => <p key={w} className="warn">⚠ {w}</p>)}
    </div>
  )
}

/* 訂購單上的「交貨日期」格：多批時畫成小表格（同原本 Word 的樣子） */
export function BatchCell({ batches = [], items = [], delivery, qtyTotal }) {
  const fmtD = d => d ? d.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1 $2$3') : ''
  const list = batches.filter(b => b.planned_date || b.ship_method)
  if (list.length <= 1) {
    const b = list[0] || {}
    return <>{b.date_note || fmtD(b.planned_date)}　{b.ship_method || ''}{b.destination && b.destination !== b.ship_method ? ` ${b.destination}` : ''}{!list.length && delivery}</>
  }
  const all = [...new Set([...variantsOf(items), ...list.flatMap(b => Object.keys(b.item_qty || {}))])]
  const variants = all.filter(v => list.some(b => Number(b.item_qty?.[v])))
  return (
    <table className="duetbl"><tbody>
      {variants.length > 0 && <tr><td></td><td></td>{variants.map(v => <th key={v}>{v}</th>)}</tr>}
      {list.map((b, i) => (
        <tr key={i}>
          <td><b>{b.date_note || fmtD(b.planned_date)}</b>　{b.ship_method}{b.destination && !String(b.ship_method || '').includes(b.destination) ? ` ${b.destination}` : ''}</td>
          <td>(共{fmt(batchQty(b, variants) || b.qty, 0)})</td>
          {variants.map(v => <td key={v}>{fmt(b.item_qty?.[v], 0)}</td>)}
        </tr>))}
    </tbody></table>
  )
}
