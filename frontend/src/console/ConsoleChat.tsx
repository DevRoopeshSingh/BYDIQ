import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckSquare, Pin, Plus, Send } from "lucide-react";
import { API_BASE, apiGet, apiPatch, apiPost } from "@/lib/api";
import { apiErrorMessage, fmtDate } from "@/lib/format";
import { Chip, Field, Panel, btn } from "@/components/bits";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { createWsReconnectManager, type WsConnState } from "./wsReconnect";

interface Channel { id: string; slug: string; name: string; kind: string }
interface ChatMsg { id: string; channel_id: string; author_name: string; author_role: string; body: string; pinned: boolean; created_at: string }

export function EmployeeChat({ opsComms }: { opsComms: React.ReactNode }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<"chat" | "comms">("chat");
  const [cid, setCid] = useState("");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [openNew, setOpenNew] = useState(false);
  const [chanName, setChanName] = useState("");
  const [connState, setConnState] = useState<WsConnState>("disconnected");
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const chans = useQuery({ queryKey: ["chat-channels"], queryFn: () => apiGet<Channel[]>("/chat/channels") });
  const activeId = cid || chans.data?.[0]?.id || "";
  const msgs = useQuery({
    queryKey: ["chat-msgs", activeId, q],
    queryFn: () => apiGet<ChatMsg[]>(`/chat/channels/${activeId}/messages${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    enabled: !!activeId,
  });

  useEffect(() => {
    if (!activeId) {
      setConnState("disconnected");
      return;
    }
    const base = API_BASE.startsWith("http")
      ? API_BASE.replace(/^http/, "ws")
      : `${window.location.origin.replace(/^http/, "ws")}${API_BASE}`;

    const mgr = createWsReconnectManager({
      createSocket: () => new WebSocket(`${base}/ws/chat/${activeId}`),
      onState: setConnState,
      onMessage: () => qc.invalidateQueries({ queryKey: ["chat-msgs", activeId] }),
      onSync: () => qc.invalidateQueries({ queryKey: ["chat-msgs", activeId] }),
      onAuthExpired: () => qc.invalidateQueries({ queryKey: ["me"] }),
    });
    return () => mgr.dispose();
  }, [activeId, qc, reconnectNonce]);

  const send = useMutation({
    mutationFn: () => apiPost(`/chat/channels/${activeId}/messages`, { body: text }),
    onSuccess: () => { setText(""); qc.invalidateQueries({ queryKey: ["chat-msgs", activeId] }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const pin = useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => apiPatch(`/chat/messages/${id}/pin?pinned=${pinned}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["chat-msgs", activeId] }),
  });

  const toTask = useMutation({
    mutationFn: (id: string) => apiPost(`/chat/messages/${id}/create-task`),
    onSuccess: () => toast.success("Task created from message"),
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  const addChan = useMutation({
    mutationFn: () => apiPost<Channel>("/chat/channels", { name: chanName, kind: "general" }),
    onSuccess: (c) => { setCid(c.id); setChanName(""); setOpenNew(false); qc.invalidateQueries({ queryKey: ["chat-channels"] }); },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-serif text-2xl font-bold text-navy">Employee Chat & Communication Centre</h1>
        <div className="flex gap-2">
          <Chip active={mode === "chat"} onClick={() => setMode("chat")}>Internal Employee Chat</Chip>
          <Chip active={mode === "comms"} onClick={() => setMode("comms")}>Customer Comms & Templates</Chip>
        </div>
      </div>

      {mode === "comms" ? opsComms : (
        <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
          <Panel className="space-y-1 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-ink-3">Channels</span>
              <button onClick={() => setOpenNew(true)} className="rounded p-1 text-navy hover:bg-cream"><Plus className="size-3.5" /></button>
            </div>
            {(chans.data ?? []).map((c) => (
              <button key={c.id} onClick={() => setCid(c.id)} className={`block w-full rounded-lg px-3 py-2 text-left text-xs font-medium ${activeId === c.id ? "bg-navy text-white font-bold" : "text-ink-2 hover:bg-cream"}`}>
                # {c.name}
              </button>
            ))}
          </Panel>

          <Panel className="flex h-[540px] flex-col p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <div className="flex items-center gap-2">
                <p className="font-serif font-bold text-navy"># {chans.data?.find((c) => c.id === activeId)?.name ?? "Channel"}</p>
                <span
                  data-testid="chat-ws-status"
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    connState === "connected"
                      ? "bg-ok-soft text-ok"
                      : connState === "disconnected"
                        ? "bg-bad-soft text-bad"
                        : "bg-warn-soft text-warn"
                  }`}
                >
                  {connState === "connected" ? "Live" : connState}
                </span>
                {connState === "disconnected" && activeId && (
                  <button type="button" onClick={() => setReconnectNonce((n) => n + 1)} className="text-[11px] font-bold text-gold-ink underline">
                    Reconnect
                  </button>
                )}
              </div>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search messages…" className="aiq-input h-8 w-48" />
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto pr-1">
              {(msgs.data ?? []).map((m) => (
                <div key={m.id} className={`rounded-lg border p-2.5 text-sm ${m.pinned ? "border-gold bg-gold-soft/50" : "border-line-soft"}`}>
                  <div className="flex items-center justify-between text-xs text-ink-3">
                    <span><b className="text-navy">{m.author_name}</b> ({m.author_role}) · {fmtDate(m.created_at)}</span>
                    <div className="flex gap-1.5">
                      <button title="Pin" onClick={() => pin.mutate({ id: m.id, pinned: !m.pinned })} className="hover:text-gold-ink"><Pin className="size-3.5" /></button>
                      <button title="Create task from message" onClick={() => toTask.mutate(m.id)} className="hover:text-navy"><CheckSquare className="size-3.5" /></button>
                    </div>
                  </div>
                  <p className="mt-1 text-ink">{m.body}</p>
                </div>
              ))}
            </div>
            <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }} className="mt-3 flex gap-2 border-t border-line pt-3">
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message team (KYC/payment docs are restricted)…" className="aiq-input flex-1" />
              <button disabled={send.isPending} className={btn.navy}><Send className="size-4" /></button>
            </form>
          </Panel>

          <Dialog open={openNew} onOpenChange={setOpenNew}>
            <DialogContent className="bg-white sm:max-w-sm">
              <DialogHeader><DialogTitle className="font-serif text-navy">New Channel / Room</DialogTitle></DialogHeader>
              <form onSubmit={(e) => { e.preventDefault(); addChan.mutate(); }} className="space-y-3">
                <Field label="Channel name"><input required minLength={2} className="aiq-input" value={chanName} onChange={(e) => setChanName(e.target.value)} /></Field>
                <button disabled={addChan.isPending} className={btn.gold}>Create Channel</button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}
