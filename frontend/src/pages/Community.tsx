import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Flag, MessageSquare, Plus, Search } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { apiErrorMessage, fmtDate } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { Chip, Empty, Field, Page, PageHead, Panel, btn } from "@/components/bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface CommunityPost {
  id: string;
  title: string;
  category: string;
  body: string;
  author_name: string;
  comment_count: number;
  created_at: string;
  comments?: { id: string; author_name: string; body: string; created_at: string }[];
}

export function CommunityForum({ embedded = false }: { embedded?: boolean }) {
  const { user } = useMe();
  const qc = useQueryClient();
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [openNew, setOpenNew] = useState(false);
  const [selId, setSelId] = useState<string | null>(null);
  const [form, setForm] = useState({ title: "", category: "Bank Auction Basics", body: "" });
  const [reply, setReply] = useState("");

  const cats = useQuery({ queryKey: ["comm-cats"], queryFn: () => apiGet<string[]>("/community/categories") });
  const posts = useQuery({
    queryKey: ["comm-posts", cat, q],
    queryFn: () => apiGet<{ items: CommunityPost[]; total: number }>(`/community/posts?${new URLSearchParams({ ...(cat ? { category: cat } : {}), ...(q ? { q } : {}) })}`),
  });
  const detail = useQuery({
    queryKey: ["comm-post", selId],
    queryFn: () => apiGet<CommunityPost>(`/community/posts/${selId}`),
    enabled: !!selId,
  });

  const create = useMutation({
    mutationFn: () => apiPost("/community/posts", form),
    onSuccess: () => {
      toast.success("Post published");
      qc.invalidateQueries({ queryKey: ["comm-posts"] });
      setOpenNew(false);
      setForm({ title: "", category: "Bank Auction Basics", body: "" });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const comment = useMutation({
    mutationFn: () => apiPost(`/community/posts/${selId}/comments`, { body: reply }),
    onSuccess: () => {
      setReply("");
      qc.invalidateQueries({ queryKey: ["comm-post", selId] });
      qc.invalidateQueries({ queryKey: ["comm-posts"] });
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const report = useMutation({
    mutationFn: (id: string) => apiPost(`/community/posts/${id}/report`),
    onSuccess: () => toast.info("Post flagged for moderation"),
  });

  const inner = (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-56 max-w-md">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search community discussions…" className="aiq-input pl-9" />
        </div>
        {user ? (
          <button onClick={() => setOpenNew(true)} className={btn.gold}><Plus className="size-4" />New discussion</button>
        ) : (
          <Link to="/login" className={btn.navy}>Sign in to post</Link>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Chip active={!cat} onClick={() => setCat("")}>All topics</Chip>
        {(cats.data ?? []).map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{c}</Chip>)}
      </div>

      {!posts.data?.items.length ? (
        <Empty title="No discussions yet" sub="Start a thread on bank auctions, due diligence, EMD or financing." />
      ) : (
        <div className="space-y-3">
          {posts.data.items.map((p) => (
            <Panel key={p.id} className="cursor-pointer transition-colors hover:border-gold" onClick={() => setSelId(p.id)}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
                <span className="rounded bg-gold-soft px-2 py-0.5 font-bold text-gold-ink">{p.category}</span>
                <span>{p.author_name} · {fmtDate(p.created_at)}</span>
              </div>
              <h3 className="mt-2 font-serif text-lg font-bold text-navy">{p.title}</h3>
              <p className="mt-1 line-clamp-2 text-sm text-ink-2">{p.body}</p>
              <div className="mt-3 flex items-center gap-4 text-xs text-ink-2">
                <span className="inline-flex items-center gap-1"><MessageSquare className="size-3.5" />{p.comment_count} replies</span>
              </div>
            </Panel>
          ))}
        </div>
      )}

      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent className="bg-white sm:max-w-lg">
          <DialogHeader><DialogTitle className="font-serif text-xl text-navy">Start a discussion</DialogTitle></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }} className="space-y-3">
            <Field label="Category"><select className="aiq-select h-9 w-full" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{(cats.data ?? []).map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Title"><input required minLength={4} className="aiq-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Details"><textarea required minLength={10} rows={4} className="aiq-input h-auto py-2" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
            <button disabled={create.isPending} className={btn.gold}>Publish post</button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!selId} onOpenChange={(o) => !o && setSelId(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto bg-white sm:max-w-2xl">
          {detail.data && (
            <>
              <DialogHeader><DialogTitle className="font-serif text-xl text-navy">{detail.data.title}</DialogTitle></DialogHeader>
              <p className="text-xs text-ink-3">{detail.data.category} · {detail.data.author_name} · {fmtDate(detail.data.created_at)}</p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{detail.data.body}</p>
              {user && <button onClick={() => report.mutate(detail.data!.id)} className="inline-flex items-center gap-1 text-xs text-ink-3 hover:text-bad"><Flag className="size-3" />Report</button>}
              <div className="border-t border-line pt-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-2">Replies ({detail.data.comments?.length ?? 0})</p>
                <div className="space-y-2">
                  {(detail.data.comments ?? []).map((c) => (
                    <div key={c.id} className="rounded-lg bg-cream p-3 text-sm">
                      <p className="text-xs font-bold text-navy">{c.author_name} <span className="font-normal text-ink-3">· {fmtDate(c.created_at)}</span></p>
                      <p className="mt-1 text-ink-2">{c.body}</p>
                    </div>
                  ))}
                </div>
                {user && (
                  <form onSubmit={(e) => { e.preventDefault(); comment.mutate(); }} className="mt-3 flex gap-2">
                    <input required minLength={2} className="aiq-input flex-1" placeholder="Write a reply…" value={reply} onChange={(e) => setReply(e.target.value)} />
                    <button disabled={comment.isPending} className={btn.navy}>Reply</button>
                  </form>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );

  if (embedded) return inner;
  return (
    <Page>
      <PageHead badge="BYDIQ Community" title="Buyer & Investor Community" sub="Discuss bank-auction processes, due diligence, EMD, financing and regional opportunities with fellow buyers. Community discussions are public and separate from private support." />
      {inner}
    </Page>
  );
}
