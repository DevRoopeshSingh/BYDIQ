import { useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { CATEGORIES, TOOLS } from "@/tools/defs";
import { Chip, Page, PageHead } from "@/components/bits";

export default function Tools() {
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const list = TOOLS.filter((t) => (!cat || t.cat === cat) && (!q || `${t.name} ${t.desc}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <Page>
      <PageHead badge={`${TOOLS.length} working calculators`} title="BYDIQ Tools Centre"
        sub="Auction, investment, home-loan, property-cost and market-intelligence calculators. Every tool recalculates instantly, shows its formula and breakdown, and lets you save, compare and download scenarios. Outputs are estimates — not certified valuations or guaranteed returns." />
      <Link to="/simulator" data-testid="tools-simulator" className="mb-6 flex items-center justify-between rounded-2xl border border-gold bg-gold-soft p-5"><div><p className="font-serif text-lg font-bold text-navy">Auction Simulator</p><p className="text-sm text-ink-2">Educational paper bidding against simulated bidders. Not a live auction.</p></div><span className="font-bold text-gold-ink">Open →</span></Link>
      <div className="relative mb-4 max-w-md"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
        <input data-testid="tools-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search calculators…" className="aiq-input h-11 pl-9" /></div>
      <div className="mb-8 flex flex-wrap gap-2">
        <Chip testid="tools-cat-all" active={!cat} onClick={() => setCat("")}>All ({TOOLS.length})</Chip>
        {CATEGORIES.map((c) => <Chip key={c} testid={`tools-cat-${c.split(" ")[0].toLowerCase()}`} active={cat === c} onClick={() => setCat(c)}>{c} ({TOOLS.filter((t) => t.cat === c).length})</Chip>)}
      </div>
      {(cat ? [cat] : CATEGORIES).map((c) => {
        const items = list.filter((t) => t.cat === c);
        if (!items.length) return null;
        return (
          <section key={c} className="mb-10">
            <h2 className="mb-4 font-serif text-2xl font-bold text-navy">{c}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((t) => (
                <Link key={t.slug} to={`/tools/${t.slug}`} data-testid={`tool-card-${t.slug}`} className="group rounded-2xl border border-line bg-white p-5 transition-[border-color,transform] hover:-translate-y-0.5 hover:border-gold">
                  <div className="flex items-start justify-between gap-2"><h3 className="font-serif text-[17px] font-bold text-navy group-hover:text-gold-ink">{t.name}</h3>
                    {t.tier !== "free" && <span className="shrink-0 rounded-full border border-gold/50 bg-gold-soft px-2 py-0.5 text-[10px] font-bold uppercase text-gold-ink">{t.tier}</span>}</div>
                  <p className="mt-2 text-sm text-ink-2">{t.desc}</p>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </Page>
  );
}
