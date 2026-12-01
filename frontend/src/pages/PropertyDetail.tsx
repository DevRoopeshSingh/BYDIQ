import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ExternalLink, FileText, KeyRound, Landmark, MapPin } from "lucide-react";
import { apiGet, apiPost, resolveAssetUrl } from "@/lib/api";
import type { MarketResp, PropertyDetail as PD } from "@/lib/types";
import { InspectionRequest } from "./Inspections";
import { PropertyGridCard } from "@/components/PropertyCard";
import { apiErrorMessage, fmtDate, inr, inrFull, num, pct, titleCase } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { Empty, Locked, Page, Panel, PossessionBadge, Skeleton, Stat, StatusPill, VerifyBadge, btn } from "@/components/bits";
import { CompareToggle, CompareTray, FavButton } from "@/components/PropertyCard";
import MapView from "@/components/MapView";

const PRICE_TYPES: Record<string, string> = { asking: "Conventional asking price", registered: "Registered transaction price", auction_reserve: "Bank auction reserve price", auction_sale: "Actual auction sale price" };

export default function PropertyDetail() {
  const { id = "" } = useParams();
  const { user } = useMe();
  const [imgIdx, setImgIdx] = useState(0);
  const d = useQuery({ queryKey: ["property", id], queryFn: () => apiGet<PD>(`/properties/${id}`) });
  const m = useQuery({ queryKey: ["market", id, user?.plan], queryFn: () => apiGet<MarketResp>(`/properties/${id}/market`) });
  const saveReport = useMutation({
    mutationFn: () => apiPost("/me/reports", { title: `Market report — ${d.data!.property.piq_id}`, kind: "market", payload: { property_id: d.data!.property.id, ...m.data!.report! } }),
    onSuccess: () => toast.success("Report saved to your dashboard"), onError: (e) => toast.error(apiErrorMessage(e, "Sign in to save reports")),
  });
  if (d.isLoading) return <Page><Skeleton rows={4} /></Page>;
  if (d.isError || !d.data) return <Page><Empty title="Property not found" sub="It may have been archived or merged into another record."><Link to="/explore" className={btn.navy}>Back to Explore</Link></Empty></Page>;
  const { property: p, auction_history: h } = d.data;
  const r = m.data?.report ?? null;
  const inv = r?.investment;
  const acq = m.data?.acquisition ?? null;
  const lvl = d.data.access_level;
  const openFile = async (fid: string) => { try { const l = await apiGet<{ url: string }>(`/files/${fid}/link`); window.open(resolveAssetUrl(l.url), "_blank"); } catch (e) { toast.error(apiErrorMessage(e, "Sign in with Essential or Premium to view documents")); } };
  const chart = h.events.filter((e) => e.verified).map((e) => ({ name: `#${e.auction_no} ${fmtDate(e.auction_date)}`, reserve: e.reserve_price }));
  const specs: [string, string][] = [["Property type", `${titleCase(p.category)} · ${p.sub_type}`], ["Configuration", p.config ?? "—"], ["Carpet area", p.carpet_area ? `${num(p.carpet_area)} sq.ft` : "—"],
    ["Built-up area", p.builtup_area ? `${num(p.builtup_area)} sq.ft` : "—"], ["Price per sq.ft (carpet)", inrFull(p.price_psf)], ["Floor", p.floor ?? "—"], ["Parking", p.parking != null ? String(p.parking) : "—"],
    ["Building age", p.building_age != null ? `${p.building_age} years` : "—"], ["Condition", p.condition ?? "—"], ["Amenities", p.amenities.join(", ") || "—"], ["Source", p.source ?? "—"], ["Known society dues", inrFull(p.society_dues)], ["Known property-tax dues", inrFull(p.tax_dues)], ["BYDIQ ID", p.piq_id]];
  return (
    <Page>
      <Link to="/explore" className="text-xs font-bold text-gold-ink">← Explore properties</Link>
      <div className="mt-4 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div>
          <div className="relative h-72 overflow-hidden rounded-2xl border border-line bg-line-soft sm:h-96">
            {p.images[imgIdx] ? (
              <img src={resolveAssetUrl(p.images[imgIdx])} alt={p.title} className="size-full object-cover" />
            ) : (
              <div className="grid size-full place-items-center text-sm text-ink-3">No photograph available</div>
            )}
            {p.is_demo && <span className="absolute left-4 top-4 rounded bg-bad px-3 py-1 text-xs font-bold text-white">DEMO DATA — not a verified listing</span>}
          </div>
          {p.images.length > 1 && (
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {p.images.map((src, i) => (
                <button key={i} type="button" onClick={() => setImgIdx(i)} className={`h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 ${i === imgIdx ? "border-gold" : "border-transparent opacity-70 hover:opacity-100"}`}>
                  <img src={resolveAssetUrl(src)} alt={`${p.title} ${i + 1}`} className="size-full object-cover" />
                </button>
              ))}
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <span data-testid="detail-piq-id" className="rounded bg-line-soft px-2.5 py-1 font-mono text-xs font-bold text-navy">{p.piq_id}</span>
            {p.bank && <span className="inline-flex items-center gap-1 rounded bg-line-soft/60 px-2.5 py-1 text-xs text-ink-2"><Landmark className="size-3" />{p.bank_branch ?? p.bank}</span>}
            {p.notice_type && <span className="rounded border border-[#E4D8BE] bg-gold-soft px-2.5 py-1 text-xs font-bold text-gold-ink">{p.notice_type}</span>}
            <VerifyBadge v={p.verification} /><PossessionBadge p={p.possession} />
          </div>
          <h1 data-testid="detail-title" className="mt-3 font-serif text-3xl font-bold text-navy">{p.title}</h1>
          <p className="mt-2 inline-flex items-center gap-1 text-ink-2"><MapPin className="size-4" />{p.address ?? `${p.locality}, ${p.city}`}, {p.state}{lvl === 0 && " · exact location with Essential"}</p>
          <p className="mt-4 leading-relaxed text-ink-2">{p.description}</p>
          <Panel className="mt-6"><h2 className="mb-3 font-serif text-xl font-bold text-navy">Specifications</h2>
            {lvl === 0 ? <Locked plan="Essential" what="Full location, building name, areas, specifications and known dues" benefit="Free members see photos, bank and reserve price. Essential unlocks every factual detail, documents and unlimited inspection coordination." /> :
            <dl className="grid gap-x-6 sm:grid-cols-2">{specs.map(([k, v]) => <div key={k} className="flex justify-between border-b border-line-soft py-2 text-sm"><dt className="text-ink-2">{k}</dt><dd className="text-right font-medium text-navy">{v}</dd></div>)}</dl>}
          </Panel>
        </div>
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Panel>
            <div className="flex items-start justify-between"><p className="text-xs text-ink-2">Bank Reserve Price</p><FavButton id={p.id} /></div>
            <p data-testid="detail-price" className="font-serif text-4xl font-bold text-navy">{inrFull(p.price)}</p>
            <p className="text-sm text-ink-3">{inr(p.price)}{p.price_psf ? ` · ${inrFull(p.price_psf)}/sq.ft carpet` : ""}</p>
            {p.price_reduced && h.first_reserve && <p data-testid="detail-reduction" className="mt-2 rounded-lg bg-ok-soft px-3 py-2 text-sm font-bold text-ok">Reserve reduced {inr(h.total_reduction)} ({pct(h.total_reduction_pct)}) since first recorded reserve of {inr(h.first_reserve)}</p>}
            {p.listing_type === "auction" && <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-lg border border-line p-2"><p className="text-[11px] text-ink-2">Auction date</p><p className="font-bold text-navy">{fmtDate(p.auction_date)}</p></div>
              <div className="rounded-lg border border-line p-2"><p className="text-[11px] text-ink-2">EMD</p><p className="font-bold text-navy">{inr(p.emd)}</p></div>
              <div className="col-span-2 rounded-lg border border-line p-2"><p className="text-[11px] text-ink-2">Auction status</p><p className="font-bold text-navy">{titleCase(p.auction_status)}</p></div></div>}
            <div className="mt-4 grid gap-2">
              <a href="#inspection" data-testid="detail-visit" className={btn.goldOutline}><KeyRound className="size-4" />Request inspection</a>
              <Link to={`/auction-loan?tab=loan&property=${p.id}`} data-testid="detail-loan" className={btn.outline}>Loan help</Link>
              <Link to={`/auction-loan?tab=legal&property=${p.id}`} data-testid="detail-legal" className={btn.navy}>Legal & document review</Link>
              <div className="flex justify-center pt-1"><CompareToggle id={p.id} /></div>
            </div>
          </Panel>
          {acq && <Panel><h3 className="mb-2 font-serif font-bold text-navy">Acquisition estimate</h3>
            {([["Reserve price", acq.price], ["Stamp duty (est.)", acq.stamp_duty], ["Registration (est.)", acq.registration], ["Known dues", acq.known_dues], ["Legal & diligence (est.)", acq.legal_and_diligence]] as [string, number][]).map(([k, v]) => <div key={k} className="flex justify-between py-1 text-sm"><span className="text-ink-2">{k}</span><span>{inrFull(v)}</span></div>)}
            <div className="mt-1 flex justify-between border-t border-line pt-2 font-bold text-navy"><span>Total</span><span data-testid="detail-acq-total">{inrFull(acq.total)}</span></div>
            <p className="mt-2 text-[11px] text-ink-3">{acq.assumptions} Verify all charges before bidding.</p>
            <Link to="/tools/auction-acquisition-cost" className="mt-2 inline-block text-xs font-bold text-gold-ink">Refine in calculator →</Link></Panel>}
        </aside>
      </div>

      {p.listing_type === "auction" && (
        <Panel className="mt-8" data-testid="auction-history-section">
          <h2 className="font-serif text-2xl font-bold text-navy">Auction History</h2>
          <p className="mt-1 text-sm text-ink-2">Every notice is a separate record; previous records are never overwritten. Reductions are shown only for verified, genuinely lower reserve prices.</p>
          {h.locked ? <div className="mt-4"><Locked plan="Premium" what="Full auction history and reserve-price movements" /></div> : h.events.length === 0 ? <p className="mt-4 text-sm text-ink-3">No auction events recorded yet.</p> : (<>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <Stat label="Auctions recorded" value={h.events.length} /><Stat label="First reserve" value={inr(h.first_reserve)} />
              <Stat label="Latest reserve" value={inr(h.latest_reserve)} /><Stat label="Total reduction" value={pct(h.total_reduction_pct)} sub={inr(h.total_reduction)} testid="history-total-reduction" />
            </div>
            {chart.length > 1 && <div className="mt-5 h-56"><ResponsiveContainer><LineChart data={chart}><CartesianGrid stroke="#F0ECE1" /><XAxis dataKey="name" tick={{ fontSize: 11 }} /><YAxis tickFormatter={(x: number) => inr(x)} width={90} tick={{ fontSize: 11 }} /><Tooltip formatter={(x: number) => inrFull(x)} /><Line type="linear" dataKey="reserve" stroke="#0F2740" strokeWidth={2.5} isAnimationActive={false} dot={{ fill: "#C5A059", stroke: "#0F2740", r: 5 }} /></LineChart></ResponsiveContainer></div>}
            <div className="mt-5 overflow-x-auto"><table data-testid="auction-history-table" className="w-full min-w-[820px] text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-2"><th className="py-2">#</th><th>Date</th><th>Reserve</th><th>Previous</th><th>Reduction</th><th>EMD</th><th>Bank</th><th>Possession</th><th>Outcome</th><th>Notice</th></tr></thead>
              <tbody>{h.events.map((e) => (
                <tr key={e.id} className="border-b border-line-soft"><td className="py-2 font-bold">{e.auction_no}</td><td>{fmtDate(e.auction_date)}{e.revised_date && <span className="block text-[11px] text-warn">Revised: {fmtDate(e.revised_date)}</span>}</td>
                  <td className="font-bold text-navy">{inr(e.reserve_price)}</td><td>{inr(e.previous_reserve)}</td>
                  <td className={e.reduction_pct && e.reduction_pct > 0 ? "font-bold text-ok" : ""}>{e.reduction_pct && e.reduction_pct > 0 ? `${inr(e.reduction_amount)} (${pct(e.reduction_pct)})` : "—"}</td>
                  <td>{inr(e.emd)}</td><td className="max-w-40 truncate">{e.bank}</td><td>{titleCase(e.possession)}</td><td><StatusPill s={e.outcome} /></td>
                  <td>{e.notice_url ? <a href={e.notice_url} target="_blank" rel="noreferrer" className="text-gold-ink underline">Official notice</a> : <span className="text-ink-3">{e.remarks ?? "—"}</span>}</td></tr>))}</tbody>
            </table></div></>)}
        </Panel>
      )}

      <Panel className="mt-8" id="intelligence" data-testid="market-intelligence-section">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-serif text-2xl font-bold text-navy">Market Intelligence Report</h2>
            <p className="mt-1 max-w-3xl text-sm text-ink-2">Comparable properties from authorised sources within 5 km. Asking prices are never presented as completed transactions.</p></div>
          {user && r && !r.locked && <button data-testid="save-market-report" onClick={() => saveReport.mutate()} className={btn.outline}><FileText className="size-4" />Save report</button>}
        </div>
        {m.isLoading ? <Skeleton rows={2} /> : !r ? <div className="mt-4"><Locked plan="Premium" what="Market comparables, rental yields and investment analysis" benefit="Premium compares the reserve price with portal asking prices and registered transactions from authorised sources, kept strictly separate." /></div> : (<>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Comparable listings" value={r.comparable_count} sub={`${r.registered_count} registered transactions`} testid="mi-count" />
            <Stat label="Median asking price" value={inr(r.median_asking)} sub={`Range ${inr(r.lowest_asking)} – ${inr(r.highest_asking)}`} />
            <Stat label="Median asking ₹/sq.ft (carpet)" value={inrFull(r.median_asking_psf)} sub={`Registered: ${inrFull(r.median_registered_psf)}`} />
            <Stat label="Comparison confidence" value={r.confidence} sub={`Data collected up to ${fmtDate(r.latest_collection)}`} testid="mi-confidence" />
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <div className="rounded-xl bg-navy p-5 text-white"><p className="text-xs uppercase tracking-wider text-white/70">{PRICE_TYPES[r.subject_price_type]}</p><p className="mt-1 font-serif text-2xl font-bold">{inr(r.subject_price)}</p><p className="text-xs text-white/60">Subject property · {num(r.subject_carpet_equiv)} sq.ft carpet-equivalent</p></div>
            <div className="rounded-xl border border-line p-5"><p className="text-xs uppercase tracking-wider text-ink-2">Asking-price benchmark</p><p className="mt-1 font-serif text-2xl font-bold text-navy">{inr(r.asking_benchmark)}</p><p className="text-xs text-ink-3">Registered-price benchmark: {inr(r.registered_benchmark)}</p></div>
            <div className="rounded-xl border border-gold/50 bg-gold-soft p-5"><p className="text-xs uppercase tracking-wider text-gold-ink">Indicative price difference</p><p data-testid="mi-difference" className="mt-1 font-serif text-2xl font-bold text-navy">{r.indicative_difference_pct != null ? `${pct(Math.abs(r.indicative_difference_pct))} ${r.indicative_difference_pct >= 0 ? "below" : "above"}` : "—"}</p><p className="text-xs text-gold-ink">vs asking benchmark · indicative, not a guaranteed discount</p></div>
          </div>
          {inv && <div className="mt-4 grid gap-3 sm:grid-cols-3"><Stat label="Indicative acquisition discount" value={pct(inv.indicative_discount_pct)} sub="All-in cost vs benchmark" /><Stat label="Gross rental yield" value={pct(inv.gross_rental_yield_pct)} /><Stat label="Estimated 5-yr ROI" value={pct(inv.estimated_roi_5y_pct)} sub={inv.roi_assumptions} /></div>}
          <p className="mt-4 text-xs text-ink-3"><b>Method.</b> {r.method} <b>Sources:</b> {r.sources.join(", ") || "—"}.</p>
          {r.locked ? <div className="mt-5"><Locked plan="Essential" what="The full comparable-property table" /></div> : (
            <div className="mt-5 overflow-x-auto"><table data-testid="comparables-table" className="w-full min-w-[820px] text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-ink-2"><th className="py-2">Price category</th><th>Locality</th><th>BHK</th><th>Stated area</th><th>Carpet-eq.</th><th>Price</th><th>₹/sq.ft carpet</th><th>Distance</th><th>Source</th><th>Collected</th></tr></thead>
              <tbody>{r.comparables.map((c) => (
                <tr key={c.id} className="border-b border-line-soft"><td className="py-2"><StatusPill s={c.price_type === "asking" ? "asking price" : c.price_type} /></td><td>{c.locality}</td><td>{c.bhk ?? "—"}</td>
                  <td>{c.carpet_area ? `${c.carpet_area} carpet` : c.builtup_area ? `${c.builtup_area} built-up` : `${c.super_builtup_area} super`}</td><td>{num(c.carpet_equiv)}</td>
                  <td className="font-medium text-navy">{inr(c.price)}</td><td>{inrFull(c.psf_carpet)}</td><td>{c.distance_km} km</td>
                  <td>{c.url ? <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gold-ink underline">{c.source}<ExternalLink className="size-3" /></a> : c.source}</td><td>{fmtDate(c.collected_at)}</td></tr>))}</tbody>
            </table></div>)}
        </>)}
      </Panel>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Panel><h2 className="mb-3 font-serif text-xl font-bold text-navy">Location · 5 km matching radius</h2>{p.lat != null && p.lng != null ? <MapView items={[p]} center={[p.lat, p.lng]} radiusKm={5} height={300} /> : <Locked plan="Essential" what="Exact location and map" />}</Panel>
        <Panel><h2 className="mb-3 font-serif text-xl font-bold text-navy">Evidence & sources</h2>
          <ul className="space-y-2 text-sm">{(p.sources ?? []).map((s, i) => <li key={i} className="flex justify-between border-b border-line-soft pb-2"><span>{s.source}</span><span className="text-ink-3">{fmtDate(s.recorded_at)}</span></li>)}</ul>
          {d.data.linked_listings.length > 0 && <p className="mt-3 text-sm text-ink-2">Linked duplicate listings: {d.data.linked_listings.map((l) => l.piq_id).join(", ")}</p>}
          {d.data.files.length > 0 && <div className="mt-3 space-y-1"><p className="text-xs font-bold uppercase tracking-wider text-ink-2">Available documents</p>{d.data.files.map((f) => <button key={f.id} data-testid={`doc-${f.id}`} onClick={() => openFile(f.id)} className="block text-sm text-gold-ink underline">{titleCase(f.kind)}: {f.filename}</button>)}<p className="text-[11px] text-ink-3">Secure links expire after 10 minutes. An uploaded document is not a legal verification.</p></div>}
          <p className="mt-4 text-xs text-ink-3">Verification status: <VerifyBadge v={p.verification} />. Always verify against the bank's official sale notice before bidding.</p></Panel>
      </div>
      <div id="inspection" className="mt-8"><InspectionRequest propertyId={p.id} /></div>
      {d.data.similar.length > 0 && <div className="mt-8"><h2 className="mb-4 font-serif text-2xl font-bold text-navy">Similar auction properties</h2><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{d.data.similar.map((x) => <PropertyGridCard key={x.id} p={x} />)}</div></div>}
      <CompareTray />
    </Page>
  );
}
