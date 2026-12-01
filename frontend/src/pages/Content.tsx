import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, Search } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { Article as Art, Content, Dossier, Property } from "@/lib/types";
import { downloadFile, inr, pct, titleCase } from "@/lib/format";
import { hasPlan, useMe } from "@/lib/hooks";
import { Chip, Empty, Locked, Page, PageHead, Panel, Skeleton, Stat, btn } from "@/components/bits";
import { EnquiryForm } from "./AuctionLoan";
import { PropertyGridCard } from "@/components/PropertyCard";

function Prose({ body }: { body: string }) {
  return <div className="prose-aiq">{body.split("\n\n").map((b, i) => b.startsWith("## ") ? <div key={i}><h2>{b.split("\n")[0].slice(3)}</h2>{b.split("\n").slice(1).map((l, j) => <p key={j}>{l}</p>)}</div>
    : b.split("\n").every((l) => l.startsWith("- ")) ? <ul key={i} className="list-disc pl-5">{b.split("\n").map((l, j) => <li key={j}>{l.slice(2)}</li>)}</ul> : b.split("\n").map((l, j) => <p key={`${i}-${j}`} className="mb-2">{l}</p>))}</div>;
}

export function Learn() {
  const [q, setQ] = useState(""), [cat, setCat] = useState("");
  const cats = useQuery({ queryKey: ["learn-cats"], queryFn: () => apiGet<string[]>("/learn/categories") });
  const list = useQuery({ queryKey: ["articles", q, cat], queryFn: () => apiGet<Art[]>(`/learn/articles?${new URLSearchParams({ ...(q ? { q } : {}), ...(cat ? { category: cat } : {}) })}`) });
  return (
    <Page>
      <PageHead badge="BYDIQ Learn" title="Property & Auction Education Centre" sub="Guides, articles, tutorials, FAQs and downloadable checklists on SARFAESI, EMD, reserve prices, possession, due diligence, registration, financing and returns." />
      <div className="relative mb-4 max-w-lg"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" /><input data-testid="learn-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search topics — e.g. EMD, CERSAI, stamp duty" className="aiq-input h-11 pl-9" /></div>
      <div className="mb-6 flex flex-wrap gap-2"><Chip testid="learn-cat-all" active={!cat} onClick={() => setCat("")}>All</Chip>{(cats.data ?? []).map((c) => <Chip key={c} testid={`learn-cat-${c.split(" ")[0].toLowerCase()}`} active={cat === c} onClick={() => setCat(c)}>{c}</Chip>)}</div>
      {list.isLoading ? <Skeleton /> : !list.data?.length ? <Empty title="No articles found" /> : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{list.data.map((a) => (
          <Link key={a.slug} to={`/learn/${a.slug}`} data-testid={`article-card-${a.slug}`} className="rounded-2xl border border-line bg-white p-5 transition-[border-color] hover:border-gold">
            <div className="flex gap-2 text-[11px]"><span className="rounded bg-gold-soft px-2 py-0.5 font-bold uppercase text-gold-ink">{a.type}</span><span className="text-ink-3">{a.category} · {a.read_min} min</span></div>
            <h3 className="mt-3 font-serif text-lg font-bold text-navy">{a.title}</h3><p className="mt-2 text-sm text-ink-2">{a.summary}</p></Link>))}</div>)}
    </Page>
  );
}

