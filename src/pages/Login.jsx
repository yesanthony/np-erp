import { useState } from 'react'
import { supabase } from '../supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const recovery = window.location.hash.includes('type=recovery') || window.location.hash.includes('type=invite')

  async function login(e) {
    e.preventDefault(); setBusy(true); setMsg('')
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
    if (error) setMsg('登入失敗：Email 或密碼不正確')
    setBusy(false)
  }
  async function reset() {
    if (!email) return setMsg('請先輸入 Email')
    await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    setMsg('已寄出重設密碼信，請到信箱收信')
  }
  async function setPassword(e) {
    e.preventDefault()
    if (pw.length < 8) return setMsg('密碼至少 8 碼')
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) return setMsg(error.message)
    window.location.hash = ''; window.location.reload()
  }

  return (
    <div className="center">
      <form className="card narrow" onSubmit={recovery ? setPassword : login}>
        <div className="brand big">儒將 NP<span>訂單後台</span></div>
        {!recovery && <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus /></label>}
        <label>{recovery ? '設定新密碼（至少 8 碼）' : '密碼'}<input type="password" value={pw} onChange={e => setPw(e.target.value)} /></label>
        <button className="primary" disabled={busy}>{recovery ? '設定密碼並登入' : '登入'}</button>
        {!recovery && <button type="button" className="link" onClick={reset}>忘記密碼</button>}
        {msg && <p className="hint">{msg}</p>}
      </form>
    </div>
  )
}
