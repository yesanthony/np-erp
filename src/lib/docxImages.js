import JSZip from 'jszip'
import { uploadImage } from '../components/Art'

// 從原始 Word 抽出內文裡的圖片（頁首的 logo、印章不在內文，不會抽出）
export async function extractDocxImages(url, folder) {
  const zip = await JSZip.loadAsync(await (await fetch(url)).arrayBuffer())
  const doc = await zip.file('word/document.xml')?.async('string')
  const rels = await zip.file('word/_rels/document.xml.rels')?.async('string')
  if (!doc || !rels) return []
  const target = {}
  for (const m of rels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"[^>]*>/g)) target[m[1]] = m[2]
  for (const m of rels.matchAll(/<Relationship [^>]*Target="([^"]+)"[^>]*Id="([^"]+)"[^>]*>/g)) target[m[2]] = m[1]
  const seen = new Set(), files = []
  for (const m of doc.matchAll(/r:embed="([^"]+)"/g)) {
    const t = target[m[1]]
    if (!t || seen.has(t) || !/\.(png|jpe?g|gif)$/i.test(t)) continue
    seen.add(t)
    const f = zip.file('word/' + t.replace(/^\.?\//, ''))
    if (!f) continue
    const data = await f.async('uint8array')
    if (data.length < 8000) continue   // 太小的通常是圖示、小 logo
    const ext = t.split('.').pop().toLowerCase()
    files.push(new File([data], `old.${ext}`, { type: ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/jpeg' }))
  }
  const blocks = []
  for (const f of files) blocks.push({ type: 'image', path: await uploadImage(f, folder), caption: '', size: files.length > 2 ? 's' : 'm' })
  return blocks
}
