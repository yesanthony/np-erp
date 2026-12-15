import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, STATUS, OPEN_STATUS, today, fmt, originalPdfUrl, originalDocxUrl } from '../supabase'
import DocxView from '../components/DocxView'
import { useApp } from '../App'
import { exportOrdersExcel } from '../lib/exporters'
import OrderPaper, { loadOrderBundle } from '../components/OrderPaper'

const PAGE = 50
const COLS = 'id, order_no, customer_code, factory_code, sales_code, order_date, due_date, customer_po, logo, qty_total, revenue_usd, status, is_legacy, reorder_of'

export default function Orders() {
  const { ref } = useApp()
  const nav = useNavigate()
  const saved = JSON.parse(sessionStorage.getItem('orderFilter') || '{}')
  const [f, setF] = useState({ q: '', customer: '', sales: '', factory: '', status: 'open', from: '', to: '', ...saved })
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState([])
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [pv, setPv] = useState(null)   // 右側預覽
  const [pvMode, setPvMode] = useState('original')
  const t = today()

  async function preview(id) {
    if (pv?.o?.id === id) return setPv(null)
    setPv({ loading: true, o: { id } })
    const b = await loadOrderBundle(id)
    b.docx = b.o?.is_legacy ? await originalDocxUrl(b.o.order_no) : null
    b.pdf = b.o?.is_legacy && !b.docx ? await originalPdfUrl(b.o.order_no) : null
    setPv(b)
  }

  function query(cols, opts) {
    let q = supabase.from('orders').select(cols, opts)
    if (f.customer) q = q.eq('customer_code', f.customer)
    if (f.sales) q = q.eq('sales_code', f.sales)
    if (f.factory) q = q.eq('factory_code', f.factory)
    if (f.status === 'open') q = q.in('status', OPEN_STATUS)
    else if (f.status === 'overdue') q = q.in('status', OPEN_STATUS).lt('due_date', t)
    else if (f.status) q = q.eq('status', f.status)
    if (f.from) q = q.gte('order_date', f.from)
    if (f.to) q = q.lte('order_date', f.to)
    if (f.q) {
      const s = f.q.replace(/[%,()]/g, ' ').trim()
      q = q.or(`order_no.ilike.%${s}%,logo.ilike.%${s}%,customer_po.ilike.%${s}%,legacy_text.ilike.%${s}%`)
    }
    return q.order('order_date', { ascending: false }).order('order_no', { ascending: false })
  }

  async function load(p = 0) {
    setBusy(true)
    sessionStorage.setItem('orderFilter', JSON.stringify(f))
    const { data, count } = await query(COLS, { count: 'exact' }).range(p * PAGE, p * PAGE + PAGE - 1)
    setRows(data || []); setCount(count || 0); setPage(p); setBusy(false)
  }
  useEffect(() => { load(0) }, [f.customer, f.sales, f.factory, f.status, f.from, f.to])

  async function exportExcel() {
    const all = []
    for (let p = 0; ; p++) {
      const { data } = await query(COLS).range(p * 1000, p * 1000 + 999)
      all.push(...(data || [])); if (!data || data.length < 1000) break
    }
    exportOrdersExcel(all)
  }

  const set = k => e => setF({ ...f, [k]: e.target.value })
  return (
    <>
      <h1>訂單管理 <small>共 {fmt(count, 0)} 張</small></h1>
      <div className="filters card">
        <input placeholder="搜尋：電腦編號、LOGO、PO、訂單內文…" value={f.q} onChange={set('q')} onKeyDown={e => e.key === 'Enter' && load(0)} className="grow" />
        <select value={f.customer} onChange={set('customer')}><option value="">全部客戶</option>{ref.customers.map(c => <option key={c.code}>{c.code}</option>)}</select>
        <select value={f.sales} onChange={set('sales')}><option value="">全部業務</option>{ref.staff.filter(s => s.role === 'sales').map(s => <option key={s.code} value={s.code}>{s.code} {s.name_en || s.name_zh}</option>)}</select>
        <select value={f.factory} onChange={set('factory')}><option value="">全部工廠</option>{ref.factories.map(x => <option key={x.code} value={x.code}>{x.code} {x.name || ''}</option>)}</select>
        <select value={f.status} onChange={set('status')}>
          <option value="open">未完成（全部）</option><option value="overdue">逾期</option><option value="">全部狀態</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="inline">下單日 <input type="date" value={f.from} onChange={set('from')} /> ~ <input type="date" value={f.to} onChange={set('to')} /></label>
        <button onClick={() => load(0)}>搜尋</button>
        <button onClick={exportExcel}>匯出 Excel</button>
      </div>
      <div className={pv ? 'withpv' : ''}>
      <div className="card">
        <p className="hint">點一下訂單可在右側預覽訂購單，點兩下或點電腦編號開啟完整頁面。</p>
        <table className="tbl hover">
          <thead><tr><th>電腦編號</th><th>下單日</th><th>交期</th><th>客戶</th><th>業務</th><th>LOGO / 品名</th><th>PO</th><th className="num">數量</th><th className="num">營業額 USD</th><th>狀態</th></tr></thead>
          <tbody>{rows.map(r => {
            const late = OPEN_STATUS.includes(r.status) && r.due_date && r.due_date < t
            return (
              <tr key={r.id} className={`${late ? 'overdue' : ''} ${pv?.o?.id === r.id ? 'sel' : ''}`} onClick={() => preview(r.id)} onDoubleClick={() => nav(`/orders/${r.id}`)}>
                <td><Link to={`/orders/${r.id}`}>{r.order_no}</Link>{r.reorder_of && <span className="tag">續</span>}</td>
                <td>{r.order_date}</td><td>{r.due_date || '—'}</td><td>{r.customer_code}</td><td>{r.sales_code}</td>
                <td className="clip">{r.logo}</td><td className="clip">{r.customer_po}</td>
                <td className="num">{fmt(r.qty_total, 0)}</td><td className="num">{fmt(r.revenue_usd)}</td>
                <td>{STATUS[r.status]}</td>
              </tr>)
          })}</tbody>
        </table>
        {busy && <p className="hint">載入中…</p>}
        <div className="pager">
          <button disabled={page === 0} onClick={() => load(page - 1)}>上一頁</button>
          <span>第 {page + 1} / {Math.max(1, Math.ceil(count / PAGE))} 頁</span>
          <button disabled={(page + 1) * PAGE >= count} onClick={() => load(page + 1)}>下一頁</button>
        </div>
      </div>
      {pv && (
        <div className="pv card">
          <div className="pvbar">
            <b>{pv.o?.order_no}</b>
            <select value={pv.docx || pv.pdf ? pvMode : (pvMode === 'original' ? 'internal' : pvMode)} onChange={e => setPvMode(e.target.value)}>{(pv.docx || pv.pdf) && <option value="original">原始 Word</option>}<option value="internal">完整版</option><option value="factory">工廠版</option></select>
            {pv.o?.order_no && <Link to={`/orders/${pv.o.id}`}><button>開啟</button></Link>}
            {pv.o?.order_no && <Link to={`/orders/new?copy=${pv.o.id}`}><button>複製</button></Link>}
            <button onClick={() => setPv(null)}>✕</button>
          </div>
          {pv.loading ? <p className="hint">載入中…</p> : <div className="pvbody">{pv.docx && pvMode === 'original' ? <DocxView url={pv.docx} height="72vh" /> : pv.pdf && pvMode === 'original' ? <iframe className="pdf" src={pv.pdf} title="原稿" /> : <OrderPaper d={pv} refData={ref} mode={pvMode === 'original' ? 'internal' : pvMode} />}</div>}
        </div>)}
      </div>
    </>
  )
}
