import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { apiErrorMessage, fmtDate, inrFull, titleCase } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import type { Integration, Stats, User } from "@/lib/types";
import { Chip, Empty, Field, Panel, Stat, StatusPill, btn } from "@/components/bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface TaskDoc {
  id: string;
  ref: string;
  title: string;
  category: string;
  priority: string;
  status: string;
  assigned_to: string | null;
  due_date: string | null;
  created_by: string;
  created_at: string;
}

interface KbDoc {
  id: string;
  slug: string;
  title: string;
  category: string;
  body: string;
  version: number;
  author: string;
  updated_at: string;
}

export function CommandCentre() {
  const { user } = useMe();
  const s = useQuery({ queryKey: ["stats"], queryFn: () => apiGet<Stats>("/admin/stats") });
  const i = useQuery({ queryKey: ["integrations"], queryFn: () => apiGet<Integration[]>("/admin/integrations") });
  const myTasks = useQuery({ queryKey: ["tasks", "my"], queryFn: () => apiGet<TaskDoc[]>("/tasks?view=my") });

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-gold-ink">Employee Command Centre · {titleCase(user?.role ?? "")}</p>
        <h1 className="font-serif text-2xl font-bold text-navy">Welcome, {user?.name}</h1>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Object.entries(s.data ?? {}).map(([k, v]) => (
          <Stat key={k} label={titleCase(k)} value={k.includes("revenue") || k === "refunds" ? inrFull(v) : v} testid={`stat-${k}`} />
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-serif text-lg font-bold text-navy">My Open Tasks ({(myTasks.data ?? []).filter((t) => t.status !== "completed").length})</h2>
            <Link to="/console/tasks" className="text-xs font-bold text-gold-ink">Open Task Board →</Link>
          </div>
          {!myTasks.data?.length ? <p className="text-sm text-ink-3">No tasks assigned to you yet.</p> : (
            <div className="space-y-2">
              {myTasks.data.slice(0, 6).map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-lg border border-line-soft p-2.5 text-sm">
                  <div><span className="font-mono text-xs font-bold text-navy">{t.ref}</span> · {t.title}</div>
                  <StatusPill s={t.status} />
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <h2 className="mb-3 font-serif text-lg font-bold text-navy">Integration & Infrastructure Status</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-line text-left text-ink-2"><th className="py-1.5">Integration</th><th>Status</th><th>Requirement</th></tr></thead>
              <tbody>
                {(i.data ?? []).map((x) => (
                  <tr key={x.name} className="border-b border-line-soft">
                    <td className="py-2 font-medium text-navy">{x.name}</td>
                    <td><StatusPill s={x.status} /></td>
                    <td className="text-ink-2">{x.requires}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

export function TaskManager() {
  const qc = useQueryClient();
  const [view, setView] = useState("team");
  const [openNew, setOpenNew] = useState(false);
  const [form, setForm] = useState({ title: "", category: "operations", priority: "medium", assigned_to: "", due_date: "", description: "" });
  const tasks = useQuery({ queryKey: ["tasks", view], queryFn: () => apiGet<TaskDoc[]>(`/tasks?view=${view}`) });
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => apiGet<User[]>("/admin/staff") });

  const create = useMutation({
    mutationFn: () => apiPost("/tasks", { ...form, assigned_to: form.assigned_to || null, due_date: form.due_date || null }),
    onSuccess: () => { toast.success("Task created"); qc.invalidateQueries({ queryKey: ["tasks"] }); setOpenNew(false); setForm({ title: "", category: "operations", priority: "medium", assigned_to: "", due_date: "", description: "" }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const upd = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) => apiPatch(`/tasks/${id}`, patch),
    onSuccess: () => { toast.success("Task updated"); qc.invalidateQueries({ queryKey: ["tasks"] }); },
  });

  const views = [["my", "My Tasks"], ["team", "Team Tasks"], ["unassigned", "Unassigned"], ["overdue", "Overdue"], ["due_today", "Due Today"], ["upcoming", "Upcoming"], ["approval_queue", "Approval Queue"], ["completed", "Completed"]];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-bold text-navy">Task Management</h1>
        <button onClick={() => setOpenNew(true)} className={btn.gold}>New Task</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {views.map(([k, l]) => <Chip key={k} active={view === k} onClick={() => setView(k)}>{l}</Chip>)}
      </div>
      {!tasks.data?.length ? <Empty title="No tasks in this view" /> : (
        <Panel className="overflow-x-auto p-0">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-ink-2"><th className="p-3">Ref</th><th>Title</th><th>Priority</th><th>Assignee</th><th>Due</th><th>Status</th></tr></thead>
            <tbody>
              {tasks.data.map((t) => (
                <tr key={t.id} className="border-b border-line-soft">
                  <td className="p-3 font-mono text-xs font-bold">{t.ref}</td>
                  <td className="font-medium text-navy">{t.title}</td>
                  <td><StatusPill s={t.priority} /></td>
                  <td>
                    <select className="aiq-select" value={t.assigned_to ?? ""} onChange={(e) => upd.mutate({ id: t.id, patch: { assigned_to: e.target.value || "" } })}>
                      <option value="">Unassigned</option>
                      {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </td>
                  <td className="text-xs text-ink-2">{t.due_date ? fmtDate(t.due_date) : "—"}</td>
                  <td>
                    <select className="aiq-select" value={t.status} onChange={(e) => upd.mutate({ id: t.id, patch: { status: e.target.value } })}>
                      {["open", "in_progress", "waiting", "pending_review", "completed", "cancelled"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent className="bg-white sm:max-w-lg">
          <DialogHeader><DialogTitle className="font-serif text-xl text-navy">Create Task</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="Title"><input required className="aiq-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field></div>
            <Field label="Priority"><select className="aiq-select h-9 w-full" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></Field>
            <Field label="Assignee"><select className="aiq-select h-9 w-full" value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}><option value="">Unassigned</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Due date"><input type="date" className="aiq-input" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
            <Field label="Category"><input className="aiq-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field>
            <div className="sm:col-span-2"><Field label="Description"><textarea rows={3} className="aiq-input h-auto py-2" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field></div>
            <button disabled={create.isPending} className={`${btn.gold} sm:col-span-2`}>Create Task</button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function KnowledgeCentre() {
  const qc = useQueryClient();
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [form, setForm] = useState({ slug: "", title: "", category: "Inspection SOP", body: "" });
  const secs = useQuery({ queryKey: ["kb-secs"], queryFn: () => apiGet<string[]>("/knowledge/sections") });
  const arts = useQuery({ queryKey: ["kb-arts", cat, q], queryFn: () => apiGet<KbDoc[]>(`/knowledge/articles?${new URLSearchParams({ ...(cat ? { category: cat } : {}), ...(q ? { q } : {}) })}`) });
  const save = useMutation({
    mutationFn: () => apiPost("/knowledge/articles", form),
    onSuccess: () => { toast.success("SOP saved"); qc.invalidateQueries({ queryKey: ["kb-arts"] }); setForm({ slug: "", title: "", category: "Inspection SOP", body: "" }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-4">
        <h1 className="font-serif text-2xl font-bold text-navy">Employee Knowledge Centre</h1>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SOPs & playbooks…" className="aiq-input max-w-md" />
        <div className="flex flex-wrap gap-1.5">
          <Chip active={!cat} onClick={() => setCat("")}>All</Chip>
          {(secs.data ?? []).map((s) => <Chip key={s} active={cat === s} onClick={() => setCat(s)}>{s}</Chip>)}
        </div>
        {!arts.data?.length ? <Empty title="No SOPs yet" sub="Create standard operating procedures on the right." /> : (
          <div className="space-y-3">
            {arts.data.map((a) => (
              <Panel key={a.id}>
                <div className="flex justify-between text-xs text-ink-3"><span className="font-bold text-gold-ink">{a.category}</span><span>v{a.version} · {a.author} · {fmtDate(a.updated_at)}</span></div>
                <h3 className="mt-1 font-serif text-lg font-bold text-navy">{a.title}</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm text-ink-2">{a.body}</p>
              </Panel>
            ))}
          </div>
        )}
      </div>
      <Panel className="h-fit">
        <h2 className="mb-3 font-serif text-lg font-bold text-navy">Publish / Update SOP</h2>
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
          <Field label="Slug"><input required className="aiq-input" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="e.g. kyc-verification-sop" /></Field>
          <Field label="Section"><select className="aiq-select h-9 w-full" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{(secs.data ?? []).map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Title"><input required className="aiq-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Procedure"><textarea required rows={6} className="aiq-input h-auto py-2" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
          <button disabled={save.isPending} className={btn.gold}>Save SOP</button>
        </form>
      </Panel>
    </div>
  );
}
