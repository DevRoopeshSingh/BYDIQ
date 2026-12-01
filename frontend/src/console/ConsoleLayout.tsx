import { useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Activity, BookOpen, Building2, CheckSquare, ClipboardCheck, CreditCard,
  Database, ExternalLink, FileCheck2, Gavel, LayoutDashboard, LogOut,
  Menu, MessageSquare, Search, Settings, ShieldCheck, Users, X,
} from "lucide-react";
import { apiGet } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { endSession } from "@/lib/session";
import { Empty, Logo, Skeleton, btn } from "@/components/bits";
import { cn } from "@/lib/utils";
import { Toaster } from "@/components/ui/sonner";

interface SearchResults {
  customers: { id: string; name: string; email: string }[];
  properties: { id: string; piq_id: string; title: string }[];
  inspections: { id: string; ref: string; property_piq_id: string }[];
  tasks: { id: string; ref: string; title: string }[];
  enquiries: { id: string; ref: string; name: string }[];
}

const CONSOLE_NAV = [
  { to: "/console", label: "Command Centre", area: "reports", icon: LayoutDashboard, end: true },
  { to: "/console/crm", label: "CRM & RM Desk", area: "crm", icon: Users },
  { to: "/console/customers", label: "Customers", area: "customers", icon: Users },
  { to: "/console/tasks", label: "Task Management", area: "tasks", icon: CheckSquare },
  { to: "/console/properties", label: "Property Operations", area: "properties", icon: Building2 },
  { to: "/console/auctions", label: "Auctions", area: "auctions", icon: Gavel },
  { to: "/console/approvals", label: "Approvals", area: "approvals", icon: FileCheck2 },
  { to: "/console/verification", label: "Verification & Field", area: "verification", icon: ShieldCheck },
  { to: "/console/inspections", label: "Inspections & KYC", area: "inspections", icon: ClipboardCheck },
  { to: "/console/communications", label: "Chat & Comms", area: "comms", icon: MessageSquare },
  { to: "/console/community", label: "Community Moderation", area: "comms", icon: ShieldCheck },
  { to: "/console/data", label: "Data & Sources", area: "data", icon: Database },
  { to: "/console/commercial", label: "Membership & Finance", area: "commercial", icon: CreditCard },
  { to: "/console/knowledge", label: "Knowledge Centre", area: "knowledge", icon: BookOpen },
  { to: "/console/team", label: "Team & Permissions", area: "staff", icon: Users },
  { to: "/console/settings", label: "System & Content", area: "content", icon: Settings },
  { to: "/console/audit", label: "Audit Logs", area: "audit", icon: Activity },
];

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const { user, loading } = useMe();
  const nav = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sq, setSq] = useState("");

  const areas = useQuery({
    queryKey: ["my-areas", user?.id],
    queryFn: () => apiGet<{ role: string; areas: string[] }>("/admin/my-areas"),
    enabled: !!user && user.role !== "customer",
  });

  const search = useQuery({
    queryKey: ["crm-search", sq],
    queryFn: () => apiGet<SearchResults>(`/crm/search?q=${encodeURIComponent(sq)}`),
    enabled: sq.trim().length >= 2 && (areas.data?.areas ?? []).includes("crm"),
  });

  if (loading) return <div className="p-8"><Skeleton rows={4} /></div>;
  if (!user || user.role === "customer") {
    return (
      <div className="grid min-h-screen place-items-center bg-cream p-6">
        <Empty title="Employee Console Access Required" sub="Sign in with an authorised BYDIQ staff account.">
          <Link to="/login" className={btn.navy}>Sign in</Link>
        </Empty>
      </div>
    );
  }

  const allowed = new Set(areas.data?.areas ?? []);
  const navItems = CONSOLE_NAV.filter((n) => allowed.has(n.area) || (n.area === "comms" && allowed.has("chat")));

  const sidebar = (
    <div className="flex h-full flex-col bg-navy-dark text-white">
      <div className="border-b border-white/10 p-4">
        <Logo light />
        <p className="mt-2 inline-block rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-gold">
          Employee OS · {user.role}
        </p>
      </div>
      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
        {navItems.map((n) => {
          const Icon = n.icon;
          return (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                  isActive ? "bg-gold text-white font-bold" : "text-white/75 hover:bg-white/10 hover:text-white",
                )
              }
            >
              <Icon className="size-4 shrink-0" />
              <span>{n.label}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="border-t border-white/10 p-3 space-y-1">
        <Link to="/" className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs text-white/70 hover:bg-white/10 hover:text-white">
          <ExternalLink className="size-3.5" /> Public website
        </Link>
        <button onClick={() => endSession("/login")} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-white/70 hover:bg-white/10 hover:text-white">
          <LogOut className="size-3.5" /> Sign out ({user.name.split(" ")[0]})
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F5F4F0] text-ink">
      <aside className="hidden w-60 shrink-0 lg:block">{sidebar}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64">{sidebar}</div>
          <button aria-label="Close menu" className="flex-1 bg-black/50" onClick={() => setMobileOpen(false)} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-line bg-white px-4">
          <div className="flex items-center gap-2">
            <button onClick={() => setMobileOpen(!mobileOpen)} className="rounded-md border border-line p-1.5 lg:hidden">
              {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
            </button>
            <div className="relative w-64 sm:w-96">
              <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" />
              <input
                value={sq}
                onChange={(e) => setSq(e.target.value)}
                placeholder="Global CRM search (customer, property ID, task, inspection)…"
                className="h-9 w-full rounded-lg border border-line bg-cream pl-8 pr-3 text-xs outline-none focus:border-gold"
              />
              {sq.trim().length >= 2 && search.data && (
                <div className="absolute left-0 right-0 top-10 z-50 max-h-80 overflow-y-auto rounded-xl border border-line bg-white p-3 shadow-xl text-xs">
                  {search.data.customers.length > 0 && (
                    <div className="mb-2">
                      <p className="font-bold uppercase text-ink-3">Customers</p>
                      {search.data.customers.map((c) => (
                        <button key={c.id} onClick={() => { setSq(""); nav(`/console/customers/${c.id}`); }} className="block w-full rounded px-2 py-1 text-left hover:bg-cream">
                          <span className="font-bold text-navy">{c.name}</span> · {c.email}
                        </button>
                      ))}
                    </div>
                  )}
                  {search.data.properties.length > 0 && (
                    <div className="mb-2">
                      <p className="font-bold uppercase text-ink-3">Properties</p>
                      {search.data.properties.map((p) => (
                        <button key={p.id} onClick={() => { setSq(""); nav(`/property/${p.id}`); }} className="block w-full rounded px-2 py-1 text-left hover:bg-cream">
                          <span className="font-mono font-bold text-navy">{p.piq_id}</span> · {p.title}
                        </button>
                      ))}
                    </div>
                  )}
                  {search.data.tasks.length > 0 && (
                    <div>
                      <p className="font-bold uppercase text-ink-3">Tasks</p>
                      {search.data.tasks.map((t) => (
                        <button key={t.id} onClick={() => { setSq(""); nav("/console/tasks"); }} className="block w-full rounded px-2 py-1 text-left hover:bg-cream">
                          <span className="font-mono font-bold text-navy">{t.ref}</span> · {t.title}
                        </button>
                      ))}
                    </div>
                  )}
                  {!search.data.customers.length && !search.data.properties.length && !search.data.tasks.length && (
                    <p className="text-ink-3">No matching records.</p>
                  )}
                </div>
              )}
            </div>
          </div>
          <span className="hidden text-xs font-medium text-ink-2 sm:inline">{user.email}</span>
        </header>
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
      <Toaster richColors position="bottom-right" />
    </div>
  );
}
