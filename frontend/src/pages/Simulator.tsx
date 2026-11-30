import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { inr, inrFull } from "@/lib/format";
import { Field, Page, PageHead, Panel, Stat, btn } from "@/components/bits";
import { cn } from "@/lib/utils";

const SCENARIOS = [
  { name: "2 BHK, Thane (illustrative)", reserve: 8900000, inc: 100000, budget: 10500000, market: 12400000 },
  { name: "Commercial office, Andheri (illustrative)", reserve: 24500000, inc: 250000, budget: 28000000, market: 34000000 },
  { name: "CIDCO plot, Dronagiri (illustrative)", reserve: 6500000, inc: 50000, budget: 7600000, market: 9800000 },
];
type Bid = { who: string; amount: number; t: number };
const BOTS = ["Bidder A", "Bidder B", "Bidder C"];

export default function Simulator() {
  const [sc, setSc] = useState(0);
  const s = SCENARIOS[sc];
  const [budget, setBudget] = useState(s.budget);
  const [state, setState] = useState<"setup" | "live" | "done">("setup");
  const [bids, setBids] = useState<Bid[]>([]);
  const [left, setLeft] = useState(60);
  const limits = useRef<number[]>([]);
  const top = bids[0];
  const current = top?.amount ?? s.reserve - s.inc;
  const next = current + s.inc;
  const start = () => { limits.current = BOTS.map(() => s.reserve * (1.02 + Math.random() * 0.22)); setBids([]); setLeft(60); setState("live"); };
  const place = (who: string, amount: number) => { setBids((b) => [{ who, amount, t: Date.now() }, ...b]); setLeft((l) => (l < 15 ? 15 : l)); };
  useEffect(() => {
    if (state !== "live") return;
    const id = setInterval(() => {
      setLeft((l) => { if (l <= 1) { setState("done"); return 0; } return l - 1; });
      if (Math.random() < 0.35) {
        setBids((b) => {
          const cur = b[0]?.amount ?? s.reserve - s.inc; const nxt = cur + s.inc;
          const cands = BOTS.filter((_, i) => limits.current[i] >= nxt && b[0]?.who !== BOTS[i]);
          if (!cands.length) return b;
          setLeft((l) => (l < 15 ? 15 : l));
          return [{ who: cands[Math.floor(Math.random() * cands.length)], amount: nxt, t: Date.now() }, ...b];
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [state, s.reserve, s.inc]);
  const won = state === "done" && top?.who === "You";
  const myBids = bids.filter((b) => b.who === "You");
  return (
    <Page>
      <PageHead badge="Educational simulation only" title="Bank Auction Simulator" sub="Practise e-auction bidding with a virtual budget against simulated bidders. No real bid is placed, no bank auction is connected, no EMD or payment is accepted, and a simulated win creates no legal entitlement." />
      <p data-testid="simulator-disclaimer" className="mb-6 rounded-lg border border-bad/20 bg-bad-soft p-3 text-sm font-bold text-bad">SIMULATION — paper bidding for learning purposes. Real bidding happens only on the bank-appointed e-auction platform.</p>
      {state === "setup" ? (
        <Panel className="grid max-w-2xl gap-4">
          <Field label="Scenario"><select data-testid="sim-scenario" className="aiq-select h-9 w-full" value={sc} onChange={(e) => { const i = Number(e.target.value); setSc(i); setBudget(SCENARIOS[i].budget); }}>{SCENARIOS.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}</select></Field>
          <div className="grid gap-3 sm:grid-cols-3"><Stat label="Reserve price" value={inr(s.reserve)} /><Stat label="Bid increment" value={inr(s.inc)} /><Stat label="Illustrative market value" value={inr(s.market)} /></div>
          <Field label="Your virtual maximum budget (₹)"><input data-testid="sim-budget" type="number" className="aiq-input" value={budget} onChange={(e) => setBudget(Number(e.target.value))} /></Field>
          <button data-testid="sim-start" onClick={start} className={btn.gold}>Start simulated auction</button>
        </Panel>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
          <Panel>
            <div className="flex items-center justify-between"><p className="font-serif text-lg font-bold text-navy">{s.name}</p><span data-testid="sim-countdown" className={cn("rounded-full px-3 py-1 font-mono text-sm font-bold", left < 15 ? "bg-bad-soft text-bad" : "bg-line-soft text-navy")}>{state === "done" ? "Closed" : `${left}s`}</span></div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3"><Stat label="Highest bid" value={top ? inrFull(top.amount) : "No bids"} sub={top?.who} testid="sim-highest" /><Stat label="Next valid bid" value={inrFull(next)} /><Stat label="Budget remaining" value={inr(budget - (myBids[0]?.amount ?? 0))} /></div>
            {state === "live" && <>
              {next > budget && <p data-testid="sim-budget-warning" className="mt-3 rounded-lg bg-warn-soft p-2 text-sm font-bold text-warn">The next bid exceeds your maximum budget. Disciplined bidders stop here.</p>}
              <button data-testid="sim-bid" disabled={top?.who === "You"} onClick={() => place("You", next)} className={cn(btn.navy, "mt-4 w-full py-3")}>{top?.who === "You" ? "You are the highest bidder" : `Place bid ${inrFull(next)}`}</button>
              <p className="mt-2 text-xs text-ink-3">Bids in the last 15 seconds extend the clock, as many e-auction platforms do.</p></>}
            {state === "done" && <div data-testid="sim-result" className={cn("mt-4 rounded-xl p-5", won ? "bg-ok-soft" : "bg-line-soft")}>
              <p className="font-serif text-xl font-bold text-navy">{won ? "You won the simulated auction" : top ? `${top.who} won at ${inr(top.amount)}` : "No bids — the auction failed"}</p>
              <ul className="mt-2 space-y-1 text-sm text-ink-2"><li>Your bids: {myBids.length} · Highest: {myBids[0] ? inr(myBids[0].amount) : "—"}</li>
                {won && <li>{myBids[0].amount > budget ? "⚠ You exceeded your planned budget." : "✓ You stayed within your budget."} Premium over reserve: {(((myBids[0].amount - s.reserve) / s.reserve) * 100).toFixed(1)}%</li>}
                <li>Illustrative gap to market value: {top ? (((s.market - top.amount) / s.market) * 100).toFixed(1) : "—"}% (before stamp duty, dues and other costs)</li></ul>
              <p className="mt-3 text-sm font-bold text-navy">In a real auction, next steps would be:</p>
              <ol className="mt-1 list-decimal pl-5 text-sm text-ink-2"><li>Pay 25% of the bid (less EMD) as the bank's terms require</li><li>Pay the 75% balance within the stipulated period (usually 15 days)</li><li>Receive the sale certificate and register it</li><li>Take possession according to its status (physical or symbolic)</li></ol>
              <div className="mt-4 flex gap-2"><button data-testid="sim-again" onClick={() => setState("setup")} className={btn.gold}>Try another scenario</button><Link to="/tools/maximum-bid-planner" className={btn.outline}>Plan a real maximum bid</Link></div></div>}
          </Panel>
          <Panel><h3 className="mb-2 font-serif font-bold text-navy">Bid history</h3><ol data-testid="sim-history" className="max-h-96 space-y-1 overflow-y-auto text-sm">{bids.map((b, k) => <li key={`${bids.length - k}-${b.who}`} className={cn("flex justify-between border-b border-line-soft py-1", b.who === "You" && "font-bold text-navy")}><span>{b.who}</span><span>{inrFull(b.amount)}</span></li>)}</ol></Panel>
        </div>)}
    </Page>
  );
}
