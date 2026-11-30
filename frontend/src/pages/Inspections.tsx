import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPost } from "@/lib/api";
import type { MyInspections } from "@/lib/types";
import { apiErrorMessage, fmtDate, titleCase } from "@/lib/format";
import { hasPlan, useMe } from "@/lib/hooks";
import { Empty, Field, Locked, Panel, ReasonDialog, StatusPill, btn } from "@/components/bits";

const POLICY_FALLBACK = "Cancelling within 3 hours of the allocated time, or not attending, is a qualifying incident (Warning 1, Warning 2, then a ₹500 fee recorded for staff approval and new requests paused).";

export function InspectionRequest({ propertyId }: { propertyId: string }) {
  const { user } = useMe();
  const qc = useQueryClient();
  const [notes, setNotes] = useState("");
  const [ack, setAck] = useState(false);
  const m = useMutation({ mutationFn: () => apiPost<{ ref: string }>("/me/inspections", { property_id: propertyId, preferred_notes: notes || null, policy_ack: ack }),
    onSuccess: (r) => { toast.success(`Inspection request ${r.ref} received`); qc.invalidateQueries({ queryKey: ["my-inspections"] }); setNotes(""); setAck(false); },
    onError: (e) => toast.error(apiErrorMessage(e)) });
  return (
    <Panel data-testid="inspection-request-panel">
      <h2 className="font-serif text-2xl font-bold text-navy">Request an inspection</h2>
      <p className="mt-1 text-sm text-ink-2">You cannot book a slot yourself. BYDIQ reviews your request and KYC, coordinates with the bank's authorised officer and allocates the actual date and time.</p>
      {!user ? <Link to="/login" className={`${btn.navy} mt-4`}>Sign in to request an inspection</Link> : !hasPlan(user, "essential") ? <div className="mt-4"><Locked plan="Essential" what="Unlimited inspection coordination" /></div> : (
        <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="mt-4 grid gap-3">
          <Field label="Preferred timing (a request, not a confirmed slot)"><input data-testid="inspection-notes" className="aiq-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. weekday mornings" /></Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" data-testid="inspection-policy-ack" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-1" /><span>I have read the inspection policy: {POLICY_FALLBACK} Warnings are account-wide.</span></label>
          <button data-testid="inspection-submit" disabled={!ack || m.isPending} className={btn.gold}>Submit inspection request</button>
        </form>)}
    </Panel>
  );
}

