import { supabase, TEMPLATE, fmt, fillMark } from '../supabase'
import { ArtView, useSigned } from './Art'
import { BatchCell } from './Batches'

// 讀一張訂單的完整資料（訂單、品項、費用）
export async function loadOrderBundle(id) {
  const [o, it, ch, sh] = await Promise.all([
    supabase.from('orders').select('*').eq('id', id).single(),
    supabase.from('order_items').select('*').eq('order_id', id).order('line_no'),
    supabase.from('order_charges').select('*').eq('order_id', id),
    supabase.from('shipments').select('*').eq('order_id', id).order('batch_no'),
  ])
  return { o: o.data, items: it.data || [], charges: ch.data || [], ships: sh.data || [] }
}

// 依訂單狀況選擇版面：歷史單還原 Word 版面，新單用系統版面
export default function OrderPaper({ d, refData: ref, mode = "internal", margin }) {
  const { o, items } = d
  if (o.is_legacy && !items.length && !o.material && o.legacy_text) return <LegacyPaper text={o.legacy_text} mode={mode} />
  const sales = ref.staff.find(s => s.code === o.sales_code)
  const cust = ref.customers.find(c => c.code === o.customer_code)
  const shipStaff = ref.staff.find(s => s.id === cust?.shipping_staff_id)
  const fac = ref.factories.find(f => f.code === o.factory_code)
  return <NewPaper d={d} sales={sales} shipStaff={shipStaff} fac={fac} mode={mode} margin={margin} />
}

