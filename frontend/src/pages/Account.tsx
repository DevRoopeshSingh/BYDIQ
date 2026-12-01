import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Eye, EyeOff } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import type { CheckoutOut, CompareRow, Payment, PlanDef, User } from "@/lib/types";
import { apiErrorMessage, fmtDate, inr, inrFull, pct, titleCase } from "@/lib/format";
import { beginSession } from "@/lib/session";
import { getCompare, toggleCompare, useMe } from "@/lib/hooks";
import { Empty, Field, Logo, Page, PageHead, Panel, PossessionBadge, Skeleton, btn } from "@/components/bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

function AuthShell({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto my-10 grid max-w-5xl overflow-hidden rounded-2xl border border-line bg-white md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-navy p-10 text-white md:flex">
        <Logo light />
        <div><p className="font-serif text-3xl font-bold leading-tight">Research every opportunity <span className="text-gold">before you bid.</span></p>
          <ul className="mt-6 space-y-2 text-sm text-white/75">{["Exact, nearby (5 km) and potential matches", "Reserve-price history & drop alerts", "Market benchmarks from authorised sources", "Educational auction simulator"].map((x) => <li key={x} className="flex gap-2"><Check className="size-4 text-gold" />{x}</li>)}</ul></div>
        <p className="text-xs text-white/50">Mumbai · Navi Mumbai · Thane</p>
      </div>
      <div className="p-8 sm:p-10"><h1 className="font-serif text-3xl font-bold text-navy">{title}</h1><p className="mt-1 text-sm text-ink-2">{sub}</p><div className="mt-6">{children}</div></div>
    </div>
  );
}

