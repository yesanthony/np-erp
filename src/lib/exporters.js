import * as XLSX from 'xlsx'
import { saveAs } from 'file-saver'
import { Document, Packer, Paragraph, Table, TableRow, TableCell, TextRun, WidthType, AlignmentType, BorderStyle, ImageRun } from 'docx'
import { signPaths } from '../components/Art'
import { STATUS, TEMPLATE, fmt, fillMark } from '../supabase'
import { parseBlocks, buildGrid, isLabel } from '../components/OrderPaper'

// ===== Excel =====
export function exportOrdersExcel(rows) {
  const data = rows.map(r => ({
    電腦編號: r.order_no, 下單日: r.order_date, 交期: r.due_date, 客戶: r.customer_code, 工廠: r.factory_code,
    業務: r.sales_code, 'LOGO/品名': r.logo, PO: r.customer_po, 數量: r.qty_total, '營業額USD': r.revenue_usd,
    狀態: STATUS[r.status], 續訂舊單: r.reorder_of,
  }))
  const ws = XLSX.utils.json_to_sheet(data)
  ws['!cols'] = [22, 11, 11, 6, 6, 6, 40, 14, 8, 11, 8, 22].map(w => ({ wch: w }))
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '訂單')
  XLSX.writeFile(wb, `NP訂單_${new Date().toISOString().slice(0, 10)}.xlsx`)
}

// 給中國船務：出貨表（不含金額）
export function exportShippingExcel(rows, ym) {
  const data = rows.map(r => ({
    預計出貨: r.planned_date, 電腦編號: r.order_no, 客戶: r.customer_code, 工廠: r.factory_code, 品名: r.logo,
    數量: r.qty ?? r.qty_total, 出貨方式: r.ship_method || r.ship_terms, 送貨地點: r.destination || r.delivery,
    包裝: r.packaging, 正嘜: r.main_mark, 側嘜: r.side_mark, 實際出貨: r.actual_date, 追蹤號碼: r.tracking_no, 重量kg: r.weight_kg,
  }))
  const ws = XLSX.utils.json_to_sheet(data)
  ws['!cols'] = [11, 22, 6, 6, 36, 8, 30, 24, 30, 30, 24, 11, 16, 8].map(w => ({ wch: w }))
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, '出貨表')
  XLSX.writeFile(wb, `NP出貨表_${ym}.xlsx`)
}

// ===== Word（儒將訂購單）=====
const b = { style: BorderStyle.SINGLE, size: 4, color: '000000' }
const borders = { top: b, bottom: b, left: b, right: b }
const cell = (text, opt = {}) => new TableCell({
  borders, columnSpan: opt.span, width: opt.w ? { size: opt.w, type: WidthType.PERCENTAGE } : undefined,
  shading: opt.head ? { fill: 'EEEEEE' } : undefined,
  children: String(text ?? '').split('\n').map(line => new Paragraph({ children: [new TextRun({ text: line, bold: !!opt.head, size: 20, font: 'Microsoft JhengHei' })] })),
})
const row = (...cells) => new TableRow({ children: cells })
const table = rows => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows })
const title = (t, size = 32) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 160, after: 120 }, children: [new TextRun({ text: t, bold: true, size, font: 'Microsoft JhengHei' })] })

// 下載圖片給 Word 用（依大小縮放）
const WIDTH = { s: 150, m: 260, l: 560 }
async function imageRun(url, size = 'm') {
  const buf = await (await fetch(url)).arrayBuffer()
  const dims = await new Promise(r => { const im = new Image(); im.onload = () => r([im.naturalWidth, im.naturalHeight]); im.onerror = () => r([400, 300]); im.src = URL.createObjectURL(new Blob([buf])) })
  const w = Math.min(WIDTH[size] || 260, dims[0]), h = Math.round(w * dims[1] / dims[0])
  const type = /\.png(\?|$)/i.test(url) ? 'png' : /\.gif(\?|$)/i.test(url) ? 'gif' : 'jpg'
  return new ImageRun({ data: buf, type, transformation: { width: w, height: h } })
}