/* ========== 歷史單：把存下的 Word 內容還原成原本的表格 ========== */
const LABEL = /^(LOGO|#|PO#|SHIPPING|IV-No\.?|重量|運費|營業額|毛利|主管簽核|單價|Tooling|tooling|版費|模費|其他|電腦編號|訂貨日期|訂單日期|廠商名稱|尺寸|顏色|印刷顏色|印刷內容|材質|材質&車法|配件|背模|背面|電鍍|包裝|包裝方式|續訂舊單|舊單編號|打樣數量|製作數量|製做數量|交貨日期|大貨交期|量產依據|底色|型號|注意事項|小圈|總金額|噴印|量少|量少費|架模費|基本費|上機費|打樣費|盒子|雜費|染費|共用舊模|付款條件|客戶下單業務|Ribbon|Sticker|FOB|顏色說明|版費USD|單價USD|運費USD|營業額USD|報價|報價日|%)/i
const norm = s => s.replace(/\s|\//g, '')
export const isLabel = s => { const n = norm(s); return n.length > 0 && n.length <= 16 && LABEL.test(n) }

export function parseBlocks(text) {
  const blocks = []
  let cur = null
  for (const raw of text.split('\n')) {
    if (raw.includes(' | ') || raw.trimEnd().endsWith(' |') || raw.startsWith(' | ')) {
      const cells = raw.split('|').map(c => c.trim())
      if (cells.length && cells.at(-1) === '' && raw.trimEnd().endsWith('|')) cells.pop()
      if (!cur) { cur = { type: 'table', rows: [] }; blocks.push(cur) }
      cur.rows.push(cells)
    } else {
      cur = null
      if (raw.trim()) blocks.push({ type: 'p', text: raw.trim() })
    }
  }
  return blocks
}

// 直向合併：同一欄（從左或從右數）和上一列文字相同，就合併成同一格
export function buildGrid(rows) {
  const max = Math.max(...rows.map(r => r.length))
  const grid = rows.map(r => r.map(t => ({ t, rs: 1, cs: 1, skip: false })))
  for (let r = 1; r < grid.length; r++) {
    const row = grid[r], prev = grid[r - 1]
    row.forEach((c, i) => {
      if (!c.t) return
      const fromEnd = row.length - 1 - i
      let above = null
      if (prev[i] && prev[i].t === c.t && (i === 0 || prev.length === row.length)) above = prev[i]
      else if (prev[prev.length - 1 - fromEnd] && prev[prev.length - 1 - fromEnd].t === c.t && i > 0) above = prev[prev.length - 1 - fromEnd]
      if (above && c.t.length > 0) {
        let top = above; while (top.owner) top = top.owner
        top.rs += 1; c.skip = true; c.owner = top
      }
    })
  }
  // 欄數比較少的列：把多出來的欄寬給「最後一個標籤前面的那格值」，讓右側的標籤（材質、訂貨日期…）跟寬列對齊
  grid.forEach(row => {
    const extra = max - row.length
    if (extra <= 0) return
    let L = -1
    for (let i = row.length - 1; i > 0; i--) if (isLabel(row[i].t)) { L = i; break }
    const target = L > 1 ? L - 1 : row.length - 1
    let cell = row[target]
    while (cell.skip) cell = cell.owner
    if (!cell.widened) { cell.cs += extra; cell.widened = true }
  })
  return grid
}

function Cell({ c }) {
  const lines = c.t.split(' / ')
  const vertical = isLabel(c.t) && lines.length > 2 && lines.every(l => l.trim().length <= 2)
  return (
    <td rowSpan={c.rs} colSpan={c.cs} className={isLabel(c.t) ? 'lb' : ''}>
      {vertical ? lines.join('') : lines.map((l, i) => <div key={i}>{l}</div>)}
    </td>
  )
}

export function LegacyPaper({ text, mode }) {
  const blocks = parseBlocks(text)
  const titleIdx = blocks.findIndex(b => b.type === 'p' && /訂\s*購\s*單/.test(b.text))
  return (
    <div className="paper word">
      {blocks.map((b, i) => {
        if (mode === 'factory' && titleIdx > 0 && i < titleIdx) return null
        if (b.type === 'p') {
          if (/訂\s*購\s*單/.test(b.text)) return <h2 key={i} className="ptitle">{b.text.replace(/\s+/g, ' ')}</h2>
          if (/^(圖稿及標示|說明事項)$/.test(b.text)) return <h3 key={i} className="ptitle sm">{b.text}</h3>
          if (i === blocks.length - 1) return <p key={i} className="pfoot">{b.text}</p>
          return <p key={i} className="pline">{b.text.split(' / ').map((l, j) => <span key={j}>{l}<br /></span>)}</p>
        }
        const grid = buildGrid(b.rows)
        return (
          <div key={i}>
            {i === 0 && titleIdx > 0 && <h3 className="ptitle sm">製作單</h3>}
            <table className="pt"><tbody>{grid.map((row, r) => <tr key={r}>{row.filter(c => !c.skip).map((c, k) => <Cell key={k} c={c} />)}</tr>)}</tbody></table>
          </div>
        )
      })}
    </div>
  )
}

/* ========== 新單：照儒將訂購單的格子排版 ========== */
function NewPaper({ d, sales, shipStaff, fac, mode, margin }) {
  const { o, items, charges } = d
  const cust = charges.filter(c => c.side === 'customer')
  const facc = charges.filter(c => c.side === 'factory')
  const colors = Array.isArray(o.colors) ? o.colors : []
  const col = n => colors[n - 1] || ''
  const unitUsd = [...new Set(items.map(i => i.customer_unit_usd).filter(Boolean))]
  const qtyText = items.length > 1
    ? items.map(i => `${i.description || ''} x ${fmt(i.qty, 0)}`).join(' / ') + `\n共 ${fmt(o.qty_total, 0)} PCS`
    : `共 ${fmt(o.qty_total, 0)} PCS`
  const dueText = o.due_date ? o.due_date.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1 $2$3') : ''
  const br = s => String(s ?? '').split('\n').map((l, i) => <div key={i}>{l}</div>)
  const L = ({ children, ...p }) => <td className="lb" {...p}>{children}</td>

  return (
    <div className="paper word">
      {mode === 'internal' && <>
        <h3 className="ptitle sm">製作單</h3>
        <table className="pt"><tbody>
          <tr><L>LOGO</L><td colSpan="3">{o.logo}</td><L>單價</L><td>{unitUsd.length > 1 ? items.map(i => `${i.customer_unit_usd}x${i.qty}`).join(' / ') : unitUsd[0]}</td>
            <L>{cust[0]?.kind || 'Tooling'}</L><td>{cust[0] ? fmt(cust[0].amount) : ''}</td></tr>
          <tr><L>PO#</L><td>{o.customer_po}</td><L>SHIPPING</L><td colSpan="3">{o.ship_terms}</td><L>IV-No.</L><td></td></tr>
          <tr><L>重量KGS</L><td></td><L>運費NTD</L><td></td><L>營業額USD</L><td>{fmt(o.revenue_usd)}</td>
            <L>毛利</L><td>{margin?.margin_pct != null ? `${margin.margin_pct} %` : '%'}</td></tr>
          <tr><L>其他費用</L><td colSpan="5">{cust.slice(1).map(c => `${c.kind} ${c.currency} ${fmt(c.amount)}`).join('；')}</td><L>主管簽核</L><td></td></tr>
        </tbody></table>
      </>}

      <h2 className="ptitle">儒 將 訂 購 單{o.template !== 'badge' && `（${TEMPLATE[o.template]}）`}</h2>
      <table className="pt"><tbody>
        <tr><L>電腦編號</L><td colSpan="2">{o.order_no}</td><L>訂貨日期</L><td colSpan="3">{o.order_date?.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1年$2月$3日')}</td></tr>
        <tr><L>廠商名稱</L><td colSpan="2">{fac?.name || o.factory_code}</td><L>尺寸</L><td>{o.size_w}</td><td>{o.size_h}</td><td>{o.thickness}</td></tr>
        <tr><L rowSpan="6" className="lb vert">顏色之說明</L><td className="cn">1</td><td>{col(1)}</td><td className="cn">2</td><td>{col(2)}</td><L rowSpan="3">材質</L><td rowSpan="3">{br(o.material)}{o.shared_mold_of && <div>共用舊模 {o.shared_mold_of}</div>}</td></tr>
        <tr><td className="cn">3</td><td>{col(3)}</td><td className="cn">4</td><td>{col(4)}</td></tr>
        <tr><td className="cn">5</td><td>{col(5)}</td><td className="cn">6</td><td>{col(6)}</td></tr>
        <tr><td className="cn">7</td><td>{col(7)}</td><td className="cn">8</td><td>{col(8)}</td><L rowSpan="3">配件</L><td rowSpan="3">{br(o.accessory)}</td></tr>
        <tr><td className="cn">9</td><td>{col(9)}</td><td className="cn">10</td><td>{col(10)}</td></tr>
        <tr><td colSpan="4">{colors.length > 10 ? colors.slice(10).join('、') : ''}</td></tr>
        <tr><L>背模</L><td colSpan="2">{o.back_mold}</td><L>電鍍</L><td colSpan="3">{br(o.plating)}</td></tr>
        <tr><L>包裝</L><td colSpan="2">{br(o.packaging)}</td><L>續訂舊單</L><td colSpan="3">{o.reorder_of}</td></tr>
        <tr><L>製作數量</L><td colSpan="6">{br(qtyText)}</td></tr>
        <tr><L>交貨日期</L><td colSpan="6">{(d.ships || []).length
          ? <BatchCell batches={d.ships} items={items} delivery={o.delivery} qtyTotal={o.qty_total} />
          : <>{dueText}　{o.delivery}</>}</td></tr>
      </tbody></table>

      <h3 className="ptitle sm">圖稿及標示</h3>
      <div className="pbox">{o.remarks && <div className="art-txt">{br(o.remarks)}</div>}<ArtView blocks={o.art_blocks || []} /></div>

      <h3 className="ptitle sm">說明事項</h3>
      <table className="pt"><tbody>
        <tr>
          <td colSpan="4">下單方式：本單僅e-mail下單<br />訂單根據：{o.reorder_of ? '續訂單' : '依說明及確認圖稿製作'}{o.artwork_no && ` #${o.artwork_no}`}<br />
            船務人員：{shipStaff ? `${shipStaff.name_en || ''} ${shipStaff.name_zh || ''}（分機${shipStaff.ext || ''}）${shipStaff.email || ''}` : ''}</td>
          <td colSpan="2"><b>正嘜</b>{br(fillMark(o.main_mark, o))}<MarkImg path={o.main_mark_image} /></td>
          <td colSpan="2"><b>側嘜</b>{br(o.side_mark)}</td>
        </tr>
        <tr>
          <L>單價({o.factory_currency})</L>
          <td>{items.map((i, k) => <div key={k}>{fmt(i.factory_unit)}{items.length > 1 ? ` x ${fmt(i.qty, 0)} ${i.description || ''}` : ''}</div>)}</td>
          <L>{facc.map((c, k) => <div key={k}>{c.kind}</div>)}</L>
          <td>{facc.map((c, k) => <div key={k}>{fmt(c.amount)}</div>)}</td>
          <L>報價</L><td></td>
          <L>總金額({o.factory_currency})</L><td>{fmt(o.factory_total)}</td>
        </tr>
      </tbody></table>
      <p className="pfoot">{sales ? `${sales.name_en || ''} ${sales.name_zh || ''} 分機 ${sales.ext || ''} E-MAIL ${sales.email || ''}` : o.sales_code}</p>
    </div>
  )
}

function MarkImg({ path }) {
  const urls = useSigned([path])
  if (!path || !urls[path]) return null
  return <img className="markimg" src={urls[path]} crossOrigin="anonymous" alt="正嘜" />
}