export function Login() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState({ email: "", password: "" });
  const m = useMutation({ mutationFn: () => apiPost<User>("/auth/login", f), onSuccess: (u) => { beginSession(); qc.setQueryData(["me"], u); toast.success(`Welcome back, ${u.name.split(" ")[0]}`); nav(u.role === "customer" ? "/dashboard" : "/console"); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  return (
    <AuthShell title="Sign in" sub="Access your requirements, Favourites and alerts.">
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-4">
        <Field label="Email"><input required type="email" data-testid="login-email" className="aiq-input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Password"><input required type="password" data-testid="login-password" className="aiq-input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" data-testid="forgot-password-link" className="text-xs font-bold text-gold-ink hover:underline">Forgot password?</Link>
        </div>
        <button data-testid="login-submit" disabled={m.isPending} className={cn(btn.navy, "w-full py-2.5")}>{m.isPending ? "Signing in…" : "Sign in"}</button>
        <p className="text-center text-sm text-ink-2">New to BYDIQ? <Link to="/register" className="font-bold text-gold-ink">Create an account</Link></p>
      </form>
    </AuthShell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sentMsg, setSentMsg] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => apiPost<{ ok: boolean; message: string }>("/auth/forgot-password", { email }),
    onSuccess: (res) => {
      const msg = res?.message || "If an account exists for that email, reset instructions have been sent.";
      setSentMsg(msg);
      toast.success("Reset instructions sent if the account exists");
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  return (
    <AuthShell title="Forgot password" sub="Enter your registered email address to receive a password reset link.">
      {sentMsg ? (
        <div data-testid="forgot-success" className="space-y-4 rounded-xl border border-ok/30 bg-ok-soft p-5">
          <p className="text-sm font-medium text-navy">{sentMsg}</p>
          <p className="text-xs text-ink-2">Check your inbox (and spam folder) for a link valid for 1 hour.</p>
          <Link to="/login" className={cn(btn.navy, "w-full py-2.5")}>Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (!m.isPending) m.mutate(); }} className="space-y-4">
          <Field label="Email address">
            <input required type="email" data-testid="forgot-email" className="aiq-input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {m.isError && <p className="text-xs font-medium text-bad">{apiErrorMessage(m.error)}</p>}
          <button data-testid="forgot-submit" disabled={m.isPending} className={cn(btn.navy, "w-full py-2.5")}>
            {m.isPending ? "Sending…" : "Send reset link"}
          </button>
          <p className="text-center text-sm text-ink-2">Remembered your password? <Link to="/login" className="font-bold text-gold-ink">Sign in</Link></p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const token = params.get("token") ?? "";
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);

  const m = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/auth/reset-password", { token, new_password: pw }),
    onSuccess: () => {
      toast.success("Password reset successfully. Please sign in.");
      nav("/login");
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalErr(null);
    if (pw.length < 8) return setLocalErr("Password must be at least 8 characters.");
    if (pw !== confirm) return setLocalErr("Passwords do not match.");
    if (!m.isPending) m.mutate();
  };

  return (
    <AuthShell title="Set a new password" sub="Choose a strong password (minimum 8 characters).">
      {!token ? (
        <div data-testid="reset-missing-token" className="space-y-4 rounded-xl border border-bad/30 bg-bad-soft p-5">
          <p className="text-sm font-medium text-bad">This password reset link is invalid or incomplete.</p>
          <Link to="/forgot-password" className={cn(btn.navy, "w-full py-2.5")}>Request a new reset link</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="New password (min. 8 characters)">
            <div className="relative">
              <input required minLength={8} type={showPw ? "text" : "password"} data-testid="reset-password" className="aiq-input pr-10" value={pw} onChange={(e) => setPw(e.target.value)} />
              <button type="button" aria-label={showPw ? "Hide password" : "Show password"} onClick={() => setShowPw((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-3 hover:text-navy">
                {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </Field>
          <Field label="Confirm new password">
            <input required minLength={8} type={showPw ? "text" : "password"} data-testid="reset-confirm" className="aiq-input" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          {(localErr || m.isError) && (
            <div className="space-y-1 text-xs font-medium text-bad">
              <p>{localErr ?? apiErrorMessage(m.error)}</p>
              {m.isError && <Link to="/forgot-password" className="inline-block font-bold text-gold-ink underline">Request a new reset link</Link>}
            </div>
          )}
          <button data-testid="reset-submit" disabled={m.isPending} className={cn(btn.gold, "w-full py-2.5")}>
            {m.isPending ? "Updating password…" : "Reset password"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export function Register() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", email: "", phone: "", city: "Mumbai", password: "" });
  const m = useMutation({ mutationFn: () => apiPost<User>("/auth/register", f), onSuccess: (u) => { beginSession(); qc.setQueryData(["me"], u); toast.success("Account created"); nav("/dashboard/requirements"); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  return (
    <AuthShell title="Create your account" sub="Free to start. Upgrade any time.">
      <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="grid gap-4">
        <Field label="Full name"><input required minLength={2} data-testid="register-name" className="aiq-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email"><input required type="email" data-testid="register-email" className="aiq-input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Mobile number (for WhatsApp alerts)"><input data-testid="register-phone" className="aiq-input" placeholder="+91" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="City"><select data-testid="register-city" className="aiq-select h-9 w-full" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>{["Mumbai", "Navi Mumbai", "Thane", "Other"].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Password (min. 8 characters)"><input required minLength={8} type="password" data-testid="register-password" className="aiq-input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <button data-testid="register-submit" disabled={m.isPending} className={cn(btn.gold, "w-full py-2.5")}>Create account</button>
        <p className="text-center text-sm text-ink-2">Already registered? <Link to="/login" className="font-bold text-gold-ink">Sign in</Link></p>
      </form>
    </AuthShell>
  );
}

declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open: () => void } } }
const loadRzp = () => new Promise<boolean>((res) => { if (window.Razorpay) return res(true); const s = document.createElement("script"); s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.onload = () => res(true); s.onerror = () => res(false); document.body.appendChild(s); });

export function Pricing() {
  const { user } = useMe();
  const nav = useNavigate();
  const qc = useQueryClient();
  const plans = useQuery({ queryKey: ["plans"], queryFn: () => apiGet<PlanDef[]>("/billing/plans") });
  const [mock, setMock] = useState<CheckoutOut | null>(null);
  const done = () => { toast.success("Membership activated"); qc.invalidateQueries(); nav("/dashboard/membership"); };
  const verify = useMutation({ mutationFn: (b: Record<string, string>) => apiPost<Payment>("/billing/verify", b), onSuccess: () => { setMock(null); done(); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  const checkout = useMutation({
    mutationFn: (plan: string) => apiPost<CheckoutOut>("/billing/checkout", { plan }),
    onSuccess: async (o) => {
      if (o.mode === "mock") return setMock(o);
      if (!(await loadRzp()) || !window.Razorpay) return toast.error("Could not load the payment window");
      new window.Razorpay({ key: o.key_id, amount: o.amount, currency: "INR", order_id: o.order_id, name: "BYDIQ", description: `${o.plan.name} membership`, prefill: { name: user?.name, email: user?.email, contact: user?.phone },
        theme: { color: "#0F2740" }, handler: (r: Record<string, string>) => verify.mutate({ order_id: o.order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }) }).open();
    }, onError: (e) => toast.error(apiErrorMessage(e)),
  });
  const list = plans.data ?? [];
  return (
    <Page>
      <PageHead badge="Membership" title="Plans for every buyer" sub="Start free. Upgrade for full property intelligence, unlimited matching alerts and inspection coordination. Prices in Indian Rupees, inclusive of GST, billed monthly — cancel any time." />
      {plans.isLoading ? <Skeleton /> : <div className="grid gap-5 md:grid-cols-3">{list.map((p) => {
        const featured = p.code === "essential", current = user?.plan === p.code;
        return (
          <div key={p.code} data-testid={`plan-${p.code}`} className={cn("flex flex-col rounded-2xl border bg-white p-7", featured ? "border-gold shadow-lg" : "border-line")}>
            {featured && <span className="mb-3 self-start rounded-full bg-gold px-3 py-0.5 text-[11px] font-bold text-white">MOST POPULAR</span>}
            <p className="text-sm font-bold uppercase tracking-[0.15em] text-gold-ink">{p.name}</p>
            <p className="mt-2 font-serif text-4xl font-bold text-navy">{inrFull(p.price)}<span className="text-base font-normal text-ink-2">/month</span></p>
            <ul className="mt-5 flex-1 space-y-2">{p.features.map((x) => <li key={x} className="flex gap-2 text-sm text-ink"><Check className="mt-0.5 size-4 shrink-0 text-ok" />{x}</li>)}</ul>
            {p.code === "free" ? <Link to={user ? "/explore" : "/register"} className={cn(btn.outline, "mt-6")}>{user ? "Explore properties" : "Get started free"}</Link>
              : current ? <button data-testid={`plan-renew-${p.code}`} onClick={() => checkout.mutate(p.code)} className={cn(btn.outline, "mt-6")}>Current plan · Renew now</button>
              : <button data-testid={`plan-buy-${p.code}`} onClick={() => (user ? checkout.mutate(p.code) : nav("/login"))} disabled={checkout.isPending} className={cn(featured ? btn.gold : btn.navy, "mt-6 py-2.5")}>Choose {p.name}</button>}
          </div>);
      })}</div>}
      <p className="mt-6 text-xs text-ink-3">* Unlimited inspection coordination is included with Essential and Premium. Third-party inspection, travel, engineering or professional expenses are disclosed separately where applicable. DRT/case-status tracking depends on publicly accessible information.</p>
      <Dialog open={!!mock} onOpenChange={(o) => !o && setMock(null)}>
        <DialogContent className="bg-white">
          <DialogHeader><DialogTitle className="font-serif text-navy">Demo checkout — {mock?.plan.name}</DialogTitle></DialogHeader>
          <p className="rounded-lg bg-bad-soft p-3 text-sm font-bold text-bad">MOCKED PAYMENT: Razorpay keys are not configured yet, so no money will be charged.</p>
          <p className="text-sm text-ink-2">Amount: {inrFull((mock?.amount ?? 0) / 100)} · Order {mock?.order_id}</p>
          <button data-testid="mock-pay-confirm" onClick={() => mock && verify.mutate({ order_id: mock.order_id })} className={btn.gold}>Confirm demo payment</button>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

export function Invoice() {
  const { id = "" } = useParams();
  const q = useQuery({ queryKey: ["invoice", id], queryFn: () => apiGet<Payment & { billed_to: { name: string; email: string } }>(`/billing/invoices/${id}`) });
  if (q.isLoading) return <Page><Skeleton /></Page>;
  if (!q.data) return <Page><Empty title="Invoice not found" /></Page>;
  const p = q.data;
  return (
    <Page className="max-w-3xl"><Panel className="p-10">
      <div className="flex justify-between"><Logo /><div className="text-right"><p className="font-serif text-2xl font-bold text-navy">Tax Invoice</p><p className="font-mono text-sm" data-testid="invoice-no">{p.invoice_no}</p><p className="text-sm text-ink-2">{fmtDate(p.created_at)}</p></div></div>
      <p className="mt-8 text-sm text-ink-2">Billed to</p><p className="font-bold text-navy">{p.billed_to.name}</p><p className="text-sm">{p.billed_to.email}</p>
      <table className="mt-8 w-full text-sm"><tbody>
        <tr className="border-b border-line"><td className="py-2">BYDIQ {titleCase(p.plan)} membership (1 month)</td><td className="text-right">{inrFull(p.amount - p.gst_included)}</td></tr>
        <tr className="border-b border-line"><td className="py-2">GST @ 18% (included)</td><td className="text-right">{inrFull(p.gst_included)}</td></tr>
        <tr><td className="py-2 font-bold">Total</td><td className="text-right font-bold">{inrFull(p.amount)}</td></tr></tbody></table>
      <p className="mt-6 text-xs text-ink-3">Payment ID {p.payment_id} · Status {p.status}{p.mode === "mock" ? " · MOCK PAYMENT (no money charged)" : ""}</p>
      <button onClick={() => window.print()} className={cn(btn.outline, "no-print mt-6")}>Print / save as PDF</button>
    </Panel></Page>
  );
}

export function Compare() {
  const [ids, setIds] = useState(() => new URLSearchParams(window.location.search).get("ids")?.split(",").filter(Boolean) ?? getCompare());
  const q = useQuery({ queryKey: ["compare", ids.join(",")], queryFn: () => apiGet<CompareRow[]>(`/compare?ids=${ids.join(",")}`), enabled: ids.length > 0 });
  const save = useMutation({ mutationFn: () => apiPost("/me/reports", { title: `Comparison of ${ids.length} properties`, kind: "compare", payload: { ids } }), onSuccess: () => toast.success("Comparison saved"), onError: (e) => toast.error(apiErrorMessage(e, "Sign in to save")) });
  const rows = q.data ?? [];
  const best = (f: (r: CompareRow) => number | null, hi = true) => { const v = rows.map(f).filter((x): x is number => x != null); return v.length ? (hi ? Math.max(...v) : Math.min(...v)) : null; };
  const lines: [string, (r: CompareRow) => React.ReactNode, ((r: CompareRow) => number | null)?, boolean?][] = [
    ["Location", (r) => `${r.property.locality}, ${r.property.city}`], ["Property type", (r) => `${titleCase(r.property.category)} · ${r.property.sub_type}`], ["Configuration", (r) => r.property.config ?? "—"],
    ["Carpet area", (r) => `${r.property.carpet_area ?? "—"} sq.ft`, (r) => r.property.carpet_area], ["Asking / reserve price", (r) => inr(r.property.price), (r) => r.property.price, false],
    ["Price per sq.ft", (r) => inrFull(r.property.price_psf), (r) => r.property.price_psf, false], ["Market benchmark (Premium)", (r) => (r.market ? inr(r.market.asking_benchmark) : "🔒 Premium")], ["Comparables / confidence", (r) => (r.market ? `${r.market.comparable_count} · ${r.market.confidence}` : "🔒 Premium")],
    ["Possession", (r) => <PossessionBadge p={r.property.possession} />], ["Auction history", (r) => (r.auction_count != null ? `${r.auction_count} auctions · ${pct(r.total_reduction_pct)} total reduction` : "🔒 Premium")], ["Condition", (r) => r.property.condition ?? "—"],
    ["Building", (r) => `${r.property.building_age ?? "—"} yrs · floor ${r.property.floor ?? "—"} · ${r.property.parking} parking`], ["Total acquisition estimate", (r) => inr(r.acquisition.total), (r) => r.acquisition.total, false],
    ["Indicative discount", (r) => (r.investment ? pct(r.investment.indicative_discount_pct) : "🔒 Premium"), (r) => r.investment?.indicative_discount_pct ?? null], ["Gross rental yield", (r) => (r.investment ? pct(r.investment.gross_rental_yield_pct) : "🔒 Premium"), (r) => r.investment?.gross_rental_yield_pct ?? null],
    ["Estimated 5-yr ROI", (r) => (r.investment ? pct(r.investment.estimated_roi_5y_pct) : "🔒 Premium"), (r) => r.investment?.estimated_roi_5y_pct ?? null],
  ];
  return (
    <Page>
      <PageHead title="Compare Properties" sub="Side-by-side comparison of up to four properties. Gold highlights mark the strongest value in each row. All investment figures are estimates." />
      {q.isError ? <Empty title="Comparison is an Essential feature" sub="Upgrade to compare properties side by side."><Link to="/pricing" className={btn.gold}>View plans</Link></Empty> : !ids.length ? <Empty title="No properties selected" sub="Use “Compare” on Explore or Favourites to add up to four properties."><Link to="/explore" className={btn.navy}>Explore properties</Link></Empty> : q.isLoading ? <Skeleton /> : (
        <Panel className="overflow-x-auto p-0">
          <table data-testid="compare-table" className="w-full min-w-[760px] text-sm">
            <thead><tr><th className="w-48 p-4" />{rows.map((r) => <th key={r.property.id} className="p-4 text-left align-top"><Link to={`/property/${r.property.id}`} className="font-serif text-base font-bold text-navy hover:text-gold-ink">{r.property.title}</Link><p className="font-mono text-xs text-ink-3">{r.property.piq_id}</p>
              <button className="mt-1 text-xs text-bad" data-testid={`compare-remove-${r.property.id}`} onClick={() => setIds(toggleCompare(r.property.id).length ? getCompare() : [])}>Remove</button></th>)}</tr></thead>
            <tbody>{lines.map(([l, render, metric, hi = true]) => { const b = metric ? best(metric, hi) : null; return (
              <tr key={l} className="border-t border-line"><td className="p-4 text-xs font-bold uppercase tracking-wider text-ink-2">{l}</td>
                {rows.map((r) => <td key={r.property.id} className={cn("p-4", metric && b != null && metric(r) === b && rows.length > 1 && "bg-gold-soft font-bold text-navy")}>{render(r)}</td>)}</tr>); })}</tbody>
          </table>
          <div className="flex gap-2 p-4"><button data-testid="compare-save" onClick={() => save.mutate()} className={btn.outline}>Save comparison</button><button onClick={() => window.print()} className={btn.outline}>Print / PDF</button></div>
        </Panel>)}
    </Page>
  );
}
