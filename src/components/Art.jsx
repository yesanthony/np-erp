import { useEffect, useRef, useState } from 'react'
import { supabase } from '../supabase'

/* 圖稿及標示：區塊 = { type:'image', path, caption, size:'s'|'m'|'l' }
                     | { type:'table', rows:[[...]] }
                     | { type:'text', text } */

const BUCKET = 'attachments'
const cache = new Map()   // path → signed url

export async function signPaths(paths) {
  const need = [...new Set(paths.filter(p => p && !cache.has(p)))]
  if (need.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(need, 3600)
    ;(data || []).forEach(x => x.signedUrl && cache.set(x.path, x.signedUrl))
  }
  return Object.fromEntries(paths.filter(Boolean).map(p => [p, cache.get(p)]))
}

export function useSigned(paths) {
  const [urls, setUrls] = useState({})
  const key = paths.filter(Boolean).join('|')
  useEffect(() => { if (key) signPaths(paths).then(setUrls) }, [key])
  return urls
}

export async function uploadImage(file, folder) {
  const ext = (file.name?.split('.').pop() || file.type.split('/')[1] || 'png').toLowerCase()
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || 'image/png' })
  if (error) throw error
  return path
}

/* ===== 顯示（訂購單上） ===== */
export function ArtView({ blocks = [] }) {
  const urls = useSigned(blocks.filter(b => b.type === 'image').map(b => b.path))
  if (!blocks.length) return null
  return (
    <div className="art">
      {blocks.map((b, i) => {
        if (b.type === 'image') return (
          <figure key={i} className={`art-img ${b.size || 'm'}`}>
            {urls[b.path] ? <img src={urls[b.path]} crossOrigin="anonymous" alt={b.caption || ''} /> : <div className="ph">圖片載入中</div>}
            {b.caption && <figcaption>{b.caption}</figcaption>}
          </figure>)
        if (b.type === 'table') return (
          <table key={i} className="art-tbl"><tbody>{b.rows.map((r, ri) => <tr key={ri}>{r.map((c, ci) => ri === 0 || ci === 0 ? <th key={ci}>{c}</th> : <td key={ci}>{c}</td>)}</tr>)}</tbody></table>)
        return <p key={i} className="art-txt">{b.text}</p>
      })}
    </div>
  )
}

