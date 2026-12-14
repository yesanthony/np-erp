import { useState } from 'react'
import { supabase } from '../supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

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

  return (
    <div className="center">
      <form className="card narrow" onSubmit={login}>
        <div className="brand big">儒將 NP<span>訂單後台</span></div>
        <label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus /></label>
        <label>密碼<input type="password" value={pw} onChange={e => setPw(e.target.value)} /></label>
        <button className="primary" disabled={busy}>登入</button>
        <button type="button" className="link" onClick={reset}>忘記密碼</button>
        {msg && <p className="hint">{msg}</p>}
      </form>
    </div>
  )
}

// 第一次登入（邀請信）或重設密碼
export function SetPassword({ onDone, email }) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState('')
  async function submit(e) {
    e.preventDefault()
    if (pw.length < 8) return setMsg('密碼至少 8 碼')
    if (pw !== pw2) return setMsg('兩次輸入的密碼不一樣')
    const { error } = await supabase.auth.updateUser({ password: pw })
    if (error) return setMsg(error.message)
    history.replaceState(null, '', window.location.pathname)
    onDone()
  }
  return (
    <div className="center">
      <form className="card narrow" onSubmit={submit}>
        <div className="brand big">儒將 NP<span>訂單後台</span></div>
        <p className="hint">{email}，請設定你的登入密碼。</p>
        <label>新密碼（至少 8 碼）<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoFocus /></label>
        <label>再輸入一次<input type="password" value={pw2} onChange={e => setPw2(e.target.value)} /></label>
        <button className="primary">設定密碼並進入系統</button>
        {msg && <p className="hint">{msg}</p>}
      </form>
    </div>
  )
}
