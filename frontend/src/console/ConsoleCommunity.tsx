import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Flag, Lock, EyeOff, CheckCircle2, Search } from "lucide-react";
import { apiGet, apiPatch } from "@/lib/api";
import { apiErrorMessage, fmtDate } from "@/lib/format";
import { Chip, Empty, Panel, ReasonDialog, Skeleton, StatusPill, btn } from "@/components/bits";

interface ModPost {
  id: string;
  title: string;
  category: string;
  body: string;
  author_name: string;
  status: "published" | "hidden" | "locked";
  reports: number;
  comment_count: number;
  moderated_by?: string | null;
  moderation_reason?: string | null;
  created_at: string;
}

type ModStatus = "reported" | "hidden" | "locked" | "published" | "all";

export function CommunityModeration() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<ModStatus>("reported");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<{ id: string; title: string; action: "hidden" | "locked" | "published" } | null>(null);

  const posts = useQuery({
    queryKey: ["comm-mod-posts", status, q, page],
    queryFn: () =>
      apiGet<{ items: ModPost[]; total: number; page: number; limit: number }>(
        `/community/moderation/posts?${new URLSearchParams({
          status,
          page: String(page),
          limit: "20",
          ...(q.trim() ? { q: q.trim() } : {}),
        })}`,
      ),
  });

  const modMut = useMutation({
    mutationFn: ({ id, nextStatus, reason }: { id: string; nextStatus: "hidden" | "locked" | "published"; reason: string }) =>
      apiPatch(`/community/posts/${id}/moderate`, { status: nextStatus, reason }),
    onSuccess: (_d, vars) => {
      toast.success(`Post marked as ${vars.nextStatus}`);
      setDialog(null);
      qc.invalidateQueries({ queryKey: ["comm-mod-posts"] });
      qc.invalidateQueries({ queryKey: ["comm-posts"] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const items = posts.data?.items ?? [];
  const total = posts.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 20));

  const tabs: [ModStatus, string][] = [
    ["reported", "Reported"],
    ["hidden", "Hidden"],
    ["locked", "Locked"],
    ["published", "Published"],
    ["all", "All Posts"],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-gold-ink">Employee OS · Community Safety</p>
          <h1 className="font-serif text-2xl font-bold text-navy">Community Moderation ({total})</h1>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <input
            data-testid="mod-search"
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            placeholder="Search posts or authors…"
            className="aiq-input pl-9"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([k, label]) => (
          <Chip key={k} active={status === k} onClick={() => { setStatus(k); setPage(1); }}>{label}</Chip>
        ))}
      </div>

      {posts.isLoading ? (
        <Skeleton rows={4} />
      ) : posts.isError ? (
        <Panel><p className="text-sm text-bad">{apiErrorMessage(posts.error)}</p></Panel>
      ) : !items.length ? (
        <Empty title="No posts in this moderation queue" sub="Reported and moderated community threads will appear here." />
      ) : (
        <div className="space-y-3">
          {items.map((p) => (
            <Panel key={p.id} data-testid={`mod-post-${p.id}`} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-gold-soft px-2 py-0.5 font-bold text-gold-ink">{p.category}</span>
                  <StatusPill s={p.status} />
                  {p.reports > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-bad-soft px-2.5 py-0.5 font-bold text-bad">
                      <Flag className="size-3" /> {p.reports} {p.reports === 1 ? "report" : "reports"}
                    </span>
                  )}
                </div>
                <span className="text-ink-3">{p.author_name} · {fmtDate(p.created_at)}</span>
              </div>

              <div>
                <h3 className="font-serif text-lg font-bold text-navy">{p.title}</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">{p.body}</p>
              </div>

              {p.moderation_reason && (
                <p className="rounded-lg bg-cream px-3 py-1.5 text-xs text-ink-2">
                  <b>Last moderation ({p.moderated_by ?? "staff"}):</b> {p.moderation_reason}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3">
                <span className="text-xs text-ink-3">{p.comment_count} replies</span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid={`mod-hide-${p.id}`}
                    disabled={p.status === "hidden" || modMut.isPending}
                    onClick={() => setDialog({ id: p.id, title: "Hide Community Post", action: "hidden" })}
                    className={btn.ghost}
                  >
                    <EyeOff className="size-3.5" /> Hide
                  </button>
                  <button
                    type="button"
                    data-testid={`mod-lock-${p.id}`}
                    disabled={p.status === "locked" || modMut.isPending}
                    onClick={() => setDialog({ id: p.id, title: "Lock Community Post", action: "locked" })}
                    className={btn.outline}
                  >
                    <Lock className="size-3.5" /> Lock
                  </button>
                  <button
                    type="button"
                    data-testid={`mod-publish-${p.id}`}
                    disabled={p.status === "published" || modMut.isPending}
                    onClick={() => setDialog({ id: p.id, title: "Publish / Unhide Post", action: "published" })}
                    className={btn.navy}
                  >
                    <CheckCircle2 className="size-3.5" /> Publish
                  </button>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-ink-2">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <button type="button" disabled={page <= 1} onClick={() => setPage((x) => Math.max(1, x - 1))} className={btn.outline}>Previous</button>
            <button type="button" disabled={page >= totalPages} onClick={() => setPage((x) => x + 1)} className={btn.outline}>Next</button>
          </div>
        </div>
      )}

      <ReasonDialog
        open={!!dialog}
        title={dialog?.title ?? "Moderate Post"}
        label="Moderation reason (recorded in audit log)"
        onClose={() => setDialog(null)}
        onConfirm={(reason) => {
          if (dialog && !modMut.isPending) {
            modMut.mutate({ id: dialog.id, nextStatus: dialog.action, reason });
          }
        }}
      />
    </div>
  );
}
