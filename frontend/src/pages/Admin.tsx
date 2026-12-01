import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { API_BASE, apiDelete, apiGet, apiPatch, apiPost, apiPut, resolveAssetUrl } from "@/lib/api";
import type { Approval, Incident, Inspection, InspectionExpense, Kyc, Verification, Article, AuctionEvent, AuditLog, Consent, Content, Customer, DuplicatePair, EmailTemplate, Enquiry, Integration, Notification, Payment, PlanDef, Property, Source, Stats, Subscription, User } from "@/lib/types";
import { apiErrorMessage, fmtDate, inr, inrFull, titleCase } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { Empty, Field, Page, Panel, ReasonDialog, Stat, StatusPill, btn } from "@/components/bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// Tab -> backend permission area (server enforces; tabs only mirror /admin/my-areas)
const TAB_AREA: Record<string, string> = { overview: "reports", approvals: "properties", properties: "properties", auctions: "auctions", verification: "verification", inspections: "inspections", kyc: "kyc", data: "data", customers: "customers", enquiries: "enquiries", comms: "comms", commercial: "commercial", content: "content", staff: "staff", audit: "audit" };
const LABEL: Record<string, string> = { overview: "Command Centre", approvals: "Tasks & Approvals", properties: "Property Operations", auctions: "Auctions", verification: "Verification Desk", inspections: "Inspection Management", kyc: "KYC", data: "Data & sources", customers: "Customers", enquiries: "Enquiries & leads", comms: "Communication Centre", commercial: "Membership & Finance", content: "Content", staff: "Team & Permissions", audit: "Audit Logs" };

