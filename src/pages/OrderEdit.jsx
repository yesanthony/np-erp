import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams, Link } from 'react-router-dom'
import { supabase, today, fmt, TEMPLATE, CHARGE_KINDS, STATUS, originalPdfUrl, originalDocxUrl } from '../supabase'
import DocxView from '../components/DocxView'
import { extractDocxImages } from '../lib/docxImages'
import { parseLegacy } from '../lib/legacyParse'
import { ArtEditor, ImagePick } from '../components/Art'
import OrderPaper from '../components/OrderPaper'
import { BatchEditor, batchQty, variantsOf } from '../components/Batches'
import { useApp } from '../App'

const EMPTY = {
  customer_code: '', factory_code: '', sales_code: '', order_date: today(), due_date: '', customer_po: '', logo: '',
  template: 'badge', status: 'ordered', reorder_of: '', shared_mold_of: '', artwork_no: '',
  size_w: '', size_h: '', thickness: '', material: '', colors: [], accessory: '', back_mold: '', plating: '',
  packaging: '', main_mark: '', side_mark: '', ship_terms: '', delivery: '', remarks: '', qty_total: '',
  factory_currency: 'NTD', art_blocks: [], main_mark_image: '',
}
const TEXT_FIELDS = Object.keys(EMPTY)

