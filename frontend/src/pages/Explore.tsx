import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Grid2x2, List, Map as MapIcon, Search, SlidersHorizontal } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { FilterMeta, LocationCity, Paged, Property } from "@/lib/types";
type PagedL = Paged<Property> & { access_level: number };
import { Chip, Empty, Locked, Page, PageHead, Panel, Skeleton } from "@/components/bits";
import { CompareTray, PropertyGridCard, PropertyListCard } from "@/components/PropertyCard";
import MapView from "@/components/MapView";
import { cn } from "@/lib/utils";

const BUDGETS: Record<string, [string, string, string]> = {
  "": ["All Budgets", "", ""], u50: ["Under ₹50 Lakhs", "", "5000000"], "50-100": ["₹50 Lakhs – ₹1 Crore", "5000000", "10000000"],
  "100-300": ["₹1 Crore – ₹3 Crores", "10000000", "30000000"], a300: ["Above ₹3 Crores", "30000000", ""],
};

type FP = { k: string; label: string; testid: string; sp: URLSearchParams; set: (k: string, v: string) => void };
function S({ k, label, opts, testid, sp, set }: FP & { opts: [string, string][] }) {
  return (
    <label className="flex min-w-0 max-w-full items-center gap-2 text-xs text-ink-2"><span className="shrink-0">{label}</span>
      <select data-testid={testid} className="aiq-select min-w-0 flex-1" value={sp.get(k) ?? ""} onChange={(e) => set(k, e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
    </label>
  );
}
function N({ k, label, testid, sp, set }: FP) {
  return <label className="text-xs text-ink-2">{label}<input data-testid={testid} type="number" min={0} className="aiq-input mt-1 h-8" value={sp.get(k) ?? ""} onChange={(e) => set(k, e.target.value)} /></label>;
}

export default function Explore() {
  const [sp, setSp] = useSearchParams();
  const [view, setView] = useState<"list" | "grid" | "map">("list");
  const [more, setMore] = useState(false);
  const [q, setQ] = useState(sp.get("q") ?? "");
  const page = Math.max(1, Number(sp.get("page") ?? "1") || 1);
  const limit = 24;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); if (k !== "page") n.delete("page"); setSp(n, { replace: true }); };
  const qs = useMemo(() => { const n = new URLSearchParams(sp); n.delete("budget"); n.set("limit", String(limit)); n.set("page", String(page)); return n.toString(); }, [sp, page]);
  const locs = useQuery({ queryKey: ["locations"], queryFn: () => apiGet<LocationCity[]>("/meta/locations") });
  const meta = useQuery({ queryKey: ["filter-meta"], queryFn: () => apiGet<FilterMeta>("/meta/filters") });
  const res = useQuery({ queryKey: ["properties", qs], queryFn: () => apiGet<PagedL>(`/properties?${qs}`) });
  const cityLocs = locs.data?.find((c) => c.city === sp.get("city"))?.localities ?? [];
  const budget = sp.get("budget") ?? "";
  const setBudget = (b: string) => { const n = new URLSearchParams(sp); n.set("budget", b); const [, lo, hi] = BUDGETS[b]; lo ? n.set("min_price", lo) : n.delete("min_price"); hi ? n.set("max_price", hi) : n.delete("max_price"); if (!b) n.delete("budget"); setSp(n, { replace: true }); };
  const items = res.data?.items ?? [];
  return (
    <Page>
      <PageHead badge="Verified-source bank auctions only" title="Explore Properties"
        sub="Discover residential, commercial, industrial and land bank-auction properties across Mumbai, Navi Mumbai and Thane. Each listing shows its source and verification status — please confirm details against the official sale notice." />
      <form onSubmit={(e) => { e.preventDefault(); set("q", q); }} className="relative">
        <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <input data-testid="explore-search-input" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => set("q", q)}
          placeholder="Search by area (Worli, BKC, Vashi, Thane), property ID (BOM-WOR-042), or bank name…"
          className="h-14 w-full rounded-xl border border-line bg-white pl-11 pr-4 text-[15px] outline-none transition-[border-color] focus:border-gold" />
      </form>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-bold text-ink-2">City:</span>
        <Chip testid="city-chip-all" active={!sp.get("city")} onClick={() => { const n = new URLSearchParams(sp); n.delete("city"); n.delete("locality"); setSp(n, { replace: true }); }}>All</Chip>
        {(locs.data ?? []).map((c) => <Chip key={c.city} testid={`city-chip-${c.city.toLowerCase().replace(/ /g, "-")}`} active={sp.get("city") === c.city} onClick={() => { const n = new URLSearchParams(sp); n.set("city", c.city); n.delete("locality"); setSp(n, { replace: true }); }}>{c.city}</Chip>)}
      </div>
      <Panel className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl p-4">
        {cityLocs.length > 0 && <S sp={sp} set={set} k="locality" label="Locality:" testid="filter-locality" opts={[["", "All localities"], ...cityLocs.map((l) => [l.name, l.name] as [string, string])]} />}
        <S sp={sp} set={set} k="category" label="Type:" testid="filter-category" opts={[["", "All Types"], ["residential", "Residential"], ["commercial", "Commercial"], ["industrial", "Industrial"], ["land", "Land / Plot"]]} />
        <label className="flex min-w-0 max-w-full items-center gap-2 text-xs text-ink-2"><span className="shrink-0">Budget:</span><select data-testid="filter-budget" className="aiq-select min-w-0 flex-1" value={budget} onChange={(e) => setBudget(e.target.value)}>{Object.entries(BUDGETS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <S sp={sp} set={set} k="possession" label="Possession:" testid="filter-possession" opts={[["", "All Statuses"], ["physical", "Physical Possession (Keys Ready)"], ["symbolic", "Symbolic Possession (Court Order Needed)"]]} />
        <S sp={sp} set={set} k="sort" label="Sort:" testid="filter-sort" opts={[["newest", "Newest First"], ["price_asc", "Price: Low to High"], ["price_desc", "Price: High to Low"], ["auction_date", "Nearest auction date"], ["reduction", "Largest reserve reduction"], ["psf_asc", "Lowest price / sq.ft"]]} />
        <button type="button" data-testid="toggle-more-filters" onClick={() => setMore(!more)} className="ml-auto inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-bold text-navy hover:border-gold"><SlidersHorizontal className="size-3.5" />{more ? "Fewer filters" : "More filters"}</button>
        {more && (
          <div className="grid w-full gap-3 border-t border-line pt-4 sm:grid-cols-3 lg:grid-cols-6">
            <label className="text-xs text-ink-2">BHK<select data-testid="filter-bhk" className="aiq-select mt-1 w-full" value={sp.get("bhk") ?? ""} onChange={(e) => set("bhk", e.target.value)}><option value="">Any</option>{[1, 2, 3, 4].map((b) => <option key={b} value={b}>{b} BHK</option>)}<option value="5">5+ BHK</option></select></label>
            <N sp={sp} set={set} k="min_carpet" label="Min carpet (sq.ft)" testid="filter-min-carpet" /><N sp={sp} set={set} k="max_carpet" label="Max carpet (sq.ft)" testid="filter-max-carpet" />
            <N sp={sp} set={set} k="min_builtup" label="Min built-up" testid="filter-min-builtup" /><N sp={sp} set={set} k="max_builtup" label="Max built-up" testid="filter-max-builtup" />
            <N sp={sp} set={set} k="max_psf" label="Max ₹ / sq.ft" testid="filter-max-psf" />
            <label className="text-xs text-ink-2">Parking (min)<select data-testid="filter-parking" className="aiq-select mt-1 w-full" value={sp.get("parking") ?? ""} onChange={(e) => set("parking", e.target.value)}><option value="">Any</option><option value="1">1+</option><option value="2">2+</option><option value="3">3+</option></select></label>
            <label className="text-xs text-ink-2">Building age<select data-testid="filter-age" className="aiq-select mt-1 w-full" value={sp.get("max_age") ?? ""} onChange={(e) => set("max_age", e.target.value)}><option value="">Any</option><option value="5">Up to 5 yrs</option><option value="10">Up to 10 yrs</option><option value="20">Up to 20 yrs</option></select></label>
            <label className="text-xs text-ink-2">Condition<select data-testid="filter-condition" className="aiq-select mt-1 w-full" value={sp.get("condition") ?? ""} onChange={(e) => set("condition", e.target.value)}><option value="">Any</option>{(meta.data?.conditions ?? []).map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="text-xs text-ink-2">Auction status<select data-testid="filter-auction-status" className="aiq-select mt-1 w-full" value={sp.get("auction_status") ?? ""} onChange={(e) => set("auction_status", e.target.value)}><option value="">Any</option>{["upcoming", "postponed", "cancelled", "sold", "unsold"].map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
            <label className="text-xs text-ink-2">Auction from<input data-testid="filter-auction-from" type="date" className="aiq-input mt-1 h-8" value={sp.get("auction_from") ?? ""} onChange={(e) => set("auction_from", e.target.value)} /></label>
            <label className="text-xs text-ink-2">Auction to<input data-testid="filter-auction-to" type="date" className="aiq-input mt-1 h-8" value={sp.get("auction_to") ?? ""} onChange={(e) => set("auction_to", e.target.value)} /></label>
            <label className="text-xs text-ink-2">Bank / institution<select data-testid="filter-bank" className="aiq-select mt-1 w-full" value={sp.get("bank") ?? ""} onChange={(e) => set("bank", e.target.value)}><option value="">All banks</option>{(meta.data?.banks ?? []).map((b) => <option key={b}>{b}</option>)}</select></label>
            <label className="text-xs text-ink-2">Source<select data-testid="filter-source" className="aiq-select mt-1 w-full" value={sp.get("source") ?? ""} onChange={(e) => set("source", e.target.value)}><option value="">All sources</option>{(meta.data?.sources ?? []).map((b) => <option key={b}>{b}</option>)}</select></label>
            <label className="text-xs text-ink-2">Newly listed<select data-testid="filter-new" className="aiq-select mt-1 w-full" value={sp.get("new_days") ?? ""} onChange={(e) => set("new_days", e.target.value)}><option value="">Any time</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select></label>
            <label className="flex items-center gap-2 pt-5 text-xs font-bold text-navy"><input data-testid="filter-price-reduced" type="checkbox" checked={sp.get("price_reduced") === "true"} onChange={(e) => set("price_reduced", e.target.checked ? "true" : "")} />Reserve price reduced</label>
            <button type="button" data-testid="filter-reset" onClick={() => { setSp(new URLSearchParams(), { replace: true }); setQ(""); }} className="mt-4 text-left text-xs font-bold text-bad">Reset all filters</button>
          </div>
        )}
      </Panel>
      <Panel className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl p-4">
        <p data-testid="results-count" className="text-sm font-bold text-ink-2">Showing <span className="text-navy">{items.length}</span> of <span className="text-navy">{res.data?.total ?? 0}</span> listings</p>
        <div className="flex items-center gap-1 rounded-lg border border-line p-1 text-xs">
          <span className="px-2 text-ink-3">View:</span>
          {([["list", "Simple List", List], ["grid", "Grid Cards", Grid2x2], ["map", "Map", MapIcon]] as const).map(([k, l, I]) => (
            <button key={k} data-testid={`view-${k}`} onClick={() => setView(k)} className={cn("inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-bold transition-colors", view === k ? "bg-navy text-white" : "text-ink-2 hover:text-navy")}><I className="size-3.5" />{l}</button>
          ))}
        </div>
      </Panel>
      <div className="mt-5">
        {res.isLoading ? <Skeleton /> : res.isError ? <Empty title="Listings are temporarily unavailable" sub="Please refresh in a moment." /> : items.length === 0 ? (
          <Empty title="No properties match these filters" sub="Try widening your budget or area, or save a requirement and we'll alert you when a match is listed." />
        ) : view === "list" ? <div className="space-y-4">{items.map((p) => <PropertyListCard key={p.id} p={p} />)}</div>
          : view === "grid" ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{items.map((p) => <PropertyGridCard key={p.id} p={p} />)}</div>
          : res.data?.access_level === 0 ? <Locked plan="Essential" what="Map view with exact property locations" benefit="Free members see bank, reserve price and photos. Locations are shared with Essential and Premium members only." /> : <MapView items={items} />}
      </div>
      {res.data && res.data.total > limit && (
        <div className="mt-6 flex items-center justify-center gap-3">
          <button type="button" disabled={page <= 1} onClick={() => set("page", String(page - 1))} className="rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-navy disabled:opacity-40">Previous</button>
          <span className="text-sm text-ink-2">Page <b>{page}</b> of <b>{Math.ceil(res.data.total / limit)}</b></span>
          <button type="button" disabled={page * limit >= res.data.total} onClick={() => set("page", String(page + 1))} className="rounded-md border border-line bg-white px-4 py-2 text-sm font-medium text-navy disabled:opacity-40">Next</button>
        </div>
      )}
      <CompareTray />
    </Page>
  );
}
