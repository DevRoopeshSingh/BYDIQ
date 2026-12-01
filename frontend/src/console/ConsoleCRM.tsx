import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { apiErrorMessage, fmtDate, inrFull, titleCase } from "@/lib/format";
import type { Enquiry, Inspection, Kyc, Notification, Payment, Property, Requirement, Subscription, User } from "@/lib/types";
import { Chip, Empty, Field, Panel, Skeleton, Stat, StatusPill, btn } from "@/components/bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface CustomerRecord extends User {
  assigned_rm_id?: string | null;
  assigned_rm_name?: string | null;
  tags?: string[];
}

interface WorkspaceData {
  customer: CustomerRecord;
  requirements: Requirement[];
  favourites: Property[];
  enquiries: Enquiry[];
  inspections: Inspection[];
  kyc: Kyc | null;
  subscriptions: Subscription[];
  payments: Payment[];
  notifications: Notification[];
  notes: { id: string; author_name: string; note: string; created_at: string }[];
  tasks: { id: string; ref: string; title: string; status: string; priority: string; due_date: string | null }[];
  assignments: { id: string; to_rm_name: string | null; reason: string | null; assigned_by: string; created_at: string }[];
  handovers: { id: string; to_staff_name: string; kind: string; reason: string; acknowledged: boolean; created_at: string }[];
  activities: { id: string; actor_email: string; kind: string; summary: string; created_at: string }[];
}