export function Article() {
  const { slug = "" } = useParams();
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const a = useQuery({ queryKey: ["article", slug], queryFn: () => apiGet<Art>(`/learn/articles/${slug}`) });
  if (a.isLoading) return <Page><Skeleton /></Page>;
  if (!a.data) return <Page><Empty title="Article not found"><Link to="/learn" className={btn.navy}>Back to Learn</Link></Empty></Page>;
  const d = a.data;
  const items = Array.isArray(d.checklist) ? d.checklist.filter(Boolean) : [];
  const doneCount = items.filter((_, i) => checked[i]).length;
  return (
    <Page className="max-w-[900px]">
      <Link to="/learn" className="text-xs font-bold text-gold-ink">← Learn · {d.category} · {d.read_min || 5} min read</Link>
      <h1 data-testid="article-title" className="mt-3 font-serif text-4xl font-bold text-navy">{d.title}</h1><p className="mt-3 text-lg text-ink-2">{d.summary}</p>
      <Panel className="mt-8 p-8"><Prose body={d.body ?? ""} /></Panel>
      {items.length > 0 && (
        <Panel className="mt-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-xl font-bold text-navy">Checklist</h2>
            <span data-testid="checklist-progress" className="text-xs font-bold text-ink-2">{doneCount} / {items.length} checked</span>
          </div>
          <ul className="mt-3 space-y-2 text-sm">
            {items.map((c, idx) => (
              <li key={`${idx}-${c}`}>
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={!!checked[idx]}
                    onChange={(e) => setChecked((prev) => ({ ...prev, [idx]: e.target.checked }))}
                    className="mt-1 size-4 accent-navy"
                  />
                  <span className={checked[idx] ? "line-through text-ink-3" : "text-ink"}>{c}</span>
                </label>
              </li>
            ))}
          </ul>
          <button data-testid="download-checklist" onClick={() => downloadFile(`BYDIQ-${d.slug}-checklist.txt`, `BYDIQ — ${d.title}\n\n${items.map((c, idx) => `[${checked[idx] ? "x" : " "}] ${c}`).join("\n")}\n\nIndicative checklist. Not legal advice.`)} className={`${btn.gold} mt-4`}><Download className="size-4" />Download checklist</button>
        </Panel>
      )}
      {!!d.related?.length && <div className="mt-8"><p className="mb-3 text-xs font-bold uppercase tracking-wider text-ink-2">Related articles</p><div className="grid gap-3 sm:grid-cols-2">{d.related.map((r) => <Link key={r.slug} to={`/learn/${r.slug}`} className="rounded-xl border border-line bg-white p-4 font-serif font-bold text-navy hover:border-gold">{r.title}</Link>)}</div></div>}
    </Page>
  );
}

export function HNI() {
  const { user } = useMe();
  const opps = useQuery({ queryKey: ["hni"], queryFn: () => apiGet<Property[]>("/hni/opportunities") });
  const [sel, setSel] = useState<string | null>(null);
  const dos = useQuery({ queryKey: ["dossier", sel], queryFn: () => apiGet<Dossier>(`/hni/dossier/${sel}`), enabled: !!sel && hasPlan(user, "premium") });
  return (
    <div>
      <section className="bg-navy-dark text-white"><div className="mx-auto max-w-[1280px] px-4 py-16 sm:px-8">
        <span className="rounded-full border border-gold/60 px-3 py-1 text-xs font-bold uppercase tracking-[0.15em] text-gold">HNI / Investor Desk</span>
        <h1 data-testid="page-title" className="mt-5 max-w-3xl font-serif text-4xl font-bold sm:text-5xl">Curated high-value opportunities, <span className="text-gold">researched in depth.</span></h1>
        <p className="mt-4 max-w-2xl text-white/75">Residential and commercial assets above ₹2 crore with investment research dossiers — market comparisons, acquisition-cost analysis, rental income and exit scenarios. Private consultations with our research team.</p>
      </div></section>
      <Page>
        <h2 className="mb-4 font-serif text-2xl font-bold text-navy">Curated opportunities</h2>
        {opps.isLoading ? <Skeleton /> : <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{(opps.data ?? []).map((p) => <div key={p.id}><PropertyGridCard p={p} /><button data-testid={`dossier-${p.piq_id}`} onClick={() => setSel(p.id)} className={`${btn.navy} mt-2 w-full`}>Open research dossier</button></div>)}</div>}
        {sel && <Panel className="mt-8" data-testid="dossier-panel">{!hasPlan(user, "premium") ? <Locked plan="Premium" what="Investment research dossiers" /> : !dos.data ? <Skeleton /> : (<>
          <h3 className="font-serif text-2xl font-bold text-navy">Research dossier · {dos.data.property.title}</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-4"><Stat label="Total acquisition" value={inr(dos.data.investment.acquisition.total)} /><Stat label="Market benchmark" value={inr(dos.data.market.asking_benchmark)} /><Stat label="Gross rental yield" value={pct(dos.data.investment.gross_rental_yield_pct)} /><Stat label="Comparables" value={`${dos.data.market.comparable_count} · ${dos.data.market.confidence}`} /></div>
          <div className="overflow-x-auto"><table className="mt-5 w-full min-w-[540px] text-sm"><thead><tr className="text-left text-xs text-ink-2"><th className="py-2">Exit strategy</th><th>Years</th><th>Growth</th><th>Exit value</th><th>Gain vs cost</th></tr></thead><tbody>{dos.data.exit_scenarios.map((e) => <tr key={e.strategy} className="border-t border-line"><td className="py-2 font-bold text-navy">{e.strategy}</td><td>{e.years}</td><td>{e.assumed_growth_pct}%</td><td>{inr(e.exit_value)}</td><td>{inr(e.gain_vs_cost)}</td></tr>)}</tbody></table></div>
          <p className="mt-3 text-xs text-ink-3">{dos.data.disclaimer}</p></>)}</Panel>}
        <div className="mt-10 grid gap-6 lg:grid-cols-[1.4fr_1fr]"><Panel><h2 className="mb-4 font-serif text-2xl font-bold text-navy">Request a private consultation</h2><EnquiryForm type="hni" /></Panel>
          <Panel className="bg-gold-soft"><h3 className="font-serif text-lg font-bold text-navy">What the desk provides</h3><ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-ink-2"><li>Off-portal and portfolio opportunities where available</li><li>Investment research dossiers & premium reports</li><li>Acquisition-cost and rental-income analysis</li><li>Exit-strategy modelling</li><li>Coordination with lenders, valuers and advocates</li></ul><p className="mt-3 text-xs text-ink-3">Research is indicative and does not constitute investment advice.</p></Panel></div>
      </Page>
    </div>
  );
}

