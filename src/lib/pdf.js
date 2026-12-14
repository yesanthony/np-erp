import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'

// 把畫面上的訂購單（.paper）轉成 A4 PDF
export async function paperToPdf(el) {
  // 等圖片載入完
  await Promise.all([...el.querySelectorAll('img')].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r })))
  const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 900 })
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const pw = 210, ph = 297, m = 8
  const w = pw - m * 2
  const pxPerMm = canvas.width / w
  const pageH = Math.floor((ph - m * 2) * pxPerMm)
  for (let y = 0, i = 0; y < canvas.height; y += pageH, i++) {
    const h = Math.min(pageH, canvas.height - y)
    const part = document.createElement('canvas'); part.width = canvas.width; part.height = h
    part.getContext('2d').drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h)
    if (i) pdf.addPage()
    pdf.addImage(part.toDataURL('image/jpeg', 0.9), 'JPEG', m, m, w, h / pxPerMm)
  }
  return pdf.output('blob')
}