export function CrmHome() {
  const portfolio = useQuery({
    queryKey: ["rm-portfolio"],
    queryFn: () => apiGet<{ customers: CustomerRecord[]; open_tasks: unknown[]; overdue_tasks: unknown[]; pending_inspections: unknown[]; unresolved_enquiries: unknown[] }>("/crm/rm/portfolio"),
  });
  const [q, setQ] = useState("");
  const [plan, setPlan] = useState("");
  const list = useQuery({
    queryKey: ["crm-customers", q, plan],
    queryFn: () => apiGet<{ items: CustomerRecord[]; total: number }>(`/crm/customers?${new URLSearchParams({ ...(q ? { q } : {}), ...(plan ? { plan } : {}) })}`),
  });

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-2xl font-bold text-navy">CRM & Relationship Manager Desk</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="My Portfolio" value={portfolio.data?.customers.length ?? 0} />
        <Stat label="My Open Tasks" value={portfolio.data?.open_tasks.length ?? 0} />
        <Stat label="Overdue Tasks" value={portfolio.data?.overdue_tasks.length ?? 0} />
        <Stat label="Pending Inspections" value={portfolio.data?.pending_inspections.length ?? 0} />
        <Stat label="Unresolved Enquiries" value={portfolio.data?.unresolved_enquiries.length ?? 0} />
      </div>

      <Panel className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-lg font-bold text-navy">Customer Master Records ({list.data?.total ?? 0})</h2>
          <div className="flex flex-wrap gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name, email, phone, city…" className="aiq-input h-9 w-64" />
            <select className="aiq-select h-9" value={plan} onChange={(e) => setPlan(e.target.value)}>
              <option value="">All plans</option>
              <option value="free">Free</option>
              <option value="essential">Essential</option>
              <option value="premium">Premium</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-ink-2"><th className="py-2">Customer</th><th>Email / Phone</th><th>Plan</th><th>Assigned RM</th><th>Joined</th><th /></tr></thead>
            <tbody>
              {(list.data?.items ?? []).map((c) => (
                <tr key={c.id} className="border-b border-line-soft">
                  <td className="py-2.5 font-bold text-navy">{c.name}</td>
                  <td className="text-xs text-ink-2">{c.email}<br />{c.phone ?? "—"}</td>
                  <td><StatusPill s={c.plan} /></td>
                  <td className="text-xs">{c.assigned_rm_name ?? <span className="text-ink-3">Unassigned</span>}</td>
                  <td className="text-xs text-ink-2">{fmtDate(c.created_at)}</td>
                  <td className="text-right"><Link to={`/console/customers/${c.id}`} className="text-xs font-bold text-gold-ink underline">Open Workspace →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

const WORKSPACE_TABS = [
  "overview", "requirements", "favourites", "enquiries", "inspections",
  "payments", "communications", "notes", "tasks", "assignments", "timeline",
] as const;

export function CustomerWorkspace() {
  const { id = "" } = useParams();
  const qc = useQueryClient();
  const [tab, setTab] = useState<(typeof WORKSPACE_TABS)[number]>("overview");
  const [note, setNote] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [openAssign, setOpenAssign] = useState(false);
  const [openHandover, setOpenHandover] = useState(false);
  const [openTask, setOpenTask] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [assignForm, setAssignForm] = useState({ rm_id: "", reason: "" });
  const [handoverForm, setHandoverForm] = useState({ to_staff_id: "", kind: "permanent", reason: "", return_date: "" });
  const [taskForm, setTaskForm] = useState({ title: "", description: "", priority: "medium", assigned_to: "", due_date: "" });

  const ws = useQuery({ queryKey: ["crm-ws", id], queryFn: () => apiGet<WorkspaceData>(`/crm/customers/${id}`) });
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => apiGet<User[]>("/admin/staff") });

  const addNote = useMutation({
    mutationFn: () => apiPost(`/crm/customers/${id}/notes`, { note, next_follow_up: followUp || null }),
    onSuccess: () => { toast.success("Note & follow-up saved"); setNote(""); setFollowUp(""); qc.invalidateQueries({ queryKey: ["crm-ws", id] }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const assign = useMutation({
    mutationFn: () => apiPost(`/crm/customers/${id}/assign`, { rm_id: assignForm.rm_id || null, reason: assignForm.reason || null }),
    onSuccess: () => { toast.success("RM assigned"); setOpenAssign(false); qc.invalidateQueries({ queryKey: ["crm-ws", id] }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const handover = useMutation({
    mutationFn: () => apiPost(`/crm/customers/${id}/handover`, { ...handoverForm, return_date: handoverForm.return_date || null }),
    onSuccess: () => { toast.success("Handover initiated & tasks transferred"); setOpenHandover(false); qc.invalidateQueries({ queryKey: ["crm-ws", id] }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const createTask = useMutation({
    mutationFn: () => apiPost("/tasks", {
      title: taskForm.title.trim(),
      description: taskForm.description.trim() || null,
      category: "crm_followup",
      priority: taskForm.priority,
      customer_id: id,
      assigned_to: taskForm.assigned_to || null,
      due_date: taskForm.due_date || null,
    }),
    onSuccess: () => {
      toast.success("Task created");
      setOpenTask(false);
      setTaskForm({ title: "", description: "", priority: "medium", assigned_to: "", due_date: "" });
      qc.invalidateQueries({ queryKey: ["crm-ws", id] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const saveTags = useMutation({
    mutationFn: (tags: string[]) => apiPatch<{ ok: boolean; tags: string[] }>(`/crm/customers/${id}/tags`, { tags }),
    onSuccess: () => {
      toast.success("Tags updated");
      qc.invalidateQueries({ queryKey: ["crm-ws", id] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  if (ws.isLoading) return <Skeleton rows={4} />;
  if (!ws.data) return <Empty title="Customer not found" />;
  const { customer: c } = ws.data;
  const tags = c.tags ?? [];

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const norm = tagInput.trim().replace(/\s+/g, " ");
    if (!norm) return;
    if (tags.some((t) => t.toLowerCase() === norm.toLowerCase())) {
      toast.info("Tag already exists");
      return;
    }
    setTagInput("");
    if (!saveTags.isPending) saveTags.mutate([...tags, norm]);
  };

  const handleRemoveTag = (tag: string) => {
    if (!saveTags.isPending) saveTags.mutate(tags.filter((t) => t !== tag));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/console/crm" className="text-xs font-bold text-gold-ink">← Back to CRM</Link>
          <h1 className="mt-1 font-serif text-2xl font-bold text-navy">{c.name}</h1>
          <p className="text-xs text-ink-2">{c.email} · {c.phone ?? "No phone"} · Plan: <b className="uppercase">{c.plan}</b> · RM: <b>{c.assigned_rm_name ?? "Unassigned"}</b></p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setOpenAssign(true)} className={btn.outline}>Assign / Reassign RM</button>
          <button onClick={() => setOpenHandover(true)} className={btn.navy}>Handover Customer</button>
        </div>
      </div>

      <Panel className="flex flex-wrap items-center gap-2 py-2.5">
        <span className="text-xs font-bold uppercase tracking-wider text-ink-3">Tags:</span>
        {tags.length === 0 ? (
          <span className="text-xs text-ink-3">No tags yet</span>
        ) : (
          tags.map((t) => (
            <span key={t} data-testid={`crm-tag-${t}`} className="inline-flex items-center gap-1 rounded-full border border-line bg-cream px-2.5 py-0.5 text-xs font-medium text-navy">
              {t}
              <button
                type="button"
                aria-label={`Remove tag ${t}`}
                disabled={saveTags.isPending}
                onClick={() => handleRemoveTag(t)}
                className="ml-0.5 text-ink-3 hover:text-bad"
              >
                ×
              </button>
            </span>
          ))
        )}
        <form onSubmit={handleAddTag} className="ml-auto flex items-center gap-1.5">
          <input
            data-testid="crm-tag-input"
            className="aiq-input h-8 w-40 text-xs"
            placeholder="Add tag…"
            maxLength={40}
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
          />
          <button type="submit" data-testid="crm-tag-add" disabled={saveTags.isPending || !tagInput.trim()} className={btn.outline}>Add</button>
        </form>
      </Panel>

      <div className="flex flex-wrap gap-1.5">
        {WORKSPACE_TABS.map((t) => <Chip key={t} active={tab === t} onClick={() => setTab(t)}>{titleCase(t)}</Chip>)}
      </div>

      {tab === "overview" && (
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Requirements" value={ws.data.requirements.length} />
          <Stat label="Favourites" value={ws.data.favourites.length} />
          <Stat label="Inspections" value={ws.data.inspections.length} />
          <Stat label="KYC Status" value={titleCase(ws.data.kyc?.status ?? "not_submitted")} />
        </div>
      )}

      {tab === "notes" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel>
            <h3 className="mb-3 font-serif font-bold text-navy">Add CRM Note & Follow-up</h3>
            <form onSubmit={(e) => { e.preventDefault(); addNote.mutate(); }} className="space-y-3">
              <Field label="Note"><textarea required rows={3} className="aiq-input h-auto py-2" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <Field label="Next follow-up date"><input type="date" className="aiq-input" value={followUp} onChange={(e) => setFollowUp(e.target.value)} /></Field>
              <button disabled={addNote.isPending} className={btn.gold}>Save Note</button>
            </form>
          </Panel>
          <Panel className="space-y-2">
            <h3 className="font-serif font-bold text-navy">Notes History</h3>
            {!ws.data.notes.length ? <p className="text-sm text-ink-3">No notes yet.</p> : ws.data.notes.map((n) => (
              <div key={n.id} className="border-b border-line-soft pb-2 text-sm">
                <p className="text-xs text-ink-3">{n.author_name} · {fmtDate(n.created_at)}</p>
                <p className="mt-0.5 text-ink">{n.note}</p>
              </div>
            ))}
          </Panel>
        </div>
      )}

      {tab === "requirements" && <Panel>{ws.data.requirements.map((r) => <div key={r.id} className="border-b border-line-soft py-2 text-sm"><b>{r.name}</b> · {r.city} {r.locality ?? ""}</div>)}</Panel>}
      {tab === "favourites" && <Panel>{ws.data.favourites.map((p) => <div key={p.id} className="border-b border-line-soft py-2 text-sm"><Link to={`/property/${p.id}`} className="font-bold text-navy">{p.piq_id} · {p.title}</Link></div>)}</Panel>}
      {tab === "enquiries" && <Panel>{ws.data.enquiries.map((e) => <div key={e.id} className="border-b border-line-soft py-2 text-sm"><span className="font-mono">{e.ref}</span> · {e.type} · <StatusPill s={e.status} /></div>)}</Panel>}
      {tab === "inspections" && <Panel>{ws.data.inspections.map((i) => <div key={i.id} className="border-b border-line-soft py-2 text-sm"><span className="font-mono">{i.ref}</span> · {i.property_piq_id} · <StatusPill s={i.status} /></div>)}</Panel>}
      {tab === "payments" && <Panel>{ws.data.payments.map((p) => <div key={p.id} className="border-b border-line-soft py-2 text-sm">{p.invoice_no} · {inrFull(p.amount)} · <StatusPill s={p.status} /></div>)}</Panel>}
      {tab === "communications" && <Panel>{ws.data.notifications.map((n) => <div key={n.id} className="border-b border-line-soft py-2 text-sm">{n.channel}: <b>{n.subject}</b> · <StatusPill s={n.status} /></div>)}</Panel>}
      {tab === "tasks" && (
        <Panel className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-serif font-bold text-navy">Customer Tasks ({ws.data.tasks.length})</h3>
            <button type="button" data-testid="crm-create-task-btn" onClick={() => setOpenTask(true)} className={btn.gold}>Create Task</button>
          </div>
          {!ws.data.tasks.length ? (
            <p className="text-sm text-ink-3">No tasks linked to this customer yet.</p>
          ) : (
            ws.data.tasks.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft py-2 text-sm">
                <div><span className="font-mono font-bold text-navy">{t.ref}</span> · {t.title}</div>
                <div className="flex items-center gap-2">
                  {t.due_date && <span className="text-xs text-ink-3">Due {fmtDate(t.due_date)}</span>}
                  <StatusPill s={t.priority} />
                  <StatusPill s={t.status} />
                </div>
              </div>
            ))
          )}
        </Panel>
      )}
      {tab === "assignments" && <Panel>{ws.data.assignments.map((a) => <div key={a.id} className="border-b border-line-soft py-2 text-sm">{fmtDate(a.created_at)} · Assigned to <b>{a.to_rm_name ?? "Unassigned"}</b> by {a.assigned_by}</div>)}</Panel>}
      {tab === "timeline" && <Panel>{ws.data.activities.map((a) => <div key={a.id} className="border-b border-line-soft py-2 text-sm">{fmtDate(a.created_at)} · <b>{titleCase(a.kind)}</b>: {a.summary} ({a.actor_email})</div>)}</Panel>}

      <Dialog open={openAssign} onOpenChange={setOpenAssign}>
        <DialogContent className="bg-white sm:max-w-md">
          <DialogHeader><DialogTitle className="font-serif text-navy">Assign Relationship Manager</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); assign.mutate(); }} className="space-y-3">
            <Field label="Staff Member"><select className="aiq-select h-9 w-full" value={assignForm.rm_id} onChange={(e) => setAssignForm({ ...assignForm, rm_id: e.target.value })}><option value="">Unassigned</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}</select></Field>
            <Field label="Reason"><input className="aiq-input" value={assignForm.reason} onChange={(e) => setAssignForm({ ...assignForm, reason: e.target.value })} /></Field>
            <button disabled={assign.isPending} className={btn.gold}>Save Assignment</button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openHandover} onOpenChange={setOpenHandover}>
        <DialogContent className="bg-white sm:max-w-md">
          <DialogHeader><DialogTitle className="font-serif text-navy">Handover Customer</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); handover.mutate(); }} className="space-y-3">
            <Field label="New Owner"><select required className="aiq-select h-9 w-full" value={handoverForm.to_staff_id} onChange={(e) => setHandoverForm({ ...handoverForm, to_staff_id: e.target.value })}><option value="">Select staff…</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}</select></Field>
            <Field label="Handover Type"><select className="aiq-select h-9 w-full" value={handoverForm.kind} onChange={(e) => setHandoverForm({ ...handoverForm, kind: e.target.value })}><option value="permanent">Permanent reassignment</option><option value="temporary">Temporary handover</option><option value="leave_coverage">Leave coverage</option></select></Field>
            <Field label="Reason"><input required minLength={2} className="aiq-input" value={handoverForm.reason} onChange={(e) => setHandoverForm({ ...handoverForm, reason: e.target.value })} /></Field>
            <button disabled={handover.isPending} className={btn.navy}>Transfer Ownership & Open Tasks</button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openTask} onOpenChange={setOpenTask}>
        <DialogContent className="bg-white sm:max-w-lg">
          <DialogHeader><DialogTitle className="font-serif text-navy">Create Customer Task</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); if (!createTask.isPending) createTask.mutate(); }} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2 rounded-lg bg-cream px-3 py-2 text-xs text-ink-2">
              Customer: <b className="text-navy">{c.name}</b> ({c.email})
            </div>
            <div className="sm:col-span-2">
              <Field label="Task title">
                <input required minLength={2} data-testid="crm-task-title" className="aiq-input" value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Description (optional)">
                <textarea rows={2} data-testid="crm-task-desc" className="aiq-input h-auto py-2" value={taskForm.description} onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
              </Field>
            </div>
            <Field label="Priority">
              <select data-testid="crm-task-priority" className="aiq-select h-9 w-full" value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </Field>
            <Field label="Assign to">
              <select data-testid="crm-task-assignee" className="aiq-select h-9 w-full" value={taskForm.assigned_to} onChange={(e) => setTaskForm({ ...taskForm, assigned_to: e.target.value })}>
                <option value="">Unassigned</option>
                {(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}
              </select>
            </Field>
            <Field label="Due date">
              <input type="date" data-testid="crm-task-due" className="aiq-input" value={taskForm.due_date} onChange={(e) => setTaskForm({ ...taskForm, due_date: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              <button type="submit" data-testid="crm-task-submit" disabled={createTask.isPending} className={btn.gold}>
                {createTask.isPending ? "Creating…" : "Create Task"}
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
