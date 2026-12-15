import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, today, addDays, OPEN_STATUS, STATUS, fmt } from '../supabase'
import { useApp } from '../App'
import { exportShippingExcel } from '../lib/exporters'

const WD = ['一', '二', '三', '四', '五', '六']
const dow = d => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7      // 一=0 … 日=6
const satOf = d => (dow(d) === 6 ? addDays(d, -1) : d)                  // 週日併到週六
const mondayOf = d => addDays(d, -dow(d))

function kind(r, t) {
  if (r.actual_date || !OPEN_STATUS.includes(r.status)) return 'done'
  if (r.planned_date < t) return 'late'
  if (r.planned_date === t) return 'today'
  if (r.planned_date <= addDays(t, 3)) return 'soon'
  return 'plan'
}
const KIND = { late: '逾期', today: '今日', soon: '3 天內', plan: '已排程', done: '已出貨 / 結案' }

export default function Calendar() {
  const { office } = useApp()
  const t = today()
  const [view, setView] = useState('month')
  const [anchor, setAnchor] = useState(t)          // 月檢視：該月任一天；週檢視：該週任一天
  const [rows, setRows] = useState([])
  const [customer, setCustomer] = useState('')
  const [hideDone, setHideDone] = useState(false)
  const [day, setDay] = useState(null)

  const ym = anchor.slice(0, 7)
  const range = useMemo(() => {
    if (view === 'week') { const m = mondayOf(anchor); return [m, addDays(m, 6)] }
    const first = ym + '-01'
    const last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10)
    return [mondayOf(first), addDays(mondayOf(last), 6)]
  }, [view, anchor])

  useEffect(() => {
    supabase.rpc('shipping_board', { p_from: range[0], p_to: range[1] }).then(({ data }) => setRows(data || []))
  }, [range[0], range[1]])

  const shown = rows.filter(r => r.planned_date && (!customer || r.customer_code === customer) && (!hideDone || kind(r, t) !== 'done'))
  const byDay = {}
  shown.forEach(r => { (byDay[satOf(r.planned_date)] ||= []).push(r) })
  Object.values(byDay).forEach(l => l.sort((a, b) => ['late', 'today', 'soon', 'plan', 'done'].indexOf(kind(a, t)) - ['late', 'today', 'soon', 'plan', 'done'].indexOf(kind(b, t))))
  const customers = [...new Set(rows.map(r => r.customer_code))].sort()

  const inMonth = shown.filter(r => r.planned_date.startsWith(ym))
  const stat = k => (view === 'month' ? inMonth : shown).filter(r => kind(r, t) === k).length
  const weekStart = mondayOf(t)
  const thisWeek = rows.filter(r => r.planned_date >= weekStart && r.planned_date <= addDays(weekStart, 6) && kind(r, t) !== 'done').length

  const weeks = []
  for (let w = range[0]; w <= range[1]; w = addDays(w, 7)) weeks.push(Array.from({ length: 6 }, (_, i) => addDays(w, i)))

  function move(n) {
    if (view === 'week') return setAnchor(addDays(anchor, 7 * n))
    const d = new Date(ym + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); setAnchor(d.toISOString().slice(0, 10))
  }
  const title = view === 'week'
    ? `${range[0].slice(5).replace('-', '/')} – ${addDays(range[0], 5).slice(5).replace('-', '/')}`
    : `${ym.slice(0, 4)} 年 ${+ym.slice(5)} 月`

  return (
    <div className="calpage">
      <div className="calhead">
        <div className="calnav">
          <button className="icon" onClick={() => move(-1)}>‹</button>
          <h1>{title}</h1>
          <button className="icon" onClick={() => move(1)}>›</button>
          <button onClick={() => setAnchor(t)}>今天</button>
        </div>
        <div className="btns">
          <div className="seg big">
            <button className={view === 'month' ? 'on' : ''} onClick={() => setView('month')}>月</button>
            <button className={view === 'week' ? 'on' : ''} onClick={() => setView('week')}>週</button>
          </div>
          <select value={customer} onChange={e => setCustomer(e.target.value)}><option value="">全部客戶</option>{customers.map(c => <option key={c}>{c}</option>)}</select>
          <label className="inline chk"><input type="checkbox" checked={hideDone} onChange={e => setHideDone(e.target.checked)} />隱藏已出貨</label>
          <button onClick={() => exportShippingExcel(shown, view === 'week' ? range[0] : ym)}>匯出出貨表</button>
        </div>
      </div>

      <div className="calstats">
        <Stat cls="late" n={stat('late')} label="逾期未出貨" />
        <Stat cls="today" n={stat('today')} label="今日出貨" />
        <Stat cls="soon" n={stat('soon')} label="3 天內" />
        <Stat cls="plan" n={stat('plan')} label="已排程" />
        <Stat cls="done" n={stat('done')} label="已出貨 / 結案" />
        <Stat cls="week" n={thisWeek} label="本週待出貨" />
      </div>

      <div className={`calwrap ${day ? 'withday' : ''}`}>
        <div className={`calgrid ${view}`}>
          {WD.map((w, i) => <div key={w} className="calwd">週{w}{i === 5 && <small>（含週日）</small>}</div>)}
          {weeks.flat().map(d => {
            const list = byDay[d] || []
            const out = view === 'month' && !d.startsWith(ym)
            const max = view === 'week' ? 99 : 3
            const late = list.some(r => kind(r, t) === 'late')
            return (
              <div key={d} className={`calday ${out ? 'out' : ''} ${d === t || (dow(t) === 6 && d === satOf(t)) ? 'today' : ''} ${day === d ? 'sel' : ''}`} onClick={() => setDay(day === d ? null : d)}>
                <div className="calnum">
                  <span>{view === 'week' ? `${+d.slice(5, 7)}/${+d.slice(8)}` : +d.slice(8)}</span>
                  {list.length > 0 && <b className={`cnt ${late ? 'late' : ''}`}>{list.length}</b>}
                </div>
                {list.slice(0, max).map(r => (
                  <div key={(r.shipment_id || '') + r.order_id} className={`chip ${kind(r, t)}`} title={`${r.order_no}\n${r.logo || ''}\n${r.ship_method || r.ship_terms || ''}`}>
                    <b>{r.customer_code}</b><span>{r.order_no.split('-').slice(2).join('-').slice(4)}</span>
                    {view === 'week' && <em>{fmt(r.qty ?? r.qty_total, 0)} pcs · {(r.destination || r.delivery || '').split('\n')[0]}</em>}
                    {dow(r.planned_date) === 6 && <i>日</i>}
                  </div>))}
                {list.length > max && <div className="more">＋{list.length - max} 張</div>}
              </div>)
          })}
        </div>

        {day && (
          <aside className="dayside">
            <div className="dayhead">
              <div><b>{+day.slice(5, 7)} 月 {+day.slice(8)} 日（週{WD[dow(day)]}{dow(day) === 5 ? '＋週日' : ''}）</b><span>{(byDay[day] || []).length} 筆出貨</span></div>
              <button className="icon" onClick={() => setDay(null)}>✕</button>
            </div>
            {(byDay[day] || []).length === 0 && <p className="hint">這天沒有排出貨。</p>}
            {(byDay[day] || []).map(r => (
              <div key={(r.shipment_id || '') + r.order_id} className={`daycard ${kind(r, t)}`}>
                <div className="dc1">
                  {office ? <Link to={`/orders/${r.order_id}`}>{r.order_no}</Link> : <b>{r.order_no}</b>}
                  <span className={`pill ${kind(r, t)}`}>{r.actual_date ? `已出貨 ${r.actual_date.slice(5)}` : KIND[kind(r, t)]}</span>
                </div>
                <div className="dc2">{r.logo}</div>
                <div className="dc3">
                  <span>📦 {fmt(r.qty ?? r.qty_total, 0)} pcs</span>
                  <span>🚚 {(r.ship_method || r.ship_terms || '—').split('\n')[0]}</span>
                  <span>📍 {(r.destination || r.delivery || '—').split('\n')[0]}</span>
                  {r.tracking_no && <span>🔎 {r.tracking_no}</span>}
                </div>
                <div className="dc4">{STATUS[r.status]}{r.batch_no > 1 ? ` · 第 ${r.batch_no} 批` : ''}{dow(r.planned_date) === 6 ? ' · 週日' : ''}</div>
              </div>))}
          </aside>)}
      </div>
      <div className="legend">{Object.entries(KIND).map(([k, v]) => <span key={k}><i className={`dot ${k}`} />{v}</span>)}<span className="hint">點日期可看當天所有出貨</span></div>
    </div>
  )
}

function Stat({ n, label, cls }) {
  return <div className={`cstat ${cls}`}><b>{n}</b><span>{label}</span></div>
}
