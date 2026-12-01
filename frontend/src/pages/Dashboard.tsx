import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { KeyRound, Bell, CreditCard, FileText, Heart, LayoutDashboard, LifeBuoy, Calculator, Settings, Target, User as UserIcon, ClipboardList, Sparkles, MessageSquare } from "lucide-react";
import { CommunityForum } from "./Community";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@/lib/api";
import type { Billing, Enquiry, Favourite, LocationCity, Match, Notification, Prefs, Requirement, RequirementInput, SavedReport, Scenario, Summary } from "@/lib/types";
import { apiErrorMessage, fmtDate, inr, inrFull, titleCase } from "@/lib/format";
import { toggleCompare, useMe } from "@/lib/hooks";
import { Empty, Field, Locked, Page, Panel, Skeleton, Stat, StatusPill, TierBadge, btn } from "@/components/bits";
import { Inspections } from "./Inspections";
import { CompareTray, PropertyListCard } from "@/components/PropertyCard";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { EnquiryForm } from "./AuctionLoan";

const TABS = [["overview", "Overview", LayoutDashboard], ["requirements", "Requirements", Target], ["matches", "Recommended matches", Sparkles], ["favourites", "Favourites", Heart],
  ["alerts", "Price & auction alerts", Bell], ["inspections", "Inspections & KYC", KeyRound], ["enquiries", "Loan & other enquiries", ClipboardList], ["reports", "Saved reports", FileText], ["scenarios", "Calculator scenarios", Calculator],
  ["community", "Community", MessageSquare], ["preferences", "Notification preferences", Settings], ["membership", "Membership & billing", CreditCard], ["support", "Support", LifeBuoy], ["profile", "Profile", UserIcon]] as const;

const EMPTY_REQ: RequirementInput = { name: "", purpose: "personal_home", city: "Navi Mumbai", locality: null, category: "residential", sub_type: null, bhk: null, min_budget: null, max_budget: null, min_area: null, max_area: null, area_basis: "carpet", parking: 0, condition: null, ready_to_move: false, listing_pref: "auction" };

function RequirementDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: Requirement | null }) {
  const qc = useQueryClient();
  const [f, setF] = useState<RequirementInput>(initial ?? EMPTY_REQ);
  const locs = useQuery({ queryKey: ["locations"], queryFn: () => apiGet<LocationCity[]>("/meta/locations") });
  const save = useMutation({
    mutationFn: () => (initial ? apiPut(`/me/requirements/${initial.id}`, f) : apiPost("/me/requirements", f)),
    onSuccess: () => { toast.success(initial ? "Requirement updated" : "Requirement saved — matching is live"); qc.invalidateQueries({ queryKey: ["requirements"] }); qc.invalidateQueries({ queryKey: ["matches"] }); onClose(); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });
  const numIn = (k: keyof RequirementInput, label: string) => <Field label={label}><input data-testid={`req-${k}`} type="number" className="aiq-input" value={(f[k] as number | null) ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value === "" ? null : Number(e.target.value) })} /></Field>;
  const city = locs.data?.find((c) => c.city === f.city);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-2xl">
        <DialogHeader><DialogTitle className="font-serif text-xl text-navy">{initial ? "Edit requirement" : "New property requirement"}</DialogTitle></DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="grid gap-3 sm:grid-cols-2">
          <Field label="Requirement name"><input required data-testid="req-name" className="aiq-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Family home in Thane" /></Field>
          <Field label="Purpose"><select data-testid="req-purpose" className="aiq-select h-9 w-full" value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value as RequirementInput["purpose"] })}><option value="personal_home">Personal home</option><option value="investment">Investment property</option><option value="commercial">Commercial property</option><option value="land">Land acquisition</option><option value="other">Other</option></select></Field>
          <Field label="Preferred city"><select data-testid="req-city" className="aiq-select h-9 w-full" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value, locality: null })}>{(locs.data ?? []).map((c) => <option key={c.city}>{c.city}</option>)}</select></Field>
          <Field label="Preferred locality" hint="Nearby matches use a fixed 5 km radius from this locality."><select data-testid="req-locality" className="aiq-select h-9 w-full" value={f.locality ?? ""} onChange={(e) => setF({ ...f, locality: e.target.value || null })}><option value="">Anywhere in city</option>{(city?.localities ?? []).map((l) => <option key={l.name}>{l.name}</option>)}</select></Field>
          <Field label="Use / property type"><select data-testid="req-category" className="aiq-select h-9 w-full" value={f.category ?? ""} onChange={(e) => setF({ ...f, category: (e.target.value || null) as RequirementInput["category"] })}><option value="">Any</option><option value="residential">Residential</option><option value="commercial">Commercial</option><option value="industrial">Industrial</option><option value="land">Land / plot</option></select></Field>
          <Field label="Configuration"><select data-testid="req-bhk" className="aiq-select h-9 w-full" value={f.bhk ?? ""} onChange={(e) => setF({ ...f, bhk: e.target.value ? Number(e.target.value) : null })}><option value="">Any</option>{[1, 2, 3, 4, 5].map((b) => <option key={b} value={b}>{b} BHK</option>)}</select></Field>
          {numIn("min_budget", "Minimum budget (₹)")}{numIn("max_budget", "Maximum budget (₹)")}{numIn("min_area", "Minimum area (sq.ft)")}{numIn("max_area", "Maximum area (sq.ft)")}
          <Field label="Area basis"><select data-testid="req-area-basis" className="aiq-select h-9 w-full" value={f.area_basis} onChange={(e) => setF({ ...f, area_basis: e.target.value as "carpet" | "builtup" })}><option value="carpet">Carpet area</option><option value="builtup">Built-up area</option></select></Field>
          <Field label="Parking required"><select data-testid="req-parking" className="aiq-select h-9 w-full" value={f.parking} onChange={(e) => setF({ ...f, parking: Number(e.target.value) })}>{[0, 1, 2, 3].map((x) => <option key={x} value={x}>{x === 0 ? "Not required" : `${x}+`}</option>)}</select></Field>
          <Field label="Property condition"><select data-testid="req-condition" className="aiq-select h-9 w-full" value={f.condition ?? ""} onChange={(e) => setF({ ...f, condition: e.target.value || null })}><option value="">Any</option>{["Ready to move", "Good", "Needs renovation"].map((c) => <option key={c}>{c}</option>)}</select></Field>
          
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" data-testid="req-ready" checked={f.ready_to_move} onChange={(e) => setF({ ...f, ready_to_move: e.target.checked })} />Ready to move in only</label>
          <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={onClose} className={btn.outline}>Cancel</button><button data-testid="req-submit" disabled={save.isPending} className={btn.gold}>{initial ? "Save changes" : "Save requirement"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MatchList({ matches }: { matches: Match[] }) {
  if (!matches.length) return <Empty title="No matches yet" sub="We'll notify you as soon as a property matching this requirement is listed." />;
  return <div className="space-y-3">{matches.map((m) => (
    <div key={`${m.requirement_id}-${m.property.id}`} data-testid={`match-${m.tier}-${m.property.piq_id}`}>
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs"><TierBadge tier={m.tier} km={m.distance_km} /><span className="text-ink-3">for “{m.requirement_name}”</span>{m.reasons.map((r) => <span key={r} className="rounded bg-gold-soft px-2 py-0.5 text-gold-ink">{r}</span>)}</div>
      <PropertyListCard p={m.property} /></div>))}</div>;
}

function Requirements() {
  const qc = useQueryClient();
  const [dlg, setDlg] = useState<{ open: boolean; r: Requirement | null }>({ open: false, r: null });
  const [view, setView] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["requirements"], queryFn: () => apiGet<Requirement[]>("/me/requirements") });
  const matches = useQuery({ queryKey: ["matches", view], queryFn: () => apiGet<Match[]>(`/me/requirements/${view}/matches`), enabled: !!view });
  const inv = () => { qc.invalidateQueries({ queryKey: ["requirements"] }); qc.invalidateQueries({ queryKey: ["matches"] }); };
  const toggle = useMutation({ mutationFn: (r: Requirement) => apiPatch(`/me/requirements/${r.id}/active?active=${!r.active}`), onSuccess: inv });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/me/requirements/${id}`), onSuccess: () => { toast.success("Requirement deleted"); inv(); } });
  return (
    <div>
      <div className="mb-4 flex items-center justify-between"><p className="text-sm text-ink-2">Matching labels: Exact (same locality), Nearby (within a fixed 5 km), Potential (close but with a stated difference).</p>
        <button data-testid="req-new" onClick={() => setDlg({ open: true, r: null })} className={btn.gold}>New requirement</button></div>
      {q.isLoading ? <Skeleton /> : !q.data?.length ? <Empty title="No saved requirements" sub="Tell us what you're looking for and we'll match and alert you." /> : (
        <div className="grid gap-3 md:grid-cols-2">{q.data.map((r) => (
          <Panel key={r.id} data-testid={`req-card-${r.id}`} className={cn(!r.active && "opacity-60")}>
            <div className="flex items-start justify-between"><div><p className="font-serif text-lg font-bold text-navy">{r.name}</p><p className="text-xs text-ink-2">{titleCase(r.purpose)} · {r.locality ? `${r.locality}, ` : ""}{r.city}</p></div><StatusPill s={r.active ? "active" : "paused"} /></div>
            <p className="mt-2 text-sm text-ink-2">{r.category ? titleCase(r.category) : "Any type"}{r.bhk ? ` · ${r.bhk} BHK` : ""} · {inr(r.min_budget)} – {inr(r.max_budget)} · {r.min_area ?? "—"}–{r.max_area ?? "—"} sq.ft {r.area_basis} · Bank auctions</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs"><TierBadge tier="exact" /> {r.match_counts?.exact ?? 0} <TierBadge tier="nearby" /> {r.match_counts?.nearby ?? 0} <TierBadge tier="potential" /> {r.match_counts?.potential ?? 0}</div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button data-testid={`req-view-${r.id}`} onClick={() => setView(view === r.id ? null : r.id)} className={btn.navy}>{view === r.id ? "Hide matches" : "View matches"}</button>
              <button data-testid={`req-edit-${r.id}`} onClick={() => setDlg({ open: true, r })} className={btn.outline}>Edit</button>
              <button data-testid={`req-toggle-${r.id}`} onClick={() => toggle.mutate(r)} className={btn.outline}>{r.active ? "Pause" : "Resume"}</button>
              <button data-testid={`req-delete-${r.id}`} onClick={() => del.mutate(r.id)} className={cn(btn.ghost, "text-bad")}>Delete</button>
            </div>
          </Panel>))}</div>)}
      {view && <div className="mt-6">{matches.isLoading ? <Skeleton /> : <MatchList matches={matches.data ?? []} />}</div>}
      {dlg.open && <RequirementDialog key={dlg.r?.id ?? "new"} open={dlg.open} initial={dlg.r} onClose={() => setDlg({ open: false, r: null })} />}
    </div>
  );
}

function Favourites() {
  const q = useQuery({ queryKey: ["favourites"], queryFn: () => apiGet<Favourite[]>("/me/favourites") });
  const [f, setF] = useState({ kw: "", city: "", cat: "", maxp: "", mina: "", status: "", upcoming: false, poss: "", reduced: false, recent: false, sort: "recent" });
  const list = useMemo(() => {
    const today = Date.now();
    let a = (q.data ?? []).filter(({ property: p, added_at }) =>
      (!f.kw || `${p.title} ${p.locality} ${p.piq_id}`.toLowerCase().includes(f.kw.toLowerCase())) && (!f.city || p.city === f.city) && (!f.cat || p.category === f.cat)
      && (!f.maxp || p.price <= Number(f.maxp)) && (!f.mina || (p.carpet_area ?? 0) >= Number(f.mina)) && (!f.status || p.auction_status === f.status)
      && (!f.upcoming || (!!p.auction_date && new Date(p.auction_date).getTime() - today < 30 * 864e5 && new Date(p.auction_date).getTime() >= today - 864e5))
      && (!f.poss || p.possession === f.poss) && (!f.reduced || p.price_reduced) && (!f.recent || today - new Date(added_at).getTime() < 7 * 864e5));
    const s: Record<string, (x: Favourite, y: Favourite) => number> = { recent: (x, y) => y.added_at.localeCompare(x.added_at), price_asc: (x, y) => x.property.price - y.property.price, price_desc: (x, y) => y.property.price - x.property.price,
      auction: (x, y) => (x.property.auction_date ?? "9999").localeCompare(y.property.auction_date ?? "9999"), reduction: (x, y) => y.property.reduction_pct - x.property.reduction_pct };
    a = [...a].sort(s[f.sort]);
    return a;
  }, [q.data, f]);
  const sel = (k: keyof typeof f, opts: [string, string][], tid: string) => <select data-testid={tid} className="aiq-select" value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  const chk = (k: "upcoming" | "reduced" | "recent", l: string) => <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" data-testid={`fav-filter-${k}`} checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />{l}</label>;
  return (
    <div>
      <p className="mb-3 text-sm text-ink-2">One unified list — tap the heart on any property to save it. Reserve-price drop alerts are sent only for properties saved here.</p>
      <Panel className="mb-4 flex flex-wrap items-center gap-3 p-4">
        <input data-testid="fav-filter-keyword" className="aiq-input h-8 w-56" placeholder="Keyword, locality or property ID" value={f.kw} onChange={(e) => setF({ ...f, kw: e.target.value })} />
        {sel("city", [["", "All cities"], ["Mumbai", "Mumbai"], ["Navi Mumbai", "Navi Mumbai"], ["Thane", "Thane"]], "fav-filter-city")}
        {sel("cat", [["", "All types"], ["residential", "Residential"], ["commercial", "Commercial"], ["industrial", "Industrial"], ["land", "Land"]], "fav-filter-type")}
        <input data-testid="fav-filter-max-price" type="number" className="aiq-input h-8 w-32" placeholder="Max budget ₹" value={f.maxp} onChange={(e) => setF({ ...f, maxp: e.target.value })} />
        <input data-testid="fav-filter-min-area" type="number" className="aiq-input h-8 w-28" placeholder="Min sq.ft" value={f.mina} onChange={(e) => setF({ ...f, mina: e.target.value })} />
        {sel("status", [["", "Any auction status"], ["upcoming", "Upcoming"], ["postponed", "Postponed"], ["cancelled", "Cancelled"], ["sold", "Sold"]], "fav-filter-status")}
        {sel("poss", [["", "Any possession"], ["physical", "Physical"], ["symbolic", "Symbolic"]], "fav-filter-possession")}
        {chk("upcoming", "Auction in 30 days")}{chk("reduced", "Price reduced")}{chk("recent", "Added last 7 days")}
        <span className="ml-auto">{sel("sort", [["recent", "Recently added"], ["price_asc", "Price: low to high"], ["price_desc", "Price: high to low"], ["auction", "Nearest auction date"], ["reduction", "Largest reserve reduction"]], "fav-sort")}</span>
        <button data-testid="fav-compare-all" onClick={() => list.slice(0, 4).forEach((x) => toggleCompare(x.property.id))} className={btn.outline}>Add shown to compare</button>
      </Panel>
      {q.isLoading ? <Skeleton /> : !list.length ? <Empty title="No saved properties" sub="Use the heart icon on Explore to build your Favourites."><Link to="/explore" className={btn.navy}>Explore properties</Link></Empty>
        : <div className="space-y-3">{list.map((x) => <div key={x.property.id}>{x.price_at_save && x.price_at_save !== x.property.price && <p className="mb-1 text-xs font-bold text-ok">Price since saved: {inr(x.price_at_save)} → {inr(x.property.price)}</p>}<PropertyListCard p={x.property} /></div>)}</div>}
    </div>
  );
}

function Alerts() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications"], queryFn: () => apiGet<Notification[]>("/me/notifications") });
  const read = useMutation({ mutationFn: () => apiPost("/me/notifications/read"), onSuccess: () => { qc.invalidateQueries({ queryKey: ["notifications"] }); qc.invalidateQueries({ queryKey: ["summary"] }); } });
  const inApp = (q.data ?? []).filter((n) => n.channel === "in_app");
  const delivery = (id: string, n: Notification) => (q.data ?? []).filter((x) => x.subject === n.subject && x.created_at === n.created_at && x.channel !== "in_app" && x.id !== id);
  return (
    <div>
      <div className="mb-3 flex justify-between"><p className="text-sm text-ink-2">New matches, reserve-price drops on Favourites, auction and inspection updates.</p><button data-testid="alerts-mark-read" onClick={() => read.mutate()} className={btn.outline}>Mark all read</button></div>
      {!inApp.length ? <Empty title="No alerts yet" /> : <div className="space-y-3">{inApp.map((n) => (
        <Panel key={n.id} data-testid={`alert-${n.type}`} className={cn(!n.read && "border-gold")}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-serif font-bold text-navy">{n.subject}</p><span className="text-xs text-ink-3">{fmtDate(n.created_at)}</span></div>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-ink-2">{n.body.split("\n").slice(2).join("\n")}</pre>
          <div className="mt-2 flex flex-wrap gap-2 text-[11px]">{delivery(n.id, n).map((x) => <span key={x.id} className="flex items-center gap-1">{titleCase(x.channel)}: <StatusPill s={x.status} /></span>)}{n.property_id && <Link to={`/property/${n.property_id}`} className="font-bold text-gold-ink">View property →</Link>}</div>
        </Panel>))}</div>}
    </div>
  );
}

function Enquiries() {
  const q = useQuery({ queryKey: ["my-enquiries"], queryFn: () => apiGet<Enquiry[]>("/me/enquiries") });
  if (!q.data?.length) return <Empty title="No inspection requests or loan enquiries yet"><Link to="/auction-loan" className={btn.navy}>Request assistance</Link></Empty>;
  return <div className="space-y-3">{q.data.map((e) => (
    <Panel key={e.id} data-testid={`enquiry-${e.ref}`}><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold text-navy"><span className="font-mono">{e.ref}</span> · {titleCase(e.type)}{e.property_title ? ` · ${e.property_title}` : ""}</p><StatusPill s={e.status} /></div>
      {e.scheduled_date && <p className="mt-1 text-sm text-navy">Scheduled: {fmtDate(e.scheduled_date)}</p>}
      <ol className="mt-2 flex flex-wrap gap-3 text-xs text-ink-2">{e.history.map((h, i) => <li key={i}>{fmtDate(h.at)} — {titleCase(h.status)}{h.note ? `: ${h.note}` : ""}</li>)}</ol></Panel>))}</div>;
}

function Reports() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["reports"], queryFn: () => apiGet<SavedReport[]>("/me/reports") });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/me/reports/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["reports"] }) });
  if (!q.data?.length) return <Empty title="No saved reports" sub="Save market-intelligence reports from any property page." />;
  return <div className="space-y-2">{q.data.map((r) => <Panel key={r.id} className="flex items-center justify-between p-4"><div><p className="font-bold text-navy">{r.title}</p><p className="text-xs text-ink-3">{titleCase(r.kind)} · {fmtDate(r.created_at)}</p></div>
    <div className="flex gap-2">{typeof r.payload.property_id === "string" && <Link to={`/property/${r.payload.property_id}#intelligence`} className={btn.outline}>Open</Link>}<button onClick={() => del.mutate(r.id)} className={cn(btn.ghost, "text-bad")}>Delete</button></div></Panel>)}</div>;
}

