import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, OPEN_STATUS, STATUS, today, addDays, fmt } from '../supabase'
import { useApp } from '../App'

export default function Dashboard() {
  const { ref, office } = useApp()
  const [rows, setRows] = useState(null)
  const [changes, setChanges] = useState([])
  const t = today()
  const days = Number(ref.settings.remind_days || 3)

  useEffect(() => {
    ;(async () => {
      const { data } = await supabase.rpc('shipping_board', { p_from: null, p_to: addDays(t, 30) })
      setRows((data || []).filter(r => !r.actual_date && OPEN_STATUS.includes(r.status)))
      if (office) {
        const { data: ch } = await supabase.from('order_changes')
          .select('id, changed_at, field, old_value, new_value, table_name, order_id, orders(order_no), staff:changed_by(name_zh,name_en)')
          .gte('changed_at', addDays(t, -7)).order('changed_at', { ascending: false }).limit(30)
        setChanges(ch || [])
      }
    })()
  }, [])

  if (!rows) return <p>載入中…</p>
  const overdue = rows.filter(r => r.planned_date && r.planned_date < t)
  const todayRows = rows.filter(r => r.planned_date === t)
  const soon = rows.filter(r => r.planned_date > t && r.planned_date <= addDays(t, days))
  const later = rows.filter(r => r.planned_date > addDays(t, days))
  const noDate = rows.filter(r => !r.planned_date)

  return (
    <>
      <h1>Dashboard <small>{t}</small></h1>
      <div className="kpis">
        <Kpi n={overdue.length} label="逾期未出貨" cls="red" />
        <Kpi n={todayRows.length} label="今日出貨" cls="amber" />
        <Kpi n={soon.length} label={`${days} 天內出貨`} cls="blue" />
        <Kpi n={later.length} label="30 天內其他" />
        <Kpi n={noDate.length} label="未填交期" />
      </div>
      <Section title="逾期未出貨" rows={overdue} red office={office} />
      <Section title="今日出貨" rows={todayRows} office={office} />
      <Section title={`即將出貨（${days} 天內）`} rows={soon} office={office} />
      <Section title="未填交期" rows={noDate} office={office} />
      {office && changes.length > 0 && (
        <div className="card">
          <h3>最近 7 天訂單異動</h3>
          <table className="tbl"><thead><tr><th>時間</th><th>訂單</th><th>誰</th><th>欄位</th><th>改前</th><th>改後</th></tr></thead>
            <tbody>{changes.map(c => (
              <tr key={c.id}>
                <td>{new Date(c.changed_at).toLocaleString('zh-TW', { hour12: false })}</td>
                <td><Link to={`/orders/${c.order_id}`}>{c.orders?.order_no}</Link></td>
                <td>{c.staff?.name_zh || c.staff?.name_en}</td>
                <td>{label(c.field)}</td>
                <td className="clip">{c.old_value}</td><td className="clip">{c.new_value}</td>
              </tr>))}</tbody></table>
        </div>)}
    </>
  )
}

const FIELD = { qty_total: '數量', due_date: '交期', status: '狀態', customer_po: 'PO', logo: 'LOGO', revenue_usd: '營業額', factory_total: '工廠金額', ship_terms: '出貨方式', planned_date: '預計出貨', actual_date: '實際出貨', qty: '數量', delivery: '送貨地點' }
const label = f => FIELD[f] || f

function Kpi({ n, label, cls = '' }) {
  return <div className={`kpi ${cls}`}><b>{n}</b><span>{label}</span></div>
}

function Section({ title, rows, red, office }) {
  if (!rows.length) return null
  return (
    <div className="card">
      <h3>{title}（{rows.length}）</h3>
      <table className="tbl">
        <thead><tr><th>預計出貨</th><th>電腦編號</th><th>客戶</th><th>LOGO / 品名</th><th>數量</th><th>出貨方式</th><th>送貨地點</th><th>狀態</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={(r.shipment_id || '') + r.order_id} className={red ? 'overdue' : ''}>
            <td>{r.planned_date || '—'}</td>
            <td>{office ? <Link to={`/orders/${r.order_id}`}>{r.order_no}</Link> : r.order_no}</td>
            <td>{r.customer_code}</td>
            <td className="clip">{r.logo}</td>
            <td className="num">{fmt(r.qty ?? r.qty_total, 0)}</td>
            <td className="clip">{r.ship_method || r.ship_terms}</td>
            <td className="clip">{r.destination || r.delivery}</td>
            <td>{STATUS[r.status]}</td>
          </tr>))}</tbody>
      </table>
    </div>
  )
}
