import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck, Search, MapPin, Building2, Briefcase, Compass, Landmark, Target, LineChart, History, Calculator, BellRing, Scale } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Content, Paged, Property } from "@/lib/types";
import { PropertyGridCard } from "@/components/PropertyCard";
import { btn } from "@/components/bits";

const HERO = "https://images.unsplash.com/photo-1666843527155-14ec5f016802?crop=entropy&cs=srgb&fm=jpg&q=80&w=2000";

export default function Home() {
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const content = useQuery({ queryKey: ["content", "home"], queryFn: () => apiGet<Content>("/content/home"), retry: false });
  const latest = useQuery({ queryKey: ["props", "home"], queryFn: () => apiGet<Paged<Property>>("/properties?limit=6&sort=newest") });
  const chips: [string, string, typeof MapPin][] = [["Mumbai", "city=Mumbai", MapPin], ["Navi Mumbai", "city=Navi%20Mumbai", MapPin], ["Thane", "city=Thane", MapPin],
    ["Homes & Flats", "category=residential", Building2], ["Commercial Offices & Shops", "category=commercial", Briefcase], ["Plots & Land", "category=land", Compass], ["All Banks", "listing_type=auction", Landmark]];
  const pillars = [
    [Target, "Requirement matching", "Save multiple requirements. We label every result as an Exact Match, a Nearby Match within a fixed 5 km radius, or a Potential Match with the reason shown."],
    [LineChart, "Market intelligence", "Each property is benchmarked against comparable listings and registered transactions from authorised sources — carpet area normalised, confidence stated."],
    [History, "Auction history", "Every notice is recorded as a separate event. Reserve-price reductions are calculated against both the previous and the first recorded reserve."],
    [Calculator, "38 working calculators", "EMD, acquisition cost, maximum bid, stamp duty, EMI, yield, ROI, exit planning — with formulas, breakdowns, saved scenarios and downloads."],
    [BellRing, "WhatsApp & email alerts", "New matches for your requirements, and reserve-price drops only on properties you have saved to Favourites."],
    [Scale, "Auction simulator", "Practise paper bidding against simulated bidders with a virtual budget — an educational simulation, never a live auction."],
  ] as const;
  return (
    <div>
      <section className="relative overflow-hidden bg-navy-dark">
        <img src={HERO} alt="Mumbai skyline at dusk" className="absolute inset-0 size-full object-cover opacity-50" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(10,27,45,0.85)_0%,rgba(15,39,64,0.92)_100%)]" />
        <div className="relative mx-auto max-w-[1100px] px-4 pb-16 pt-14 text-center sm:pt-20">
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/60 px-4 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-gold"><ShieldCheck className="size-4" />Bank-auction properties only · India</span>
          <h1 data-testid="home-hero-title" className="mt-6 font-serif text-4xl font-bold leading-[1.08] text-white sm:text-[60px]">
            {content.data && !content.isError ? content.data.title.split("—")[0] : "Discover bank auction properties"}
            <span className="bg-gradient-to-r from-[#E9C987] to-gold bg-clip-text text-transparent"> — with the numbers that matter.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-[17px] leading-relaxed text-white/80">
            {content.data && !content.isError ? content.data.body : "Tell us what you want to buy. BYDIQ finds matches, benchmarks each opportunity against comparable market data, tracks reserve-price history and models your full acquisition cost."}
          </p>
          <form onSubmit={(e) => { e.preventDefault(); nav(`/explore${q ? `?q=${encodeURIComponent(q)}` : ""}`); }}
            className="mx-auto mt-8 flex max-w-2xl items-center gap-2 rounded-2xl bg-white p-2 shadow-xl">
            <Search className="ml-3 size-5 text-ink-3" />
            <input data-testid="home-search-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by area, property ID or bank (e.g. Worli, Vashi, SBI)…" className="h-11 flex-1 bg-transparent text-[15px] outline-none" />
            <button data-testid="home-search-submit" className={`${btn.gold} h-11 rounded-xl px-6 text-[15px]`}>Search Properties</button>
          </form>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {chips.map(([l, qs, I]) => <Link key={l} to={`/explore?${qs}`} className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-sm text-white backdrop-blur transition-colors hover:border-gold"><I className="size-3.5 text-gold" />{l}</Link>)}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1280px] px-4 py-16 sm:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-gold-ink">The BYDIQ method</p><h2 className="mt-2 font-serif text-3xl font-bold text-navy">One connected property intelligence platform</h2></div>
          <div className="flex gap-2"><Link to="/simulator" data-testid="home-simulator" className={btn.goldOutline}>Try the auction simulator</Link><Link to="/how-it-works" className={btn.outline}>How it works</Link></div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {pillars.map(([I, t, d]) => (
            <div key={t} className="rounded-2xl border border-line bg-white p-6 transition-[border-color] hover:border-gold">
              <span className="grid size-10 place-items-center rounded-lg border border-gold/40 bg-gold-soft"><I className="size-5 text-gold-ink" /></span>
              <h3 className="mt-4 font-serif text-lg font-bold text-navy">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-[1280px] px-4 pb-10 sm:px-8">
        <div className="mb-6 flex items-end justify-between"><h2 className="font-serif text-3xl font-bold text-navy">Recently listed</h2><Link to="/explore" data-testid="home-view-all" className="text-sm font-bold text-gold-ink">View all properties →</Link></div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {latest.isError ? <p className="text-sm text-ink-2">Listings are temporarily unavailable.</p> : (latest.data?.items ?? []).map((p) => <PropertyGridCard key={p.id} p={p} />)}
        </div>
      </section>

      <section className="mx-auto max-w-[1280px] px-4 py-10 sm:px-8">
        <div className="grid items-center gap-8 rounded-2xl bg-navy p-8 text-white md:grid-cols-[1.5fr_1fr] md:p-12">
          <div>
            <h2 className="font-serif text-3xl font-bold">Tell us what you are looking for.</h2>
            <p className="mt-3 text-white/75">Create a requirement once — city, locality, budget, carpet area, parking and property category — and we will alert you on WhatsApp or email when a matching bank-auction property is listed.</p>
          </div>
          <div className="flex flex-wrap gap-3 md:justify-end"><Link to="/dashboard/requirements" data-testid="home-create-requirement" className={btn.gold}>Create a requirement</Link><Link to="/pricing" className="inline-flex items-center rounded-md border border-white/30 px-4 py-2 text-sm text-white hover:border-gold">Membership plans</Link></div>
        </div>
      </section>
    </div>
  );
}