function Scenarios() {
  const q = useQuery({ queryKey: ["scenarios", "all"], queryFn: () => apiGet<Scenario[]>("/me/scenarios") });
  if (!q.data?.length) return <Empty title="No saved calculator scenarios"><Link to="/tools" className={btn.navy}>Open Tools Centre</Link></Empty>;
  return <div className="grid gap-3 md:grid-cols-2">{q.data.map((s) => <Link key={s.id} to={`/tools/${s.tool_slug}`} className="rounded-2xl border border-line bg-white p-4 hover:border-gold"><p className="text-xs text-ink-3">{s.tool_name} · {fmtDate(s.created_at)}</p><p className="font-bold text-navy">{s.name}</p>
    <p className="mt-1 text-sm text-ink-2">{Object.entries(s.outputs).slice(0, 2).map(([k, v]) => `${k}: ${String(v)}`).join(" · ")}</p></Link>)}</div>;
}

function Preferences({ prefs }: { prefs: Prefs }) {
  const qc = useQueryClient();
  const [p, setP] = useState<Prefs>(prefs);
  const save = useMutation({ mutationFn: () => apiPut("/me/preferences", p), onSuccess: () => { toast.success("Preferences saved"); qc.invalidateQueries({ queryKey: ["me"] }); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  const types: [string, string][] = [["new_match", "New properties matching my requirements (exact & 5 km nearby)"], ["price_drop", "Reserve-price reductions on my Favourites"], ["auction_reminder", "Upcoming auction reminders for Favourites"], ["inspection", "Inspection confirmations, reminders & schedule changes"], ["status_change", "Postponements, cancellations & listing-status changes"]];
  return (
    <Panel className="max-w-2xl space-y-4">
      <Field label="Channels"><select data-testid="pref-channels" className="aiq-select h-9 w-full" value={p.channels} onChange={(e) => setP({ ...p, channels: e.target.value as Prefs["channels"] })}><option value="both">WhatsApp & email</option><option value="whatsapp">WhatsApp only</option><option value="email">Email only</option><option value="none">In-app only</option></select></Field>
      <Field label="Frequency"><select data-testid="pref-frequency" className="aiq-select h-9 w-full" value={p.frequency} onChange={(e) => setP({ ...p, frequency: e.target.value as Prefs["frequency"] })}><option value="instant">Instant</option><option value="daily">Daily digest</option><option value="weekly">Weekly digest</option></select></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid="pref-email-consent" checked={p.email_consent} onChange={(e) => setP({ ...p, email_consent: e.target.checked })} />I consent to receive email notifications</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid="pref-whatsapp-consent" checked={p.whatsapp_consent} onChange={(e) => setP({ ...p, whatsapp_consent: e.target.checked })} />I consent to receive WhatsApp messages from BYDIQ on my registered mobile number</label>
      <div className="space-y-2 border-t border-line pt-3">{types.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid={`pref-type-${k}`} checked={p.types[k] !== false} onChange={(e) => setP({ ...p, types: { ...p.types, [k]: e.target.checked } })} />{l}</label>)}</div>
      {p.consent_at && <p className="text-xs text-ink-3">Consent last updated {fmtDate(p.consent_at)}</p>}
      <button data-testid="pref-save" onClick={() => save.mutate()} className={btn.gold}>Save preferences</button>
    </Panel>
  );
}

function Membership() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["billing"], queryFn: () => apiGet<Billing>("/billing/me") });
  const act = useMutation({ mutationFn: (a: "cancel" | "resume") => apiPost(`/billing/${a}`), onSuccess: () => { toast.success("Subscription updated"); qc.invalidateQueries({ queryKey: ["billing"] }); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  const s = q.data?.subscription;
  return (
    <div className="space-y-4">
      <Panel className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs uppercase tracking-wider text-ink-2">Current plan</p><p data-testid="current-plan" className="font-serif text-2xl font-bold capitalize text-navy">{q.data?.plan ?? "—"}</p>
          {s && <p className="text-sm text-ink-2">{s.status === "cancelling" ? "Cancels" : "Renews"} on {fmtDate(s.current_period_end)} · <StatusPill s={s.status} /></p>}</div>
        <div className="flex gap-2"><Link to="/pricing" data-testid="change-plan" className={btn.gold}>{q.data?.plan === "free" ? "Upgrade" : "Change / renew plan"}</Link>
          {s?.status === "active" && <button data-testid="cancel-subscription" onClick={() => act.mutate("cancel")} className={btn.outline}>Cancel renewal</button>}
          {s?.status === "cancelling" && <button data-testid="resume-subscription" onClick={() => act.mutate("resume")} className={btn.outline}>Resume</button>}</div>
      </Panel>
      <Panel><h3 className="mb-2 font-serif font-bold text-navy">Payment history</h3>
        {!q.data?.payments.length ? <p className="text-sm text-ink-3">No payments yet.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-sm"><thead><tr className="text-left text-xs text-ink-2"><th className="py-2">Invoice</th><th>Date</th><th>Plan</th><th>Amount</th><th>Status</th><th /></tr></thead>
          <tbody>{q.data.payments.map((p) => <tr key={p.id} className="border-t border-line"><td className="py-2 font-mono text-xs">{p.invoice_no}</td><td>{fmtDate(p.created_at)}</td><td className="capitalize">{p.plan}</td><td>{inrFull(p.amount)}</td><td><StatusPill s={p.status} />{p.mode === "mock" && <span className="ml-1 text-[10px] font-bold text-bad">MOCK</span>}</td><td><Link to={`/invoice/${p.id}`} data-testid={`invoice-${p.id}`} className="text-xs font-bold text-gold-ink">Invoice</Link></td></tr>)}</tbody></table></div>}
      </Panel>
    </div>
  );
}

function Profile() {
  const { user } = useMe();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: user?.name ?? "", phone: user?.phone ?? "", city: user?.city ?? "" });
  const [pw, setPw] = useState({ current_password: "", new_password: "", confirm: "" });
  const [pwErr, setPwErr] = useState<string | null>(null);
  const save = useMutation({ mutationFn: () => apiPut("/me/profile", f), onSuccess: () => { toast.success("Profile updated"); qc.invalidateQueries({ queryKey: ["me"] }); } });
  const changePw = useMutation({
    mutationFn: () => apiPost("/auth/change-password", { current_password: pw.current_password, new_password: pw.new_password }),
    onSuccess: () => {
      setPw({ current_password: "", new_password: "", confirm: "" });
      setPwErr(null);
      toast.success("Password updated — other sessions have been signed out");
      qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });
  const submitPw = (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr(null);
    if (pw.new_password.length < 8) return setPwErr("New password must be at least 8 characters.");
    if (pw.new_password !== pw.confirm) return setPwErr("New passwords do not match.");
    if (!changePw.isPending) changePw.mutate();
  };
  return (
    <div className="max-w-xl space-y-6">
      <Panel className="grid gap-3"><Field label="Email"><input disabled className="aiq-input bg-line-soft" value={user?.email ?? ""} /></Field>
        <Field label="Full name"><input data-testid="profile-name" className="aiq-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Mobile (for WhatsApp alerts, with country code)"><input data-testid="profile-phone" className="aiq-input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="City"><input data-testid="profile-city" className="aiq-input" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <button data-testid="profile-save" onClick={() => save.mutate()} className={btn.navy}>Save profile</button>
      </Panel>
      <Panel>
        <h3 className="font-serif text-lg font-bold text-navy">Change password</h3>
        <p className="mt-0.5 text-xs text-ink-2">Updating your password signs out all other active sessions.</p>
        <form onSubmit={submitPw} className="mt-4 grid gap-3">
          <Field label="Current password"><input required type="password" data-testid="change-current-password" className="aiq-input" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></Field>
          <Field label="New password (min. 8 characters)"><input required minLength={8} type="password" data-testid="change-new-password" className="aiq-input" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} /></Field>
          <Field label="Confirm new password"><input required minLength={8} type="password" data-testid="change-confirm-password" className="aiq-input" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
          {(pwErr || changePw.isError) && <p className="text-xs font-medium text-bad">{pwErr ?? apiErrorMessage(changePw.error)}</p>}
          <button data-testid="change-password-submit" disabled={changePw.isPending} className={btn.gold}>{changePw.isPending ? "Updating…" : "Update password"}</button>
        </form>
      </Panel>
    </div>
  );
}

