import { Navigate, Outlet, Route, Routes, useParams } from "react-router-dom";
import Layout from "@/components/Layout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Home from "@/pages/Home";
import Explore from "@/pages/Explore";
import PropertyDetail from "@/pages/PropertyDetail";
import Tools from "@/pages/Tools";
import ToolPage from "@/pages/ToolPage";
import Dashboard from "@/pages/Dashboard";
import AuctionLoan from "@/pages/AuctionLoan";
import Simulator from "@/pages/Simulator";
import { CommunityForum } from "@/pages/Community";
import { Compare, ForgotPassword, Invoice, Login, Pricing, Register, ResetPassword } from "@/pages/Account";
import { About, Article, Contact, HNI, HowItWorks, Learn, Legal, NotFound } from "@/pages/Content";
import ConsoleLayout from "@/console/ConsoleLayout";
import { CommandCentre, KnowledgeCentre, TaskManager } from "@/console/ConsoleDashboard";
import { CrmHome, CustomerWorkspace } from "@/console/ConsoleCRM";
import { EmployeeChat } from "@/console/ConsoleChat";
import { CommunityModeration } from "@/console/ConsoleCommunity";
import {
  Approvals, Auctions, Audit, Commercial, Comms, ContentAdmin,
  Data, Enquiries, InspectionsAdmin, KycAdmin, Properties, Staff, VerificationDesk,
} from "@/pages/Admin";

function ToolRoute() {
  const { slug } = useParams();
  return <ToolPage key={slug} />;
}

function PublicShell() {
  return <Layout><ErrorBoundary><Outlet /></ErrorBoundary></Layout>;
}

function ConsoleShell() {
  return <ConsoleLayout><ErrorBoundary><Outlet /></ErrorBoundary></ConsoleLayout>;
}

export default function App() {
  return (
    <Routes>
      {/* Independent Employee Operating System */}
      <Route path="/console" element={<ConsoleShell />}>
        <Route index element={<CommandCentre />} />
        <Route path="crm" element={<CrmHome />} />
        <Route path="customers" element={<CrmHome />} />
        <Route path="customers/:id" element={<CustomerWorkspace />} />
        <Route path="tasks" element={<TaskManager />} />
        <Route path="properties" element={<Properties />} />
        <Route path="auctions" element={<Auctions />} />
        <Route path="approvals" element={<Approvals />} />
        <Route path="verification" element={<VerificationDesk />} />
        <Route path="inspections" element={<><InspectionsAdmin /><div className="mt-6"><KycAdmin /></div></>} />
        <Route path="communications" element={<EmployeeChat opsComms={<><Comms /><div className="mt-6"><Enquiries /></div></>} />} />
        <Route path="community" element={<CommunityModeration />} />
        <Route path="data" element={<Data />} />
        <Route path="commercial" element={<Commercial />} />
        <Route path="knowledge" element={<KnowledgeCentre />} />
        <Route path="team" element={<Staff />} />
        <Route path="settings" element={<ContentAdmin />} />
        <Route path="audit" element={<Audit />} />
      </Route>
      <Route path="/admin" element={<Navigate to="/console" replace />} />

      {/* Public Website & Customer Application */}
      <Route element={<PublicShell />}>
        <Route path="/" element={<Home />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/property/:id" element={<PropertyDetail />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/auction-loan" element={<AuctionLoan />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/tools/:slug" element={<ToolRoute />} />
        <Route path="/learn" element={<Learn />} />
        <Route path="/learn/:slug" element={<Article />} />
        <Route path="/community" element={<CommunityForum />} />
        <Route path="/hni" element={<HNI />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/compare" element={<Compare />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/dashboard/:tab" element={<Dashboard />} />
        <Route path="/favourites" element={<Dashboard />} />
        <Route path="/invoice/:id" element={<Invoice />} />
        <Route path="/simulator" element={<Simulator />} />
        <Route path="/legal/:key" element={<Legal />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