async function artChildren(o) {
  const blocks = o.art_blocks || []
  const urls = await signPaths([...blocks.filter(b => b.type === 'image').map(b => b.path), o.main_mark_image].filter(Boolean))
  const out = []
  if (o.remarks) out.push(new Paragraph({ children: [new TextRun({ text: o.remarks, size: 20, font: 'Microsoft JhengHei' })] }))
  for (const b of blocks) {
    if (b.type === 'image' && urls[b.path]) {
      try { out.push(new Paragraph({ children: [await imageRun(urls[b.path], b.size)] })) } catch { /* 圖片讀不到就略過 */ }
      if (b.caption) out.push(new Paragraph({ children: [new TextRun({ text: b.caption, size: 18, font: 'Microsoft JhengHei' })] }))
    } else if (b.type === 'table') {
      out.push(table(b.rows.map((r, ri) => row(...r.map((c, ci) => cell(c, { head: ri === 0 || ci === 0 }))))))
    } else if (b.type === 'text' && b.text) out.push(new Paragraph({ children: [new TextRun({ text: b.text, size: 20, font: 'Microsoft JhengHei' })] }))
  }
  return { out, markUrl: urls[o.main_mark_image] }
}

export async function exportOrderWord({ o, items, charges, sales, shipStaff, fac, mode, ships = [] }) {
  const cust = charges.filter(c => c.side === 'customer')
  const facc = charges.filter(c => c.side === 'factory')
  const colors = Array.isArray(o.colors) ? o.colors : []
  const kids = []
  if (o.is_legacy && !items.length && !o.material) {
    // 歷史單：還原成和原本 Word 一樣的表格
    for (const b of parseBlocks(o.legacy_text)) {
      if (b.type === 'p') {
        if (/訂\s*購\s*單/.test(b.text)) kids.push(title(b.text.replace(/\s+/g, ' ')))
        else if (/^(圖稿及標示|說明事項)$/.test(b.text)) kids.push(title(b.text, 24))
        else kids.push(new Paragraph({ children: [new TextRun({ text: b.text.replaceAll(' / ', '\n'), size: 20, font: 'Microsoft JhengHei' })] }))
        continue
      }
      const grid = buildGrid(b.rows)
      kids.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: grid.map(r => new TableRow({
        children: r.filter(c => !c.skip).map(c => new TableCell({
          borders, rowSpan: c.rs > 1 ? c.rs : undefined, columnSpan: c.cs > 1 ? c.cs : undefined,
          shading: isLabel(c.t) ? { fill: 'EEEEEE' } : undefined,
          children: c.t.split(' / ').map(l => new Paragraph({ children: [new TextRun({ text: l, size: 20, bold: isLabel(c.t), font: 'Microsoft JhengHei' })] })),
        })),
      })) }))
    }
  } else {
    if (mode === 'internal') kids.push(title('製作單', 24), table([
      row(cell('LOGO', { head: true }), cell(o.logo, { span: 3 }), cell('單價', { head: true }), cell(items.map(i => i.customer_unit_usd).filter(Boolean).join(' / '))),
      row(cell('PO#', { head: true }), cell(o.customer_po), cell('SHIPPING', { head: true }), cell(o.ship_terms, { span: 3 })),
      row(cell('其他費用', { head: true }), cell(cust.map(c => `${c.kind} ${c.currency} ${fmt(c.amount)}`).join('；'), { span: 3 }), cell('營業額USD', { head: true }), cell(fmt(o.revenue_usd))),
    ]))
    kids.push(title(`儒 將 訂 購 單${o.template !== 'badge' ? `（${TEMPLATE[o.template]}）` : ''}`), table([
      row(cell('電腦編號', { head: true, w: 15 }), cell(o.order_no, { w: 35 }), cell('訂貨日期', { head: true, w: 15 }), cell(o.order_date, { span: 3 })),
      row(cell('廠商名稱', { head: true }), cell(fac?.name || o.factory_code), cell('尺寸', { head: true }), cell(o.size_w), cell(o.size_h), cell(o.thickness)),
      row(cell('材質', { head: true }), cell((o.material || '') + (o.shared_mold_of ? `（共用舊模 ${o.shared_mold_of}）` : ''), { span: 5 })),
      row(cell('顏色', { head: true }), cell(colors.map((c, i) => c ? `${i + 1}. ${c}` : '').filter(Boolean).join('   '), { span: 5 })),
      row(cell('配件', { head: true }), cell(o.accessory), cell('背模', { head: true }), cell(o.back_mold, { span: 3 })),
      row(cell('電鍍', { head: true }), cell(o.plating, { span: 5 })),
      row(cell('包裝', { head: true }), cell(o.packaging, { span: 3 }), cell('續訂舊單', { head: true }), cell(o.reorder_of)),
      row(cell('製作數量', { head: true }), cell((items.length > 1 ? items.map(i => `${i.description} x ${fmt(i.qty, 0)}`).join('、') + '，' : '') + `共 ${fmt(o.qty_total, 0)} PCS`, { span: 5 })),
      row(cell('交貨日期', { head: true }), cell(ships.filter(b => b.planned_date).length > 1
        ? ships.filter(b => b.planned_date).map(b => `${b.date_note || b.planned_date}  ${b.ship_method || ''} ${b.destination || ''}  (共${fmt(b.qty, 0)})${b.item_qty ? '  ' + Object.entries(b.item_qty).map(([k, v]) => `${k} ${v}`).join(' / ') : ''}`).join('\n')
        : `${o.due_date || ''}  ${ships[0]?.ship_method || ''} ${o.delivery || ''}`, { span: 5 })),
    ]))
    const art = await artChildren(o)
    kids.push(title('圖稿及標示', 24), ...art.out)
    let markRun = null
    if (art.markUrl) { try { markRun = await imageRun(art.markUrl, 's') } catch { markRun = null } }
    kids.push(title('說明事項', 24), table([
      row(cell(`下單方式：本單僅 e-mail 下單\n訂單根據：${o.reorder_of ? '續訂單' : '依說明及確認圖稿製作'}${o.artwork_no ? ' #' + o.artwork_no : ''}\n船務人員：${shipStaff ? `${shipStaff.name_en || ''} ${shipStaff.name_zh || ''}（分機 ${shipStaff.ext || ''}）${shipStaff.email || ''}` : ''}`, { span: 2 }),
        markRun ? new TableCell({ borders, children: [new Paragraph({ children: [new TextRun({ text: '正嘜 ' + fillMark(o.main_mark, o), size: 20, font: 'Microsoft JhengHei' })] }), new Paragraph({ children: [markRun] })] })
          : cell('正嘜\n' + fillMark(o.main_mark, o)), cell('側嘜\n' + (o.side_mark || ''))),
      row(cell(`單價（${o.factory_currency}）`, { head: true }), cell(items.map(i => `${fmt(i.factory_unit)}${items.length > 1 ? ' x ' + fmt(i.qty, 0) + ' ' + (i.description || '') : ''}`).join('；')),
        cell(facc.map(c => c.kind).join(' / ') || '其他費用', { head: true }), cell(`${facc.map(c => fmt(c.amount)).join(' / ')}  總金額：${o.factory_currency} ${fmt(o.factory_total)}`)),
    ]))
    kids.push(new Paragraph({ spacing: { before: 200 }, children: [new TextRun({ text: sales ? `${sales.name_en || ''} ${sales.name_zh || ''} 分機 ${sales.ext || ''} E-MAIL ${sales.email || ''}` : o.sales_code, size: 20 })] }))
  }
  const doc = new Document({ sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children: kids }] })
  saveAs(await Packer.toBlob(doc), `${o.order_no}${mode === 'internal' ? '_內部' : ''}.docx`)
}