export function Inspections() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-inspections"], queryFn: () => apiGet<MyInspections>("/me/inspections") });
  const [kyc, setKyc] = useState({ doc_type: "PAN card", doc_number: "", consent: false });
  const [file, setFile] = useState<File | null>(null);
  const [promptState, setPromptState] = useState<null | { kind: "cancel" | "reschedule" | "appeal"; id: string }>(null);
  const inv = () => qc.invalidateQueries({ queryKey: ["my-inspections"] });
  const upload = useMutation({ mutationFn: async () => { const fd = new FormData(); fd.append("doc_type", kyc.doc_type); fd.append("doc_number", kyc.doc_number); fd.append("consent", String(kyc.consent)); fd.append("file", file!);
    const r = await fetch("/api/v1/me/kyc", { method: "POST", body: fd, credentials: "include" }); if (!r.ok) throw { body: await r.json() }; }, onSuccess: () => { toast.success("KYC submitted for review"); inv(); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  const act = useMutation({ mutationFn: ({ id, action, reason }: { id: string; action: string; reason: string }) => apiPost(`/me/inspections/${id}/request`, { action, reason }),
    onSuccess: () => { toast.success("Request sent to BYDIQ"); inv(); }, onError: (e) => toast.error(apiErrorMessage(e)) });
  const appeal = useMutation({ mutationFn: ({ id, text }: { id: string; text: string }) => apiPost(`/me/incidents/${id}/appeal`, { text }), onSuccess: () => { toast.success("Appeal submitted"); inv(); } });
  const d = q.data;
  if (!d) return null;
  return (
    <div className="space-y-5">
      {d.restricted && <p data-testid="inspection-restricted" className="rounded-lg bg-bad-soft p-3 text-sm font-bold text-bad">New inspection requests are paused pending staff review of policy incidents.</p>}
      <Panel data-testid="kyc-panel"><div className="flex items-center justify-between"><h3 className="font-serif text-lg font-bold text-navy">KYC</h3><StatusPill s={d.kyc?.status ?? "not_submitted"} /></div>
        {d.kyc && <p className="mt-1 text-sm text-ink-2">{d.kyc.doc_type} · {d.kyc.doc_number_masked}{d.kyc.reason ? ` · Reason: ${d.kyc.reason}` : ""}</p>}
        {(!d.kyc || d.kyc.status === "rejected") && <form onSubmit={(e) => { e.preventDefault(); upload.mutate(); }} className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Document"><select data-testid="kyc-doc-type" className="aiq-select h-9 w-full" value={kyc.doc_type} onChange={(e) => setKyc({ ...kyc, doc_type: e.target.value })}>{d.kyc_documents.map((x) => <option key={x}>{x}</option>)}</select></Field>
          <Field label="Document number"><input required data-testid="kyc-doc-number" className="aiq-input" value={kyc.doc_number} onChange={(e) => setKyc({ ...kyc, doc_number: e.target.value })} /></Field>
          <Field label="File (JPG, PNG or PDF, max 5 MB)"><input required data-testid="kyc-file" type="file" accept=".jpg,.jpeg,.png,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" data-testid="kyc-consent" checked={kyc.consent} onChange={(e) => setKyc({ ...kyc, consent: e.target.checked })} />I consent to BYDIQ processing this document to coordinate bank inspections. It is never shared publicly.</label>
          <button data-testid="kyc-submit" disabled={!kyc.consent || !file || upload.isPending} className={btn.navy}>Submit KYC</button></form>}
      </Panel>
      {!d.inspections.length ? <Empty title="No inspection requests yet" sub="Open any property and use 'Request inspection'."><Link to="/explore" className={btn.navy}>Explore properties</Link></Empty> : d.inspections.map((i) => (
        <Panel key={i.id} data-testid={`inspection-${i.ref}`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-bold text-navy"><span className="font-mono">{i.ref}</span> · {i.property_title}</p><StatusPill s={i.status} /></div>
          <div className="mt-2 grid gap-2 text-sm sm:grid-cols-4"><p>Requested: {fmtDate(i.created_at)}</p><p>KYC: {titleCase(i.kyc_status)}</p><p data-testid="inspection-allocated">Allocated: {i.allocated_at ? i.allocated_at.replace("T", " ") : "Awaiting BYDIQ"}</p><p>Coordinator: {i.coordinator ?? "—"}</p></div>
          {i.customer_request && <p className="mt-1 text-xs text-warn">Your {i.customer_request.action} request is with BYDIQ.</p>}
          {!["completed", "cancelled", "no_show"].includes(i.status) && <div className="mt-3 flex gap-2"><button data-testid={`inspection-reschedule-${i.ref}`} onClick={() => setPromptState({ kind: "reschedule", id: i.id })} className={btn.outline}>Request reschedule</button><button data-testid={`inspection-cancel-${i.ref}`} onClick={() => setPromptState({ kind: "cancel", id: i.id })} className={btn.ghost}>Cancel</button></div>}
          <ol className="mt-2 flex flex-wrap gap-3 text-[11px] text-ink-3">{i.history.map((h, k) => <li key={k}>{fmtDate(h.at)} {titleCase(h.status)}</li>)}</ol>
        </Panel>))}
      <Panel><h3 className="font-serif text-lg font-bold text-navy">Policy incidents</h3><p className="mt-1 text-xs text-ink-2">{d.policy}</p>
        {!d.incidents.length ? <p className="mt-2 text-sm text-ink-3">No incidents recorded.</p> : d.incidents.map((n) => <div key={n.id} data-testid={`incident-${n.number}`} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm">
          <span>{n.inspection_ref} · {titleCase(n.kind)} · <b>{titleCase(n.outcome)}</b>{n.fee_amount ? ` · ₹${n.fee_amount} (${titleCase(n.fee_status ?? "")})` : ""}</span>
          {n.appeal ? <StatusPill s={`appeal ${n.appeal.status}`} /> : <button onClick={() => setPromptState({ kind: "appeal", id: n.id })} className={btn.ghost}>Appeal / explain</button>}</div>)}</Panel>
      <ReasonDialog
        open={!!promptState}
        title={promptState?.kind === "cancel" ? "Cancel inspection (within 3h counts under policy)" : promptState?.kind === "reschedule" ? "Request reschedule" : "Appeal / explain policy incident"}
        label={promptState?.kind === "reschedule" ? "Preferred new timing & reason" : "Reason / explanation"}
        onClose={() => setPromptState(null)}
        onConfirm={(text) => {
          if (!promptState) return;
          if (promptState.kind === "appeal") appeal.mutate({ id: promptState.id, text });
          else act.mutate({ id: promptState.id, action: promptState.kind, reason: text });
        }}
      />
    </div>
  );
}
