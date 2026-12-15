import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase, STATUS, TEMPLATE, fmt, today, originalPdfUrl, originalDocxUrl } from '../supabase'
import DocxView from '../components/DocxView'
import { useApp } from '../App'
import { exportOrderWord } from '../lib/exporters'
import OrderPaper from '../components/OrderPaper'
import { paperToPdf } from '../lib/pdf'
import { saveAs } from 'file-saver'

export default function OrderView() {
  const { id } = useParams()
  const { me, ref } = useApp()
  const [d, setD] = useState(null)
  const [mode, setMode] = useState('internal')
  const [tab, setTab] = useState('ship')
  const [pdfUrl, setPdfUrl] = useState(null)
  const [docxUrl, setDocxUrl] = useState(null)
  const [gen, setGen] = useState('')

  // 產生訂購單 PDF：存進這張訂單的附件，同時下載
  async function makePdf() {
    setGen('產生中…')
    try {
      const el = document.querySelector('.main .paper')
      const blob = await paperToPdf(el)
      const name = `${d.o.order_no}${mode === 'factory' ? '_工廠版' : ''}.pdf`
      const path = `${d.o.order_no}/訂購單/${name}`
      const { error } = await supabase.storage.from('attachments').upload(path, blob, { upsert: true, contentType: 'application/pdf' })
      if (error) throw error
      if (!d.files.some(f => f.storage_path === path))
        await supabase.from('attachments').insert({ order_id: d.o.id, kind: 'order_pdf', storage_path: path, file_name: name })
      saveAs(blob, name)
      setGen('已存進附件並下載'); load()
    } catch (e) { setGen('產生失敗：' + e.message) }
  }

  async function load() {
    const [o, it, ch, sh, at, lg, mg] = await Promise.all([
      supabase.from('orders').select('*').eq('id', id).single(),
      supabase.from('order_items').select('*').eq('order_id', id).order('line_no'),
      supabase.from('order_charges').select('*').eq('order_id', id),
      supabase.from('shipments').select('*').eq('order_id', id).order('batch_no'),
      supabase.from('attachments').select('*').eq('order_id', id).order('created_at'),
      supabase.from('order_changes').select('*, staff:changed_by(name_zh,name_en)').eq('order_id', id).order('changed_at', { ascending: false }).limit(100),
      me.can_see_margin ? supabase.from('order_margin').select('*').eq('id', id).maybeSingle() : Promise.resolve({ data: null }),
    ])
    let children = [], parent = null
    if (o.data) {
      const { data: kids } = await supabase.from('orders').select('id, order_no, template, logo').eq('parent_order_id', id)
      children = kids || []
      if (o.data.parent_order_id) parent = (await supabase.from('orders').select('id, order_no').eq('id', o.data.parent_order_id).single()).data
    }
    const wurl = o.data ? await originalDocxUrl(o.data.order_no) : null
    const purl = !wurl && o.data ? await originalPdfUrl(o.data.order_no) : null
    setDocxUrl(wurl); setPdfUrl(purl)
    if ((wurl || purl) && o.data.is_legacy) setMode('original')
    setD({ o: o.data, items: it.data || [], charges: ch.data || [], ships: sh.data || [], files: at.data || [], log: lg.data || [], margin: mg.data, children, parent })
  }
  useEffect(() => { load() }, [id])

  if (!d) return <p>載入中…</p>
  if (!d.o) return <p>找不到這張訂單。</p>
  const { o } = d
  const sales = ref.staff.find(s => s.code === o.sales_code)
  const cust = ref.customers.find(c => c.code === o.customer_code)
  const shipStaff = ref.staff.find(s => s.id === cust?.shipping_staff_id)
  const fac = ref.factories.find(f => f.code === o.factory_code)
  const late = ['ordered', 'in_production', 'ready', 'partial_shipped'].includes(o.status) && o.due_date && o.due_date < today()

  return (
    <>
      <div className="titlebar no-print">
        <h1>{o.order_no} <span className={`badge s-${o.status}`}>{STATUS[o.status]}</span>{late && <span className="badge s-late">逾期</span>}</h1>
        <div className="btns">
          <Link to={`/orders/${id}/edit`}><button>修改</button></Link>
          <Link to={`/orders/new?copy=${id}`}><button>複製成新訂單</button></Link>
          <select value={mode} onChange={e => setMode(e.target.value)}>
            {(docxUrl || pdfUrl) && <option value="original">原始 Word（含圖稿）</option>}
            <option value="internal">完整版（製作單＋訂購單）</option>
            <option value="factory">工廠版（只有訂購單，不含售價）</option>
          </select>
          {mode === 'original' && docxUrl ? <a href={docxUrl} download={`${o.order_no}.docx`}><button className="primary">下載原始 Word</button></a> : mode === 'original' && pdfUrl ? <a href={pdfUrl} target="_blank" rel="noreferrer"><button>開新視窗 / 列印原稿</button></a> : <><button className="primary" onClick={makePdf}>產生 PDF</button><button onClick={() => window.print()}>列印</button></>}
          <button onClick={() => exportOrderWord({ ...d, sales, shipStaff, fac, mode })}>下載 Word</button>
        </div>
      </div>
      {(d.parent || d.children.length > 0 || o.reorder_of) && (
        <p className="hint no-print">
          {d.parent && <>主單：<Link to={`/orders/${d.parent.id}`}>{d.parent.order_no}</Link>　</>}
          {d.children.map(c => <span key={c.id}>子單：<Link to={`/orders/${c.id}`}>{c.order_no}</Link>（{TEMPLATE[c.template]}）　</span>)}
          {o.reorder_of && <>續訂舊單：<ReorderLink no={o.reorder_of} /></>}
        </p>)}
      {gen && <p className="hint no-print">{gen}</p>}
      {d.margin && <p className="hint no-print">毛利（匯率 {ref.settings.usd_twd}）：營業額 USD {fmt(d.margin.revenue_usd)}　成本 USD {fmt(d.margin.cost_usd)}　<b>毛利 {d.margin.margin_pct ?? '—'}%</b></p>}

      {mode === 'original' && docxUrl ? <DocxView url={docxUrl} /> : mode === 'original' && pdfUrl ? <iframe className="pdf big" src={pdfUrl} title="原稿" /> : <OrderPaper d={d} refData={ref} mode={mode} margin={d.margin} />}

      <div className="tabs no-print">
        <button className={tab === 'ship' ? 'on' : ''} onClick={() => setTab('ship')}>出貨（{d.ships.length}）</button>
        <button className={tab === 'files' ? 'on' : ''} onClick={() => setTab('files')}>附件（{d.files.length}）</button>
        <button className={tab === 'log' ? 'on' : ''} onClick={() => setTab('log')}>異動紀錄（{d.log.length}）</button>
        {o.legacy_text && <button className={tab === 'legacy' ? 'on' : ''} onClick={() => setTab('legacy')}>原始 Word 內容</button>}
      </div>
      <div className="no-print">
        {tab === 'ship' && <Shipments o={o} ships={d.ships} reload={load} />}
        {tab === 'files' && <Files o={o} files={d.files} reload={load} />}
        {tab === 'log' && <Log log={d.log} />}
        {tab === 'legacy' && <pre className="legacy card">{o.legacy_text}</pre>}
      </div>
    </>
  )
}