export default function OrderEdit() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const copyId = sp.get('copy')
  const nav = useNavigate()
  const { me, ref } = useApp()
  const [o, setO] = useState({ ...EMPTY, sales_code: me.role === 'sales' ? me.code : '' })
  const [items, setItems] = useState([{ description: '', qty: '', customer_unit_usd: '', factory_unit: '' }])
  const [charges, setCharges] = useState([])
  const [batches, setBatches] = useState([{ planned_date: '', ship_method: '', destination: '', item_qty: {}, qty: '' }])
  const [origShips, setOrigShips] = useState([])
  const [methods, setMethods] = useState([])
  const [orig, setOrig] = useState(null)
  const [legacyText, setLegacyText] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const [oldNo, setOldNo] = useState('')
  const [oldHits, setOldHits] = useState([])
  const [pdfUrl, setPdfUrl] = useState(null)
  const [docxUrl, setDocxUrl] = useState(null)
  const [srcNote, setSrcNote] = useState('')
  const [draftId] = useState(() => Math.random().toString(36).slice(2, 10))
  const [showPv, setShowPv] = useState(() => window.innerWidth > 1400)

  // 讀一張舊單，copy=true 時當作「續訂」帶入新單
  async function loadSource(srcId, copy) {
    const { data: od } = await supabase.from('orders').select('*').eq('id', srcId).single()
    if (!od) return
    const [{ data: it }, { data: ch }, { data: sh }] = await Promise.all([
      supabase.from('order_items').select('*').eq('order_id', srcId).order('line_no'),
      supabase.from('order_charges').select('*').eq('order_id', srcId),
      supabase.from('shipments').select('*').eq('order_id', srcId).order('batch_no'),
    ])
    const firstMethod = (sh || [])[0]?.ship_method || ''
    if (copy) setBatches([{ planned_date: '', ship_method: firstMethod, destination: od.delivery || '', item_qty: {}, qty: '' }])
    else {
      setOrigShips(sh || [])
      setBatches((sh || []).length ? sh.map(x => ({ ...x, item_qty: x.item_qty || {} }))
        : [{ planned_date: od.due_date || '', ship_method: '', destination: od.delivery || '', item_qty: {}, qty: '' }])
    }
    const base = Object.fromEntries(TEXT_FIELDS.map(k => [k, od[k] ?? '']))
    base.art_blocks = od.art_blocks || []
    base.colors = Array.isArray(od.colors) ? od.colors : (od.colors ? String(od.colors).split(/[、,，]/) : [])
    let srcItems = it || [], srcCharges = ch || []
    // 歷史單沒有明細：從原始 Word 內容拆出規格、顏色、單價、費用
    if (od.is_legacy && !srcItems.length && od.legacy_text) {
      const p = parseLegacy(od.legacy_text)
      for (const k of ['size_w', 'size_h', 'thickness', 'material', 'accessory', 'back_mold', 'plating', 'packaging', 'main_mark', 'side_mark', 'shared_mold_of', 'remarks'])
        if (p[k] && !base[k]) base[k] = p[k]
      if (p.colors.length) base.colors = p.colors
      if (p.qty_total) base.qty_total = p.qty_total
      srcItems = p.items
      srcCharges = [
        ...p.custCharges.map(c => ({ side: 'customer', kind: c.kind, amount: c.amount, currency: 'USD' })),
        ...p.facCharges.map(c => ({ side: 'factory', kind: c.kind, amount: c.amount, currency: od.factory_currency || 'NTD' })),
      ]
      setSrcNote(`已從舊單 ${od.order_no} 的原始內容帶入規格、顏色、單價和費用，請核對後再存檔。`)
    } else setSrcNote(copy ? `已從 ${od.order_no} 帶入。` : '')
    setLegacyText(od.legacy_text || '')
    const wurl = await originalDocxUrl(od.order_no)
    setDocxUrl(wurl)
    if (!wurl) originalPdfUrl(od.order_no).then(setPdfUrl)
    // 續訂歷史單：把原始 Word 裡的產品圖抽出來放進圖稿區
    if (copy && wurl && !(od.art_blocks || []).length) {
      setSrcNote(n => (n || '') + ' 正在從原始 Word 抽出圖片…')
      extractDocxImages(wurl, `drafts/${draftId}`).then(imgs => {
        if (imgs.length) setO(cur => ({ ...cur, art_blocks: [...(cur.art_blocks || []), ...imgs] }))
        setSrcNote(n => (n || '').replace(' 正在從原始 Word 抽出圖片…', imgs.length ? ` 已帶入 ${imgs.length} 張原始圖片，可在「圖稿及標示」換圖或刪除。` : ''))
      }).catch(() => setSrcNote(n => (n || '').replace(' 正在從原始 Word 抽出圖片…', '')))
    }
    if (copy) {
      Object.assign(base, {
        order_date: today(), due_date: '', status: 'ordered', reorder_of: od.order_no, customer_po: '', artwork_no: '',
        sales_code: me.role === 'sales' ? me.code : od.sales_code,
      })
      setItems(srcItems.map(({ id, order_id, line_no, ...x }) => x))
      // 續訂不重收模具相關費用
      setCharges(srcCharges.filter(c => !/模費|版費|Tooling|架模/i.test(c.kind)).map(({ id, order_id, ...x }) => x))
    } else {
      setOrig({ order: od, items: it || [], charges: ch || [] })
      setItems(it?.length ? it : srcItems.length ? srcItems : [{ description: '', qty: od.qty_total || '', customer_unit_usd: '', factory_unit: '' }])
      setCharges(ch?.length ? ch : [])
    }
    setO(base)
    loadMethods(od.customer_code)
  }

  useEffect(() => {
    if (id) loadSource(id, false)
    else if (copyId) loadSource(copyId, true)
  }, [id, copyId])

  // 舊單編號搜尋（輸入時即時列出）
  useEffect(() => {
    const q = oldNo.trim()
    if (q.length < 3) return setOldHits([])
    const t = setTimeout(async () => {
      const { data } = await supabase.from('orders').select('id, order_no, logo').ilike('order_no', `%${q.replace(/\s/g, '')}%`).order('order_date', { ascending: false }).limit(12)
      setOldHits(data || [])
    }, 250)
    return () => clearTimeout(t)
  }, [oldNo])

  async function pullOld() {
    const q = oldNo.trim().replace(/\s/g, '').toUpperCase()
    const hit = oldHits.find(h => h.order_no === q) || (await supabase.from('orders').select('id').eq('order_no', q).maybeSingle()).data
    if (!hit) return setMsg(`找不到舊單 ${q}（系統內只有 2026 年的單）`)
    setMsg(''); loadSource(hit.id, true)
  }

  async function loadMethods(code) {
    if (!code) return setMethods([])
    const { data } = await supabase.from('customer_ship_methods').select('*').eq('customer_code', code).order('use_count', { ascending: false })
    setMethods(data || [])
    return data || []
  }

  // 選客人 → 自動帶入客戶主檔預設值
  async function pickCustomer(code) {
    const c = ref.customers.find(x => x.code === code)
    const ms = await loadMethods(code)
    if (!c) return setO({ ...o, customer_code: code })
    const owner = ref.staff.find(s => s.id === c.owner_sales_id)
    const def = ms.find(m => m.is_default) || ms[0]
    const fac = ref.factories.find(f => f.code === c.default_factory)
    setO({
      ...o, customer_code: code,
      factory_code: o.factory_code || c.default_factory || '',
      factory_currency: fac?.currency || 'NTD',
      sales_code: me.role === 'sales' ? me.code : (owner?.code || o.sales_code),
      template: c.template || 'badge',
      main_mark: c.main_mark || '', side_mark: c.side_mark || '', packaging: c.packaging_rule || '',
      main_mark_image: c.main_mark_image || '',
      delivery: c.default_delivery || '', ship_terms: def?.label || '',
    })
    if (c.default_tooling_usd && !charges.some(x => x.side === 'customer' && x.kind === 'Tooling'))
      setCharges(cs => [...cs, { side: 'customer', kind: 'Tooling', amount: c.default_tooling_usd, currency: 'USD' }])
    if (c.default_plate_fee_ntd && !charges.some(x => x.side === 'factory' && x.kind === '版費'))
      setCharges(cs => [...cs, { side: 'factory', kind: '版費', amount: c.default_plate_fee_ntd, currency: 'NTD' }])
  }

  const cust = ref.customers.find(c => c.code === o.customer_code)
  const fx = Number(ref.settings.usd_twd || 30)
  const calc = useMemo(() => {
    const q = items.reduce((s, x) => s + (Number(x.qty) || 0), 0)
    const rev = items.reduce((s, x) => s + (Number(x.qty) || 0) * (Number(x.customer_unit_usd) || 0), 0)
      + charges.filter(c => c.side === 'customer').reduce((s, c) => s + (Number(c.amount) || 0), 0)
    const cost = items.reduce((s, x) => s + (Number(x.qty) || 0) * (Number(x.factory_unit) || 0), 0)
      + charges.filter(c => c.side === 'factory').reduce((s, c) => s + (Number(c.amount) || 0), 0)
    return { q, rev, cost }
  }, [items, charges])

  const dueFromBatches = batches.map(b => b.planned_date).filter(Boolean).sort()[0] || ''
  const warnings = []
  if (o.qty_total && calc.q && Number(o.qty_total) !== calc.q) warnings.push(`品項數量加總 ${calc.q} ≠ 製作數量 ${o.qty_total}`)
  if (batches.some(b => b.planned_date && b.planned_date < o.order_date)) warnings.push('有交期早於訂單日，請檢查年份')
  if (batches.some(b => b.planned_date && (new Date(b.planned_date) - new Date(o.order_date)) / 864e5 > 180)) warnings.push('有交期距離下單超過半年，請確認年份')
  if (!id && calc.rev > 0 && !charges.some(c => c.side === 'customer' && c.kind === 'Tooling') && !o.shared_mold_of && !o.reorder_of)
    warnings.push('沒有收 Tooling，也沒有標註共用舊模或續訂舊單，請確認')

  const set = k => e => setO({ ...o, [k]: e.target.value })
  const setItem = (i, k) => e => setItems(items.map((x, j) => j === i ? { ...x, [k]: e.target.value } : x))
  const setCharge = (i, k) => e => setCharges(charges.map((x, j) => j === i ? { ...x, [k]: e.target.value } : x))

  async function save() {
    if (!o.customer_code || !o.factory_code || !o.sales_code) return setMsg('請填寫客戶、工廠、業務')
    if (batches.some(b => b.planned_date && b.planned_date < o.order_date)) return setMsg('有交期早於訂單日，請修正')
    setBusy(true); setMsg('')
    const sales = ref.staff.find(s => s.code === o.sales_code)
    const payload = {
      ...Object.fromEntries(TEXT_FIELDS.map(k => [k, o[k] === '' ? null : o[k]])),
      colors: trimColors(o.colors),
      qty_total: o.qty_total ? Number(o.qty_total) : (calc.q || null),
      sales_id: sales?.id || null,
      due_date: dueFromBatches || null,
    }
    let orderId = id
    if (id) {
      const changed = Object.fromEntries(Object.entries(payload).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(orig.order[k] ?? null)))
      if (Object.keys(changed).length) {
        const { error } = await supabase.from('orders').update(changed).eq('id', id)
        if (error) { setBusy(false); return setMsg('儲存失敗：' + error.message) }
      }
    } else {
      const { data, error } = await supabase.from('orders').insert({ ...payload, order_no: '' }).select('id').single()
      if (error) { setBusy(false); return setMsg('儲存失敗：' + error.message) }
      orderId = data.id
    }
    await syncRows('order_items', orderId, items.filter(x => x.description || x.qty).map((x, i) => ({
      id: x.id, line_no: i + 1, description: x.description || null, qty: Number(x.qty) || 0,
      customer_unit_usd: x.customer_unit_usd === '' ? null : Number(x.customer_unit_usd),
      factory_unit: x.factory_unit === '' ? null : Number(x.factory_unit),
    })), orig?.items)
    await syncRows('order_charges', orderId, charges.filter(c => c.kind && c.amount !== '').map(c => ({
      id: c.id, side: c.side, kind: c.kind, amount: Number(c.amount), currency: c.currency || (c.side === 'customer' ? 'USD' : o.factory_currency), note: c.note || null,
    })), orig?.charges)
    // 交期／分批出貨 → 出貨批次（已出貨的批次不動日期與數量）
    const vs = [...new Set([...variantsOf(items), ...batches.flatMap(b => Object.keys(b.item_qty || {}))])]
    const qtyTot = o.qty_total ? Number(o.qty_total) : calc.q
    const rows = batches.filter(b => b.planned_date || b.ship_method || b.destination).map((b, i) => {
      const iq = Object.fromEntries(Object.entries(b.item_qty || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, Number(v)]))
      return { id: b.id, batch_no: i + 1, planned_date: b.planned_date || null, ship_method: b.ship_method || null, destination: b.destination || null,
        item_qty: Object.keys(iq).length ? iq : null, qty: batchQty(b, vs) || (batches.length === 1 ? qtyTot || null : null), date_note: b.date_note || null }
    })
    const keep = new Set(rows.filter(r => r.id).map(r => r.id))
    const del = origShips.filter(x => !keep.has(x.id) && !x.actual_date).map(x => x.id)
    if (del.length) await supabase.from('shipments').delete().in('id', del)
    for (const { id: sid, ...r } of rows) {
      if (sid) {
        const b = origShips.find(x => x.id === sid)
        const diff = Object.fromEntries(Object.entries(r).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(b?.[k] ?? null)))
        if (Object.keys(diff).length) await supabase.from('shipments').update(diff).eq('id', sid)
      } else await supabase.from('shipments').insert({ ...r, order_id: orderId })
    }
    setBusy(false)
    nav(`/orders/${orderId}`)
  }

  // 只寫入真的有變動的列，異動紀錄才乾淨
  async function syncRows(table, orderId, rows, before = []) {
    const keep = new Set(rows.filter(r => r.id).map(r => r.id))
    const del = (before || []).filter(r => !keep.has(r.id)).map(r => r.id)
    if (del.length) await supabase.from(table).delete().in('id', del)
    for (const r of rows) {
      const { id: rid, ...v } = r
      if (rid) {
        const b = before.find(x => x.id === rid)
        const diff = Object.fromEntries(Object.entries(v).filter(([k, val]) => String(val ?? '') !== String(b?.[k] ?? '')))
        if (Object.keys(diff).length) await supabase.from(table).update(diff).eq('id', rid)
      } else await supabase.from(table).insert({ ...v, order_id: orderId })
    }
  }

  const pvData = {
    o: { ...o, order_no: orig?.order.order_no || '（存檔後自動產生）', colors: o.colors || [],
      qty_total: o.qty_total || calc.q, due_date: dueFromBatches, revenue_usd: calc.rev, factory_total: calc.cost, is_legacy: false },
    items: items.map(x => ({ ...x, qty: Number(x.qty) || 0 })), charges: charges.map(c => ({ ...c, amount: Number(c.amount) || 0 })),
    ships: batches.filter(b => b.planned_date || b.ship_method),
  }

  return (
    <>
      <h1>{id ? `修改訂單 ${orig?.order.order_no || ''}` : copyId ? `複製訂單（續訂 ${o.reorder_of}）` : '新增訂單'}</h1>
      {!id && (
        <div className="card oldbar">
          <b>續訂舊單？</b>
          <input list="oldhits" value={oldNo} onChange={e => setOldNo(e.target.value)} onKeyDown={e => e.key === 'Enter' && pullOld()} placeholder="輸入舊單電腦編號，例：JH-362-20261211-YJ-01（可只打一部分）" />
          <datalist id="oldhits">{oldHits.map(h => <option key={h.id} value={h.order_no}>{h.logo}</option>)}</datalist>
          <button className="primary" onClick={pullOld}>帶入舊單資料</button>
        </div>)}
      {srcNote && <p className="hint">✅ {srcNote}</p>}
      {orig?.order.is_legacy && !orig.items.length && <p className="hint">這是從 Word 匯入的歷史訂單，下方已從原始內容拆出規格供修改。</p>}
      <div className="pvtoggle"><button onClick={() => setShowPv(!showPv)}>{showPv ? '隱藏' : '顯示'}訂購單即時預覽</button></div>
      <div className={showPv ? 'editpv' : ''}>
      <div className="editcol">
      <div className="grid2">
        <div className="card">
          <h3>基本資料</h3>
          <div className="form">
            <label>客戶<select value={o.customer_code} onChange={e => pickCustomer(e.target.value)} disabled={!!id}>
              <option value="">選擇客戶…</option>{ref.customers.map(c => <option key={c.code}>{c.code}</option>)}</select></label>
            <label>工廠<select value={o.factory_code} disabled={!!id} onChange={e => { const f = ref.factories.find(x => x.code === e.target.value); setO({ ...o, factory_code: e.target.value, factory_currency: f?.currency || 'NTD' }) }}>
              <option value="">選擇工廠…</option>{ref.factories.map(f => <option key={f.code} value={f.code}>{f.code} {f.name || ''}</option>)}</select></label>
            <label>業務<select value={o.sales_code} onChange={set('sales_code')} disabled={!!id}>
              <option value="">選擇業務…</option>{ref.staff.filter(s => s.role === 'sales' && s.active).map(s => <option key={s.code} value={s.code}>{s.code} {s.name_en || s.name_zh}</option>)}</select></label>
            <label>訂單類型<select value={o.template} onChange={set('template')}>{Object.entries(TEMPLATE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>訂貨日期<input type="date" value={o.order_date} onChange={set('order_date')} disabled={!!id} /></label>
            {id && <label>狀態<select value={o.status} onChange={set('status')}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
            <label>客戶 PO#<input value={o.customer_po} onChange={set('customer_po')} placeholder={cust?.po_format || ''} /></label>
            <label className="wide">LOGO / 品名<AutoText value={o.logo} onChange={set('logo')} /></label>
            <label>續訂舊單<input value={o.reorder_of} onChange={set('reorder_of')} placeholder="JH-362-…" /></label>
            <label>共用舊模<input value={o.shared_mold_of} onChange={set('shared_mold_of')} /></label>
            <label>圖檔編號<input value={o.artwork_no} onChange={set('artwork_no')} placeholder="261227" /></label>
          </div>
          {cust?.notes && <p className="hint">📌 {o.customer_code} 備註：{cust.notes}</p>}
        </div>
        <div className="card">
          <h3>規格</h3>
          <div className="form">
            <label>尺寸（寬）<input value={o.size_w} onChange={set('size_w')} placeholder="41mm" /></label>
            <label>尺寸（高）<input value={o.size_h} onChange={set('size_h')} placeholder="30mm" /></label>
            <label>厚度<input value={o.thickness} onChange={set('thickness')} placeholder="2.0mm" /></label>
            <label className="wide">材質<AutoText value={o.material} onChange={set('material')} placeholder={'銅壓+假琺瑯\n沖壓共用舊模 JH-362-…'} /></label>
            <div className="wide">
              <span className="flabel">顏色之說明（PANTONE / 色號）</span>
              <div className="colorgrid">{Array.from({ length: 10 }, (_, i) => (
                <label key={i} className="cg"><span>{i + 1}</span><input value={(o.colors || [])[i] || ''} onChange={e => { const c = [...(o.colors || [])]; while (c.length < 10) c.push(''); c[i] = e.target.value; setO({ ...o, colors: c }) }} /></label>))}
              </div>
            </div>
            <label className="wide">配件<AutoText value={o.accessory} onChange={set('accessory')} placeholder={'久中安全別針\n(請做好保護措施, 別針不可壓壞)'} /></label>
            <label className="wide">背模<AutoText value={o.back_mold} onChange={set('back_mold')} /></label>
            <label className="wide">電鍍<AutoText value={o.plating} onChange={set('plating')} placeholder={'霧鎳 x 38\n(2026x1/2027x12/2028x20)'} /></label>
            <label className="wide">包裝<AutoText value={o.packaging} onChange={set('packaging')} /></label>
            <label>製作數量<input type="number" value={o.qty_total} onChange={set('qty_total')} placeholder={calc.q || ''} /></label>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>品項明細 <small>依電鍍、年份、款式拆數量</small></h3>
        <table className="tbl edit">
          <thead><tr><th>款式說明</th><th>數量</th><th>客戶單價 USD</th><th>工廠單價 {o.factory_currency}</th><th>小計 USD</th><th></th></tr></thead>
          <tbody>{items.map((x, i) => (
            <tr key={i}>
              <td><input value={x.description || ''} onChange={setItem(i, 'description')} placeholder="霧鎳 2027" /></td>
              <td><input type="number" value={x.qty} onChange={setItem(i, 'qty')} /></td>
              <td><input type="number" step="0.001" value={x.customer_unit_usd ?? ''} onChange={setItem(i, 'customer_unit_usd')} /></td>
              <td><input type="number" step="0.01" value={x.factory_unit ?? ''} onChange={setItem(i, 'factory_unit')} /></td>
              <td className="num">{fmt((Number(x.qty) || 0) * (Number(x.customer_unit_usd) || 0))}</td>
              <td><button className="link" onClick={() => setItems(items.filter((_, j) => j !== i))}>刪除</button></td>
            </tr>))}</tbody>
        </table>
        <button onClick={() => setItems([...items, { description: '', qty: '', customer_unit_usd: items.at(-1)?.customer_unit_usd ?? '', factory_unit: items.at(-1)?.factory_unit ?? '' }])}>＋ 加一列</button>
      </div>

      <div className="card">
        <h3>其他費用</h3>
        <table className="tbl edit">
          <thead><tr><th>對象</th><th>項目</th><th>金額</th><th>幣別</th><th>備註</th><th></th></tr></thead>
          <tbody>{charges.map((c, i) => (
            <tr key={i}>
              <td><select value={c.side} onChange={setCharge(i, 'side')}><option value="customer">向客人收</option><option value="factory">付工廠</option></select></td>
              <td><input list={`kinds-${c.side}`} value={c.kind} onChange={setCharge(i, 'kind')} /></td>
              <td><input type="number" value={c.amount} onChange={setCharge(i, 'amount')} /></td>
              <td><select value={c.currency} onChange={setCharge(i, 'currency')}><option>USD</option><option>NTD</option></select></td>
              <td><input value={c.note || ''} onChange={setCharge(i, 'note')} /></td>
              <td><button className="link" onClick={() => setCharges(charges.filter((_, j) => j !== i))}>刪除</button></td>
            </tr>))}</tbody>
        </table>
        <datalist id="kinds-customer">{CHARGE_KINDS.customer.map(k => <option key={k} value={k} />)}</datalist>
        <datalist id="kinds-factory">{CHARGE_KINDS.factory.map(k => <option key={k} value={k} />)}</datalist>
        <button onClick={() => setCharges([...charges, { side: 'customer', kind: 'Tooling', amount: '', currency: 'USD' }])}>＋ 向客人收</button>{' '}
        <button onClick={() => setCharges([...charges, { side: 'factory', kind: '模費', amount: '', currency: o.factory_currency }])}>＋ 付工廠</button>
        <div className="totals">
          <span>數量合計 <b>{fmt(calc.q, 0)}</b></span>
          <span>營業額 <b>USD {fmt(calc.rev)}</b></span>
          <span>工廠總金額 <b>{o.factory_currency} {fmt(calc.cost)}</b></span>
          {me.can_see_margin && calc.rev > 0 && <span>毛利 <b>{fmt(100 * (calc.rev - (o.factory_currency === 'USD' ? calc.cost : calc.cost / fx)) / calc.rev, 1)}%</b></span>}
        </div>
      </div>

      <div className="card">
        <h3>交貨日期 / 分批出貨 <small>{dueFromBatches ? `最早交期 ${dueFromBatches}` : '請填交貨日期'}</small></h3>
        <BatchEditor batches={batches} onChange={setBatches} items={items} qtyTotal={o.qty_total || calc.q} methods={methods.map(m => m.label)} />
      </div>

      <div className="card">
        <h3>出貨與嘜頭</h3>
        <div className="form">
          <label className="wide">出貨方式（SHIPPING）
            <input list="methods" value={o.ship_terms} onChange={set('ship_terms')} />
            <datalist id="methods">{methods.map(m => <option key={m.id} value={m.label}>{m.use_count} 次</option>)}</datalist>
          </label>
          <label className="wide">送貨地點<AutoText value={o.delivery} onChange={set('delivery')} /></label>
          <label className="wide">正嘜<AutoText value={o.main_mark} onChange={set('main_mark')} /></label>
          <label className="wide">側嘜<AutoText value={o.side_mark} onChange={set('side_mark')} /></label>
          <label className="wide">正嘜圖片（例：客戶的箱嘜標籤）
            <ImagePick path={o.main_mark_image || null} folder={`marks/${o.customer_code || 'x'}`} label="上傳正嘜圖" onChange={p => setO({ ...o, main_mark_image: p || '' })} />
          </label>
        </div>
      </div>

      <div className="card">
        <h3>圖稿及標示 <small>圖片、表格、文字會依順序排在訂購單上</small></h3>
        <label className="wide">文字說明<AutoText value={o.remarks} onChange={set('remarks')} placeholder="例：改做噴印（白色要印出）" /></label>
        <ArtEditor blocks={o.art_blocks || []} onChange={bl => setO(cur => ({ ...cur, art_blocks: bl }))} folder={orig?.order.order_no || `drafts/${draftId}`} />
      </div>

      {docxUrl
        ? <details className="card"><summary>舊單原始 Word（參考用）</summary><DocxView url={docxUrl} height="70vh" /></details>
        : pdfUrl
        ? <details className="card"><summary>舊單原稿（參考用）</summary><iframe className="pdf" src={pdfUrl} title="舊單原稿" /></details>
        : legacyText && <details className="card"><summary>舊單原始內容（參考用）</summary><pre className="legacy">{legacyText}</pre></details>}

      </div>
      {showPv && <div className="pvcol"><OrderPaper d={pvData} refData={ref} mode="internal" /></div>}
      </div>
      <div className="actions sticky">
        {warnings.map(w => <span key={w} className="warn">⚠ {w}</span>)}
        {msg && <span className="warn">{msg}</span>}
        <Link to={id ? `/orders/${id}` : '/orders'}><button>取消</button></Link>
        <button className="primary" disabled={busy} onClick={save}>{busy ? '儲存中…' : '儲存訂單'}</button>
      </div>
    </>
  )
}

// 多行輸入：按 Enter 換行，高度跟著內容自動長高
function AutoText({ value, onChange, placeholder }) {
  const lines = String(value || placeholder || '').split('\n').length
  return <textarea className="autotext" rows={Math.max(1, Math.min(lines, 12))} value={value || ''} onChange={onChange} placeholder={placeholder} />
}

const trimColors = c => {
  const a = [...(c || [])].map(x => (x || '').trim())
  while (a.length && !a[a.length - 1]) a.pop()
  return a.length ? a : null
}