export default function Dashboard() {
  const { tab = window.location.pathname === "/favourites" ? "favourites" : "overview" } = useParams();
  const nav = useNavigate();
  const { user, loading } = useMe();
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => apiGet<Summary>("/me/summary"), enabled: !!user });
  const matches = useQuery({ queryKey: ["matches", "all"], queryFn: () => apiGet<Match[]>("/me/matches"), enabled: !!user && (tab === "overview" || tab === "matches") });
  if (loading) return <Page><Skeleton /></Page>;
  if (!user) return <Page><Empty title="Sign in to view your dashboard"><Link to="/login" className={btn.navy}>Sign in</Link></Empty></Page>;
  const body: Record<string, React.ReactNode> = {
    overview: (<div className="space-y-6"><div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5"><Stat label="Plan" value={<span className="capitalize">{user.plan}</span>} sub={user.plan_expires_at ? `Access until ${fmtDate(user.plan_expires_at)}` : undefined} /><Stat label="Favourites" value={summary.data?.favourites ?? 0} testid="ov-favourites" /><Stat label="Requirements" value={summary.data?.requirements ?? 0} /><Stat label="Unread alerts" value={summary.data?.unread ?? 0} /><Stat label="Saved scenarios" value={summary.data?.scenarios ?? 0} /></div>
      <div><h3 className="mb-3 font-serif text-xl font-bold text-navy">Recommended matches</h3>{matches.isLoading ? <Skeleton /> : <MatchList matches={(matches.data ?? []).slice(0, 5)} />}</div></div>),
    inspections: <Inspections />, requirements: user.plan === "free" ? <Locked plan="Essential" what="Requirement-based matching and new-property alerts" /> : <Requirements />, matches: user.plan === "free" ? <Locked plan="Essential" what="Recommended property matches" /> : matches.isLoading ? <Skeleton /> : <MatchList matches={matches.data ?? []} />, favourites: <Favourites />, alerts: <Alerts />, enquiries: <Enquiries />,
    reports: <Reports />, scenarios: <Scenarios />, community: <CommunityForum embedded />, preferences: <Preferences prefs={user.prefs} />, membership: <Membership />, profile: <Profile />,
    support: <Panel className="max-w-2xl"><p className="mb-3 text-sm text-ink-2">{user.plan === "premium" ? "Premium members receive priority support." : "We respond to support requests within one working day."}</p><EnquiryForm type="support" /></Panel>,
  };
  return (
    <Page className="max-w-[1400px]">
      <div className="grid gap-6 lg:grid-cols-[250px_1fr]">
        <aside className="rounded-2xl bg-navy p-3 text-white lg:sticky lg:top-24 lg:self-start">
          <p className="px-3 pb-3 pt-2 font-serif text-lg font-bold">Hello, {user.name.split(" ")[0]}</p>
          <nav className="flex gap-1 overflow-x-auto lg:flex-col">{TABS.map(([k, l, I]) => (
            <button key={k} data-testid={`dash-tab-${k}`} onClick={() => nav(`/dashboard/${k}`)} className={cn("flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors", tab === k ? "bg-gold text-white" : "text-white/75 hover:bg-white/10")}><I className="size-4" />{l}</button>))}
            <Link to="/compare" className="flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm text-white/75 hover:bg-white/10">⇄ Property comparison</Link></nav>
        </aside>
        <section><h1 data-testid="dashboard-title" className="mb-5 font-serif text-3xl font-bold text-navy">{TABS.find((t) => t[0] === tab)?.[1] ?? "Dashboard"}</h1>{body[tab] ?? body.overview}</section>
      </div>
      <CompareTray />
    </Page>
  );
}
