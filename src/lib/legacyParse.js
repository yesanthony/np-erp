import { parseBlocks, buildGrid, isLabel } from '../components/OrderPaper'

// 把舊單（Word 轉出來的文字）拆回開單表單的欄位
// 數字：「4.9+6.0=10.9」取等號後的合計；其他情況取第一個數字
const n = s => {
  const t = String(s || '').replace(/,/g, '')
  const eq = t.match(/=\s*(\d+(?:\.\d+)?)\s*$/)
  if (eq) return Number(eq[1])
  const m = t.match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null
}
const clean = s => String(s || '').split(' / ').map(x => x.trim()).filter(Boolean).join('\n')
const key = s => String(s || '').replace(/\s|\//g, '')

export function parseLegacy(text) {
  const out = { colors: [], custCharges: [], facCharges: [] }
  let section = 'make'   // make=製作單, order=訂購單, note=說明事項
  for (const b of parseBlocks(text || '')) {
    if (b.type === 'p') {
      if (/訂\s*購\s*單/.test(b.text)) section = 'order'
      else if (/說明事項/.test(b.text)) section = 'note'
      else if (/圖稿及標示/.test(b.text)) section = 'art'
      else if (section === 'art' && !/^(下單方式|訂單根據|船務)/.test(b.text)) out.remarks = [out.remarks, clean(b.text)].filter(Boolean).join('\n')
      continue
    }
    const grid = buildGrid(b.rows)
    for (const row of grid) {
      const cells = row.map(c => (c.skip ? c.owner : c).t)
      for (let i = 0; i < cells.length; i++) {
        const k = key(cells[i]), v = cells[i + 1] ?? ''
        // 顏色：1 黑色 2 紅色…
        if (/^\d{1,2}$/.test(cells[i]) && Number(cells[i]) <= 10 && v && !/^\d{1,2}$/.test(v) && !isLabel(v)) out.colors[Number(cells[i]) - 1] = clean(v)
        if (!isLabel(cells[i]) || !v || isLabel(v)) continue
        if (section === 'make') {
          if (k === 'LOGO') out.logo = clean(v)
          else if (k === '單價' || k === '單價USD') out.custUnit = v
          else if (k === 'SHIPPING') out.ship_terms = clean(v)
          else if (/^(PO#|#)$/.test(k)) out.customer_po = clean(v)
          else if (/^(Tooling|版費|模費|Ribbon|Sticker|其他)/i.test(k) && n(v)) out.custCharges.push({ kind: cells[i].trim(), amount: n(v) })
        } else if (section === 'order') {
          if (k.startsWith('尺寸')) { out.size_w = cells[i + 1] || ''; out.size_h = cells[i + 2] || ''; out.thickness = cells[i + 3] || '' }
          else if (k.startsWith('材質')) out.material = clean(v)
          else if (k.startsWith('配件')) out.accessory = clean(v)
          else if (k.startsWith('背模') || k === '背面') out.back_mold = clean(v)
          else if (k.startsWith('電鍍')) out.plating = clean(v)
          else if (k.startsWith('包裝')) out.packaging = clean(v)
          else if (/^(製作數量|製做數量)/.test(k)) out.qtyText = v
          else if (k.startsWith('共用舊模')) out.shared_mold_of = clean(v)
          else if (k.startsWith('顏色') && !/^\d/.test(v) && !/pantone|cmyk/i.test(v) && v.length < 40) out.colorNote = clean(v)
        } else if (section === 'note') {
          if (/^單價/.test(k)) out.facUnit = v
          else if (/^(總金額|報價)/.test(k)) { /* 不帶 */ }
          else {
            const labels = cells[i].split(' / '), vals = v.split(' / ')
            labels.forEach((l, j) => { const a = n(vals[j]); if (a && (isLabel(l) || /費$/.test(l.trim()))) out.facCharges.push({ kind: l.trim(), amount: a }) })
          }
        }
        if (/^正[嘜麥唛]/.test(k) && v) out.main_mark = clean(v)
      }
      // 「正嘜: xxx」寫在同一格的情況
      cells.forEach(c => { const m = String(c).match(/^正\s*[嘜麥唛][:：]\s*\/?\s*(.+)$/); if (m) out.main_mark = clean(m[1]) })
      cells.forEach(c => { const m = String(c).match(/^側\s*[嘜麥唛][:：]\s*\/?\s*(.+)$/); if (m) out.side_mark = clean(m[1]) })
    }
  }
  // 品項：工廠單價「35.1 x 38 霧鎳 / 35.1 x 17 霧金」或客戶單價「2.95x45 / 2.85x10」
  const pairs = s => [...String(s || '').matchAll(/(\d+(?:\.\d+)?)\s*[x×*]\s*([\d,]+)\s*([^\d/]*)/gi)].map(m => ({ unit: Number(m[1]), qty: Number(m[2].replace(/,/g, '')), desc: m[3].trim() }))
  const fp = pairs(out.facUnit), cp = pairs(out.custUnit)
  const qtyTotal = n(String(out.qtyText || '').match(/共\s*([\d,]+)/)?.[1] || out.qtyText)
  const sameFacUnit = fp.length > 1 && fp.every(p => p.unit === fp[0].unit)
  if (cp.length > 1 && (fp.length <= 1 || sameFacUnit))
    // 客戶端拆價（例：有雷雕 2.95x45、無雷雕 2.85x10），工廠單價都一樣
    out.items = cp.map(p => ({ description: p.desc, qty: p.qty, customer_unit_usd: p.unit, factory_unit: fp[0]?.unit ?? n(out.facUnit) ?? '' }))
  else if (fp.length > 1)
    out.items = fp.map(p => ({ description: p.desc, qty: p.qty, factory_unit: p.unit, customer_unit_usd: cp.length > 1 ? '' : (n(out.custUnit) ?? '') }))
  else out.items = [{ description: '', qty: qtyTotal || '', customer_unit_usd: n(out.custUnit) ?? '', factory_unit: n(out.facUnit) ?? '' }]
  out.qty_total = qtyTotal || ''
  out.colors = Array.from({ length: Math.max(out.colors.length, 0) }, (_, i) => out.colors[i] || '').filter((c, i, a) => c || a.slice(i).some(Boolean))
  return out
}
