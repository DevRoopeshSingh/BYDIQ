import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import type { Enquiry, Paged, Property } from "@/lib/types";
import { apiErrorMessage, fmtDate, titleCase } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { Chip, Field, Page, PageHead, Panel, StatusPill, btn } from "@/components/bits";

type EType = "loan" | "inspection" | "legal" | "hni" | "support" | "contact" | "partner";
const EXTRA: Record<EType, [string, string, string][]> = {
  loan: [["purchase_price", "Estimated auction purchase price (₹)", "number"], ["loan_amount", "Loan required (₹)", "number"], ["monthly_income", "Net monthly income (₹)", "number"], ["employment", "Employment type", "text"]],
  inspection: [["preferred_date", "Preferred inspection date", "date"], ["alternate_date", "Alternate date", "date"], ["attendees", "Number of attendees", "number"]],
  legal: [["service", "Service needed (title search, document review, bid advisory)", "text"]],
  hni: [["ticket_size", "Investment ticket size (₹)", "number"], ["asset_class", "Preferred asset class", "text"], ["horizon", "Investment horizon (years)", "number"]],
  support: [["topic", "Topic", "text"]], contact: [["subject", "Subject", "text"]], partner: [["organisation", "Organisation", "text"], ["partner_type", "Partner type (bank, lender, inspector, advocate, data provider)", "text"]],
};