function useAct<T>(fn: (x: T) => Promise<unknown>, keys: string[], msg = "Saved") {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => { toast.success(msg); keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] })); }, onError: (e) => toast.error(apiErrorMessage(e)) });
}
const T = ({ head, rows, testid }: { head: string[]; rows: React.ReactNode[][]; testid?: string }) => (
  <div className="overflow-x-auto"><table data-testid={testid} className="w-full min-w-[700px] text-sm"><thead><tr className="border-b border-line text-left text-xs text-ink-2">{head.map((h) => <th key={h} className="py-2 pr-3">{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-line-soft">{r.map((c, j) => <td key={j} className="py-2 pr-3 align-top">{c}</td>)}</tr>)}</tbody></table></div>);

const BLANK = { title: "", listing_type: "auction", category: "residential", sub_type: "Apartment", config: "2 BHK Apartment", bhk: 2, city: "Thane", state: "Maharashtra", locality: "Majiwada", address: "", lat: 19.2196, lng: 72.9774, carpet_area: 700, builtup_area: 840, super_builtup_area: null, price: 9500000, parking: 1, building_age: 5, floor: "5 of 20", condition: "Ready to move", ready_to_move: true, amenities: [], possession: "physical", bank: "State Bank of India", notice_type: "SARFAESI Auction", auction_date: "", emd: 950000, auction_status: "upcoming", source: "BYDIQ Admin", source_url: null, description: "", images: [], monthly_rent_estimate: 30000, society_dues: 0, tax_dues: 0, hni: false, verification: "unverified" };
type PF = typeof BLANK & Record<string, unknown>;

function PropertyDialog({ init, onClose }: { init: PF | null; onClose: () => void }) {
  const [f, setF] = useState<PF>(init ?? BLANK);
  const id = (init as { id?: string } | null)?.id;
  const save = useAct(() => (id ? apiPut<{ approval?: string }>(`/admin/properties/${id}`, f).then((r) => r.approval && toast.info("Change submitted for review")) : apiPost<{ requirement_owners_notified: number; approval?: string }>("/admin/properties", f).then((r) => toast.info(r.approval ? "Submitted for review — not public until approved" : `${r.requirement_owners_notified} requirement owner(s) notified of a new match`))), ["admin-props", "properties", "approvals"]);
  const fields: [string, string, string][] = [["title", "Title", "text"], ["sub_type", "Sub-type", "text"], ["config", "Configuration", "text"], ["bhk", "BHK", "number"], ["city", "City", "text"], ["state", "State", "text"], ["locality", "Locality", "text"], ["lat", "Latitude", "number"], ["lng", "Longitude", "number"],
    ["carpet_area", "Carpet sq.ft", "number"], ["builtup_area", "Built-up sq.ft", "number"], ["price", "Price / reserve (₹)", "number"], ["parking", "Parking", "number"], ["building_age", "Building age", "number"], ["floor", "Floor", "text"], ["condition", "Condition", "text"], ["bank", "Bank", "text"], ["notice_type", "Notice type", "text"],
    ["auction_date", "Auction date", "date"], ["emd", "EMD (₹)", "number"], ["monthly_rent_estimate", "Rent estimate (₹/mo)", "number"], ["society_dues", "Society dues (₹)", "number"], ["source", "Source", "text"], ["source_url", "Source URL", "text"]];
  const sel = (k: string, opts: string[]) => <Field label={titleCase(k)}><select data-testid={`prop-${k}`} className="aiq-select h-9 w-full" value={String(f[k])} onChange={(e) => setF({ ...f, [k]: e.target.value })}>{opts.map((o) => <option key={o}>{o}</option>)}</select></Field>;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[90vh] overflow-y-auto bg-white sm:max-w-3xl">
      <DialogHeader><DialogTitle className="font-serif text-navy">{id ? "Edit property" : "Add property"}</DialogTitle></DialogHeader>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(undefined, { onSuccess: onClose }); }} className="grid gap-3 sm:grid-cols-3">
        {sel("category", ["residential", "commercial", "industrial", "land"])}{sel("possession", ["physical", "symbolic", "na"])}{sel("auction_status", ["upcoming", "live", "postponed", "cancelled", "sold", "unsold", "na"])}{sel("verification", ["demo", "unverified", "verified"])}
        {fields.map(([k, l, t]) => <Field key={k} label={l}><input data-testid={`prop-${k}`} type={t} step="any" required={["title", "city", "locality", "price"].includes(k)} className="aiq-input" value={(f[k] as string | number | null) ?? ""} onChange={(e) => setF({ ...f, [k]: t === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value || (k === "source_url" ? null : "") })} /></Field>)}
        {id && f.listing_type === "auction" && <p className="text-xs text-warn sm:col-span-3">Reserve price changes must be recorded as a new auction event (Auctions tab) — history is never overwritten.</p>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.hni} onChange={(e) => setF({ ...f, hni: e.target.checked })} />HNI desk</label>
        <div className="sm:col-span-3"><Field label="Description"><textarea className="aiq-input h-20 py-2" value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <button data-testid="prop-save" className={cn(btn.gold, "sm:col-span-3")}>Save property</button>
      </form></DialogContent></Dialog>);
}

export function Properties() {
  const q = useQuery({ queryKey: ["admin-props"], queryFn: () => apiGet<Property[]>("/admin/properties") });
  const [dlg, setDlg] = useState<PF | null | "new">(null);
  const [pendingUpload, setPendingUpload] = useState<{ prop: Property; file: File; kind: "photo" | "video" | "document" | "notice" } | null>(null);
  const arch = useAct((p: Property) => apiPost(`/admin/properties/${p.id}/archive?archived=${p.status !== "archived"}`), ["admin-props"]);
  const ver = useAct(({ id, v }: { id: string; v: string }) => apiPost(`/admin/properties/${id}/verify-source?verification=${v}`), ["admin-props"]);
  const up = useAct(
    async ({ id, kind, file }: { id: string; kind: string; file: File }) => {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      const r = await fetch(`${API_BASE}/admin/properties/${id}/files`, { method: "POST", credentials: "include", body: fd });
      if (!r.ok) throw new Error("Upload failed");
    },
    ["admin-props"],
    "Uploaded",
  );
  const onFileSelect = (prop: Property, file: File) => {
    const kind = file.type.startsWith("image/") ? "photo" : file.type.startsWith("video/") ? "video" : "document";
    setPendingUpload({ prop, file, kind });
  };
  return (<div><button data-testid="admin-add-property" onClick={() => setDlg("new")} className={cn(btn.gold, "mb-4")}>Add property</button>
    <T testid="admin-properties-table" head={["ID", "Title", "Type", "Price", "Status", "Verification", "Actions"]} rows={(q.data ?? []).map((p) => [<span className="font-mono text-xs">{p.piq_id}</span>, <Link to={`/property/${p.id}`} className="font-bold text-navy">{p.title}</Link>, `${p.listing_type} · ${p.category}`, inr(p.price), <StatusPill s={p.status} />,
      <select className="aiq-select" value={p.verification} onChange={(e) => ver.mutate({ id: p.id, v: e.target.value })}>{["demo", "unverified", "verified"].map((v) => <option key={v}>{v}</option>)}</select>,
      <div className="flex flex-wrap gap-1"><button data-testid={`admin-edit-${p.piq_id}`} className={btn.ghost} onClick={() => setDlg(p as unknown as PF)}>Edit</button><button className={btn.ghost} onClick={() => arch.mutate(p)}>{p.status === "archived" ? "Restore" : "Archive"}</button>
        <label className={cn(btn.ghost, "cursor-pointer")}>Upload<input type="file" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) onFileSelect(p, file); }} /></label></div>])} />
    {dlg && <PropertyDialog init={dlg === "new" ? null : dlg} onClose={() => setDlg(null)} />}
    <Dialog open={!!pendingUpload} onOpenChange={(o) => !o && !up.isPending && setPendingUpload(null)}>
      <DialogContent className="bg-white sm:max-w-md">
        {pendingUpload && (
          <>
            <DialogHeader><DialogTitle className="font-serif text-navy">Confirm Property File Upload</DialogTitle></DialogHeader>
            <div className="space-y-3 text-sm">
              <p className="text-ink-2">Property: <b className="text-navy">{pendingUpload.prop.piq_id}</b> · {pendingUpload.prop.title}</p>
              <p className="text-xs text-ink-3">File: <b>{pendingUpload.file.name}</b> ({Math.max(1, Math.round(pendingUpload.file.size / 1024))} KB)</p>
              {!pendingUpload.file.type.startsWith("image/") && !pendingUpload.file.type.startsWith("video/") && (
                <Field label="Document classification">
                  <select
                    data-testid="upload-kind-select"
                    className="aiq-select h-9 w-full"
                    value={pendingUpload.kind}
                    onChange={(e) => setPendingUpload({ ...pendingUpload, kind: e.target.value as "document" | "notice" })}
                  >
                    <option value="document">Document (visible to Essential & Premium members)</option>
                    <option value="notice">Official Sale Notice (kept internal, never public)</option>
                  </select>
                </Field>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={up.isPending} onClick={() => setPendingUpload(null)} className={btn.outline}>Cancel</button>
                <button
                  type="button"
                  data-testid="upload-confirm-btn"
                  disabled={up.isPending}
                  onClick={() => up.mutate({ id: pendingUpload.prop.id, kind: pendingUpload.kind, file: pendingUpload.file }, { onSuccess: () => setPendingUpload(null) })}
                  className={btn.gold}
                >
                  {up.isPending ? "Uploading…" : "Confirm Upload"}
                </button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  </div>);
}

export function Auctions() {
  const props = useQuery({ queryKey: ["admin-props"], queryFn: () => apiGet<Property[]>("/admin/properties") });
  const auctionProps = (props.data ?? []).filter((p) => p.listing_type === "auction");
  const [pid, setPid] = useState("");
  const ev = useQuery({ queryKey: ["admin-events", pid], queryFn: () => apiGet<AuctionEvent[]>(`/admin/properties/${pid}/auctions`), enabled: !!pid });
  const [f, setF] = useState({ auction_date: "", reserve_price: "", emd: "", outcome: "pending", possession: "physical", notice_url: "", remarks: "", revised_date: "", verified: true });
  const add = useAct(() => apiPost<AuctionEvent>(`/admin/properties/${pid}/auctions`, { ...f, reserve_price: Number(f.reserve_price), emd: f.emd ? Number(f.emd) : null, notice_url: f.notice_url || null, revised_date: f.revised_date || null, bank: auctionProps.find((p) => p.id === pid)?.bank }).then((e) => toast.info(e.reduction_pct ? `Reduction ${e.reduction_pct}% — ${e.reduction_amount ? inr(e.reduction_amount) : ""}. Favourites notified.` : "Event recorded")), ["admin-events", "admin-props"]);
  const outc = useAct(({ id, outcome }: { id: string; outcome: string }) => apiPatch(`/admin/auctions/${id}`, { outcome }), ["admin-events"]);
  return (<div className="space-y-4">
    <select data-testid="auction-property-select" className="aiq-select h-9" value={pid} onChange={(e) => setPid(e.target.value)}><option value="">Select an auction property…</option>{auctionProps.map((p) => <option key={p.id} value={p.id}>{p.piq_id} · {p.title} · {inr(p.price)}</option>)}</select>
    {pid && <>
      <Panel><h3 className="mb-3 font-serif font-bold text-navy">Record a new auction notice</h3>
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(undefined); }} className="grid gap-3 sm:grid-cols-4">
          <Field label="Auction date"><input required type="date" data-testid="event-date" className="aiq-input" value={f.auction_date} onChange={(e) => setF({ ...f, auction_date: e.target.value })} /></Field>
          <Field label="New reserve price (₹)"><input required type="number" data-testid="event-reserve" className="aiq-input" value={f.reserve_price} onChange={(e) => setF({ ...f, reserve_price: e.target.value })} /></Field>
          <Field label="EMD (₹)"><input type="number" data-testid="event-emd" className="aiq-input" value={f.emd} onChange={(e) => setF({ ...f, emd: e.target.value })} /></Field>
          <Field label="Outcome"><select data-testid="event-outcome" className="aiq-select h-9 w-full" value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}>{["pending", "successful", "unsuccessful", "cancelled", "postponed", "rescheduled", "withdrawn"].map((o) => <option key={o}>{o}</option>)}</select></Field>
          <Field label="Possession"><select className="aiq-select h-9 w-full" value={f.possession} onChange={(e) => setF({ ...f, possession: e.target.value })}>{["physical", "symbolic", "na"].map((o) => <option key={o}>{o}</option>)}</select></Field>
          <Field label="Official notice URL"><input className="aiq-input" value={f.notice_url} onChange={(e) => setF({ ...f, notice_url: e.target.value })} /></Field>
          <Field label="Revised date"><input type="date" className="aiq-input" value={f.revised_date} onChange={(e) => setF({ ...f, revised_date: e.target.value })} /></Field>
          <label className="flex items-center gap-2 pt-5 text-sm"><input type="checkbox" checked={f.verified} onChange={(e) => setF({ ...f, verified: e.target.checked })} />Verified against official notice</label>
          <button data-testid="event-submit" className={cn(btn.gold, "sm:col-span-4")}>Add auction event</button></form></Panel>
      <T testid="admin-events-table" head={["#", "Date", "Reserve", "Previous", "Reduction", "Total vs first", "Outcome", "Recorded by"]} rows={(ev.data ?? []).map((e) => [e.auction_no, fmtDate(e.auction_date), inr(e.reserve_price), inr(e.previous_reserve), e.reduction_pct ? `${inr(e.reduction_amount)} (${e.reduction_pct}%)` : "—", `${e.total_reduction_pct_from_first}%`,
        <select className="aiq-select" value={e.outcome} onChange={(x) => outc.mutate({ id: e.id, outcome: x.target.value })}>{["pending", "successful", "unsuccessful", "cancelled", "postponed", "rescheduled", "withdrawn"].map((o) => <option key={o}>{o}</option>)}</select>, e.recorded_by])} /></>}
  </div>);
}

