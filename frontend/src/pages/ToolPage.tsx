import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Printer, Save, Trash2 } from "lucide-react";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { defaults, toolBySlug, TOOLS, type V } from "@/tools/defs";
import { hasPlan, useMe } from "@/lib/hooks";
import type { Scenario } from "@/lib/types";
import { apiErrorMessage, downloadFile, fmtDate } from "@/lib/format";
import { Empty, Field, Locked, Page, Panel, btn } from "@/components/bits";

export default function ToolPage() {
  const { slug = "" } = useParams();
  const tool = toolBySlug(slug);
  const { user } = useMe();
  const qc = useQueryClient();
  const [v, setV] = useState<V>(() => (tool ? defaults(tool) : {}));
  const [name, setName] = useState("Scenario 1");
  const out = useMemo(() => { try { return tool ? tool.calc(v) : null; } catch { return null; } }, [tool, v]);
  const saved = useQuery({ queryKey: ["scenarios", slug], queryFn: () => apiGet<Scenario[]>(`/me/scenarios?tool_slug=${slug}`), enabled: !!user });
  const save = useMutation({
    mutationFn: () => apiPost<Scenario>("/me/scenarios", { tool_slug: slug, tool_name: tool!.name, name, inputs: v, outputs: Object.fromEntries((out?.results ?? []).map((r) => [r.label, r.value])) }),
    onSuccess: () => { toast.success("Scenario saved"); qc.invalidateQueries({ queryKey: ["scenarios"] }); setName(`Scenario ${(saved.data?.length ?? 0) + 2}`); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });
  const del = useMutation({ mutationFn: (id: string) => apiDelete(`/me/scenarios/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["scenarios"] }) });
  if (!tool) return <Page><Empty title="Calculator not found"><Link to="/tools" className={btn.navy}>Back to Tools Centre</Link></Empty></Page>;
  const locked = tool.tier !== "free" && !hasPlan(user, tool.tier);
  const exportCsv = () => {
    const rows = [["BYDIQ", tool.name], ["Generated", new Date().toLocaleString("en-IN")], [], ["Inputs"], ...tool.inputs.map((i) => [i.label, String(v[i.key])]), [], ["Results"],
      ...(out?.results ?? []).map((r) => [r.label, r.value]), [], ["Breakdown"], ...(out?.breakdown ?? []).map((r) => [r.label, r.value]), [], ["Formula", tool.formula], ["Disclaimer", "Estimates only. Not a certified valuation or guaranteed return."]];
    downloadFile(`BYDIQ-${tool.slug}.csv`, rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n"), "text/csv");
  };
  const related = TOOLS.filter((t) => t.cat === tool.cat && t.slug !== tool.slug).slice(0, 4);
  const scen = saved.data ?? [];
  const labels = Array.from(new Set(scen.flatMap((s) => Object.keys(s.outputs))));
  return (
    <Page>
      <Link to="/tools" className="text-xs font-bold text-gold-ink">← Tools Centre · {tool.cat}</Link>
      <h1 data-testid="tool-title" className="mt-3 font-serif text-3xl font-bold text-navy">{tool.name}</h1>
      <p className="mt-2 max-w-3xl text-ink-2">{tool.desc}</p>
      {locked ? <div className="mt-8"><Locked plan={tool.tier === "premium" ? "Premium" : "Essential"} what={tool.name} /></div> : (
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
          <Panel>
            <h2 className="mb-4 font-serif text-lg font-bold text-navy">Inputs</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {tool.inputs.map((i) => i.type === "check" ? (
                <label key={i.key} className="flex items-center gap-2 text-sm text-ink sm:col-span-2"><input type="checkbox" data-testid={`tool-input-${i.key}`} checked={!!v[i.key]} onChange={(e) => setV({ ...v, [i.key]: e.target.checked })} />{i.label}</label>
              ) : (
                <Field key={i.key} label={`${i.label}${i.unit ? ` (${i.unit})` : ""}`}>
                  {i.type === "select" ? (
                    <select data-testid={`tool-input-${i.key}`} className="aiq-select h-9 w-full" value={String(v[i.key])} onChange={(e) => setV({ ...v, [i.key]: e.target.value })}>{i.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  ) : (
                    <input data-testid={`tool-input-${i.key}`} className="aiq-input" type={i.type} value={String(v[i.key])} onChange={(e) => setV({ ...v, [i.key]: i.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value })} />
                  )}
                </Field>
              ))}
            </div>
            <div className="mt-6 rounded-xl bg-gold-soft p-4 text-xs leading-relaxed text-gold-ink"><b>Formula.</b> {tool.formula}</div>
          </Panel>
          <div className="space-y-4">
            <Panel className="border-navy/20">
              <h2 className="mb-3 font-serif text-lg font-bold text-navy">Results</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {(out?.results ?? []).map((r, k) => (
                  <div key={k} className={r.strong ? "rounded-xl bg-navy p-4 text-white" : "rounded-xl border border-line p-4"}>
                    <p className={`text-[11px] uppercase tracking-wider ${r.strong ? "text-white/70" : "text-ink-2"}`}>{r.label}</p>
                    <p data-testid={`tool-result-${k}`} className="mt-1 font-serif text-xl font-bold">{r.value}</p>
                  </div>
                ))}
              </div>
              {out?.href && <Link to={out.href} data-testid="tool-open-link" className={`${btn.gold} mt-4`}>Show comparable properties</Link>}
              {out?.breakdown && out.breakdown.length > 0 && (
                <div className="mt-5"><p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-2">Calculation breakdown</p>
                  <table className="w-full text-sm"><tbody>{out.breakdown.map((b, k) => <tr key={k} className="border-t border-line"><td className="py-2 pr-3 text-ink-2">{b.label}</td><td className="py-2 text-right font-medium text-navy">{b.value}</td></tr>)}</tbody></table></div>
              )}
              {out?.note && <p className="mt-4 text-xs text-ink-3">{out.note}</p>}
              <p className="mt-3 text-[11px] text-ink-3">Indicative estimate in Indian Rupees. Not a certified valuation, loan offer or guaranteed return.</p>
            </Panel>
            <Panel className="no-print flex flex-wrap items-end gap-3">
              {user ? (<>
                <Field label="Scenario name"><input data-testid="scenario-name" className="aiq-input w-52" value={name} onChange={(e) => setName(e.target.value)} /></Field>
                <button data-testid="scenario-save" onClick={() => save.mutate()} disabled={save.isPending} className={btn.navy}><Save className="size-4" />Save scenario</button>
              </>) : <Link to="/login" className={btn.navy}>Sign in to save scenarios</Link>}
              <button data-testid="tool-export-csv" onClick={exportCsv} className={btn.outline}><Download className="size-4" />Download CSV</button>
              <button data-testid="tool-print" onClick={() => window.print()} className={btn.outline}><Printer className="size-4" />Print / PDF</button>
            </Panel>
          </div>
        </div>
      )}
      {user && scen.length > 0 && (
        <Panel className="mt-8 overflow-x-auto">
          <h2 className="mb-3 font-serif text-lg font-bold text-navy">Compare saved scenarios</h2>
          <table data-testid="scenario-compare-table" className="w-full min-w-[600px] text-sm">
            <thead><tr className="text-left text-xs text-ink-2"><th className="py-2">Metric</th>{scen.map((s) => <th key={s.id} className="py-2">
              <div className="flex items-center gap-2"><button className="font-bold text-navy hover:underline" onClick={() => setV(s.inputs as V)}>{s.name}</button>
                <button aria-label="Delete scenario" data-testid={`scenario-delete-${s.id}`} onClick={() => del.mutate(s.id)}><Trash2 className="size-3.5 text-ink-3 hover:text-bad" /></button></div>
              <span className="font-normal text-ink-3">{fmtDate(s.created_at)}</span></th>)}</tr></thead>
            <tbody>{labels.map((l) => <tr key={l} className="border-t border-line"><td className="py-2 text-ink-2">{l}</td>{scen.map((s) => <td key={s.id} className="py-2 font-medium text-navy">{String(s.outputs[l] ?? "—")}</td>)}</tr>)}</tbody>
          </table>
          <p className="mt-2 text-xs text-ink-3">Click a scenario name to load its inputs.</p>
        </Panel>
      )}
      <div className="mt-10"><p className="mb-3 text-xs font-bold uppercase tracking-wider text-ink-2">Related calculators</p>
        <div className="flex flex-wrap gap-2">{related.map((t) => <Link key={t.slug} to={`/tools/${t.slug}`} onClick={() => setV(defaults(t))} className="rounded-full border border-line bg-white px-4 py-1.5 text-sm text-navy hover:border-gold">{t.name}</Link>)}</div></div>
    </Page>
  );
}
