import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, TEMPLATE } from '../supabase'
import { useApp } from '../App'
import { ImagePick } from '../components/Art'

const FIELDS = [
  ['po_format', 'PO 格式'], ['main_mark', '正嘜規則（可用 {電腦編號}、{PO}）'], ['side_mark', '側嘜規則'],
  ['packaging_rule', '包裝規則'], ['default_delivery', '預設送貨地點'], ['payment_terms', '付款條件'],
  ['default_tooling_usd', '預設 Tooling USD'], ['default_plate_fee_ntd', '預設版費 NTD'], ['notes', '備註'],
]

export default function Customers() {
  const { ref, reloadRef, me } = useApp()
  const [sel, setSel] = useState(null)
  const [c, setC] = useState(null)
  const [methods, setMethods] = useState([])
  const [recent, setRecent] = useState([])
  const [counts, setCounts] = useState({})
  const [msg, setMsg] = useState('')
  const editable = c && (['manager', 'admin'].includes(me.role) || (me.role === 'sales' && [c.owner_sales_id, c.assist_sales_id].includes(me.id)))

  async function pick(code) {
    setSel(code); setMsg('')
    setC({ ...ref.customers.find(x => x.code === code) })
    const [m, r, n] = await Promise.all([
      supabase.from('customer_ship_methods').select('*').eq('customer_code', code).order('use_count', { ascending: false }),
      supabase.from('orders').select('id, order_no, order_date, logo, qty_total, revenue_usd, status').eq('customer_code', code).order('order_date', { ascending: false }).limit(15),
      supabase.from('orders').select('id', { count: 'exact', head: true }).eq('customer_code', code),
    ])
    setMethods(m.data || []); setRecent(r.data || []); setCounts({ ...counts, [code]: n.count })
  }

  async function save() {
    const { code, updated_at, ...v } = c
    const { error } = await supabase.from('customers').update({ ...v, updated_at: new Date().toISOString() }).eq('code', code)
    setMsg(error ? '儲存失敗：' + error.message : '已儲存，新開的訂單會帶入新設定')
    if (!error) reloadRef()
  }
  async function saveMethod(m, patch) {
    if (patch.is_default) await supabase.from('customer_ship_methods').update({ is_default: false }).eq('customer_code', sel)
    await supabase.from('customer_ship_methods').update(patch).eq('id', m.id); pick(sel)
  }
  async function addMethod() {
    const label = prompt('出貨方式（例：CIF BY SZ DHL Attn: 收件人）'); if (!label) return
    await supabase.from('customer_ship_methods').insert({ customer_code: sel, label }); pick(sel)
  }
  const name = id => { const s = ref.staff.find(x => x.id === id); return s ? `${s.code} ${s.name_en || s.name_zh || ''}` : '—' }

  return (
    <>
      <h1>客戶管理 <small>{ref.customers.length} 個客戶</small></h1>
      <div className="split">
        <div className="card list">
          {ref.customers.map(x => (
            <button key={x.code} className={`row ${sel === x.code ? 'on' : ''}`} onClick={() => pick(x.code)}>
              <b>{x.code}</b><span>{name(x.owner_sales_id)}</span>
            </button>))}
        </div>
        {c && (
          <div>
            <div className="card">
              <h3>{c.code} <small>主責 {name(c.owner_sales_id)}　協助 {name(c.assist_sales_id)}　船務 {name(c.shipping_staff_id)}　訂單 {counts[c.code] ?? ''} 張</small></h3>
              <div className="form">
                {['manager', 'admin'].includes(me.role) && <>
                  <label>主責業務<select value={c.owner_sales_id || ''} onChange={e => setC({ ...c, owner_sales_id: e.target.value || null })}><option value="">—</option>{ref.staff.filter(s => s.role === 'sales').map(s => <option key={s.id} value={s.id}>{s.code} {s.name_en || s.name_zh}</option>)}</select></label>
                  <label>協助業務<select value={c.assist_sales_id || ''} onChange={e => setC({ ...c, assist_sales_id: e.target.value || null })}><option value="">—</option>{ref.staff.filter(s => s.role === 'sales').map(s => <option key={s.id} value={s.id}>{s.code} {s.name_en || s.name_zh}</option>)}</select></label>
                  <label>負責船務<select value={c.shipping_staff_id || ''} onChange={e => setC({ ...c, shipping_staff_id: e.target.value || null })}><option value="">—</option>{ref.staff.filter(s => s.role.startsWith('shipping')).map(s => <option key={s.id} value={s.id}>{s.name_en || s.name_zh}</option>)}</select></label>
                </>}
                <label>預設訂單類型<select value={c.template} disabled={!editable} onChange={e => setC({ ...c, template: e.target.value })}>{Object.entries(TEMPLATE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <label>慣用工廠<select value={c.default_factory || ''} disabled={!editable} onChange={e => setC({ ...c, default_factory: e.target.value })}>{ref.factories.map(f => <option key={f.code} value={f.code}>{f.code} {f.name || ''}</option>)}</select></label>
                <label className="wide">預設正嘜圖片（開單時自動帶入，例如 362 的 RUSTO 箱嘜標籤）
                  <ImagePick path={c.main_mark_image} disabled={!editable} folder={`marks/${c.code}`} label="上傳正嘜圖" onChange={p => setC({ ...c, main_mark_image: p })} />
                </label>
                {FIELDS.map(([k, l]) => (
                  <label key={k} className="wide">{l}<textarea rows={k === 'notes' || k.includes('mark') ? 2 : 1} disabled={!editable} value={c[k] ?? ''} onChange={e => setC({ ...c, [k]: e.target.value })} /></label>))}
              </div>
              {editable && <button className="primary" onClick={save}>儲存客戶設定</button>} {msg && <span className="hint">{msg}</span>}
            </div>
            <div className="card">
              <h3>常用出貨方式 <small>開單時預設帶入「預設」那一筆</small></h3>
              <table className="tbl"><tbody>{methods.map(m => (
                <tr key={m.id}><td>{m.label}</td><td className="num">{m.use_count} 次</td>
                  <td>{m.is_default ? <b>預設</b> : editable && <button className="link" onClick={() => saveMethod(m, { is_default: true })}>設為預設</button>}</td></tr>))}</tbody></table>
              {editable && <button onClick={addMethod}>＋ 新增出貨方式</button>}
            </div>
            <div className="card">
              <h3>最近訂單</h3>
              <table className="tbl"><tbody>{recent.map(r => (
                <tr key={r.id}><td><Link to={`/orders/${r.id}`}>{r.order_no}</Link></td><td>{r.order_date}</td><td className="clip">{r.logo}</td>
                  <td><Link to={`/orders/new?copy=${r.id}`}>複製</Link></td></tr>))}</tbody></table>
            </div>
          </div>)}
      </div>
    </>
  )
}
