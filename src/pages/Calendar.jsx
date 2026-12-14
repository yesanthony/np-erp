import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, today, OPEN_STATUS } from '../supabase'
import { useApp } from '../App'
import { exportShippingExcel } from '../lib/exporters'

export default function Calendar() {
  const { office } = useApp()
  const t = today()
  const [ym, setYm] = useState(t.slice(0, 7))
  const [rows, setRows] = useState([])
  const [customer, setCustomer] = useState('')

  const first = new Date(ym + '-01T00:00:00Z')
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0))
  const from = ym + '-01', to = last.toISOString().slice(0, 10)

  useEffect(() => {
    supabase.rpc('shipping_board', { p_from: from, p_to: to }).then(({ data }) => setRows(data || []))
  }, [ym])

  const shown = rows.filter(r => !customer || r.customer_code === customer)
  const byDay = {}
  shown.forEach(r => { (byDay[r.planned_date] ||= []).push(r) })
  const lead = (first.getUTCDay() + 6) % 7
  const cells = [...Array(lead).fill(null), ...Array.from({ length: last.getUTCDate() }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`)]
  const move = n => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + n); setYm(d.toISOString().slice(0, 7)) }
  const customers = [...new Set(rows.map(r => r.customer_code))].sort()

  return (
    <>
      <div className="titlebar">
        <h1>出貨行事曆 <small>{ym}</small></h1>
        <div className="btns">
          <button onClick={() => move(-1)}>◀ 上個月</button><button onClick={() => setYm(t.slice(0, 7))}>本月</button><button onClick={() => move(1)}>下個月 ▶</button>
          <select value={customer} onChange={e => setCustomer(e.target.value)}><option value="">全部客戶</option>{customers.map(c => <option key={c}>{c}</option>)}</select>
          <button onClick={() => exportShippingExcel(shown, ym)}>匯出出貨表 Excel</button>
        </div>
      </div>
      <div className="cal">
        {['一', '二', '三', '四', '五', '六', '日'].map(w => <div key={w} className="calh">{w}</div>)}
        {cells.map((d, i) => (
          <div key={i} className={`calc ${d === t ? 'today' : ''} ${!d ? 'blank' : ''}`}>
            {d && <div className="cald">{Number(d.slice(8))}</div>}
            {d && (byDay[d] || []).map(r => {
              const done = r.actual_date || !OPEN_STATUS.includes(r.status)
              const late = !done && d < t
              const txt = `${r.customer_code} ${r.order_no.split('-').slice(-2).join('-')}`
              return (
                <div key={(r.shipment_id || '') + r.order_id} className={`ev ${done ? 'done' : ''} ${late ? 'late' : ''}`} title={`${r.order_no}\n${r.logo || ''}\n${r.ship_method || r.ship_terms || ''}`}>
                  {office ? <Link to={`/orders/${r.order_id}`}>{txt}</Link> : txt}
                </div>)
            })}
          </div>))}
      </div>
      <p className="hint">紅色：逾期未出貨　灰色：已出貨或結案</p>
    </>
  )
}
