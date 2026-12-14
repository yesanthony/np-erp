import { createContext, useContext, useEffect, useState } from 'react'
import { NavLink, Route, Routes, Navigate } from 'react-router-dom'
import { supabase, ROLE, NEEDS_PASSWORD } from './supabase'
import Login, { SetPassword } from './pages/Login'
import Dashboard from './pages/Dashboard'
import Orders from './pages/Orders'
import OrderEdit from './pages/OrderEdit'
import OrderView from './pages/OrderView'
import Calendar from './pages/Calendar'
import Customers from './pages/Customers'

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

export default function App() {
  const [session, setSession] = useState(undefined)
  const [pwDone, setPwDone] = useState(false)
  const [me, setMe] = useState(null)
  const [ref, setRef] = useState({ staff: [], customers: [], factories: [], settings: {} })

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setMe(null); return }
    ;(async () => {
      const { data: m } = await supabase.rpc('me')
      setMe(m && m.id ? m : false)
      await loadRef()
    })()
  }, [session])

  async function loadRef() {
    const [s, c, f, st] = await Promise.all([
      supabase.from('staff').select('*').order('code'),
      supabase.from('customers').select('*').order('code'),
      supabase.from('factories').select('*').order('code'),
      supabase.from('settings').select('*'),
    ])
    setRef({
      staff: s.data || [], customers: c.data || [], factories: f.data || [],
      settings: Object.fromEntries((st.data || []).map(x => [x.key, x.value])),
    })
  }

  if (session === undefined) return <div className="center">載入中…</div>
  if (!session) return <Login />
  if (NEEDS_PASSWORD && !pwDone) return <SetPassword onDone={() => setPwDone(true)} email={session.user.email} />
  if (me === null) return <div className="center">載入中…</div>
  if (me === false) return (
    <div className="center"><div className="card narrow">
      <h2>帳號尚未開通</h2>
      <p>{session.user.email} 還沒有對應到系統人員資料，請聯絡管理者。</p>
      <button onClick={() => supabase.auth.signOut()}>登出</button>
    </div></div>
  )

  const office = me.role !== 'shipping_cn'
  return (
    <Ctx.Provider value={{ me, ref, reloadRef: loadRef, office }}>
      <div className="shell">
        <aside className="nav no-print">
          <div className="brand">儒將 NP<span>訂單後台</span></div>
          <NavLink to="/" end>Dashboard</NavLink>
          {office && <NavLink to="/orders">訂單管理</NavLink>}
          {office && me.role !== 'shipping_tw' && <NavLink to="/orders/new">＋ 新增訂單</NavLink>}
          <NavLink to="/calendar">出貨行事曆</NavLink>
          {office && <NavLink to="/customers">客戶管理</NavLink>}
          <div className="who">
            <b>{me.name_zh || me.name_en}</b> · {ROLE[me.role]}
            <button className="link" onClick={() => supabase.auth.signOut()}>登出</button>
          </div>
        </aside>
        <main className="main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            {office && <Route path="/orders" element={<Orders />} />}
            {office && <Route path="/orders/new" element={<OrderEdit />} />}
            {office && <Route path="/orders/:id/edit" element={<OrderEdit />} />}
            {office && <Route path="/orders/:id" element={<OrderView />} />}
            <Route path="/calendar" element={<Calendar />} />
            {office && <Route path="/customers" element={<Customers />} />}
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
    </Ctx.Provider>
  )
}
