import { useEffect, useRef, useState } from 'react'
import { renderAsync } from 'docx-preview'

// 在瀏覽器裡直接畫出原始 Word（排版、表格、圖片都照原檔）
export default function DocxView({ url, height = '78vh' }) {
  const box = useRef(null)
  const [state, setState] = useState('loading')
  useEffect(() => {
    let alive = true
    setState('loading')
    ;(async () => {
      try {
        const blob = await (await fetch(url)).blob()
        if (!alive || !box.current) return
        box.current.innerHTML = ''
        await renderAsync(blob, box.current, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: true, breakPages: true, experimental: true })
        setState('ok')
      } catch (e) { if (alive) setState('error') }
    })()
    return () => { alive = false }
  }, [url])
  return (
    <div className="docxview" style={{ height }}>
      {state === 'loading' && <p className="hint">Word 載入中…</p>}
      {state === 'error' && <p className="hint">這份 Word 無法在網頁上顯示，請按「下載原始 Word」用 Word 開啟。</p>}
      <div ref={box} />
    </div>
  )
}