function ReorderLink({ no }) {
  const [rid, setRid] = useState(null)
  useEffect(() => { supabase.from('orders').select('id').eq('order_no', no).maybeSingle().then(({ data }) => setRid(data?.id)) }, [no])
  return rid ? <Link to={`/orders/${rid}`}>{no}</Link> : <span>{no}（2026 前的單，系統內查無）</span>
}

function Shipments({ o, ships, reload }) {
  const blank = { qty: '', planned_date: o.due_date || '', destination: o.delivery || '', ship_method: o.ship_terms || '', actual_date: '', tracking_no: '', weight_kg: '', note: '' }
  const [n, setN] = useState(blank)
  async function add() {
    await supabase.from('shipments').insert({ ...clean(n), order_id: o.id, batch_no: ships.length + 1, qty: n.qty ? Number(n.qty) : o.qty_total })
    setN(blank); reload()
  }
  async function shipped(s) {
    const tracking = prompt('追蹤號碼（可留空）', s.tracking_no || '') ?? s.tracking_no
    await supabase.from('shipments').update({ actual_date: today(), tracking_no: tracking || null }).eq('id', s.id)
    const rest = ships.filter(x => x.id !== s.id && !x.actual_date).length
    await supabase.from('orders').update({ status: rest ? 'partial_shipped' : 'shipped' }).eq('id', o.id)
    reload()
  }
  return (
    <div className="card">
      <table className="tbl edit">
        <thead><tr><th>批次</th><th>數量</th><th>預計出貨</th><th>送貨地點</th><th>出貨方式</th><th>實際出貨</th><th>追蹤號碼</th><th>重量 kg</th><th></th></tr></thead>
        <tbody>
          {ships.map(s => (
            <tr key={s.id}><td>{s.batch_no}</td><td>{fmt(s.qty, 0)}{s.item_qty && <div className="hint">{Object.entries(s.item_qty).map(([k, v]) => `${k} ${v}`).join('、')}</div>}{s.note && <div className="warn">{s.note}</div>}</td><td>{s.planned_date}{s.date_note && <div className="hint">{s.date_note}</div>}</td><td>{s.destination}</td><td className="clip">{s.ship_method}</td>
              <td>{s.actual_date || '—'}</td><td>{s.tracking_no}</td><td>{s.weight_kg}</td>
              <td>{!s.actual_date && <button onClick={() => shipped(s)}>標記已出貨</button>}</td></tr>))}
          <tr>
            <td>新增</td>
            <td><input type="number" value={n.qty} placeholder={o.qty_total || ''} onChange={e => setN({ ...n, qty: e.target.value })} /></td>
            <td><input type="date" value={n.planned_date} onChange={e => setN({ ...n, planned_date: e.target.value })} /></td>
            <td><input value={n.destination} onChange={e => setN({ ...n, destination: e.target.value })} /></td>
            <td><input value={n.ship_method} onChange={e => setN({ ...n, ship_method: e.target.value })} /></td>
            <td><input type="date" value={n.actual_date} onChange={e => setN({ ...n, actual_date: e.target.value })} /></td>
            <td><input value={n.tracking_no} onChange={e => setN({ ...n, tracking_no: e.target.value })} /></td>
            <td><input type="number" value={n.weight_kg} onChange={e => setN({ ...n, weight_kg: e.target.value })} /></td>
            <td><button className="primary" onClick={add}>新增批次</button></td>
          </tr>
        </tbody>
      </table>
      <p className="hint">沒有建立出貨批次時，Dashboard 會用訂單交期提醒。分批出貨時請每批各建一筆。</p>
    </div>
  )
}
const clean = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' ? null : v]))