export function Data() {
  const src = useQuery({ queryKey: ["sources"], queryFn: () => apiGet<Source[]>("/admin/sources") });
  const dup = useQuery({ queryKey: ["dups"], queryFn: () => apiGet<DuplicatePair[]>("/admin/duplicates") });
  const [imp, setImp] = useState<{ id: string; kind: string; rows: string }>({ id: "", kind: "comparables", rows: "" });
  const [loc, setLoc] = useState({ city: "", state: "", name: "", lat: "", lng: "" });
  const doImp = useAct(() => apiPost<{ imported: number; errors: unknown[] }>(`/admin/sources/${imp.id}/import`, { kind: imp.kind, rows: JSON.parse(imp.rows || "[]") }).then((r) => toast.info(`Imported ${r.imported}, errors ${r.errors.length}`)), ["sources"]);
  const setStatus = useAct((s: Source & { status: string }) => apiPut(`/admin/sources/${s.id}`, { name: s.name, kind: s.kind, status: s.status, requires: s.requires, attribution: s.attribution }), ["sources"]);
  const merge = useAct((d: DuplicatePair) => apiPost("/admin/duplicates/merge", { canonical_id: d.a.id, duplicate_id: d.b.id }), ["dups", "admin-props"], "Merged into canonical record");
  const addLoc = useAct(() => apiPost("/admin/localities", { ...loc, lat: Number(loc.lat), lng: Number(loc.lng) }), ["locations"], "Locality saved");
  return (<div className="space-y-6">
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">External data sources (authorised access only)</h3>
      <T head={["Source", "Kind", "Status", "Requires", "Last import"]} rows={(src.data ?? []).map((s) => [s.name, s.kind, <select className="aiq-select" value={s.status} onChange={(e) => setStatus.mutate({ ...s, status: e.target.value })}>{["awaiting_agreement", "active", "paused", "demo"].map((o) => <option key={o}>{o}</option>)}</select>, <span className="text-xs text-ink-2">{s.requires}</span>, s.last_import ? `${fmtDate(s.last_import)} (${s.last_import_count})` : "—"])} /></Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Import authorised data (JSON rows)</h3>
      <div className="flex flex-wrap gap-2"><select data-testid="import-source" className="aiq-select h-9" value={imp.id} onChange={(e) => setImp({ ...imp, id: e.target.value })}><option value="">Source…</option>{(src.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className="aiq-select h-9" value={imp.kind} onChange={(e) => setImp({ ...imp, kind: e.target.value })}><option value="comparables">Comparables</option><option value="properties">Properties</option></select></div>
      <textarea data-testid="import-rows" className="aiq-input mt-2 h-28 py-2 font-mono text-xs" placeholder='[{"city":"Thane","locality":"Majiwada","category":"residential","bhk":2,"carpet_area":700,"price":12500000,"price_type":"asking","lat":19.22,"lng":72.97}]' value={imp.rows} onChange={(e) => setImp({ ...imp, rows: e.target.value })} />
      <button data-testid="import-submit" disabled={!imp.id} onClick={() => { try { JSON.parse(imp.rows || "[]"); doImp.mutate(undefined); } catch { toast.error("Invalid JSON"); } }} className={cn(btn.navy, "mt-2")}>Import</button></Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Duplicate-listing candidates</h3>
      {!dup.data?.length ? <p className="text-sm text-ink-3">No likely duplicates detected (same city/category/configuration, ≤150 m apart, carpet area within 5%).</p> : <T head={["Canonical", "Duplicate", "Evidence", "Score", ""]} rows={dup.data.map((d) => [d.a.piq_id, d.b.piq_id, d.evidence.join(" · "), d.score, <button className={btn.navy} onClick={() => merge.mutate(d)}>Merge</button>])} />}</Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Add locality (nationwide expansion)</h3>
      <div className="grid gap-2 sm:grid-cols-6">{(["city", "state", "name", "lat", "lng"] as const).map((k) => <input key={k} data-testid={`loc-${k}`} placeholder={titleCase(k)} className="aiq-input" value={loc[k]} onChange={(e) => setLoc({ ...loc, [k]: e.target.value })} />)}<button data-testid="loc-submit" onClick={() => addLoc.mutate(undefined)} className={btn.gold}>Save</button></div></Panel>
  </div>);
}

function Customers() {
  const q = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/admin/customers") });
  const [sel, setSel] = useState<string | null>(null);
  const d = useQuery({ queryKey: ["customer", sel], queryFn: () => apiGet<{ user: User; requirements: unknown[]; favourites: Property[]; subscriptions: Subscription[]; enquiries: Enquiry[]; consents: Consent[] }>(`/admin/customers/${sel}`), enabled: !!sel });
  return (<div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]"><T head={["Name", "Email", "Plan", "Favs", "Reqs", "Joined"]} rows={(q.data ?? []).map((c) => [<button className="font-bold text-navy" onClick={() => setSel(c.id)}>{c.name}</button>, c.email, c.plan, c.favourites, c.requirements, fmtDate(c.created_at)])} />
    {d.data && <Panel><p className="font-serif text-lg font-bold text-navy">{d.data.user.name}</p><p className="text-sm text-ink-2">{d.data.user.email} · {d.data.user.phone}</p>
      <p className="mt-2 text-sm">Notifications: {d.data.user.prefs.channels} · {d.data.user.prefs.frequency} · WhatsApp consent {d.data.user.prefs.whatsapp_consent ? "yes" : "no"}</p>
      <p className="mt-2 text-sm">Requirements: {d.data.requirements.length} · Favourites: {d.data.favourites.map((p) => p?.piq_id).join(", ") || "—"}</p>
      <p className="mt-2 text-sm">Subscriptions: {d.data.subscriptions.map((s) => `${s.plan} (${s.status})`).join(", ") || "—"}</p><p className="mt-2 text-sm">Enquiries: {d.data.enquiries.map((e) => e.ref).join(", ") || "—"}</p></Panel>}</div>);
}

export function Enquiries() {
  const [type, setType] = useState("");
  const [dates, setDates] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ["admin-enq", type], queryFn: () => apiGet<Enquiry[]>(`/admin/enquiries${type ? `?type=${type}` : ""}`) });
  const upd = useAct(({ id, status, date }: { id: string; status: string; date?: string }) => apiPatch(`/admin/enquiries/${id}`, { status, scheduled_date: date || null, note: null }), ["admin-enq"], "Updated — customer notified");
  return (<div><select data-testid="enq-type-filter" className="aiq-select mb-3 h-9" value={type} onChange={(e) => setType(e.target.value)}><option value="">All types</option>{["loan", "inspection", "legal", "hni", "support", "contact", "partner"].map((t) => <option key={t}>{t}</option>)}</select>
    <T testid="admin-enquiries-table" head={["Ref", "Type", "Customer", "Property", "Details", "Status", "Schedule"]} rows={(q.data ?? []).map((e) => {
      const curDate = dates[e.id] ?? (e.scheduled_date ?? "");
      const dirty = curDate !== (e.scheduled_date ?? "");
      return [<span className="font-mono text-xs">{e.ref}</span>, e.type, `${e.name} · ${e.phone}`, e.property_piq_id ?? "—", <span className="text-xs">{Object.entries(e.details).map(([k, v]) => `${k}: ${String(v)}`).join(", ")}</span>,
        <select data-testid={`enq-status-${e.ref}`} className="aiq-select" value={e.status} onChange={(x) => upd.mutate({ id: e.id, status: x.target.value })}>{["new", "in_review", "scheduled", "rescheduled", "confirmed", "completed", "referred", "closed", "rejected"].map((s) => <option key={s}>{s}</option>)}</select>,
        e.type === "inspection" ? (
          <div className="flex flex-wrap items-center gap-1">
            <input type="date" data-testid={`enq-date-${e.ref}`} className="aiq-input h-8" value={curDate} onChange={(x) => setDates({ ...dates, [e.id]: x.target.value })} />
            {dirty && (
              <>
                <button type="button" data-testid={`enq-date-save-${e.ref}`} disabled={!curDate || upd.isPending} onClick={() => upd.mutate({ id: e.id, status: e.scheduled_date ? "rescheduled" : "scheduled", date: curDate }, { onSuccess: () => setDates((d) => { const n = { ...d }; delete n[e.id]; return n; }) })} className={btn.navy}>Save</button>
                <button type="button" disabled={upd.isPending} onClick={() => setDates((d) => { const n = { ...d }; delete n[e.id]; return n; })} className={btn.ghost}>Cancel</button>
              </>
            )}
          </div>
        ) : "—"];
    })} /></div>);
}

