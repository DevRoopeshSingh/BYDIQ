import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Lock } from "lucide-react";
import type { Tier } from "@/lib/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" data-testid={light ? "brand-logo-footer" : "brand-logo"} className="inline-flex flex-col leading-none">
      <span className={cn("inline-flex items-baseline font-serif text-[22px] font-bold tracking-tight", light && "w-fit rounded-md bg-cream px-2.5 py-1 shadow-sm")}>
        <span className="text-navy">BYD</span><span className="text-gold">IQ</span>
      </span>
      <span className={cn("mt-1 text-[9px] font-bold uppercase tracking-[0.2em]", light ? "text-white/70" : "text-ink-2")}>Discover · Analyse · Invest</span>
    </Link>
  );
}

export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <main className={cn("aiq-fade mx-auto w-full max-w-[1280px] px-4 py-10 sm:px-8", className)}>{children}</main>;
}

export function PageHead({ badge, title, sub, children }: { badge?: string; title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="mb-8 border-b border-line pb-8">
      {badge && <span className="mb-4 inline-block rounded-full border border-gold/60 bg-gold-soft px-3 py-1 text-xs font-bold text-gold-ink">{badge}</span>}
      <h1 data-testid="page-title" className="font-serif text-3xl font-bold text-navy sm:text-[36px]">{title}</h1>
      {sub && <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-ink-2">{sub}</p>}
      {children}
    </div>
  );
}

export function Panel({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-line bg-white p-5", className)} {...rest}>{children}</div>;
}

export function Chip({ active, children, onClick, testid }: { active?: boolean; children: ReactNode; onClick?: () => void; testid?: string }) {
  return (
    <button type="button" data-testid={testid} onClick={onClick}
      className={cn("rounded-full border px-4 py-1.5 text-xs transition-colors duration-150",
        active ? "border-navy bg-navy text-white" : "border-line bg-white text-ink hover:border-gold")}>
      {children}
    </button>
  );
}

export const btn = {
  navy: "inline-flex items-center justify-center gap-1.5 rounded-md bg-navy px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-navy-2 disabled:opacity-50",
  gold: "inline-flex items-center justify-center gap-1.5 rounded-md bg-gold px-4 py-2 text-sm font-bold text-white shadow-sm transition-colors hover:bg-gold-hover disabled:opacity-50",
  goldOutline: "inline-flex items-center justify-center gap-1.5 rounded-md border border-gold bg-[#FDFBF7] px-4 py-2 text-sm font-medium text-gold-ink transition-colors hover:bg-gold-soft disabled:opacity-50",
  outline: "inline-flex items-center justify-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-navy transition-colors hover:bg-[#F8FAFC] disabled:opacity-50",
  ghost: "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-ink-2 transition-colors hover:bg-line-soft hover:text-navy",
};

export function PossessionBadge({ p }: { p: string | null }) {
  if (!p || p === "na") return null;
  const phys = p === "physical";
  return (
    <span data-testid="possession-badge" className={cn("inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold",
      phys ? "border-ok/20 bg-ok-soft text-ok" : "border-warn/20 bg-warn-soft text-warn")}>
      <span className={cn("size-1.5 rounded-full", phys ? "bg-ok" : "bg-warn")} />
      {phys ? "Physical Possession (Keys Ready)" : "Symbolic Possession (Court Order Needed)"}
    </span>
  );
}

export function VerifyBadge({ v }: { v: string }) {
  const map: Record<string, string> = { demo: "bg-bad-soft text-bad border-bad/20", unverified: "bg-warn-soft text-warn border-warn/20", verified: "bg-ok-soft text-ok border-ok/20" };
  const label: Record<string, string> = { demo: "DEMO DATA", unverified: "Unverified source", verified: "Source verified" };
  return <span data-testid="verification-badge" className={cn("rounded border px-2 py-0.5 text-[10px] font-bold tracking-wide", map[v])}>{label[v] ?? v}</span>;
}

const TIER: Record<Tier, [string, string]> = {
  exact: ["Exact Match", "bg-ok-soft text-ok border-ok/30"],
  nearby: ["Nearby Match", "bg-[#E3F2FD] text-navy border-navy/20"],
  potential: ["Potential Match", "bg-gold-soft text-gold-ink border-gold/40"],
};
export function TierBadge({ tier, km }: { tier: Tier; km?: number | null }) {
  const [l, c] = TIER[tier];
  return <span data-testid={`tier-badge-${tier}`} className={cn("rounded-full border px-2.5 py-0.5 text-xs font-bold", c)}>{l}{tier !== "exact" && km != null ? ` · ${km} km` : ""}</span>;
}

export function StatusPill({ s }: { s: string }) {
  const good = ["sent", "delivered", "paid", "active", "completed", "confirmed", "successful", "live", "verified", "sold"];
  const bad = ["failed", "cancelled", "rejected", "refunded", "withdrawn", "missing"];
  const c = good.includes(s) ? "bg-ok-soft text-ok" : bad.includes(s) ? "bg-bad-soft text-bad" : "bg-gold-soft text-gold-ink";
  return <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize", c)}>{s.replace(/_/g, " ")}</span>;
}

export function Empty({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div data-testid="empty-state" className="rounded-2xl border border-dashed border-line bg-white/60 px-6 py-12 text-center">
      <p className="font-serif text-lg font-bold text-navy">{title}</p>
      {sub && <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">{sub}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="space-y-3">{Array.from({ length: rows }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-2xl border border-line bg-white" />)}</div>;
}

export function Locked({ plan, what, benefit }: { plan: string; what: string; benefit?: string }) {
  return (
    <div data-testid="plan-lock" className="relative overflow-hidden rounded-xl border border-gold/40">
      <div aria-hidden className="pointer-events-none select-none space-y-2 p-6 blur-[6px]">{[80, 60, 90, 45].map((w) => <div key={w} className="h-3 rounded bg-navy/20" style={{ width: `${w}%` }} />)}</div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-gold-soft/80 px-6 text-center">
        <Lock className="size-5 text-gold-ink" />
        <p className="font-serif font-bold text-navy">{what} is included with {plan}</p>
        {benefit && <p className="max-w-md text-xs text-ink-2">{benefit}</p>}
        <Link to={`/pricing?plan=${plan.toLowerCase()}`} data-testid="upgrade-link" className={btn.gold}>Upgrade to {plan}</Link>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-xs font-medium text-ink-2">
      <span className="mb-1 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-ink-3">{hint}</span>}
    </label>
  );
}

export function Stat({ label, value, sub, testid }: { label: string; value: ReactNode; sub?: ReactNode; testid?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-[11px] font-medium uppercase tracking-wider text-ink-2">{label}</p>
      <p data-testid={testid} className="mt-1 font-serif text-xl font-bold text-navy">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-3">{sub}</p>}
    </div>
  );
}

export function ReasonDialog({ open, title, label, placeholder, required = true, onClose, onConfirm }: {
  open: boolean; title: string; label: string; placeholder?: string; required?: boolean; onClose: () => void; onConfirm: (reason: string) => void;
}) {
  const [val, setVal] = useState("");
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { setVal(""); onClose(); } }}>
      <DialogContent className="bg-white sm:max-w-md">
        <DialogHeader><DialogTitle className="font-serif text-lg text-navy">{title}</DialogTitle></DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); onConfirm(val.trim()); setVal(""); onClose(); }} className="space-y-3">
          <Field label={label}><textarea required={required} rows={3} className="aiq-input h-auto py-2" placeholder={placeholder} value={val} onChange={(e) => setVal(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={btn.outline}>Cancel</button><button type="submit" className={btn.navy}>Confirm</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
