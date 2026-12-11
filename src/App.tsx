import { useCallback, useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const URL_ = import.meta.env.VITE_SUPABASE_URL || "https://YOUR_PROJECT_REF.supabase.co";
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || "YOUR_SUPABASE_ANON_KEY";
const sb = createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false } });
const tg = (window as any).Telegram?.WebApp;
type Row = Record<string, any>;
const money = (n: number) => "৳" + Number(n || 0).toFixed(2);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
const open = (u: string) => (u.includes("t.me") && tg?.openTelegramLink ? tg.openTelegramLink(u) : tg?.openLink ? tg.openLink(u) : window.open(u, "_blank"));

const Card = ({ children, className = "" }: any) => (
  <div className={`rounded-2xl border border-emerald-500/20 bg-[#07100b] p-4 ${className}`}>{children}</div>
);
const Btn = ({ children, ...p }: any) => (
  <button {...p} className={`rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-black transition active:scale-95 disabled:opacity-40 ${p.className || ""}`}>{children}</button>
);
const Pill = ({ s }: { s: string }) => {
  const c = s === "approved" ? "bg-emerald-400/20 text-emerald-300" : s === "rejected" ? "bg-red-500/20 text-red-300" : "bg-amber-400/20 text-amber-300";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c}`}>{s}</span>;
};

export default function App() {
  const [ready, setReady] = useState(false), [err, setErr] = useState(""), [tab, setTab] = useState("home"), [toast, setToast] = useState("");
  const [me, setMe] = useState<Row>({}), [tasks, setTasks] = useState<Row[]>([]), [claims, setClaims] = useState<Row[]>([]);
  const [tx, setTx] = useState<Row[]>([]), [wds, setWds] = useState<Row[]>([]), [quizzes, setQuizzes] = useState<Row[]>([]), [cfg, setCfg] = useState<Row>({});
  const [started, setStarted] = useState<Record<string, number>>({});

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2600); };
  const load = useCallback(async () => {
    const { data: u, error: authError } = await sb.auth.getUser();
    if (authError || !u.user) throw new Error("Login session expired. Reopen the Mini App in Telegram.");
    const uid = u.user.id;
    const [p, t, c, x, w, q, s] = await Promise.all([
      sb.from("profiles").select("*").eq("id", uid).single(),
      sb.from("tasks").select("*").eq("active", true).order("sort"),
      sb.from("task_claims").select("task_id,claim_day"),
      sb.from("transactions").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(15),
      sb.from("withdrawals").select("*").eq("user_id", uid).order("created_at", { ascending: false }).limit(20),
      sb.rpc("get_quizzes"), sb.from("app_settings").select("*"),
    ]);
    const failed = [p,t,c,x,w,q,s].find((r: any) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
    setMe(p.data || {}); setTasks(t.data || []); setClaims(c.data || []); setTx(x.data || []); setWds(w.data || []);
    setQuizzes(q.data || []); setCfg(Object.fromEntries((s.data || []).map((r: Row) => [r.key, Number(r.value)])));
  }, []);

  useEffect(() => {
    tg?.ready(); tg?.expand(); tg?.setHeaderColor?.("#000000"); tg?.setBackgroundColor?.("#000000");
    (async () => {
      try {
        if (URL_.includes("YOUR_PROJECT_REF") || ANON === "YOUR_SUPABASE_ANON_KEY") throw new Error("Supabase setup is incomplete. Add the project URL and anon key to .env.");
        if (!tg?.initData) throw new Error("Open this app from its Telegram Mini App button.");
        const r = await fetch(`${URL_}/functions/v1/telegram-auth`, { method: "POST", headers: { "Content-Type": "application/json", apikey: ANON }, body: JSON.stringify({ initData: tg.initData }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error || "Telegram authentication failed");
        const { error: sessionError } = await sb.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
        if (sessionError) throw sessionError;
        await load(); setReady(true);
      } catch (e: any) { setErr(e.message || "Unable to start the app"); }
    })();
  }, [load]);

  const act = async (p: PromiseLike<{ error: any }>, ok: string) => {
    const r: any = await p; if (r.error) flash(r.error.message); else { flash(ok); load(); }
  };
  const done = (t: Row) => claims.filter((c) => c.task_id === t.id && (t.repeat === "once" || c.claim_day === today())).length;
  const link = `https://t.me/${import.meta.env.VITE_BOT_USERNAME}/${import.meta.env.VITE_APP_SHORTNAME}?startapp=${me.referral_code}`;

  if (err) return <div className="grid min-h-screen place-items-center bg-black p-8 text-center text-red-400">{err}</div>;
  if (!ready) return <div className="grid min-h-screen place-items-center bg-black text-emerald-400">Loading…</div>;

  const Home = () => (
    <div className="space-y-4">
      <Card className="flex items-center gap-3">
        {me.photo_url ? <img src={me.photo_url} className="h-14 w-14 rounded-full ring-2 ring-emerald-400" /> : <div className="grid h-14 w-14 place-items-center rounded-full bg-emerald-400 text-xl font-black text-black">{me.first_name?.[0]}</div>}
        <div><div className="font-bold text-white">{me.first_name}</div><div className="text-xs text-emerald-300/70">@{me.username || "no-username"}</div></div>
      </Card>
      <Card className="bg-gradient-to-br from-emerald-500/25 to-[#07100b]">
        <div className="text-xs text-emerald-200/70">Available balance</div>
        <div className="text-4xl font-black text-emerald-300">{money(me.balance)}</div>
        <div className="mt-1 text-xs text-white/50">Total earned {money(me.total_earned)}</div>
      </Card>
      <Card>
        <div className="mb-2 flex justify-between text-sm text-white"><b>Referral link</b><span className="text-emerald-300">{me.referral_count} invited</span></div>
        <div className="break-all rounded-lg bg-black p-2 text-xs text-emerald-200">{link}</div>
        <div className="mt-2 flex gap-2">
          <Btn onClick={() => { navigator.clipboard?.writeText(link); flash("Link copied"); }}>Copy</Btn>
          <Btn onClick={() => open(`https://t.me/share/url?url=${encodeURIComponent(link)}`)}>Share</Btn>
        </div>
        <div className="mt-2 text-xs text-white/50">Earn {money(cfg.referral_reward)} per friend who joins.</div>
      </Card>
      <Card className="flex items-center justify-between">
        <div className="text-white"><b>Daily check-in</b><div className="text-xs text-white/50">+{money(cfg.checkin_reward)} every day</div></div>
        <Btn disabled={me.last_checkin === today()} onClick={() => act(sb.rpc("daily_checkin"), "Check-in bonus added")}>{me.last_checkin === today() ? "Done" : "Claim"}</Btn>
      </Card>
      <Card>
        <b className="text-white">Recent transactions</b>
        {tx.length === 0 && <div className="mt-2 text-sm text-white/40">No transactions yet. Complete a task to earn.</div>}
        {tx.map((t) => <div key={t.id} className="mt-2 flex justify-between text-sm"><span className="text-white/80">{t.note || t.type}<span className="block text-xs text-white/30">{new Date(t.created_at).toLocaleString()}</span></span><span className={t.amount < 0 ? "text-red-400" : "text-emerald-300"}>{t.amount < 0 ? "-" : "+"}{money(Math.abs(t.amount))}</span></div>)}
      </Card>
    </div>
  );

  const TaskRow = ({ t }: { t: Row }) => {
    const [, refreshClock] = useState(0);
    useEffect(() => { const timer = window.setInterval(() => refreshClock((v) => v + 1), 1000); return () => window.clearInterval(timer); }, []);
    const n = done(t), full = n >= t.daily_limit, st = started[t.id], left = st ? Math.max(0, t.min_seconds - Math.floor((Date.now() - st) / 1000)) : 0;
    let action: any = null;
    if (t.kind === "checkin") action = <Btn disabled={me.last_checkin === today()} onClick={() => act(sb.rpc("daily_checkin"), "Check-in bonus added")}>{me.last_checkin === today() ? "Done" : "Claim"}</Btn>;
    else if (t.kind === "referral") action = <Btn onClick={() => { navigator.clipboard?.writeText(link); flash("Link copied"); }}>Copy link</Btn>;
    else if (t.kind === "channel" || t.kind === "group") action = full ? <span className="text-emerald-300">Done</span> : <div className="flex gap-2"><Btn onClick={() => open(t.url)}>Join</Btn><Btn onClick={() => act(sb.functions.invoke("verify-join", { body: { task_id: t.id } }).then((r: any) => ({ error: r.error ? { message: r.data?.error || "Join first, then tap Verify" } : null })), "Reward added")}>Verify</Btn></div>;
    else action = full ? <span className="text-emerald-300">{t.repeat === "daily" ? "Come back tomorrow" : "Done"}</span> : !st ? <Btn onClick={async () => { const r = await sb.rpc("start_task", { p_task: t.id }); if (r.error) { flash(r.error.message); return; } setStarted((old) => ({ ...old, [t.id]: Date.now() })); if (t.url) open(t.url); }}>Start</Btn> : <Btn disabled={left > 0} onClick={() => act(sb.rpc("claim_task", { p_task: t.id }).then((r: any) => { if (!r.error) setStarted((old) => ({ ...old, [t.id]: 0 })); return r; }), "Reward added")}>{left > 0 ? `${left}s` : "Claim"}</Btn>;
    return (
      <Card className="flex items-center justify-between gap-2">
        <div className="text-white"><b>{t.title}</b><div className="text-xs text-white/50">{t.kind === "checkin" ? `+${money(cfg.checkin_reward)}` : t.kind === "referral" ? `+${money(cfg.referral_reward)} per friend · ${me.referral_count} invited` : `+${money(t.reward)}`}{t.daily_limit > 1 && ` · ${n}/${t.daily_limit} today`}</div></div>{action}
      </Card>
    );
  };

  const Tasks = () => (
    <div className="space-y-3">
      {tasks.map((t) => <TaskRow key={t.id} t={t} />)}
      <div className="pt-2 font-bold text-emerald-300">Quiz</div>
      {quizzes.length === 0 && <div className="text-sm text-white/40">No quizzes available right now.</div>}
      {quizzes.map((q) => (
        <Card key={q.id}>
          <div className="mb-2 text-white">{q.question} <span className="text-xs text-emerald-300">+{money(q.reward)}</span></div>
          <div className="grid gap-2">{(q.options as string[]).map((o, i) => <button key={i} disabled={q.answered} onClick={async () => { const r = await sb.rpc("submit_quiz", { p_quiz: q.id, p_choice: i }); if (r.error) { flash(r.error.message); return; } flash(r.data ? "Correct! Reward added" : "Wrong answer"); await load(); }} className="rounded-lg border border-emerald-500/30 px-3 py-2 text-left text-sm text-white disabled:opacity-40">{o}</button>)}</div>
          {q.answered && <div className="mt-2 text-xs text-white/40">Answered</div>}
        </Card>
      ))}
    </div>
  );

  const Withdraw = () => {
    const [m, setM] = useState("bKash"), [acc, setAcc] = useState(""), [amt, setAmt] = useState("");
    return (
      <div className="space-y-4">
        <Card>
          <div className="mb-3 flex gap-2">{["bKash", "Nagad"].map((x) => <button key={x} onClick={() => setM(x)} className={`flex-1 rounded-xl border py-2 font-bold ${m === x ? "border-emerald-400 bg-emerald-400 text-black" : "border-emerald-500/30 text-white"}`}>{x}</button>)}</div>
          <input value={acc} onChange={(e) => setAcc(e.target.value)} inputMode="numeric" placeholder="01XXXXXXXXX" className="mb-2 w-full rounded-xl border border-emerald-500/30 bg-black p-3 text-white outline-none focus:border-emerald-400" />
          <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" placeholder={`Amount (min ${money(cfg.min_withdraw)})`} className="mb-3 w-full rounded-xl border border-emerald-500/30 bg-black p-3 text-white outline-none focus:border-emerald-400" />
          <Btn className="w-full" disabled={!/^01[3-9]\d{8}$/.test(acc) || !Number.isFinite(Number(amt)) || Number(amt) <= 0 || Number(amt) > Number(me.balance || 0)} onClick={() => act(sb.rpc("request_withdraw", { p_method: m, p_account: acc.trim(), p_amount: Number(amt) }), "Withdrawal requested")}>Request withdrawal</Btn>
          <div className="mt-2 text-xs text-white/40">Balance {money(me.balance)}. Requests are reviewed manually.</div>
        </Card>
        <Card>
          <b className="text-white">History</b>
          {wds.length === 0 && <div className="mt-2 text-sm text-white/40">No withdrawals yet.</div>}
          {wds.map((w) => <div key={w.id} className="mt-2 flex items-center justify-between text-sm text-white/80"><span>{w.method} · {w.account}<span className="block text-xs text-white/30">{new Date(w.created_at).toLocaleDateString()}{w.note ? ` · ${w.note}` : ""}</span></span><span className="text-right">{money(w.amount)}<br /><Pill s={w.status} /></span></div>)}
        </Card>
      </div>
    );
  };

  const Admin = () => {
    const [w, setW] = useState<Row[]>([]), [u, setU] = useState<Row[]>([]), [t, setT] = useState<Row[]>([]);
    const [f, setF] = useState<Row>({ kind: "website", title: "", reward: 1, url: "", chat_id: "", min_seconds: 15, daily_limit: 1, repeat: "daily" });
    const ref = useCallback(async () => {
      setW((await sb.from("withdrawals").select("*,profiles(username,first_name)").eq("status", "pending").order("created_at")).data || []);
      setU((await sb.from("profiles").select("id,username,first_name,balance,banned").order("created_at", { ascending: false }).limit(30)).data || []);
      setT((await sb.from("tasks").select("*").order("sort")).data || []);
    }, []);
    useEffect(() => { ref(); }, [ref]);
    const run = async (p: PromiseLike<{ error: any }>) => { const r: any = await p; r.error ? flash(r.error.message) : (flash("Saved"), ref(), load()); };
    const inp = "w-full rounded-lg border border-emerald-500/30 bg-black p-2 text-sm text-white mb-2";
    return (
      <div className="space-y-4 text-white">
        <Card><b>Pending withdrawals ({w.length})</b>{w.map((x) => <div key={x.id} className="mt-2 text-sm"><div>{x.profiles?.first_name} · {x.method} {x.account} · <b>{money(x.amount)}</b></div><div className="mt-1 flex gap-2"><Btn onClick={() => run(sb.rpc("admin_set_withdrawal", { p_id: x.id, p_status: "approved" }))}>Approve</Btn><Btn className="!bg-red-500" onClick={() => run(sb.rpc("admin_set_withdrawal", { p_id: x.id, p_status: "rejected", p_note: "Rejected by admin" }))}>Reject</Btn></div></div>)}</Card>
        <Card><b>Tasks</b>{t.map((x) => <div key={x.id} className="mt-2 flex items-center justify-between text-sm"><span>{x.title} · {money(x.reward)}</span><Btn onClick={() => run(sb.from("tasks").update({ active: !x.active }).eq("id", x.id))}>{x.active ? "Disable" : "Enable"}</Btn></div>)}
          <div className="mt-3 border-t border-white/10 pt-3"><b className="text-sm">Add task</b>
            <select className={inp} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["website", "ads", "channel", "group"].map((k) => <option key={k}>{k}</option>)}</select>
            <input className={inp} placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
            <input className={inp} placeholder="Link" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
            <input className={inp} placeholder="@chat (channel/group)" value={f.chat_id} onChange={(e) => setF({ ...f, chat_id: e.target.value })} />
            <div className="flex gap-2"><input className={inp} type="number" placeholder="Reward" value={f.reward} onChange={(e) => setF({ ...f, reward: +e.target.value })} /><input className={inp} type="number" placeholder="Seconds" value={f.min_seconds} onChange={(e) => setF({ ...f, min_seconds: +e.target.value })} /></div>
            <Btn onClick={() => run(sb.from("tasks").insert({ ...f, sort: 50, repeat: f.kind === "channel" || f.kind === "group" ? "once" : "daily" }))}>Add</Btn></div></Card>
        <Card><b>Users</b>{u.map((x) => <div key={x.id} className="mt-2 flex items-center justify-between text-sm"><span>{x.first_name} @{x.username} · {money(x.balance)}</span><Btn onClick={() => run(sb.rpc("admin_ban", { u: x.id, b: !x.banned }))}>{x.banned ? "Unban" : "Ban"}</Btn></div>)}</Card>
      </div>
    );
  };

  const tabs = [["home", "HOME"], ["task", "TASK"], ["withdraw", "WITHDRAW"], ...(me.is_admin ? [["admin", "ADMIN"]] : [])];
  return (
    <div className="min-h-screen bg-black pb-24 font-sans text-white">
      <header className="sticky top-0 z-10 bg-black/90 px-4 py-3 text-center text-lg font-black tracking-widest text-emerald-400 backdrop-blur">ONLY MONEY</header>
      <main className="mx-auto max-w-md px-4 pt-2">{tab === "home" ? <Home /> : tab === "task" ? <Tasks /> : tab === "withdraw" ? <Withdraw /> : me.is_admin ? <Admin /> : <Home />}</main>
      {toast && <div className="fixed left-1/2 top-16 z-20 -translate-x-1/2 rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-black shadow-lg">{toast}</div>}
      <nav className="fixed inset-x-0 bottom-0 flex border-t border-emerald-500/20 bg-black pb-[env(safe-area-inset-bottom)]">
        {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`flex-1 py-4 text-xs font-bold ${tab === k ? "text-emerald-400 shadow-[inset_0_2px_0_#34d399]" : "text-white/40"}`}>{l}</button>)}
      </nav>
    </div>
  );
}