export function Comms() {
  const [st, setSt] = useState("");
  const q = useQuery({ queryKey: ["admin-notifs", st], queryFn: () => apiGet<Notification[]>(`/admin/notifications${st ? `?status=${st}` : ""}`) });
  const tpl = useQuery({ queryKey: ["templates"], queryFn: () => apiGet<EmailTemplate[]>("/admin/email-templates") });
  const cons = useQuery({ queryKey: ["consents"], queryFn: () => apiGet<Consent[]>("/admin/consents") });
  const [prev, setPrev] = useState<string | null>(null);
  const retry = useAct((id: string) => apiPost(`/admin/notifications/${id}/retry`), ["admin-notifs"], "Retried");
  const run = useAct(() => apiPost<{ reminders_sent: number }>("/admin/reminders/run").then((r) => toast.info(`${r.reminders_sent} reminders sent`)), ["admin-notifs"]);
  return (<div className="space-y-6">
    <div className="flex flex-wrap gap-2"><select data-testid="notif-status-filter" className="aiq-select h-9" value={st} onChange={(e) => setSt(e.target.value)}><option value="">All statuses</option>{["delivered", "sent", "queued", "failed", "mocked", "skipped", "scheduled_digest", "skipped_no_consent"].map((s) => <option key={s}>{s}</option>)}</select>
      <button data-testid="run-reminders" onClick={() => run.mutate(undefined)} className={btn.navy}>Run scheduled reminders</button></div>
    <p className="rounded-lg bg-bad-soft p-3 text-xs font-bold text-bad">WhatsApp delivery is MOCKED until WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are configured. Email is live via Emergent-managed Resend (.demo addresses are skipped).</p>
    <T testid="admin-notifications-table" head={["When", "User", "Type", "Channel", "Subject", "Status", ""]} rows={(q.data ?? []).slice(0, 200).map((n) => [fmtDate(n.created_at), n.user_email, n.type, n.channel, n.subject, <span title={n.error ?? ""}><StatusPill s={n.status} /></span>, ["failed", "mocked"].includes(n.status) ? <button className={btn.ghost} onClick={() => retry.mutate(n.id)}>Retry</button> : null])} />
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Email templates</h3><div className="flex flex-wrap gap-2">{(tpl.data ?? []).map((t) => <button key={t.type} onClick={() => setPrev(t.html)} className={btn.outline}>{titleCase(t.type)}</button>)}</div>
      {prev && <iframe title="Email preview" srcDoc={prev} className="mt-3 h-96 w-full rounded-lg border border-line" />}</Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Consent records</h3><T head={["When", "Customer", "Email", "WhatsApp"]} rows={(cons.data ?? []).map((c) => [fmtDate(c.at), c.user_email, c.email ? "Yes" : "No", c.whatsapp ? "Yes" : "No"])} /></Panel>
  </div>);
}

