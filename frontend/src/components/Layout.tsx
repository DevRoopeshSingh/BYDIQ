import { useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Menu, Search, LayoutDashboard, LogOut, Shield, Bell } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/sonner";
import { Logo, btn } from "./bits";
import { useMe, useSummary } from "@/lib/hooks";
import { endSession } from "@/lib/session";
import { cn } from "@/lib/utils";

export const NAV = [
  { to: "/explore", label: "Properties" }, { to: "/how-it-works", label: "How It Works" }, { to: "/auction-loan", label: "Auction Loan" },
  { to: "/tools", label: "Tools" }, { to: "/learn", label: "Learn" }, { to: "/hni", label: "HNI / Investor Desk" },
  { to: "/about", label: "About" },
];

function Header() {
  const { user } = useMe();
  const summary = useSummary(!!user);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const staff = user && user.role !== "customer";
  return (
    <header className="sticky top-0 z-50 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-[72px] max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-1 xl:flex">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} data-testid={`nav-${n.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
              className={({ isActive }) => cn("relative rounded-md px-3.5 py-2 text-sm transition-colors",
                isActive ? "bg-[#ECEAE2] font-bold text-navy after:absolute after:inset-x-3 after:-bottom-[3px] after:h-[3px] after:rounded-full after:bg-gold" : "text-ink-2 hover:text-navy")}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <button data-testid="header-search-button" onClick={() => nav("/explore")} aria-label="Search properties"
            className="grid size-9 place-items-center rounded-full bg-navy text-white transition-transform hover:scale-105"><Search className="size-4" /></button>
          {user ? (
            <>
              <Link to="/dashboard/alerts" data-testid="header-alerts" className="relative hidden size-9 place-items-center rounded-full border border-line sm:grid">
                <Bell className="size-4 text-navy" />
                {!!summary.data?.unread && <span className="absolute -right-1 -top-1 rounded-full bg-gold px-1.5 text-[10px] font-bold text-white">{summary.data.unread}</span>}
              </Link>
              <DropdownMenu>
                <DropdownMenuTrigger data-testid="user-menu-trigger" className="flex items-center gap-2 rounded-md border border-navy px-3 py-2 text-sm font-bold text-navy">
                  <span className="grid size-6 place-items-center rounded-full bg-gold text-[11px] text-white">{user.name[0]}</span>
                  <span className="hidden max-w-24 truncate sm:inline">{user.name.split(" ")[0]}</span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem data-testid="menu-dashboard" onClick={() => nav("/dashboard")}><LayoutDashboard className="size-4" /> Dashboard</DropdownMenuItem>
                  {staff && <DropdownMenuItem data-testid="menu-admin" onClick={() => nav("/console")}><Shield className="size-4" /> Employee Console</DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem data-testid="menu-logout" onClick={() => endSession("/login")}><LogOut className="size-4" /> Sign out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <>
              <Link to="/login" data-testid="header-login" className="hidden rounded-md border border-line px-4 py-2 text-sm font-bold text-navy hover:border-navy sm:inline-block">Login</Link>
              <Link to="/register" data-testid="header-get-started" className={cn(btn.gold, "hidden sm:inline-flex")}>Get Started</Link>
            </>
          )}
          <button className="grid size-9 place-items-center rounded-md border border-line xl:hidden" data-testid="mobile-menu-button" onClick={() => setOpen(true)} aria-label="Menu"><Menu className="size-4" /></button>
        </div>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-72 bg-white">
          <SheetTitle className="px-4 pt-4"><Logo /></SheetTitle>
          <div className="flex flex-col gap-1 p-4">
            {NAV.map((n) => <NavLink key={n.to} to={n.to} onClick={() => setOpen(false)} data-testid={`mobile-nav-${n.to.slice(1)}`} className="rounded-md px-3 py-2 text-sm text-navy hover:bg-line-soft">{n.label}</NavLink>)}
            <NavLink to="/pricing" onClick={() => setOpen(false)} className="rounded-md px-3 py-2 text-sm text-navy hover:bg-line-soft">Membership</NavLink>
            {user ? <NavLink to="/dashboard" onClick={() => setOpen(false)} className={cn(btn.navy, "mt-3")}>Dashboard</NavLink> : (
              <div className="mt-3 grid gap-2"><Link to="/login" onClick={() => setOpen(false)} className={btn.outline}>Login</Link><Link to="/register" onClick={() => setOpen(false)} className={btn.gold}>Get Started</Link></div>)}
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

function Footer() {
  const cols: [string, [string, string][]][] = [
    ["Discover", [["/explore", "Explore properties"], ["/explore?category=residential", "Residential auctions"], ["/explore?category=commercial", "Commercial auctions"], ["/simulator", "Auction simulator"], ["/hni", "HNI / Investor Desk"]]],
    ["Intelligence", [["/tools", "Tools Centre (38)"], ["/compare", "Compare properties"], ["/dashboard/requirements", "Saved requirements"], ["/learn", "Learn"], ["/pricing", "Membership"]]],
    ["Company", [["/about", "About"], ["/community", "Customer community"], ["/how-it-works", "How It Works"], ["/auction-loan", "Auction Loan"], ["/contact", "Contact & Support"]]],
    ["Legal", [["/legal/terms", "Terms"], ["/legal/privacy", "Privacy"], ["/legal/refund", "Refund Policy"], ["/legal/community-guidelines", "Community Guidelines"], ["/legal/contact", "Grievance & Support"]]],
  ];
  return (
    <footer className="mt-16 bg-navy text-white">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-14 sm:px-8 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div>
          <Logo light />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/70">Bank-auction property intelligence for Indian buyers and investors. BYDIQ does not conduct auctions; bidding and EMD happen only through the bank-appointed process. Mumbai · Navi Mumbai · Thane — expanding nationwide.</p>
        </div>
        {cols.map(([h, links]) => (
          <div key={h}>
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-gold">{h}</p>
            <ul className="space-y-2">{links.map(([to, l]) => <li key={to}><Link to={to} className="text-sm text-white/75 transition-colors hover:text-white">{l}</Link></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-[1280px] px-4 py-5 text-xs leading-relaxed text-white/55 sm:px-8">
          © {new Date().getFullYear()} BYDIQ. Information is indicative and must be verified against the official bank sale notice. BYDIQ is not the seller of auctioned property and does not guarantee title clearance, loan approval, inspection access, EMD refunds or discounts to market value. Valuation and ROI outputs are estimates only.
        </p>
      </div>
    </footer>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <div className="flex-1">{children}</div>
      <Footer />
      <Toaster richColors position="bottom-right" />
    </div>
  );
}
