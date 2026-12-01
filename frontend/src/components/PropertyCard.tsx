import { Link, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { Building2, Calendar, Heart, KeyRound, Landmark, MapPin, Maximize2, Scale, TrendingDown } from "lucide-react";
import type { Property } from "@/lib/types";
import { fmtDate, inr, inrFull, titleCase } from "@/lib/format";
import { getCompare, toggleCompare, useFavourite } from "@/lib/hooks";
import { PossessionBadge, VerifyBadge, btn } from "./bits";
import { resolveAssetUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

function useCompareIds() {
  const [ids, setIds] = useState<string[]>(getCompare());
  useEffect(() => {
    const h = () => setIds(getCompare());
    window.addEventListener("aiq-compare", h);
    return () => window.removeEventListener("aiq-compare", h);
  }, []);
  return ids;
}

export function FavButton({ id, className }: { id: string; className?: string }) {
  const { isFav, toggle, pending } = useFavourite();
  const on = isFav(id);
  return (
    <button type="button" data-testid={`fav-toggle-${id}`} aria-pressed={on} aria-label={on ? "Remove from Favourites" : "Add to Favourites"} disabled={pending}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(id); }}
      className={cn("grid size-9 place-items-center rounded-full border bg-white transition-[transform,border-color] hover:scale-105", on ? "border-bad/40" : "border-line", className)}>
      <Heart className={cn("size-4", on ? "fill-bad text-bad" : "text-navy")} />
    </button>
  );
}

export function CompareToggle({ id }: { id: string }) {
  const ids = useCompareIds();
  const on = ids.includes(id);
  return (
    <button type="button" data-testid={`compare-toggle-${id}`} onClick={(e) => { e.preventDefault(); toggleCompare(id); }}
      className={cn("inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors", on ? "border-navy bg-navy text-white" : "border-line text-ink-2 hover:border-navy")}>
      <Scale className="size-3" /> {on ? "In compare" : "Compare"}
    </button>
  );
}

export function CompareTray() {
  const ids = useCompareIds();
  if (ids.length === 0) return null;
  return (
    <div className="no-print fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-line bg-white px-5 py-2.5 shadow-lg">
      <span className="text-sm text-navy"><b>{ids.length}</b> selected for comparison</span>
      <Link to={`/compare?ids=${ids.join(",")}`} data-testid="compare-tray-open" className={cn(btn.navy, "rounded-full py-1.5")}>Compare now</Link>
      <button className="text-xs text-ink-3 hover:text-bad" data-testid="compare-tray-clear" onClick={() => { localStorage.removeItem("aiq_compare"); window.dispatchEvent(new Event("aiq-compare")); }}>Clear</button>
    </div>
  );
}

const priceLabel = (_p: Property) => "Bank Reserve Price";

function Tags({ p }: { p: Property }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span data-testid="property-id" className="rounded bg-line-soft px-2.5 py-1 font-mono text-xs font-bold text-navy">{p.piq_id}</span>
      {p.bank && <span className="inline-flex items-center gap-1.5 rounded bg-line-soft/60 px-2.5 py-1 text-xs text-ink-2"><Landmark className="size-3" />{p.bank_branch ?? p.bank}</span>}
      {p.notice_type && <span className="rounded border border-[#E4D8BE] bg-gold-soft px-2.5 py-1 text-xs font-bold text-gold-ink">{p.notice_type}</span>}
      <VerifyBadge v={p.verification} />
    </div>
  );
}