export function EnquiryForm({ type, propertyId }: { type: EType; propertyId?: string | null }) {
  const { user } = useMe();
  const props = useQuery({ queryKey: ["props", "picker"], queryFn: () => apiGet<Paged<Property>>("/properties?limit=100"), enabled: ["loan", "inspection", "legal"].includes(type) });
  const [f, setF] = useState({ name: user?.name ?? "", email: user?.email ?? "", phone: user?.phone ?? "", message: "", property_id: propertyId ?? "" });
  const [details, setDetails] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Enquiry | null>(null);
  const m = useMutation({ mutationFn: () => apiPost<Enquiry>("/enquiries", { ...f, type, property_id: f.property_id || null, details }), onSuccess: (e) => { setDone(e); toast.success(`Request received — reference ${e.ref}`); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  if (done) return (<div data-testid="enquiry-success" className="rounded-xl border border-ok/30 bg-ok-soft p-5"><p className="font-serif text-lg font-bold text-navy">Thank you — your reference is <span className="font-mono">{done.ref}</span></p>
    <p className="mt-1 text-sm text-ink-2">Track the status in your dashboard{user ? "" : " or with the tracker on this page using your reference and email"}.</p><button className={`${btn.outline} mt-3`} onClick={() => setDone(null)}>Submit another</button></div>);
  return (
    <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="grid gap-3 sm:grid-cols-2">
      <Field label="Full name"><input required data-testid={`${type}-name`} className="aiq-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Email"><input required type="email" data-testid={`${type}-email`} className="aiq-input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Mobile number"><input required minLength={6} data-testid={`${type}-phone`} className="aiq-input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      {props.data && <Field label="Property"><select data-testid={`${type}-property`} className="aiq-select h-9 w-full" value={f.property_id} onChange={(e) => setF({ ...f, property_id: e.target.value })}><option value="">Not linked to a listed property</option>{props.data.items.map((p) => <option key={p.id} value={p.id}>{p.piq_id} · {p.title}</option>)}</select></Field>}
      {EXTRA[type].map(([k, l, t]) => <Field key={k} label={l}><input data-testid={`${type}-${k}`} type={t} className="aiq-input" value={details[k] ?? ""} onChange={(e) => setDetails({ ...details, [k]: e.target.value })} required={k === "preferred_date"} /></Field>)}
      <div className="sm:col-span-2"><Field label="Message"><textarea data-testid={`${type}-message`} rows={3} className="aiq-input h-auto py-2" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field></div>
      <div className="sm:col-span-2"><button data-testid={`${type}-submit`} disabled={m.isPending} className={btn.gold}>{m.isPending ? "Submitting…" : "Submit request"}</button></div>
    </form>
  );
}

function Tracker() {
  const [ref, setRef] = useState(""), [email, setEmail] = useState("");
  const [res, setRes] = useState<Pick<Enquiry, "ref" | "status" | "type" | "history" | "property_title"> | null>(null);
  const m = useMutation({ mutationFn: () => apiGet<Enquiry>(`/enquiries/track?ref=${encodeURIComponent(ref)}&email=${encodeURIComponent(email)}`), onSuccess: setRes, onError: (e) => toast.error(apiErrorMessage(e)) });
  return (<Panel><h3 className="font-serif text-lg font-bold text-navy">Track an enquiry</h3>
    <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="mt-3 flex flex-wrap gap-2"><input data-testid="track-ref" required placeholder="Reference e.g. BYD-LOA-1001" className="aiq-input w-56" value={ref} onChange={(e) => setRef(e.target.value)} /><input data-testid="track-email" required type="email" placeholder="Email used" className="aiq-input w-56" value={email} onChange={(e) => setEmail(e.target.value)} /><button data-testid="track-submit" className={btn.navy}>Track</button></form>
    {res && <div data-testid="track-result" className="mt-3 text-sm"><p className="font-bold text-navy">{res.ref} · {titleCase(res.type)} <StatusPill s={res.status} /></p>{res.history.map((h, i) => <p key={i} className="text-xs text-ink-2">{fmtDate(h.at)} — {titleCase(h.status)} {h.note ?? ""}</p>)}</div>}</Panel>);
}

export default function AuctionLoan() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get("tab") as EType) || "loan";
  const pid = sp.get("property");
  const tabs: [EType, string][] = [["loan", "Auction loan enquiry"], ["legal", "Legal & document review"]];
  return (
    <Page>
      <PageHead badge="Buyer assistance" title="Auction Loan & Buyer Assistance" sub="Arrange financing before you bid, request coordinated inspections and get referrals to independent legal professionals. BYDIQ coordinates with lending partners, authorised bank representatives and approved inspection partners — subject to each bank's rules and availability. We do not guarantee loan approval, inspection access or title clearance." />
      <div className="mb-6 flex flex-wrap gap-2">{tabs.map(([k, l]) => <Chip key={k} testid={`assist-tab-${k}`} active={tab === k} onClick={() => { const n = new URLSearchParams(sp); n.set("tab", k); setSp(n); }}>{l}</Chip>)}</div>
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-4"><Panel><EnquiryForm key={`${tab}-${pid}`} type={tab === "inspection" ? "loan" : tab} propertyId={pid} /></Panel><Panel className="text-sm text-ink-2">Inspection requests are made from the property page (KYC required). BYDIQ allocates the actual slot after coordinating with the bank. <Link to="/dashboard/inspections" className="font-bold text-gold-ink">Your inspections →</Link></Panel></div>
        <div className="space-y-4">
          <Panel className="bg-gold-soft">{tab === "loan" ? <><h3 className="font-serif font-bold text-navy">How auction financing works</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2"><li>Typical LTV 75–90% of the lower of bid and bank valuation</li><li>Sanction is needed before EMD — the balance is usually due within 15 days</li><li>We refer your enquiry to lending partners; decisions rest with the lender</li></ul><Link to="/tools/loan-eligibility" className="mt-3 inline-block text-sm font-bold text-gold-ink">Check loan eligibility →</Link></>
            : tab === "inspection" ? <><h3 className="font-serif font-bold text-navy">Inspection coordination</h3><p className="mt-2 text-sm text-ink-2">Unlimited inspection coordination is included with Essential and Premium. Third-party travel, engineering or professional inspection fees, where applicable, are disclosed and charged separately. You'll receive confirmation and reminder notifications.</p></>
            : <><h3 className="font-serif font-bold text-navy">Legal referral</h3><p className="mt-2 text-sm text-ink-2">We coordinate document collection and referrals to independent advocates for title search, CERSAI and litigation checks. Professional fees are agreed directly with the advocate.</p></>}</Panel>
          <Tracker />
        </div>
      </div>
    </Page>
  );
}