export function HowItWorks() {
  const steps = [["Tell us what you want", "Create one or more requirements — city, locality, budget, carpet or built-up area, parking, condition and property category."], ["We match & alert you", "Every new listing is checked against your requirements. You'll see Exact Matches, Nearby Matches within 5 km and Potential Matches with reasons."],
    ["Research the opportunity", "Open any property for its auction history, reserve-price trend, market intelligence report and acquisition-cost estimate."], ["Save, compare and track", "Heart properties to Favourites to receive reserve-price drop alerts, and compare up to four side by side."],
    ["Plan your finances", "Use 38 calculators — EMD, maximum bid, stamp duty, EMI, yield, ROI and exit planning — and save scenarios."], ["Get assistance", "Request inspection coordination, auction-loan referrals and independent legal review through your dashboard."]];
  return <Page><PageHead badge="How It Works" title="From requirement to informed decision" sub="BYDIQ connects discovery, matching, market intelligence and financial planning in one workflow." />
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{steps.map(([t, d], i) => <Panel key={t}><span className="font-serif text-3xl font-bold text-gold">{String(i + 1).padStart(2, "0")}</span><h3 className="mt-2 font-serif text-lg font-bold text-navy">{t}</h3><p className="mt-2 text-sm text-ink-2">{d}</p></Panel>)}</div>
    <div className="mt-8 flex gap-3"><Link to="/register" className={btn.gold}>Get started</Link><Link to="/explore" className={btn.outline}>Explore properties</Link></div></Page>;
}

export function About() {
  return <Page><PageHead badge="About BYDIQ" title="Research-driven property decisions" sub="BYDIQ is an Indian bank-auction property discovery, comparison and intelligence platform combining verified-source auction listings with market benchmarks, auction history and acquisition-cost analysis." />
    <div className="grid gap-6 md:grid-cols-3">{[["Evidence first", "Every listing shows its source and verification status. Development data is labelled DEMO DATA and is never presented as verified."], ["No unsupported claims", "We do not guarantee EMD refunds, title clearance, loan approval, inspection access or discounts to market value."], ["Built for India", "Starting with Mumbai, Navi Mumbai and Thane, with a location model designed for nationwide expansion."]].map(([t, d]) => <Panel key={t}><h3 className="font-serif text-lg font-bold text-navy">{t}</h3><p className="mt-2 text-sm text-ink-2">{d}</p></Panel>)}</div></Page>;
}

export function Contact() {
  return <Page><PageHead badge="Contact & Support" title="Talk to the BYDIQ team" sub="Questions about a property, membership or partnership? Send us a message and we'll respond within one working day." />
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]"><Panel><EnquiryForm type="contact" /></Panel><div className="space-y-4"><Panel><h3 className="font-serif font-bold text-navy">Support</h3><p className="mt-1 text-sm text-ink-2">support@bydiq.com · Mon–Sat, 10:00–19:00 IST</p></Panel><Panel><h3 className="mb-3 font-serif font-bold text-navy">Partner with us</h3><EnquiryForm type="partner" /></Panel></div></div></Page>;
}

export function Legal() {
  const { key = "terms" } = useParams();
  const c = useQuery({ queryKey: ["content", key], queryFn: () => apiGet<Content>(`/content/${key}`) });
  return <Page className="max-w-[900px]">{c.isLoading ? <Skeleton /> : !c.data ? <Empty title="Page not found" /> : <><PageHead title={c.data.title} /><Panel className="p-8"><Prose body={c.data.body} /></Panel></>}</Page>;
}

export function NotFound() {
  return <Page><Empty title="Page not found" sub="The page you're looking for doesn't exist."><Link to="/" className={btn.navy}>Go home</Link></Empty></Page>;
}

export { titleCase };
