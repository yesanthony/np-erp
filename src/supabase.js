import { createClient } from '@supabase/supabase-js'

// 前端用的公開金鑰（publishable key）。資料安全由資料庫的權限規則（RLS）把關。
const url = import.meta.env.VITE_SUPABASE_URL || 'https://iujakpkdflnruqznlocj.supabase.co'
const key = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_EnUJSl_Uii0SAIl7to1dpw_GI0oZ2vG'

// 邀請信、重設密碼信的連結會帶 type=invite / type=recovery，要在 supabase 處理網址之前先記下來
export const NEEDS_PASSWORD = /type=(invite|recovery)/.test(window.location.hash)

export const supabase = createClient(url, key)

export const STATUS = {
  draft: '草稿', ordered: '已下單', in_production: '生產中', ready: '待出貨',
  partial_shipped: '部分出貨', shipped: '已出貨', closed: '結案', cancelled: '取消',
}
export const OPEN_STATUS = ['ordered', 'in_production', 'ready', 'partial_shipped']
export const TEMPLATE = {
  badge: '徽章標準單', lanyard: '織帶類', misc: '雜項類', ribbon_sub: '彩帶子單', number_sub: '數字章子單',
}
export const CHARGE_KINDS = {
  customer: ['Tooling', 'Ribbon charge', 'Sticker fee', 'DHL freight', '其他'],
  factory: ['模費', '版費', '少量費', '上機費', '架模費', '基本費', '打樣費', '盒子', '雜費', '其他'],
}
export const ROLE = { sales: '業務', shipping_tw: '台灣船務', shipping_cn: '中國船務', manager: '主管', admin: '管理者' }

export const today = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10)
export const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
export const fmt = (n, d = 2) => (n === null || n === undefined || n === '') ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d })

// 嘜頭範本：{電腦編號}、{PO}
export const fillMark = (tpl, o) => (tpl || '').replaceAll('{電腦編號}', o.order_no || '（存檔後產生）').replaceAll('{PO}', o.customer_po || '')

// 舊單原始 PDF（存在 Storage 的 originals/電腦編號.pdf），沒有就回傳 null
export async function originalPdfUrl(orderNo) {
  if (!orderNo) return null
  const { data, error } = await supabase.storage.from('originals').createSignedUrl(`${orderNo}.pdf`, 1800)
  return error ? null : data.signedUrl
}

// 舊單原始 Word（originals/電腦編號.docx）
export async function originalDocxUrl(orderNo) {
  if (!orderNo) return null
  const { data, error } = await supabase.storage.from('originals').createSignedUrl(`${orderNo}.docx`, 1800)
  return error ? null : data.signedUrl
}