export function Commercial() {
  const pays = useQuery({ queryKey: ["payments"], queryFn: () => apiGet<Payment[]>("/admin/payments") });
  const subs = useQuery({ queryKey: ["subs"], queryFn: () => apiGet<Subscription[]>("/admin/subscriptions") });
  const plans = useQuery({ queryKey: ["plans"], queryFn: () => apiGet<PlanDef[]>("/billing/plans") });
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [confirmPlan, setConfirmPlan] = useState<{ plan: PlanDef; nextPrice: number } | null>(null);
  const refund = useAct((id: string) => apiPost(`/admin/payments/${id}/refund?reason=Admin%20refund`), ["payments"], "Refund recorded");
  const savePlan = useAct((p: PlanDef) => apiPut(`/admin/plans/${p.code}`, { name: p.name, price: p.price, features: p.features }), ["plans"], "Plan pricing updated");
  return (<div className="space-y-6">
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Membership plans</h3><div className="grid gap-3 md:grid-cols-3">{(plans.data ?? []).map((p) => {
      const val = prices[p.code] ?? String(p.price);
      const parsed = Number(val);
      const valid = val.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
      const dirty = valid && parsed !== p.price;
      return (
        <div key={p.code} className="rounded-xl border border-line p-3 space-y-2">
          <p className="font-bold">{p.name}</p>
          <input type="number" min={0} data-testid={`plan-price-${p.code}`} className="aiq-input" value={val} onChange={(e) => setPrices({ ...prices, [p.code]: e.target.value })} />
          {!valid && <p className="text-xs text-bad">Enter a valid non-negative price.</p>}
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-3">{p.features.length} features</span>
            {dirty && (
              <div className="flex gap-1">
                <button type="button" onClick={() => setPrices((d) => { const n = { ...d }; delete n[p.code]; return n; })} className={btn.ghost}>Cancel</button>
                <button type="button" data-testid={`plan-price-save-${p.code}`} onClick={() => setConfirmPlan({ plan: p, nextPrice: parsed })} className={btn.gold}>Save price</button>
              </div>
            )}
          </div>
        </div>
      );
    })}</div></Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Payments</h3><T head={["Invoice", "Customer", "Plan", "Amount", "Mode", "Status", ""]} rows={(pays.data ?? []).map((p) => [p.invoice_no, p.user_email, p.plan, inrFull(p.amount), p.mode, <StatusPill s={p.status} />, p.status === "paid" ? <button className={btn.ghost} onClick={() => refund.mutate(p.id)}>Record refund</button> : p.refund_reason ?? ""])} /></Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Subscriptions & renewals</h3><T head={["Customer", "Plan", "Status", "Auto-renew", "Period end"]} rows={(subs.data ?? []).map((s) => [s.user_email, s.plan, <StatusPill s={s.status} />, s.auto_renew ? "Yes" : "No", fmtDate(s.current_period_end)])} /></Panel>
    <Dialog open={!!confirmPlan} onOpenChange={(o) => !o && !savePlan.isPending && setConfirmPlan(null)}>
      <DialogContent className="bg-white sm:max-w-md">
        {confirmPlan && (
          <>
            <DialogHeader><DialogTitle className="font-serif text-navy">Confirm Membership Price Change</DialogTitle></DialogHeader>
            <p className="text-sm text-ink-2">Update <b className="text-navy">{confirmPlan.plan.name}</b> monthly price from <b>{inrFull(confirmPlan.plan.price)}</b> to <b>{inrFull(confirmPlan.nextPrice)}</b>?</p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" disabled={savePlan.isPending} onClick={() => setConfirmPlan(null)} className={btn.outline}>Cancel</button>
              <button
                type="button"
                data-testid="plan-price-confirm"
                disabled={savePlan.isPending}
                onClick={() => savePlan.mutate({ ...confirmPlan.plan, price: confirmPlan.nextPrice }, {
                  onSuccess: () => {
                    setPrices((d) => { const n = { ...d }; delete n[confirmPlan.plan.code]; return n; });
                    setConfirmPlan(null);
                  },
                })}
                className={btn.gold}
              >
                {savePlan.isPending ? "Saving…" : "Confirm Price"}
              </button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  </div>);
}

export function ContentAdmin() {
  const arts = useQuery({ queryKey: ["articles", "", ""], queryFn: () => apiGet<Article[]>("/learn/articles") });
  const pages = useQuery({ queryKey: ["admin-content"], queryFn: () => apiGet<Content[]>("/admin/content") });
  const [a, setA] = useState({ slug: "", title: "", category: "Auction Fundamentals", type: "article", summary: "", body: "", read_min: 5 });
  const [checklistText, setChecklistText] = useState("");
  const [pg, setPg] = useState<Content | null>(null);
  const saveA = useAct(
    () =>
      apiPost("/admin/articles", {
        ...a,
        read_min: Math.max(1, Number(a.read_min) || 1),
        checklist: checklistText.split("\n").map((s) => s.trim()).filter(Boolean),
      }),
    ["articles"],
    "Article published",
  );
  const delA = useAct((s: string) => apiDelete(`/admin/articles/${s}`), ["articles"], "Deleted");
  const saveP = useAct(() => apiPut(`/admin/content/${pg!.key}`, { title: pg!.title, body: pg!.body, seo_title: pg!.seo_title, seo_description: pg!.seo_description }), ["admin-content", "content"]);
  const edit = async (slug: string) => {
    const x = await apiGet<Article>(`/learn/articles/${slug}`);
    setA({ slug: x.slug, title: x.title, category: x.category, type: x.type, summary: x.summary, body: x.body ?? "", read_min: x.read_min || 5 });
    setChecklistText((x.checklist ?? []).join("\n"));
  };
  const resetArticle = () => {
    setA({ slug: "", title: "", category: "Auction Fundamentals", type: "article", summary: "", body: "", read_min: 5 });
    setChecklistText("");
  };
  return (<div className="grid gap-6 lg:grid-cols-2">
    <Panel><div className="mb-3 flex items-center justify-between"><h3 className="font-serif font-bold text-navy">Learn articles, guides & FAQs</h3><button type="button" onClick={resetArticle} className={btn.ghost}>New article</button></div><div className="max-h-64 space-y-1 overflow-y-auto">{(arts.data ?? []).map((x) => <div key={x.slug} className="flex justify-between text-sm"><button className="text-left text-navy hover:underline" onClick={() => edit(x.slug)}>{x.title}</button><button className="text-xs text-bad" onClick={() => delA.mutate(x.slug)}>Delete</button></div>)}</div>
      <div className="mt-4 grid gap-2">{(["slug", "title", "category", "summary"] as const).map((k) => <input key={k} data-testid={`article-${k}`} placeholder={titleCase(k)} className="aiq-input" value={a[k]} onChange={(e) => setA({ ...a, [k]: e.target.value })} />)}
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Content type">
            <select data-testid="article-type" className="aiq-select h-9 w-full" value={a.type} onChange={(e) => setA({ ...a, type: e.target.value })}>{["article", "guide", "faq", "tutorial", "checklist"].map((t) => <option key={t}>{t}</option>)}</select>
          </Field>
          <Field label="Read time (minutes)">
            <input type="number" min={1} max={120} data-testid="article-read-min" className="aiq-input" value={a.read_min} onChange={(e) => setA({ ...a, read_min: Math.max(1, Number(e.target.value) || 1) })} />
          </Field>
        </div>
        <textarea data-testid="article-body" placeholder="Body (## headings, blank line between paragraphs)" className="aiq-input h-32 py-2" value={a.body} onChange={(e) => setA({ ...a, body: e.target.value })} />
        <Field label="Checklist items (one per line, optional)">
          <textarea data-testid="article-checklist" rows={4} placeholder={"Obtain the sale notice\nVerify 30-year title search\nCheck society dues"} className="aiq-input h-auto py-2" value={checklistText} onChange={(e) => setChecklistText(e.target.value)} />
        </Field>
        <button data-testid="article-save" disabled={saveA.isPending} onClick={() => saveA.mutate(undefined)} className={btn.gold}>{saveA.isPending ? "Saving…" : "Save article"}</button></div></Panel>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Homepage, policies & SEO</h3><div className="flex flex-wrap gap-2">{(pages.data ?? []).map((c) => <button key={c.key} data-testid={`content-${c.key}`} onClick={() => setPg(c)} className={btn.outline}>{c.key}</button>)}</div>
      {pg && <div className="mt-3 grid gap-2"><input className="aiq-input" value={pg.title} onChange={(e) => setPg({ ...pg, title: e.target.value })} /><textarea className="aiq-input h-40 py-2" value={pg.body} onChange={(e) => setPg({ ...pg, body: e.target.value })} />
        <input className="aiq-input" placeholder="SEO title" value={pg.seo_title ?? ""} onChange={(e) => setPg({ ...pg, seo_title: e.target.value })} /><input className="aiq-input" placeholder="SEO description" value={pg.seo_description ?? ""} onChange={(e) => setPg({ ...pg, seo_description: e.target.value })} />
        <button data-testid="content-save" onClick={() => saveP.mutate(undefined)} className={btn.gold}>Save page</button></div>}</Panel>
  </div>);
}

export function Staff() {
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => apiGet<User[]>("/admin/staff") });
  const cust = useQuery({ queryKey: ["customers"], queryFn: () => apiGet<Customer[]>("/admin/customers") });
  const [openAdd, setOpenAdd] = useState(false);
  const [inv, setInv] = useState({ name: "", email: "", password: "", phone: "", role: "editor" });
  const role = useAct(({ id, r }: { id: string; r: string }) => apiPatch(`/admin/users/${id}/role`, { role: r }), ["staff", "customers"], "Role updated");
  const addStaff = useAct(() => apiPost("/admin/staff", { ...inv, phone: inv.phone || null }), ["staff"], "Staff account created");
  const sel = (u: User) => <select className="aiq-select" value={u.role} onChange={(e) => role.mutate({ id: u.id, r: e.target.value })}>{["customer", "director", "admin", "editor", "inspector", "support"].map((r) => <option key={r}>{r}</option>)}</select>;
  const { user } = useMe();
  return (<div className="space-y-4">
    {user?.role === "director" && <div className="flex justify-end"><button onClick={() => setOpenAdd(true)} className={btn.gold}>Invite / Create Staff</button></div>}
    {user?.role === "director" && <PermMatrix />}
    <T head={["Name", "Email", "Role"]} rows={[...(staff.data ?? []), ...(cust.data ?? [])].map((u) => [u.name, u.email, sel(u)])} />
    <Dialog open={openAdd} onOpenChange={setOpenAdd}><DialogContent className="bg-white sm:max-w-md"><DialogHeader><DialogTitle className="font-serif text-navy">Create Staff Account</DialogTitle></DialogHeader>
      <form onSubmit={(e) => { e.preventDefault(); addStaff.mutate(undefined, { onSuccess: () => { setOpenAdd(false); setInv({ name: "", email: "", password: "", phone: "", role: "editor" }); } }); }} className="space-y-3">
        <Field label="Full name"><input required minLength={2} className="aiq-input" value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} /></Field>
        <Field label="Email"><input required type="email" className="aiq-input" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} /></Field>
        <Field label="Role"><select className="aiq-select h-9 w-full" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>{["director", "admin", "editor", "inspector", "support"].map((r) => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Temporary password (min 8 chars)"><input required minLength={8} type="password" className="aiq-input" value={inv.password} onChange={(e) => setInv({ ...inv, password: e.target.value })} /></Field>
        <button className={btn.gold}>Create Staff Account</button>
      </form></DialogContent></Dialog>
  </div>);
}

export function Audit() {
  const q = useQuery({ queryKey: ["audit"], queryFn: () => apiGet<AuditLog[]>("/admin/audit") });
  return <T testid="audit-table" head={["When", "Actor", "Action", "Entity", "Details"]} rows={(q.data ?? []).map((a) => [new Date(a.created_at).toLocaleString("en-IN"), `${a.actor_email} (${a.actor_role})`, a.action, `${a.entity} ${a.entity_id.slice(0, 8)}`, <span className="text-xs">{JSON.stringify(a.details).slice(0, 140)}</span>])} />;
}

function Overview() {
  const s = useQuery({ queryKey: ["stats"], queryFn: () => apiGet<Stats>("/admin/stats") });
  const i = useQuery({ queryKey: ["integrations"], queryFn: () => apiGet<Integration[]>("/admin/integrations") });
  return (<div className="space-y-6"><div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">{Object.entries(s.data ?? {}).map(([k, v]) => <Stat key={k} label={titleCase(k)} value={k.includes("revenue") || k === "refunds" ? inrFull(v) : v} testid={`stat-${k}`} />)}</div>
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Integration status</h3><T testid="integrations-table" head={["Integration", "Status", "Required credentials / agreement"]} rows={(i.data ?? []).map((x) => [x.name, <StatusPill s={x.status} />, x.requires])} /></Panel></div>);
}