function Files({ o, files, reload }) {
  const [kind, setKind] = useState('artwork')
  const [busy, setBusy] = useState(false)
  const KINDS = { artwork: '印刷圖稿', confirm: '客戶確認稿', original_word: '原始 Word 訂單', photo: '成品照片', order_pdf: '訂購單 PDF', other: '其他' }
  async function upload(e) {
    const fs = [...e.target.files]; if (!fs.length) return
    setBusy(true)
    for (const f of fs) {
      const path = `${o.order_no}/${Date.now()}-${f.name.replace(/[^\w.\-]/g, '_')}`
      const { error } = await supabase.storage.from('attachments').upload(path, f)
      if (!error) await supabase.from('attachments').insert({ order_id: o.id, kind, storage_path: path, file_name: f.name })
    }
    setBusy(false); e.target.value = ''; reload()
  }
  async function open(f) {
    const { data } = await supabase.storage.from('attachments').createSignedUrl(f.storage_path, 300)
    if (data) window.open(data.signedUrl, '_blank')
  }
  return (
    <div className="card">
      <div className="filters">
        <select value={kind} onChange={e => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input type="file" multiple onChange={upload} disabled={busy} />{busy && <span>上傳中…</span>}
      </div>
      <table className="tbl"><tbody>{files.map(f => (
        <tr key={f.id}><td>{KINDS[f.kind] || f.kind}</td><td><button className="link" onClick={() => open(f)}>{f.file_name}</button></td><td>{new Date(f.created_at).toLocaleString('zh-TW', { hour12: false })}</td></tr>))}</tbody></table>
    </div>
  )
}

function Log({ log }) {
  if (!log.length) return <div className="card"><p className="hint">沒有異動紀錄。</p></div>
  return (
    <div className="card"><table className="tbl">
      <thead><tr><th>時間</th><th>誰</th><th>項目</th><th>欄位</th><th>改前</th><th>改後</th></tr></thead>
      <tbody>{log.map(l => (
        <tr key={l.id}><td>{new Date(l.changed_at).toLocaleString('zh-TW', { hour12: false })}</td><td>{l.staff?.name_zh || l.staff?.name_en}</td>
          <td>{{ orders: '訂單', order_items: '品項', order_charges: '費用', shipments: '出貨' }[l.table_name]}</td><td>{l.field}</td>
          <td className="clip">{l.old_value}</td><td className="clip">{l.new_value}</td></tr>))}</tbody>
    </table></div>
  )
}