export function PropertyListCard({ p }: { p: Property }) {
  const nav = useNavigate();
  return (
    <article data-testid={`property-card-${p.piq_id}`}
      className="group grid gap-5 rounded-2xl border border-line bg-white p-5 transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:border-gold hover:shadow-md md:grid-cols-[180px_1fr_220px]">
      <Link to={`/property/${p.id}`} className="relative h-40 overflow-hidden rounded-xl bg-line-soft md:h-full">
        {p.images[0] ? (
          <img src={resolveAssetUrl(p.images[0])} alt={p.title} loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
        ) : (
          <div className="grid size-full place-items-center text-xs text-ink-3"><Building2 className="size-6 opacity-40" /></div>
        )}
      </Link>
      <div className="flex flex-col justify-center gap-3">
        <div className="flex items-start justify-between gap-3"><Tags p={p} /><FavButton id={p.id} /></div>
        <Link to={`/property/${p.id}`} className="font-serif text-xl font-bold text-navy transition-colors group-hover:text-gold-ink">{p.title}</Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-2">
          <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" />{p.locality}, {p.city}</span>
          {p.carpet_area && <span className="inline-flex items-center gap-1"><Maximize2 className="size-3.5" />{p.carpet_area} sq.ft carpet</span>}
          <span className="inline-flex items-center gap-1"><Building2 className="size-3.5" />{p.config ?? p.sub_type}</span>
          {p.auction_date && <span className="inline-flex items-center gap-1"><Calendar className="size-3.5" />Auction Date: {fmtDate(p.auction_date)}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PossessionBadge p={p.possession} />
          {p.price_reduced && <span data-testid="price-reduced-badge" className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2.5 py-1 text-xs font-bold text-ok"><TrendingDown className="size-3" />Reserve reduced {p.reduction_pct}%</span>}
          {p.auction_status !== "na" && p.auction_status !== "upcoming" && <span className="rounded-full bg-warn-soft px-2.5 py-1 text-xs font-bold text-warn">{titleCase(p.auction_status)}</span>}
          <CompareToggle id={p.id} />
        </div>
      </div>
      <div className="flex flex-col justify-center gap-2 border-line md:border-l md:pl-5 md:text-right">
        <p className="text-xs text-ink-2">{priceLabel(p)}</p>
        <p className="font-serif text-[26px] font-bold text-navy">{inrFull(p.price)}</p>
        {p.price_psf && <p className="text-xs text-ink-3">{inrFull(p.price_psf)}/sq.ft carpet</p>}
        {p.listing_type === "auction" && p.emd && <p className="text-xs text-ink-2">EMD: {inr(p.emd)}</p>}
        <div className="mt-1 grid gap-2">
          <button type="button" onClick={() => nav(`/property/${p.id}#intelligence`)} className={cn(btn.navy, "py-2.5")}>Market Report</button>
          {p.access_level === 0 && <span className="text-[11px] text-gold-ink">Location & specs: Essential</span>}
          {p.listing_type === "auction" && <button type="button" onClick={() => nav(`/property/${p.id}#inspection`)} className={btn.goldOutline}><KeyRound className="size-4" />Visit House</button>}
          <button type="button" onClick={() => nav(`/auction-loan?tab=loan&property=${p.id}`)} className={btn.outline}>Loan Help</button>
        </div>
      </div>
    </article>
  );
}

export function PropertyGridCard({ p }: { p: Property }) {
  return (
    <Link to={`/property/${p.id}`} data-testid={`property-grid-card-${p.piq_id}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-white transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:border-gold hover:shadow-md">
      <div className="relative h-44 overflow-hidden bg-line-soft">
        {p.images[0] ? (
          <img src={resolveAssetUrl(p.images[0])} alt={p.title} loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
        ) : (
          <div className="grid size-full place-items-center text-ink-3"><Building2 className="size-8 opacity-35" /></div>
        )}
        <FavButton id={p.id} className="absolute right-3 top-3" />
        <span className="absolute left-3 top-3 rounded bg-white/95 px-2 py-0.5 font-mono text-[11px] font-bold text-navy">{p.piq_id}</span>
        {p.price_reduced && <span className="absolute bottom-3 left-3 rounded-full bg-ok px-2.5 py-0.5 text-[11px] font-bold text-white">↓ {p.reduction_pct}% reserve</span>}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-center gap-2"><VerifyBadge v={p.verification} />{p.bank && <span className="truncate text-[11px] text-ink-2">{p.bank}</span>}</div>
        <h3 className="line-clamp-1 font-serif text-lg font-bold text-navy">{p.title}</h3>
        <p className="text-xs text-ink-2">{p.locality}, {p.city} · {p.carpet_area ?? "—"} sq.ft · {p.config ?? p.sub_type}</p>
        <div className="mt-auto flex items-end justify-between pt-2">
          <div><p className="text-[11px] text-ink-3">{priceLabel(p)}</p><p className="font-serif text-xl font-bold text-navy">{inr(p.price)}</p></div>
          <CompareToggle id={p.id} />
        </div>
        {p.auction_date && <p className="text-[11px] text-ink-2">Auction {fmtDate(p.auction_date)}</p>}
      </div>
    </Link>
  );
}