export function Approvals() {
  const [st, setSt] = useState("pending");
  const [reasonDlg, setReasonDlg] = useState<null | { id: string; decision: string }>(null);
  const q = useQuery({ queryKey: ["approvals", st], queryFn: () => apiGet<Approval[]>(`/admin/approvals?status=${st}`) });
  const dec = useAct(({ id, decision, reason }: { id: string; decision: string; reason: string | null }) => apiPost(`/admin/approvals/${id}/decide`, { decision, reason }), ["approvals", "admin-props"], "Decision recorded");
  return (<div><select data-testid="approval-status" className="aiq-select mb-3 h-9" value={st} onChange={(e) => setSt(e.target.value)}>{["pending", "changes_requested", "approved", "rejected", "all"].map((s) => <option key={s}>{s}</option>)}</select>
    {!q.data?.length ? <Empty title="Nothing awaiting review" /> : <T testid="approvals-table" head={["Property", "Kind", "Changes (old → new)", "Evidence needed", "Submitted", "Status", ""]} rows={q.data.map((a) => [`${a.property_piq_id} · ${a.property_title}`, titleCase(a.kind),
      <span className="text-xs">{a.changes ? Object.entries(a.changes).map(([k, [o, n]]) => `${k}: ${String(o)} → ${String(n)}`).join("; ") : "New listing — publish after review"}</span>, <span className="text-xs text-warn">{a.evidence_needed.join(", ") || "—"}</span>,
      `${a.submitted_by} · ${fmtDate(a.submitted_at)}`, <StatusPill s={a.status} />, ["pending", "changes_requested"].includes(a.status) ? <div className="flex gap-1"><button data-testid={`approve-${a.id}`} className={btn.navy} onClick={() => dec.mutate({ id: a.id, decision: "approve", reason: null })}>Approve</button><button className={btn.ghost} onClick={() => setReasonDlg({ id: a.id, decision: "request_changes" })}>Corrections</button><button className={btn.ghost} onClick={() => setReasonDlg({ id: a.id, decision: "reject" })}>Reject</button></div> : a.reason ?? ""])} />}
    <ReasonDialog open={!!reasonDlg} title="Reason / Correction Required" label="Reason" onClose={() => setReasonDlg(null)} onConfirm={(reason) => reasonDlg && dec.mutate({ id: reasonDlg.id, decision: reasonDlg.decision, reason })} />
  </div>);
}

export function VerificationDesk() {
  const { user } = useMe();
  const [reasonDlg, setReasonDlg] = useState<null | { id: string; decision: string }>(null);
  const props = useQuery({ queryKey: ["admin-props"], queryFn: () => apiGet<Property[]>("/admin/properties") });
  const list = useQuery({ queryKey: ["verifications"], queryFn: () => apiGet<Verification[]>("/admin/verifications") });
  const [f, setF] = useState({ pid: "", condition_notes: "", possession_observed: "not_determined", dues_observed: "", dues_source: "" });
  const sub = useAct(() => apiPost(`/admin/properties/${f.pid}/verifications`, { ...f, dues_observed: f.dues_observed || null, dues_source: f.dues_source || null, visit_ended_at: new Date().toISOString() }), ["verifications"], "Field evidence submitted for review");
  const rev = useAct(({ id, decision, reason }: { id: string; decision: string; reason: string | null }) => apiPatch(`/admin/verifications/${id}`, { decision, reason }), ["verifications"]);
  const reviewer = user && ["director", "admin"].includes(user.role);
  return (<div className="space-y-5"><Panel><h3 className="mb-3 font-serif font-bold text-navy">Submit field verification</h3><p className="mb-3 text-xs text-ink-3">Factual observations only. A field visit is not a legal title search, and an uploaded document is not a legal verification. Upload photos and videos from Properties → Upload.</p>
    <form onSubmit={(e) => { e.preventDefault(); sub.mutate(undefined); }} className="grid gap-3 sm:grid-cols-2">
      <select required data-testid="verify-property" className="aiq-select h-9" value={f.pid} onChange={(e) => setF({ ...f, pid: e.target.value })}><option value="">Property…</option>{(props.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.piq_id} · {p.title}</option>)}</select>
      <select data-testid="verify-possession" className="aiq-select h-9" value={f.possession_observed} onChange={(e) => setF({ ...f, possession_observed: e.target.value })}>{["vacant", "occupied_borrower", "occupied_tenant", "locked", "not_determined"].map((o) => <option key={o}>{o}</option>)}</select>
      <textarea required data-testid="verify-notes" placeholder="Condition notes" className="aiq-input h-20 py-2 sm:col-span-2" value={f.condition_notes} onChange={(e) => setF({ ...f, condition_notes: e.target.value })} />
      <input placeholder="Dues observed (₹ / description)" className="aiq-input" value={f.dues_observed} onChange={(e) => setF({ ...f, dues_observed: e.target.value })} /><input placeholder="Dues source (e.g. society letter dated …)" className="aiq-input" value={f.dues_source} onChange={(e) => setF({ ...f, dues_source: e.target.value })} />
      <button data-testid="verify-submit" className={btn.gold}>Submit for review</button></form></Panel>
    <T testid="verifications-table" head={["Property", "Possession", "Notes", "Dues", "By", "Status", ""]} rows={(list.data ?? []).map((v) => [v.property_piq_id, titleCase(v.possession_observed), <span className="text-xs">{v.condition_notes}</span>, v.dues_observed ? `${v.dues_observed} (${v.dues_source ?? "no source"})` : "—", v.submitted_by, <StatusPill s={v.status} />,
      reviewer && v.status === "submitted" ? <div className="flex gap-1"><button className={btn.navy} onClick={() => rev.mutate({ id: v.id, decision: "approve", reason: null })}>Accept</button><button className={btn.ghost} onClick={() => setReasonDlg({ id: v.id, decision: "request_changes" })}>Correction</button></div> : v.review_reason ?? ""])} />
    <ReasonDialog open={!!reasonDlg} title="Correction Reason" label="Reason" onClose={() => setReasonDlg(null)} onConfirm={(reason) => reasonDlg && rev.mutate({ id: reasonDlg.id, decision: reasonDlg.decision, reason })} />
  </div>);
}