/* ===== 編輯（開單頁） ===== */
export function ArtEditor({ blocks, onChange, folder }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef(null)
  const urls = useSigned(blocks.filter(b => b.type === 'image').map(b => b.path))
  const set = (i, patch) => onChange(blocks.map((b, j) => j === i ? { ...b, ...patch } : b))
  const move = (i, d) => { const a = [...blocks]; const [x] = a.splice(i, 1); a.splice(Math.max(0, Math.min(a.length, i + d)), 0, x); onChange(a) }
  const del = i => onChange(blocks.filter((_, j) => j !== i))

  async function addFiles(files) {
    const imgs = [...files].filter(f => f.type.startsWith('image/'))
    if (!imgs.length) return
    setBusy(true); setErr('')
    try {
      const added = []
      for (const f of imgs) added.push({ type: 'image', path: await uploadImage(f, folder), caption: '', size: imgs.length > 2 ? 's' : 'm' })
      onChange([...blocks, ...added])
    } catch (e) { setErr('上傳失敗：' + e.message) }
    setBusy(false)
  }

  // 在編輯區按 Ctrl+V / ⌘V 貼上截圖
  useEffect(() => {
    const el = box.current; if (!el) return
    const onPaste = e => { if (e.clipboardData?.files?.length) { e.preventDefault(); addFiles(e.clipboardData.files) } }
    el.addEventListener('paste', onPaste)
    return () => el.removeEventListener('paste', onPaste)
  })

  return (
    <div ref={box} tabIndex={0} className="art-edit"
      onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files) }}>
      <div className="art-tools">
        <label className="btnlike">📷 上傳圖片<input type="file" accept="image/*" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = '' }} /></label>
        <button onClick={() => onChange([...blocks, { type: 'table', rows: [['', '2027', '2028'], ['仿金', '', ''], ['鎳', '', '']] }])}>▦ 插入表格</button>
        <button onClick={() => onChange([...blocks, { type: 'text', text: '' }])}>✎ 加文字說明</button>
        <span className="hint">{busy ? '上傳中…' : '點這個區塊後按 ⌘V / Ctrl+V 可直接貼上截圖，也可以把圖片拖進來'}</span>
      </div>
      {err && <p className="warn">{err}</p>}
      {!blocks.length && <div className="art-empty">還沒有圖稿。貼上、拖曳或上傳圖片，或插入表格。</div>}
      {blocks.map((b, i) => (
        <div key={i} className="art-row">
          <div className="art-ctl">
            <button className="link" disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
            <button className="link" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>▼</button>
            <button className="link danger" onClick={() => del(i)}>刪除</button>
          </div>
          {b.type === 'image' && (
            <div className="art-imgedit">
              {urls[b.path] ? <img src={urls[b.path]} alt="" /> : <div className="ph">載入中</div>}
              <div className="grow">
                <input placeholder="圖片說明（例：背面凹槽放 27x5mm 貼紙）" value={b.caption || ''} onChange={e => set(i, { caption: e.target.value })} />
                <div className="seg">{[['s', '小'], ['m', '中'], ['l', '大（整列）']].map(([k, l]) =>
                  <button key={k} className={(b.size || 'm') === k ? 'on' : ''} onClick={() => set(i, { size: k })}>{l}</button>)}</div>
              </div>
            </div>)}
          {b.type === 'text' && <textarea rows="2" className="grow" placeholder="文字說明" value={b.text} onChange={e => set(i, { text: e.target.value })} />}
          {b.type === 'table' && <TableEdit rows={b.rows} onChange={rows => set(i, { rows })} />}
        </div>))}
    </div>
  )
}

function TableEdit({ rows, onChange }) {
  const setCell = (r, c, v) => onChange(rows.map((row, ri) => ri === r ? row.map((x, ci) => ci === c ? v : x) : row))
  const cols = rows[0]?.length || 1
  return (
    <div className="grow">
      <table className="art-tbl edit"><tbody>{rows.map((row, r) => (
        <tr key={r}>{row.map((c, ci) => <td key={ci}><input value={c} onChange={e => setCell(r, ci, e.target.value)} /></td>)}</tr>))}</tbody></table>
      <div className="seg">
        <button onClick={() => onChange([...rows, Array(cols).fill('')])}>＋列</button>
        <button onClick={() => onChange(rows.map(r => [...r, '']))}>＋欄</button>
        <button disabled={rows.length < 2} onClick={() => onChange(rows.slice(0, -1))}>－列</button>
        <button disabled={cols < 2} onClick={() => onChange(rows.map(r => r.slice(0, -1)))}>－欄</button>
      </div>
    </div>
  )
}

/* ===== 單張圖片挑選（客戶正嘜圖等） ===== */
export function ImagePick({ path, onChange, folder, label = '上傳圖片', disabled }) {
  const urls = useSigned([path])
  const [busy, setBusy] = useState(false)
  async function pick(files) {
    const f = [...files].find(x => x.type.startsWith('image/')); if (!f) return
    setBusy(true); try { onChange(await uploadImage(f, folder)) } finally { setBusy(false) }
  }
  return (
    <div className="imgpick" tabIndex={0} onPaste={e => e.clipboardData?.files?.length && pick(e.clipboardData.files)}>
      {path && urls[path] && <img src={urls[path]} alt="" />}
      {!disabled && <label className="btnlike">{busy ? '上傳中…' : label}<input type="file" accept="image/*" hidden onChange={e => pick(e.target.files)} /></label>}
      {!disabled && path && <button className="link danger" onClick={() => onChange(null)}>移除</button>}
    </div>
  )
}