export function InspectionsAdmin() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-ins"], queryFn: () => apiGet<Inspection[]>("/admin/inspections") });
  const inc = useQuery({ queryKey: ["incidents"], queryFn: () => apiGet<Incident[]>("/admin/incidents") });
  const [fieldInsId, setFieldInsId] = useState<string | null>(null);
  const [allocIns, setAllocIns] = useState<Inspection | null>(null);
  const [allocForm, setAllocForm] = useState({ allocated_at: "", coordinator: "", note: "" });
  const [visitNote, setVisitNote] = useState("");
  const [expForm, setExpForm] = useState({ category: "Travel", amount: "", note: "" });
  const [expErr, setExpErr] = useState<string | null>(null);

  const selectedIns = (q.data ?? []).find((x) => x.id === fieldInsId) ?? null;
  const expenses = useQuery({
    queryKey: ["ins-expenses", fieldInsId],
    queryFn: () => apiGet<InspectionExpense[]>(`/admin/inspections/${fieldInsId}/expenses`),
    enabled: !!fieldInsId,
  });

  const act = useAct(
    ({ id, action, allocated_at, coordinator, note }: { id: string; action: string; allocated_at?: string; coordinator?: string | null; note?: string | null }) =>
      apiPatch(`/admin/inspections/${id}`, { action, allocated_at, coordinator: coordinator ?? null, note: note ?? null }),
    ["admin-ins", "incidents"],
    "Inspection updated — customer notified",
  );
  const dec = useAct(({ id, fee_status, lift }: { id: string; fee_status?: string; lift?: boolean }) => apiPatch(`/admin/incidents/${id}`, { fee_status: fee_status ?? null, lift_restriction: !!lift, note: null }), ["incidents"]);

  const visitMut = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "check_in" | "check_out" }) =>
      apiPost(`/admin/inspections/${id}/field-visit`, { action, note: visitNote.trim() || null }),
    onSuccess: (_d, vars) => {
      toast.success(vars.action === "check_in" ? "Field check-in recorded" : "Field check-out recorded");
      setVisitNote("");
      qc.invalidateQueries({ queryKey: ["admin-ins"] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const expMut = useMutation({
    mutationFn: ({ id, amount, category, note }: { id: string; amount: number; category: string; note: string | null }) =>
      apiPost(`/admin/inspections/${id}/expenses`, { amount, category, note }),
    onSuccess: () => {
      toast.success("Expense submitted");
      setExpForm({ category: "Travel", amount: "", note: "" });
      setExpErr(null);
      qc.invalidateQueries({ queryKey: ["ins-expenses", fieldInsId] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const submitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setExpErr(null);
    if (!selectedIns) return;
    const amt = Number(expForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) return setExpErr("Enter a valid positive amount.");
    if (!expForm.category.trim()) return setExpErr("Select an expense category.");
    if (!expMut.isPending) {
      expMut.mutate({ id: selectedIns.id, amount: amt, category: expForm.category, note: expForm.note.trim() || null });
    }
  };

  const totalExp = (expenses.data ?? []).reduce((acc, x) => acc + x.amount, 0);

  return (<div className="space-y-5"><T testid="admin-inspections-table" head={["Ref", "Customer", "Property", "Preferred", "KYC", "Status", "Allocate slot (after bank coordination)", "Actions"]} rows={(q.data ?? []).map((i) => [<span className="font-mono text-xs">{i.ref}</span>, `${i.user_name} · ${i.user_phone ?? ""}`, i.property_piq_id, <span className="text-xs">{i.preferred_notes ?? "—"}{i.customer_request ? ` · Customer requests ${i.customer_request.action}: ${i.customer_request.reason ?? ""}` : ""}</span>, <StatusPill s={i.kyc_status} />,
    <div className="space-y-1"><StatusPill s={i.status} />{i.field_checked_in_at && <p className="text-[11px] text-ink-3">{i.field_checked_out_at ? "Field visit completed" : "Field checked in"}</p>}</div>,
    <div className="space-y-1">
      <p className="text-xs text-ink-2">{i.allocated_at ? i.allocated_at.replace("T", " ") : "Not scheduled"}{i.coordinator ? ` · ${i.coordinator}` : ""}</p>
      <button type="button" data-testid={`allocate-${i.ref}`} className={btn.outline} onClick={() => { setAllocIns(i); setAllocForm({ allocated_at: i.allocated_at ?? "", coordinator: i.coordinator ?? "", note: "" }); }}>{i.allocated_at ? "Reschedule" : "Allocate slot"}</button>
    </div>,
    <div className="flex flex-wrap gap-1.5">
      <select data-testid={`ins-action-${i.ref}`} className="aiq-select" value="" onChange={(e) => e.target.value && act.mutate({ id: i.id, action: e.target.value })}><option value="">Action…</option>{["review", "coordinating", "complete", "no_show", "cancel", "decline_request"].map((a) => <option key={a} value={a}>{titleCase(a)}</option>)}</select>
      <button type="button" data-testid={`field-ops-${i.ref}`} className={btn.outline} onClick={() => { setFieldInsId(i.id); setVisitNote(""); setExpErr(null); }}>Field & Expenses</button>
    </div>])} />
    <Panel><h3 className="mb-3 font-serif font-bold text-navy">Policy incidents (warnings, fees, appeals)</h3><T head={["Customer", "Inspection", "Kind", "Outcome", "Fee", "Appeal", ""]} rows={(inc.data ?? []).map((n) => [n.user_id.slice(0, 8), n.inspection_ref, titleCase(n.kind), titleCase(n.outcome), n.fee_amount ? `₹${n.fee_amount} · ${n.fee_status}` : "—", n.appeal?.text ?? "—",
      <div className="flex gap-1">{n.fee_status === "pending_approval" && <><button className={btn.ghost} onClick={() => dec.mutate({ id: n.id, fee_status: "approved" })}>Approve fee</button><button className={btn.ghost} onClick={() => dec.mutate({ id: n.id, fee_status: "waived" })}>Waive</button></>}<button className={btn.ghost} onClick={() => dec.mutate({ id: n.id, lift: true })}>Lift restriction</button></div>])} /><p className="mt-2 text-xs text-ink-3">Fees are never charged automatically; an approved fee must be collected through a disclosed payment process.</p></Panel>

    <Dialog open={!!allocIns} onOpenChange={(o) => !o && !act.isPending && setAllocIns(null)}>
      <DialogContent className="bg-white sm:max-w-md">
        {allocIns && (
          <>
            <DialogHeader><DialogTitle className="font-serif text-navy">Allocate Inspection Slot — {allocIns.ref}</DialogTitle></DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!allocForm.allocated_at || act.isPending) return;
                act.mutate(
                  { id: allocIns.id, action: "schedule", allocated_at: allocForm.allocated_at, coordinator: allocForm.coordinator.trim() || null, note: allocForm.note.trim() || null },
                  { onSuccess: () => setAllocIns(null) },
                );
              }}
              className="space-y-3"
            >
              <Field label="Slot date & time">
                <input required type="datetime-local" data-testid="alloc-datetime" className="aiq-input" value={allocForm.allocated_at} onChange={(e) => setAllocForm({ ...allocForm, allocated_at: e.target.value })} />
              </Field>
              <Field label="Coordinator / Bank officer">
                <input data-testid="alloc-coordinator" className="aiq-input" placeholder="e.g. Rajesh Sharma (SBI Authorised Officer)" value={allocForm.coordinator} onChange={(e) => setAllocForm({ ...allocForm, coordinator: e.target.value })} />
              </Field>
              <Field label="Note for customer (optional)">
                <input data-testid="alloc-note" className="aiq-input" placeholder="Carry photo ID; arrive 10 mins early" value={allocForm.note} onChange={(e) => setAllocForm({ ...allocForm, note: e.target.value })} />
              </Field>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={act.isPending} onClick={() => setAllocIns(null)} className={btn.outline}>Cancel</button>
                <button type="submit" data-testid="alloc-submit" disabled={act.isPending || !allocForm.allocated_at} className={btn.gold}>{act.isPending ? "Saving…" : "Allocate Slot"}</button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>

    <Dialog open={!!selectedIns} onOpenChange={(o) => !o && setFieldInsId(null)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto bg-white sm:max-w-2xl">
        {selectedIns && (
          <>
            <DialogHeader>
              <DialogTitle className="font-serif text-navy">Field Visit & Expenses — {selectedIns.ref}</DialogTitle>
            </DialogHeader>
            <div className="space-y-5">
              <div className="rounded-xl border border-line bg-cream/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-ink-3">Property {selectedIns.property_piq_id}</p>
                    <p className="text-sm font-medium text-navy">{selectedIns.property_title}</p>
                  </div>
                  <StatusPill s={selectedIns.status} />
                </div>
                <div className="grid gap-2 text-xs text-ink-2 sm:grid-cols-3">
                  <div><span className="font-semibold text-navy">Field officer:</span> {selectedIns.field_officer ?? "Unassigned"}</div>
                  <div><span className="font-semibold text-navy">Check-in:</span> {selectedIns.field_checked_in_at ? new Date(selectedIns.field_checked_in_at).toLocaleString("en-IN") : "Not checked in"}</div>
                  <div><span className="font-semibold text-navy">Check-out:</span> {selectedIns.field_checked_out_at ? new Date(selectedIns.field_checked_out_at).toLocaleString("en-IN") : "Not checked out"}</div>
                </div>
                <Field label="Field visit note / observation">
                  <input data-testid="field-visit-note" className="aiq-input" placeholder="Arrival, bank officer coordination or site observation…" value={visitNote} onChange={(e) => setVisitNote(e.target.value)} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="field-checkin-btn"
                    disabled={!!selectedIns.field_checked_in_at || visitMut.isPending}
                    onClick={() => visitMut.mutate({ id: selectedIns.id, action: "check_in" })}
                    className={btn.navy}
                  >
                    {selectedIns.field_checked_in_at ? "Checked in" : "Check In"}
                  </button>
                  <button
                    type="button"
                    data-testid="field-checkout-btn"
                    disabled={!selectedIns.field_checked_in_at || !!selectedIns.field_checked_out_at || visitMut.isPending}
                    onClick={() => visitMut.mutate({ id: selectedIns.id, action: "check_out" })}
                    className={btn.gold}
                  >
                    {selectedIns.field_checked_out_at ? "Checked out" : "Check Out"}
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-serif text-base font-bold text-navy">Inspection Expenses</h4>
                  <span data-testid="expense-total" className="text-sm font-bold text-navy">Total: {inrFull(totalExp)}</span>
                </div>
                <form onSubmit={submitExpense} className="grid gap-3 rounded-xl border border-line p-3 sm:grid-cols-3">
                  <Field label="Category">
                    <select data-testid="expense-category" className="aiq-select h-9 w-full" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}>
                      {["Travel", "Local Conveyance", "Third-Party Engineering", "Photography / Video", "Document Procurement", "Other"].map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </Field>
                  <Field label="Amount (₹)">
                    <input required type="number" min="1" step="0.01" data-testid="expense-amount" className="aiq-input" placeholder="e.g. 450" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} />
                  </Field>
                  <Field label="Note (optional)">
                    <input data-testid="expense-note" className="aiq-input" placeholder="Details" value={expForm.note} onChange={(e) => setExpForm({ ...expForm, note: e.target.value })} />
                  </Field>
                  {expErr && <p className="text-xs font-medium text-bad sm:col-span-3">{expErr}</p>}
                  <div className="sm:col-span-3">
                    <button data-testid="expense-submit" disabled={expMut.isPending} className={btn.navy}>
                      {expMut.isPending ? "Submitting…" : "Add Expense"}
                    </button>
                  </div>
                </form>

                {expenses.isLoading ? (
                  <p className="text-xs text-ink-3">Loading expenses…</p>
                ) : expenses.isError ? (
                  <p className="text-xs text-bad">{apiErrorMessage(expenses.error)}</p>
                ) : !(expenses.data ?? []).length ? (
                  <p className="text-xs text-ink-3">No expenses recorded for this inspection yet.</p>
                ) : (
                  <div className="space-y-2">
                    {(expenses.data ?? []).map((ex) => (
                      <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-soft p-2.5 text-xs">
                        <div>
                          <span className="font-bold text-navy">{ex.category}</span> · <span className="font-mono font-bold text-navy">{inrFull(ex.amount)}</span>
                          {ex.note && <p className="text-ink-2">{ex.note}</p>}
                          <p className="text-ink-3">{ex.submitted_by} · {fmtDate(ex.created_at)}</p>
                        </div>
                        <StatusPill s={ex.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  </div>);
}

export function KycAdmin() {
  const q = useQuery({ queryKey: ["kyc"], queryFn: () => apiGet<Kyc[]>("/admin/kyc") });
  const [rejectUid, setRejectUid] = useState<string | null>(null);
  const dec = useAct(({ uid, decision, reason }: { uid: string; decision: string; reason: string | null }) => apiPatch(`/admin/kyc/${uid}`, { decision, reason }), ["kyc"], "KYC decision recorded");
  const view = async (fid: string) => { try { const l = await apiGet<{ url: string }>(`/files/${fid}/link`); window.open(resolveAssetUrl(l.url), "_blank"); } catch (e) { toast.error(apiErrorMessage(e)); } };
  return (<>
    <T testid="kyc-table" head={["Customer", "Document", "Number", "Submitted", "Status", ""]} rows={(q.data ?? []).map((k) => [`${k.user_name} · ${k.user_email}`, k.doc_type, k.doc_number_masked, fmtDate(k.submitted_at), <StatusPill s={k.status} />,
      <div className="flex gap-1"><button className={btn.ghost} onClick={() => view(k.file_id)}>View (logged)</button>{k.status === "submitted" && <><button data-testid={`kyc-approve-${k.user_id}`} className={btn.navy} onClick={() => dec.mutate({ uid: k.user_id, decision: "approved", reason: null })}>Approve</button><button className={btn.ghost} onClick={() => setRejectUid(k.user_id)}>Reject</button></>}</div>])} />
    <ReasonDialog open={!!rejectUid} title="Reject KYC" label="Rejection reason" onClose={() => setRejectUid(null)} onConfirm={(reason) => rejectUid && dec.mutate({ uid: rejectUid, decision: "rejected", reason })} />
  </>);
}

function PermMatrix() {
  const q = useQuery({ queryKey: ["role-perms"], queryFn: () => apiGet<{ areas: string[]; perms: Record<string, string[]> }>("/admin/role-permissions") });
  const [m, setM] = useState<Record<string, string[]> | null>(null);
  const cur = m ?? q.data?.perms;
  const save = useAct(() => apiPut("/admin/role-permissions", { perms: cur ?? {} }), ["role-perms"], "Permissions saved");
  if (!q.data || !cur) return null;
  const roles = ["admin", "editor", "inspector", "support"];
  return (<Panel><h3 className="mb-1 font-serif font-bold text-navy">Role permission matrix (Director only)</h3><p className="mb-3 text-xs text-ink-3">Director always has full access. Support is kept as a configurable permission profile.</p>
    <T head={["Area", ...roles.map(titleCase)]} rows={q.data.areas.map((a) => [titleCase(a), ...roles.map((r) => <input type="checkbox" data-testid={`perm-${r}-${a}`} checked={(cur[r] ?? []).includes(a)} onChange={(e) => setM({ ...cur, [r]: e.target.checked ? [...(cur[r] ?? []), a] : (cur[r] ?? []).filter((x) => x !== a) })} />)])} />
    <button data-testid="perm-save" onClick={() => save.mutate(undefined)} className={cn(btn.gold, "mt-3")}>Save permissions</button></Panel>);
}

export default function Admin() {
  const { user, loading } = useMe();
  const [tab, setTab] = useState("overview");
  const areas = useQuery({ queryKey: ["my-areas", user?.id], queryFn: () => apiGet<{ role: string; areas: string[] }>("/admin/my-areas"), enabled: !!user && user.role !== "customer" });
  if (loading) return <Page><p>Loading…</p></Page>;
  if (!user || user.role === "customer") return <Page><Empty title="Administrator access required" sub="Sign in with a staff account."><Link to="/login" className={btn.navy}>Sign in</Link></Empty></Page>;
  const tabs = Object.keys(TAB_AREA).filter((t) => (areas.data?.areas ?? []).includes(TAB_AREA[t]));
  const C: Record<string, React.ReactNode> = { approvals: <Approvals />, verification: <VerificationDesk />, inspections: <InspectionsAdmin />, kyc: <KycAdmin />, overview: <Overview />, properties: <Properties />, auctions: <Auctions />, data: <Data />, customers: <Customers />, enquiries: <Enquiries />, comms: <Comms />, commercial: <Commercial />, content: <ContentAdmin />, staff: <Staff />, audit: <Audit /> };
  return (<Page className="max-w-[1400px]">
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-gold-ink">Admin console · {user.role}</p><h1 data-testid="admin-title" className="font-serif text-3xl font-bold text-navy">BYDIQ Administration</h1></div></div>
    <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-line bg-white p-1">{tabs.map((t) => <button key={t} data-testid={`admin-tab-${t}`} onClick={() => setTab(t)} className={cn("rounded-lg px-3 py-1.5 text-sm transition-colors", tab === t ? "bg-navy font-bold text-white" : "text-ink-2 hover:text-navy")}>{LABEL[t]}</button>)}</div>
    {tabs.length ? C[tabs.includes(tab) ? tab : tabs[0]] : <p className="text-sm text-ink-3">Loading permissions…</p>}
  </Page>);
}
