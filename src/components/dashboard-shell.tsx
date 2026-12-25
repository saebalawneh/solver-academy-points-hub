"use client";

import {
  Activity,
  Archive,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpenCheck,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Download,
  FileClock,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trophy,
  UserCog,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { FormEvent, Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { BrandLogo, NeuralLines } from "@/components/brand";
import type { ActivityRule, AppRole, HubSection, Member, PointTransaction, Profile } from "@/lib/types";

type DashboardData = {
  topMembers: Array<{ member_id: string; member_name: string; department: string | null; total_points: number; overall_rank: number }>;
  topManagers: Array<{ member_id: string; member_name: string; department: string | null; total_points: number; overall_rank: number }>;
  monthlyTopThree: Array<{ member_id: string; member_name: string; department: string | null; total_points: number; month_rank: number }>;
  monthlyManagersTopThree: Array<{ member_id: string; member_name: string; department: string | null; total_points: number; month_rank: number }>;
  transactionCount: number;
  reviewCount: number;
  memberReviewCount: number;
};
type RankingsData = {
  month: string;
  monthlyMembers: DashboardData["monthlyTopThree"];
  monthlyManagers: DashboardData["monthlyManagersTopThree"];
  allTimeMembers: DashboardData["topMembers"];
  allTimeManagers: DashboardData["topManagers"];
};
type SourceDisposition = "former_member_excluded" | "unapproved_identity_excluded";
type ExcludedTransaction = { id: string; disposition: SourceDisposition };
type TransactionRowData = PointTransaction & { source_disposition?: SourceDisposition };
type HistoricalArchiveRow = {
  id: string;
  source_file_hash: string;
  source_sheet: string;
  source_row: number;
  source_key: string;
  source_data: Record<string, unknown>;
  source_member_name: string | null;
  activity: string | null;
  source_date_as_entered: string | null;
  effective_transaction_date: string | null;
  points: number | null;
  original_disposition: string;
  current_disposition: string;
  identity_class: "active" | "former" | "unapproved" | "unresolved";
  disposition_reason: string;
  canonical_member_id: string | null;
  canonical_member_name: string | null;
  transaction_id: string | null;
  duplicate_of_source_row: number | null;
  duplicate_of_source_key: string | null;
};
type ReportData = {
  month: string;
  totalTransactions: number;
  scoredTransactions: number;
  heldForReview: number;
  totalPoints: number;
  departmentTotals: Array<{ department: string; points: number }>;
  activityTotals: Array<{ activity: string; points: number }>;
  monthlyTopThree: DashboardData["monthlyTopThree"];
  monthlyManagersTopThree: DashboardData["monthlyManagersTopThree"];
  transactions: Array<TransactionRowData & {
    members: { name: string; departments: { name: string } | null } | null;
  }>;
};
type AccessRequest = {
  id: string;
  full_name: string;
  email: string;
  department: string | null;
  requested_role: AppRole;
  message: string | null;
  status: string;
  created_at: string;
};
type AuditEntry = {
  id: string;
  actor_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  before_data: unknown;
  after_data: unknown;
  created_at: string;
};
type OrganizationAssignment = {
  id: string;
  official_name: string;
  department_id: string | null;
  org_position: string;
  is_founder: boolean;
  access_role: string | null;
  match_status: "confirmed" | "needs_confirmation" | "unmatched";
  matched_member_id: string | null;
  candidate_member_ids: string[];
  candidate_workbook_names: string[];
  review_note: string | null;
};
type OrganizationMember = Pick<Member, "id" | "name" | "department_id" | "org_position" | "status">;
type ManagedProfile = {
  id: string;
  email: string;
  display_name: string;
  role: Exclude<AppRole, "super_admin">;
  is_super_admin: boolean;
};
type LinkableMember = {
  id: string;
  name: string;
  org_position: string | null;
  auth_user_id: string | null;
};
type SectionData = {
  dashboard: DashboardData | null;
  members: Member[];
  departments: Array<{ id: string; name: string }>;
  transactions: TransactionRowData[];
  transactionTotal: number;
  rules: ActivityRule[];
  rankings: RankingsData | null;
  report: ReportData | null;
  requests: AccessRequest[];
  audit: AuditEntry[];
  organizationAssignments: OrganizationAssignment[];
  organizationMembers: OrganizationMember[];
  profiles: ManagedProfile[];
  profileDepartmentAssignments: Array<{ profile_id: string; department_id: string }>;
  linkableMembers: LinkableMember[];
  archiveRows: HistoricalArchiveRow[];
  archiveTotal: number;
};

const emptyData: SectionData = {
  dashboard: null,
  members: [],
  departments: [],
  transactions: [],
  transactionTotal: 0,
  rules: [],
  rankings: null,
  report: null,
  requests: [],
  audit: [],
  organizationAssignments: [],
  organizationMembers: [],
  profiles: [],
  profileDepartmentAssignments: [],
  linkableMembers: [],
  archiveRows: [],
  archiveTotal: 0,
};
const navItems: Array<{ id: HubSection; label: string; icon: typeof LayoutDashboard; managerOnly?: boolean; adminOnly?: boolean }> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "members", label: "Members", icon: Users },
  { id: "transactions", label: "Points log", icon: Activity },
  { id: "rules", label: "Point rules", icon: BookOpenCheck, managerOnly: true },
  { id: "rankings", label: "Rankings", icon: Trophy },
  { id: "reports", label: "Reports", icon: BarChart3, managerOnly: true },
  { id: "access", label: "Access requests", icon: UserPlus, adminOnly: true },
  { id: "organization", label: "Organization review", icon: Building2, adminOnly: true },
  { id: "users", label: "User access", icon: UserCog, adminOnly: true },
  { id: "archive", label: "History archive", icon: Archive, adminOnly: true },
  { id: "audit", label: "Audit log", icon: FileClock, managerOnly: true },
];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? `Request failed (${response.status}).`);
  return result as T;
}

async function getExcludedTransactions(isAdmin: boolean): Promise<ExcludedTransaction[]> {
  if (!isAdmin) return [];
  const result = await api<{ transactions: ExcludedTransaction[] }>("/api/transaction-dispositions");
  return result.transactions;
}

function attachExcludedTransactions<T extends { id: string }>(
  transactions: T[],
  excluded: ExcludedTransaction[],
): Array<T & { source_disposition?: SourceDisposition }> {
  const dispositions = new Map(excluded.map(({ id, disposition }) => [id, disposition]));
  return transactions.map((transaction) => {
    const sourceDisposition = dispositions.get(transaction.id);
    return sourceDisposition
      ? { ...transaction, source_disposition: sourceDisposition }
      : transaction;
  });
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
}

function stableRankingOrder<T extends { member_id: string; member_name: string; total_points: number }>(members: T[]) {
  return [...members].sort((first, second) =>
    Number(second.total_points) - Number(first.total_points) ||
    first.member_name.localeCompare(second.member_name, "en") ||
    first.member_id.localeCompare(second.member_id),
  );
}

function dateLabel(value: string | null) {
  if (!value) return "Date needs review";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00`);
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" }).format(parsed);
}

function csvCell(value: unknown) {
  let text = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && /^[\s]*[=+\-@]/.test(value)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const contents = [headers, ...rows.map((row) => headers.map((header) => row[header]))]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob([contents], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function DashboardShell({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [section, setSection] = useState<HubSection>("overview");
  const [data, setData] = useState<SectionData>(emptyData);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [transactionPage, setTransactionPage] = useState(0);
  const [approvalFilter, setApprovalFilter] = useState("");
  const [reviewFilter, setReviewFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [archiveQueryInput, setArchiveQueryInput] = useState("");
  const [archiveQuery, setArchiveQuery] = useState("");
  const [archiveIdentityFilter, setArchiveIdentityFilter] = useState("");
  const [archiveDispositionFilter, setArchiveDispositionFilter] = useState("");
  const [archiveFromDate, setArchiveFromDate] = useState("");
  const [archiveToDate, setArchiveToDate] = useState("");
  const [archivePage, setArchivePage] = useState(0);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [showPointForm, setShowPointForm] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const isFounder = profile.org_position === "Founder";
  const isAdmin = !isFounder && (profile.role === "admin" || profile.role === "super_admin");
  const isManager = !isFounder && (isAdmin || profile.role === "manager");
  const canManagePoints = isManager || isFounder;
  const visibleNav = useMemo(
    () => navItems.filter((item) => (!item.managerOnly || isManager) && (!item.adminOnly || isAdmin)),
    [isAdmin, isManager],
  );

  const load = useCallback(async () => {
    setBusy(true);
    setMessage("");
    setMessageIsError(false);
    try {
      if (section === "overview") {
        const [dashboard, excludedTransactions] = await Promise.all([
          api<DashboardData>("/api/dashboard"),
          getExcludedTransactions(isAdmin),
        ]);
        dashboard.reviewCount = Math.max(0, dashboard.reviewCount - excludedTransactions.length);
        setData({ ...emptyData, dashboard });
      } else if (section === "members") {
        const members = await api<Member[]>(`/api/members${search ? `?q=${encodeURIComponent(search)}` : ""}`);
        setData({ ...emptyData, members });
      } else if (section === "transactions") {
        const transactionParams = new URLSearchParams({
          limit: "100",
          offset: String(transactionPage * 100),
        });
        if (search) transactionParams.set("q", search);
        if (approvalFilter) transactionParams.set("status", approvalFilter);
        if (reviewFilter) transactionParams.set("review", reviewFilter);
        if (fromDate) transactionParams.set("from", fromDate);
        if (toDate) transactionParams.set("to", toDate);
        if (departmentFilter) transactionParams.set("department_id", departmentFilter);
        const [members, transactions, rules, departments, excludedTransactions] = await Promise.all([
          api<Member[]>("/api/members"),
          api<{ transactions: PointTransaction[]; total: number }>(`/api/transactions?${transactionParams.toString()}`),
          api<ActivityRule[]>("/api/rules"),
          api<Array<{ id: string; name: string }>>("/api/departments"),
          getExcludedTransactions(isAdmin),
        ]);
        setData({
          ...emptyData,
          members,
          transactions: attachExcludedTransactions(transactions.transactions, excludedTransactions),
          transactionTotal: transactions.total,
          rules,
          departments,
        });
      } else if (section === "rules") {
        const rules = await api<ActivityRule[]>(`/api/rules${isAdmin ? "?include_inactive=true" : ""}`);
        setData({ ...emptyData, rules });
      } else if (section === "rankings") {
        const rankings = await api<RankingsData>(`/api/rankings?month=${encodeURIComponent(month)}`);
        setData({ ...emptyData, rankings });
      } else if (section === "reports") {
        const [report, excludedTransactions] = await Promise.all([
          api<ReportData>(`/api/reports?month=${encodeURIComponent(month)}`),
          getExcludedTransactions(isAdmin),
        ]);
        const transactions = attachExcludedTransactions(report.transactions, excludedTransactions);
        const excludedReviewCount = transactions.filter((transaction) =>
          transaction.source_disposition && transaction.review_status === "needs_review",
        ).length;
        report.heldForReview = Math.max(0, report.heldForReview - excludedReviewCount);
        report.transactions = transactions;
        setData({ ...emptyData, report });
      } else if (section === "access") {
        const requests = await api<AccessRequest[]>("/api/access-requests");
        setData({ ...emptyData, requests });
      } else if (section === "organization") {
        const organization = await api<{
          assignments: OrganizationAssignment[];
          members: OrganizationMember[];
          departments: Array<{ id: string; name: string }>;
        }>("/api/organization");
        setData({
          ...emptyData,
          organizationAssignments: organization.assignments,
          organizationMembers: organization.members,
          departments: organization.departments,
        });
      } else if (section === "users") {
        const users = await api<{
          profiles: ManagedProfile[];
          assignments: Array<{ profile_id: string; department_id: string }>;
          departments: Array<{ id: string; name: string }>;
          members: LinkableMember[];
        }>("/api/admin/profiles");
        setData({
          ...emptyData,
          profiles: users.profiles,
          profileDepartmentAssignments: users.assignments,
          departments: users.departments,
          linkableMembers: users.members,
        });
      } else if (section === "archive") {
        const archiveParams = new URLSearchParams({
          limit: "100",
          offset: String(archivePage * 100),
        });
        if (archiveQuery) archiveParams.set("q", archiveQuery);
        if (archiveIdentityFilter) archiveParams.set("identity_class", archiveIdentityFilter);
        if (archiveDispositionFilter) archiveParams.set("disposition", archiveDispositionFilter);
        if (archiveFromDate) archiveParams.set("from", archiveFromDate);
        if (archiveToDate) archiveParams.set("to", archiveToDate);
        const archive = await api<{
          rows: HistoricalArchiveRow[];
          total: number;
        }>(`/api/admin/historical-archive?${archiveParams.toString()}`);
        setData({ ...emptyData, archiveRows: archive.rows, archiveTotal: archive.total });
      } else {
        const audit = await api<AuditEntry[]>("/api/audit");
        setData({ ...emptyData, audit });
      }
    } catch (loadError) {
      setMessage(loadError instanceof Error ? loadError.message : "Could not load this section.");
      setMessageIsError(true);
      return false;
    } finally {
      setBusy(false);
    }
    return true;
  }, [
    approvalFilter,
    archiveDispositionFilter,
    archiveFromDate,
    archiveIdentityFilter,
    archivePage,
    archiveQuery,
    archiveToDate,
    departmentFilter,
    fromDate,
    isAdmin,
    month,
    reviewFilter,
    search,
    section,
    toDate,
    transactionPage,
  ]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) void load();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [load]);

  async function mutate(url: string, body: unknown, success: string) {
    setMessage("");
    setMessageIsError(false);
    try {
      await api(url, { method: "POST", body: JSON.stringify(body) });
      setShowMemberForm(false);
      setShowPointForm(false);
      if (await load()) setMessage(success);
    } catch (mutationError) {
      setMessage(mutationError instanceof Error ? mutationError.message : "The update failed.");
      setMessageIsError(true);
    }
  }

  async function update(url: string, body: unknown, success: string) {
    setMessage("");
    setMessageIsError(false);
    try {
      await api(url, { method: "PATCH", body: JSON.stringify(body) });
      if (await load()) setMessage(success);
    } catch (mutationError) {
      setMessage(mutationError instanceof Error ? mutationError.message : "The update failed.");
      setMessageIsError(true);
    }
  }

  async function linkMember(profileId: string, memberId: string | null) {
    setMessage("");
    setMessageIsError(false);
    try {
      await api(`/api/admin/profiles/${profileId}/member`, { method: "PUT", body: JSON.stringify({ member_id: memberId }) });
      if (await load()) setMessage(memberId ? "Account linked to member." : "Member link removed.");
    } catch (linkError) {
      setMessage(linkError instanceof Error ? linkError.message : "The update failed.");
      setMessageIsError(true);
    }
  }

  async function signOut() {
    const { error } = await createSupabaseBrowserClient().auth.signOut();
    if (error) {
      setMessage(error.message);
      setMessageIsError(true);
      return;
    }
    router.refresh();
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(searchInput.trim());
    setTransactionPage(0);
  }

  function applyArchiveSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setArchiveQuery(archiveQueryInput.trim());
    setArchivePage(0);
  }

  async function exportArchiveCsv() {
    setMessage("");
    setMessageIsError(false);
    try {
      const rows: HistoricalArchiveRow[] = [];
      let total = 0;
      for (let offset = 0; offset === 0 || offset < total; offset += 500) {
        const params = new URLSearchParams({ limit: "500", offset: String(offset) });
        if (archiveQuery) params.set("q", archiveQuery);
        if (archiveIdentityFilter) params.set("identity_class", archiveIdentityFilter);
        if (archiveDispositionFilter) params.set("disposition", archiveDispositionFilter);
        if (archiveFromDate) params.set("from", archiveFromDate);
        if (archiveToDate) params.set("to", archiveToDate);
        const page = await api<{ rows: HistoricalArchiveRow[]; total: number }>(
          `/api/admin/historical-archive?${params.toString()}`,
        );
        rows.push(...page.rows);
        total = page.total;
        if (!page.rows.length) break;
      }
      exportCsv("solver-academy-historical-archive.csv", rows.map((row) => ({
        source_file_hash: row.source_file_hash,
        source_sheet: row.source_sheet,
        source_row: row.source_row,
        source_key: row.source_key,
        source_member_name: row.source_member_name,
        canonical_member_name: row.canonical_member_name,
        identity_class: row.identity_class,
        original_disposition: row.original_disposition,
        current_disposition: row.current_disposition,
        disposition_reason: row.disposition_reason,
        source_date_as_entered: row.source_date_as_entered,
        effective_transaction_date: row.effective_transaction_date,
        points: row.points,
        duplicate_of_source_row: row.duplicate_of_source_row,
        duplicate_of_source_key: row.duplicate_of_source_key,
        source_data: JSON.stringify(row.source_data),
      })));
    } catch (exportError) {
      setMessage(exportError instanceof Error ? exportError.message : "Could not export archived history.");
      setMessageIsError(true);
    }
  }

  function chooseSection(nextSection: HubSection) {
    setSection(nextSection);
    setTransactionPage(0);
    setArchivePage(0);
  }

  const title = visibleNav.find((item) => item.id === section)?.label ?? "Overview";

  return (
    <div className="app-shell">
      {mobileNav && <button type="button" className="sidebar-backdrop" onClick={() => setMobileNav(false)} aria-label="Close menu" tabIndex={-1} />}
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <BrandLogo className="sidebar-logo" />
          <button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button>
        </div>
        <div className="sidebar-tagline">Points &amp; Performance Hub</div>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <Fragment key={item.id}>
                {item.id === "access" && <div className="workspace-label">ADMINISTRATION</div>}
                <button className={`nav-item ${section === item.id ? "nav-item-active" : ""}`} aria-current={section === item.id ? "page" : undefined} onClick={() => { chooseSection(item.id); setMobileNav(false); }}>
                  <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>
                </button>
              </Fragment>
            );
          })}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-help"><CircleHelp size={17} /><span>Need help?</span><ChevronDown size={15} /></div>
        <div className="profile-card">
          <div className="avatar">{initials(profile.display_name)}</div>
          <div className="profile-meta"><strong>{profile.display_name}</strong><span>{profile.role === "super_admin" ? "Super Admin" : profile.role === "admin" ? "Authorized Admin" : profile.role}</span></div>
          <button className="icon-button logout-button" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={20} /></button>
          <BrandLogo className="topbar-logo" />
          <div className="breadcrumb"><span>Workspace</span><span className="breadcrumb-divider">/</span><strong>{title}</strong></div>
          <div className="topbar-actions"><span className="live-status"><span />Live data</span><button className="icon-button" aria-label="Notifications"><Bell size={18} /></button><div className="avatar avatar-top">{initials(profile.display_name)}</div></div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div><p className="eyebrow">{section === "overview" ? "YOUR TEAM AT A GLANCE" : "SOLVER ACADEMY"}</p><h1>{title}</h1><p className="heading-subtitle">{descriptionFor(section)}</p></div>
            <div className="heading-actions">
              {["rankings", "reports"].includes(section) && (
                <label className="month-picker"><CalendarDays size={16} /><input type="month" value={month} onChange={(event) => setMonth(event.target.value)} aria-label="Select month" /></label>
              )}
              {section === "members" && isAdmin && <button className="button button-primary" onClick={() => setShowMemberForm((open) => !open)}><Plus size={16} /> Add member</button>}
              {section === "transactions" && canManagePoints && <button className="button button-primary" onClick={() => setShowPointForm((open) => !open)}><Plus size={16} /> Add points</button>}
              {section === "reports" && data.report && <button className="button button-secondary" onClick={() => exportCsv(`solver-academy-${month}-report.csv`, data.report!.transactions.map((row) => ({ date: row.transaction_date, member: row.members?.name ?? row.member_name_as_entered, source_member_name: row.member_name_as_entered, activity: row.activity, points: row.points, approval: row.approval_status, review: row.review_status, source_disposition: row.source_disposition ?? "" })))}><Download size={16} /> Export CSV</button>}
              {section === "archive" && <button className="button button-secondary" onClick={() => void exportArchiveCsv()}><Download size={16} /> Export filtered archive</button>}
              <button className="button button-quiet refresh-button" onClick={() => void load()} disabled={busy}><Activity size={15} /> Refresh</button>
            </div>
          </div>

          {message && <div className={`notice ${messageIsError ? "notice-error" : "notice-success"}`} role={messageIsError ? "alert" : "status"}>{message}<button className="notice-dismiss" onClick={() => setMessage("")} aria-label="Dismiss message"><X size={16} /></button></div>}
          {(section === "members" || section === "transactions") && (
            <form className="search-bar" onSubmit={applySearch}>
              <Search size={18} />
              <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder={section === "transactions" ? "Search member, activity, notes..." : "Search members by name..."} aria-label="Search" />
              {searchInput && <button type="button" className="icon-button" onClick={() => { setSearchInput(""); setSearch(""); }} aria-label="Clear search"><X size={15} /></button>}
              <button className="button button-secondary search-submit" type="submit"><SlidersHorizontal size={15} /> Search</button>
            </form>
          )}
          {section === "archive" && (
            <form className="search-bar" onSubmit={applyArchiveSearch}>
              <Search size={18} />
              <input value={archiveQueryInput} onChange={(event) => setArchiveQueryInput(event.target.value)} placeholder="Search source names, activities, or details..." aria-label="Search archive" />
              {archiveQueryInput && <button type="button" className="icon-button" onClick={() => { setArchiveQueryInput(""); setArchiveQuery(""); setArchivePage(0); }} aria-label="Clear archive search"><X size={15} /></button>}
              <button className="button button-secondary search-submit" type="submit"><SlidersHorizontal size={15} /> Search</button>
            </form>
          )}
          {section === "transactions" && (
            <div className="transaction-filters">
              <label>Approval<select value={approvalFilter} onChange={(event) => { setApprovalFilter(event.target.value); setTransactionPage(0); }}><option value="">All statuses</option><option value="Approved">Approved</option><option value="Pending">Pending</option><option value="Rejected">Rejected</option></select></label>
              <label>Data quality<select value={reviewFilter} onChange={(event) => { setReviewFilter(event.target.value); setTransactionPage(0); }}><option value="">All records</option><option value="needs_review">Needs review</option><option value="clear">Clear</option><option value="resolved">Resolved</option></select></label>
              <label>Department<select value={departmentFilter} onChange={(event) => { setDepartmentFilter(event.target.value); setTransactionPage(0); }}><option value="">All departments</option>{data.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              <label>From<input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setTransactionPage(0); }} /></label>
              <label>To<input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setTransactionPage(0); }} /></label>
            </div>
          )}
          {section === "archive" && (
            <div className="transaction-filters">
              <label>Identity<select value={archiveIdentityFilter} onChange={(event) => { setArchiveIdentityFilter(event.target.value); setArchivePage(0); }}><option value="">All identities</option><option value="active">Active roster</option><option value="former">Former member</option><option value="unapproved">Unapproved</option><option value="unresolved">Unresolved</option></select></label>
              <label>Disposition<select value={archiveDispositionFilter} onChange={(event) => { setArchiveDispositionFilter(event.target.value); setArchivePage(0); }}><option value="">All dispositions</option><option value="scoreable">Scoreable</option><option value="duplicate_excluded">Duplicate excluded</option><option value="former_member_excluded">Former member excluded</option><option value="unapproved_identity_excluded">Unapproved identity excluded</option><option value="incomplete_excluded">Incomplete</option><option value="placeholder_excluded">Placeholder</option><option value="administrator_review">Administrator review</option></select></label>
              <label>From<input type="date" value={archiveFromDate} onChange={(event) => { setArchiveFromDate(event.target.value); setArchivePage(0); }} /></label>
              <label>To<input type="date" value={archiveToDate} onChange={(event) => { setArchiveToDate(event.target.value); setArchivePage(0); }} /></label>
            </div>
          )}

          {busy ? <LoadingState /> : (
            <>
                      {section === "overview" && <OverviewView data={data.dashboard} role={profile.role} onGo={setSection} />}
              {section === "members" && <MembersView members={data.members} canManage={isAdmin} showForm={showMemberForm} onSubmit={(body) => void mutate("/api/members", body, "Member added.")} onUpdate={update} />}
              {section === "transactions" && <TransactionsView data={data} role={profile.role} isFounder={isFounder} page={transactionPage} onPageChange={setTransactionPage} showForm={showPointForm} onSubmit={(body) => void mutate("/api/transactions", body, "Point transaction added.")} onUpdate={update} />}
              {section === "rules" && <RulesView rules={data.rules} canManage={isAdmin} onCreate={(body) => void mutate("/api/rules", body, "Point rule saved.")} onUpdate={update} />}
              {section === "rankings" && <RankingsView data={data.rankings} month={month} />}
              {section === "reports" && <ReportsView data={data.report} />}
              {section === "access" && <AccessView requests={data.requests} onReview={(id, status) => void update(`/api/access-requests/${id}`, { status }, status === "approved" ? "Invitation sent." : "Request declined.")} />}
              {section === "organization" && <OrganizationView assignments={data.organizationAssignments} members={data.organizationMembers} departments={data.departments} onConfirm={(id, memberId) => void update(`/api/organization/${id}`, { matched_member_id: memberId }, "Official identity confirmed and assignment applied.")} />}
              {section === "users" && <UserAccessView profiles={data.profiles} assignments={data.profileDepartmentAssignments} departments={data.departments} isSuperAdmin={profile.role === "super_admin"} onUpdate={(id, body) => void update(`/api/admin/profiles/${id}`, body, "Account permissions updated.")} members={data.linkableMembers} onLink={(id, memberId) => void linkMember(id, memberId)} />}
              {section === "archive" && <HistoricalArchiveView rows={data.archiveRows} total={data.archiveTotal} page={archivePage} onPageChange={setArchivePage} />}
              {section === "audit" && <AuditView entries={data.audit} />}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function descriptionFor(section: HubSection) {
  const descriptions: Record<HubSection, string> = {
    overview: "A thoughtful snapshot of momentum, contribution, and what needs attention.",
    members: "The people and departments behind the work.",
    transactions: "Every approved point, activity, and review item in one place.",
    rules: "Keep scoring guidance clear and consistent for the whole team.",
    rankings: "Recognition earned from approved, reviewed activity — never imported symbolic points.",
    reports: "A clear monthly view of points, departments, activities, and data quality.",
    access: "Review requests before sending an invitation to the workspace.",
    organization: "Review the official roster and confirm uncertain workbook identities before applying assignments.",
    users: "Grant the minimum account role and department scope required for each person.",
    archive: "Search and export original workbook rows, their dispositions, and source details.",
    audit: "A time-stamped record of changes made across the hub.",
  };
  return descriptions[section];
}

function LoadingState() {
  return <div className="loading-card"><span className="spinner" /><span>Loading your workspace...</span></div>;
}

function OverviewView({ data, role, onGo }: { data: DashboardData | null; role: AppRole; onGo: (section: HubSection) => void }) {
  if (!data) return <EmptyState title="No dashboard data yet" text="Add approved transactions or import the workbook to see performance here." />;
  const leader = stableRankingOrder(data.topMembers)[0];
  return (
    <>
      <section className="welcome-banner">
        <div className="banner-copy"><span className="banner-chip"><BookOpenCheck size={14} /> TEAM MOMENTUM</span><h2>Every contribution<br />moves us forward.</h2><p>Celebrate consistent effort and make good work visible.</p><button className="button button-white" onClick={() => onGo("rankings")}>View the leaderboard <ArrowUpRight size={16} /></button></div>
        <div className="banner-art" aria-hidden="true"><NeuralLines className="banner-neural" /><div className="banner-trophy"><Trophy size={38} /></div><div className="float-card float-card-one"><span className="float-star">✦</span><strong>{leader?.member_name ?? "Your team"}</strong><small>Leading the way</small></div><div className="float-card float-card-two"><span className="float-dot" /><strong>{data.monthlyTopThree.length} standout contributors</strong></div></div>
      </section>

      <div className="section-title-row"><div><h2>Team pulse</h2><p>Verified performance across the academy</p></div><span className="updated-note"><span /> Updated live</span></div>
      <section className="stat-grid">
        <StatCard label="Total contributions" value={data.transactionCount.toLocaleString()} detail="Recorded point activities" icon={<Activity size={18} />} tone="lavender" />
        <StatCard label="Review queue" value={(data.reviewCount + data.memberReviewCount).toLocaleString()} detail={data.reviewCount ? `${data.reviewCount} transactions · ${data.memberReviewCount} members` : `${data.memberReviewCount} members need review`} icon={<FileClock size={18} />} tone="amber" />
        <StatCard label="Current leader" value={leader?.member_name ?? "—"} detail={leader ? `${Number(leader.total_points).toLocaleString()} approved points` : "No scored activity yet"} icon={<Trophy size={18} />} tone="mint" />
        <StatCard label="Monthly standouts" value={String(data.monthlyTopThree.length).padStart(2, "0")} detail="Top three for this month" icon={<CalendarDays size={18} />} tone="blue" />
      </section>

      <section className="content-grid">
        <div className="panel leaderboard-panel">
          <div className="panel-heading"><div><span className="panel-icon panel-icon-violet"><Trophy size={17} /></span><div><h3>Leaderboard</h3><p>All-time verified points</p></div></div><button className="text-button" onClick={() => onGo("rankings")}>Full ranking <ArrowUpRight size={14} /></button></div>
          <div className="leader-list">
            {stableRankingOrder(data.topMembers).filter((member) => member.overall_rank <= 5).map((member, index) => <LeaderRow key={member.member_id} member={member} index={index} />)}
            {!data.topMembers.length && <EmptyState title="No rankings yet" text="Scored activity will appear here." />}
          </div>
        </div>
        <div className="panel monthly-panel">
          <div className="panel-heading"><div><span className="panel-icon panel-icon-gold"><Trophy size={17} /></span><div><h3>This month&apos;s top 3</h3><p>Approved and reviewed points</p></div></div><CalendarDays size={17} className="muted-icon" /></div>
          {data.monthlyTopThree.length ? stableRankingOrder(data.monthlyTopThree).map((member) => <PodiumRow key={member.member_id} member={member} />) : <EmptyState title="A fresh start" text="Reviewed activity will shape this month's top three." />}
          {role !== "member" && <button className="button button-secondary button-full" onClick={() => onGo("reports")}><FileText size={15} /> Explore monthly report</button>}
        </div>
      </section>
      <section className="panel manager-leaderboard">
        <div className="panel-heading"><div><span className="panel-icon panel-icon-gold"><ShieldCheck size={17} /></span><div><h3>Team leads</h3><p>Ranked separately using reviewed manager transactions</p></div></div><button className="text-button" onClick={() => onGo("rankings")}>Full ranking <ArrowUpRight size={14} /></button></div>
        <div className="manager-row-grid">
          <div>{stableRankingOrder(data.topManagers).filter((manager) => manager.overall_rank <= 3).map((manager, index) => <LeaderRow key={manager.member_id} member={manager} index={index} />)}{!data.topManagers.length && <p className="muted">No managers have scored activity yet.</p>}</div>
          <div className="manager-monthly"><strong>This month&apos;s managers Top 3</strong>{data.monthlyManagersTopThree.length ? stableRankingOrder(data.monthlyManagersTopThree).map((manager) => <PodiumRow key={manager.member_id} member={manager} />) : <p className="muted">No reviewed manager points for this month.</p>}</div>
        </div>
      </section>
    </>
  );
}

function StatCard({ label, value, detail, icon, tone }: { label: string; value: string; detail: string; icon: ReactNode; tone: string }) {
  return <article className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><span className="stat-label">{label}</span><strong className="stat-value">{value}</strong><span className="stat-detail">{detail}</span></article>;
}

function LeaderRow({ member, index }: { member: DashboardData["topMembers"][number]; index: number }) {
  return <div className="leader-row"><span className={`rank-badge rank-${Math.min(member.overall_rank, 3)}`}>{String(member.overall_rank).padStart(2, "0")}</span><div className={`avatar member-avatar avatar-color-${index % 4}`}>{initials(member.member_name)}</div><div className="leader-meta"><strong>{member.member_name}</strong><span>{member.department ?? "Department unassigned"}</span></div><div className="leader-points">{Number(member.total_points).toLocaleString()}<small>pts</small></div></div>;
}

function PodiumRow({ member }: { member: DashboardData["monthlyTopThree"][number] }) {
  return <div className={`podium-row podium-${Math.min(member.month_rank, 3)}`}><div className="podium-number">{member.month_rank}</div><div className="podium-avatar">{initials(member.member_name)}</div><div className="podium-meta"><strong>{member.member_name}</strong><span>{member.department ?? "Department unassigned"}</span></div><strong className="podium-score">{Number(member.total_points).toLocaleString()}<small> pts</small></strong></div>;
}

function MembersView({ members, canManage, showForm, onSubmit, onUpdate }: { members: Member[]; canManage: boolean; showForm: boolean; onSubmit: (body: unknown) => void; onUpdate: (url: string, body: unknown, success: string) => void }) {
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [departmentError, setDepartmentError] = useState("");
  useEffect(() => {
    void api<Array<{ id: string; name: string }>>("/api/departments")
      .then(setDepartments)
      .catch((error: unknown) => setDepartmentError(error instanceof Error ? error.message : "Could not load departments."));
  }, []);
  return (
    <>
      {showForm && canManage && <form className="panel inline-form" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); onSubmit({ name: form.get("name"), department_id: form.get("department_id") || null, org_position: form.get("org_position") || null }); }}><div className="form-grid"><label>Member name<input name="name" required minLength={2} maxLength={100} /></label><label>Department<select name="department_id" defaultValue=""><option value="">Unassigned</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Position<input name="org_position" maxLength={80} placeholder="Member, Head..." /></label></div>{departmentError && <p className="form-error" role="alert">{departmentError}</p>}<button className="button button-primary">Save member</button></form>}
      <div className="panel table-panel"><div className="table-heading"><div><h3>People directory</h3><p>{members.length} records · points are recalculated from approved transactions</p></div><span className="pill pill-neutral"><Users size={14} /> Members</span></div>
        {members.length ? <div className="table-scroll"><table><thead><tr><th>Member</th><th>Department</th><th>Position</th><th>Points</th><th>Rank</th><th>Status</th>{canManage && <th>Manage</th>}</tr></thead><tbody>{members.map((member) => <MemberTableRow key={member.id} member={member} canManage={canManage} departments={departments} onUpdate={onUpdate} />)}</tbody></table></div> : <EmptyState title="No members found" text="Try a different search or add your first member." />}</div>
    </>
  );
}

function MemberTableRow({ member, canManage, departments, onUpdate }: { member: Member; canManage: boolean; departments: Array<{ id: string; name: string }>; onUpdate: (url: string, body: unknown, success: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [history, setHistory] = useState<PointTransaction[] | null>(null);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyError, setHistoryError] = useState("");

  async function loadHistory(offset: number) {
    setHistoryBusy(true);
    try {
      const result = await api<{ transactions: PointTransaction[]; total: number; offset: number }>(
        `/api/transactions?member_id=${encodeURIComponent(member.id)}&limit=100&offset=${offset}`,
      );
      setHistory(result.transactions);
      setHistoryTotal(result.total);
      setHistoryOffset(result.offset);
      setHistoryError("");
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not load member history.");
    } finally {
      setHistoryBusy(false);
    }
  }

  function toggleHistory() {
    if (history) {
      setHistory(null);
      setHistoryError("");
      return;
    }
    void loadHistory(0);
  }

  return <>
    <tr>
      <td><div className="table-person"><div className="avatar member-avatar">{initials(member.name)}</div><div><strong>{member.name}</strong><small>{member.normalized_name}</small></div></div></td>
      <td>{editing ? <select defaultValue={member.department_id ?? ""} id={`dept-${member.id}`}><option value="">Unassigned</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select> : member.department ?? "—"}</td>
      <td>{editing ? <input id={`position-${member.id}`} defaultValue={member.org_position ?? ""} aria-label="Position" /> : member.org_position ?? "Needs role review"}</td>
      <td className="points-cell">{Number(member.total_points ?? 0).toLocaleString()}</td>
      <td><span className="rank-inline">#{member.overall_rank ?? "—"}</span></td>
      <td>{editing ? <select id={`status-${member.id}`} defaultValue={member.status} aria-label="Member status"><option value="active">active</option><option value="inactive">inactive</option><option value="needs_review">needs review</option></select> : <StatusPill value={member.status} />}</td>
      {canManage && <td>{editing ? <div className="row-actions"><button className="text-button" onClick={() => { const department = document.getElementById(`dept-${member.id}`) as HTMLSelectElement | null; const position = document.getElementById(`position-${member.id}`) as HTMLInputElement | null; const status = document.getElementById(`status-${member.id}`) as HTMLSelectElement | null; onUpdate(`/api/members/${member.id}`, { department_id: department?.value || null, org_position: position?.value || null, status: status?.value }, "Member updated."); setEditing(false); }}>Save</button><button className="text-button muted-text" onClick={() => setEditing(false)}>Cancel</button></div> : <div className="row-actions"><button className="text-button" onClick={toggleHistory}>{history ? "Hide history" : "History"}</button><button className="text-button" onClick={() => setEditing(true)}>Edit</button></div>}</td>}
    </tr>
    {canManage && history && <tr><td colSpan={7}>
      <strong>Member history · {historyTotal} transactions</strong>
      {historyBusy ? <p>Loading transaction history...</p> : history.length ? <ul>{history.map((item) => <li key={item.id}>{dateLabel(item.transaction_date)} · {item.activity ?? "Activity missing"} · {item.points ?? "—"} pts · {item.approval_status ?? "Approval missing"} · {item.review_status}</li>)}</ul> : <p>No transactions are visible for this member in your authorized scope.</p>}
      {historyTotal > 100 && <div className="table-pagination"><span>Showing {historyOffset + 1}–{Math.min(historyOffset + history.length, historyTotal)} of {historyTotal}</span><div><button className="button button-secondary" disabled={historyBusy || historyOffset === 0} onClick={() => void loadHistory(Math.max(0, historyOffset - 100))}>Previous</button><button className="button button-secondary" disabled={historyBusy || historyOffset + 100 >= historyTotal} onClick={() => void loadHistory(historyOffset + 100)}>Next</button></div></div>}
    </td></tr>}
    {canManage && historyError && <tr><td colSpan={7} role="alert">{historyError}</td></tr>}
  </>;
}

function RulesView({ rules, canManage, onCreate, onUpdate }: { rules: ActivityRule[]; canManage: boolean; onCreate: (body: unknown) => void; onUpdate: (url: string, body: unknown, success: string) => void }) {
  const [editing, setEditing] = useState<ActivityRule | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [category, setCategory] = useState("");
  const [activity, setActivity] = useState("");
  const [points, setPoints] = useState("");

  function startEditing(rule: ActivityRule) {
    setEditing(rule);
    setCategory(rule.category);
    setActivity(rule.activity);
    setPoints(String(rule.points));
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setCategory("");
    setActivity("");
    setPoints("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = { category, activity, points: Number(points) };
    if (editing) onUpdate(`/api/rules/${editing.id}`, body, "Point rule updated.");
    else onCreate(body);
    closeForm();
  }

  return (
    <>
      <div className="table-heading rules-heading"><div><h3>Scoring guide</h3><p>New transactions preserve awarded values even when rules change.</p></div>
        {canManage && <button className="button button-primary" onClick={() => { if (showForm) closeForm(); else setShowForm(true); }}><Plus size={15} /> Add rule</button>}
      </div>
      {showForm && canManage && <form className="panel inline-form" onSubmit={submit}><div className="form-grid"><label>Category<input required maxLength={60} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Member, Manager, Both" /></label><label>Activity<input required maxLength={250} value={activity} onChange={(event) => setActivity(event.target.value)} /></label><label>Points<input type="number" step="0.01" min="-100000" max="100000" required value={points} onChange={(event) => setPoints(event.target.value)} /></label></div><div className="row-actions"><button className="button button-primary">{editing ? "Save changes" : "Create rule"}</button><button type="button" className="button button-secondary" onClick={closeForm}>Cancel</button></div></form>}
      <div className="panel table-panel"><div className="table-scroll"><table><thead><tr><th>Category</th><th>Activity</th><th>Points</th><th>Status</th>{canManage && <th>Manage</th>}</tr></thead><tbody>{rules.map((rule) => <tr key={rule.id}><td><span className="pill pill-neutral">{rule.category}</span></td><td dir="auto">{rule.activity}</td><td className={Number(rule.points) < 0 ? "negative-points" : "points-cell"}>{Number(rule.points) > 0 ? "+" : ""}{rule.points}</td><td><StatusPill value={rule.active ? "active" : "inactive"} /></td>{canManage && <td><button className="text-button" onClick={() => startEditing(rule)}>Edit</button>{rule.active && <button className="text-button danger-text" onClick={() => onUpdate(`/api/rules/${rule.id}`, { active: false }, "Point rule archived.")}>Archive</button>}</td>}</tr>)}</tbody></table>{!rules.length && <EmptyState title="No point rules" text="Add a rule or import the workbook scoring guide." />}</div></div>
    </>
  );
}

function TransactionsView({ data, role, isFounder, page, onPageChange, showForm, onSubmit, onUpdate }: { data: SectionData; role: AppRole; isFounder: boolean; page: number; onPageChange: (page: number) => void; showForm: boolean; onSubmit: (body: unknown) => void; onUpdate: (url: string, body: unknown, success: string) => void }) {
  const [selectedRule, setSelectedRule] = useState("");
  const [activityText, setActivityText] = useState("");
  const [points, setPoints] = useState("");
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkError, setBulkError] = useState("");
  const isAdmin = !isFounder && (role === "admin" || role === "super_admin");
  const canManage = isFounder || isAdmin || role === "manager";
  const awardableMembers = data.members.filter((member) =>
    member.status === "active" &&
    (!isFounder || ["President", "Vice President"].includes(member.org_position ?? "")),
  );
  function submitTransactionForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (!bulkMode) {
      onSubmit({
        member_id: form.get("member_id"),
        activity: activityText,
        activity_type: form.get("activity_type") || null,
        points: Number(points),
        transaction_date: form.get("transaction_date"),
        approval_status: form.get("approval_status"),
        notes: form.get("notes") || null,
      });
      return;
    }

    const lines = bulkText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length || lines.length > 100) {
      setBulkError("Enter between 1 and 100 transaction rows.");
      return;
    }
    const transactions = [];
    for (const [index, line] of lines.entries()) {
      const [name, activity, rawPoints, date, status, ...noteParts] = line.split("|").map((part) => part.trim());
      const member = awardableMembers.find((item) => item.name.normalize("NFKC").toLocaleLowerCase("en-US") === name?.normalize("NFKC").toLocaleLowerCase("en-US"));
      const amount = Number(rawPoints);
      if (!member || member.status !== "active" || !activity || !Number.isFinite(amount) ||
        !date || !["Approved", "Pending"].includes(status ?? "")) {
        setBulkError(`Row ${index + 1} needs an exact active member name, activity, numeric points, date, and approval status.`);
        return;
      }
      transactions.push({
        member_id: member.id,
        activity,
        points: amount,
        transaction_date: date,
        approval_status: status,
        notes: noteParts.join(" | ") || null,
      });
    }
    setBulkError("");
    onSubmit({ transactions });
  }
  return (
    <>
      {showForm && canManage && <form className="panel inline-form" onSubmit={submitTransactionForm}>
        <div className="row-actions"><strong>{bulkMode ? "Bulk points entry" : "Single points entry"}</strong><button type="button" className="text-button" onClick={() => { setBulkMode((mode) => !mode); setBulkError(""); }}>{bulkMode ? "Switch to single entry" : "Switch to bulk entry"}</button></div>
        {bulkMode
          ? <label>One transaction per line: member name | activity | points | YYYY-MM-DD | Approved or Pending | optional notes<textarea rows={8} value={bulkText} onChange={(event) => setBulkText(event.target.value)} placeholder={"Member name | Activity | 5 | 2026-12-01 | Pending | Evidence"} /></label>
          : <div className="form-grid"><label>Member<select name="member_id" required defaultValue=""><option value="" disabled>Select member</option>{awardableMembers.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select></label><label>Activity rule<select value={selectedRule} onChange={(event) => { setSelectedRule(event.target.value); const rule = data.rules.find((item) => item.id === event.target.value); if (rule) { setPoints(String(rule.points)); setActivityText(rule.activity); } }}><option value="">Choose a rule or enter activity below</option>{data.rules.map((rule) => <option key={rule.id} value={rule.id}>{rule.activity} ({rule.points > 0 ? "+" : ""}{rule.points})</option>)}</select></label><label>Activity<input name="activity" required maxLength={250} value={activityText} onChange={(event) => { setActivityText(event.target.value); setSelectedRule(""); }} /></label><label>Activity type<input name="activity_type" maxLength={120} /></label><label>Points<input type="number" step="0.01" min="-100000" max="100000" value={points} onChange={(event) => setPoints(event.target.value)} required /></label><label>Date<input name="transaction_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></label><label>Approval<select name="approval_status" defaultValue="Approved"><option>Approved</option><option>Pending</option></select></label><label>Notes<input name="notes" maxLength={1000} /></label></div>}
        {bulkError && <p className="form-error" role="alert">{bulkError}</p>}
        <button className="button button-primary">{bulkMode ? "Save bulk transactions" : "Save transaction"}</button>
      </form>}
      <div className="panel table-panel"><div className="table-heading"><div><h3>Points log</h3><p>{data.transactionTotal} records · imported source entries remain preserved for audit</p></div><div className="table-heading-actions"><span className="pill pill-neutral"><FileClock size={14} /> {data.transactions.filter((item) => item.review_status === "needs_review" && !item.source_disposition).length} to review on this page</span><button className="icon-button" onClick={() => exportCsv(`solver-academy-points-log-page-${page + 1}.csv`, data.transactions.map((row) => ({ date: row.transaction_date, member: data.members.find((member) => member.id === row.member_id)?.name ?? row.member_name_as_entered, source_member_name: row.member_name_as_entered, activity: row.activity, points: row.points, approval: row.approval_status, review: row.source_disposition ?? row.review_status })))} title="Export current page"><Download size={17} /></button></div></div>
        {data.transactions.length ? <div className="table-scroll"><table><thead><tr><th>Date</th><th>Member</th><th>Activity</th><th>Points</th><th>Approval</th><th>Data check</th>{canManage && <th>Action</th>}</tr></thead><tbody>{data.transactions.map((transaction) => <TransactionRow key={transaction.id} transaction={transaction} members={data.members} isAdmin={isAdmin} isFounder={isFounder} canManage={canManage} onUpdate={onUpdate} />)}</tbody></table><div className="table-pagination"><span>Showing {page * 100 + 1}–{Math.min((page + 1) * 100, data.transactionTotal)} of {data.transactionTotal}</span><div><button className="button button-secondary" disabled={page === 0} onClick={() => onPageChange(page - 1)}>Previous</button><button className="button button-secondary" disabled={(page + 1) * 100 >= data.transactionTotal} onClick={() => onPageChange(page + 1)}>Next</button></div></div></div> : <EmptyState title="No transactions found" text="Point activities will appear here when recorded." />}</div>
    </>
  );
}

function TransactionRow({ transaction, members, isAdmin, isFounder, canManage, onUpdate }: { transaction: TransactionRowData; members: Member[]; isAdmin: boolean; isFounder: boolean; canManage: boolean; onUpdate: (url: string, body: unknown, success: string) => void }) {
  const canonicalMember = members.find((member) => member.id === transaction.member_id);
  const canManageThisTransaction = canManage &&
    (!isFounder || ["President", "Vice President"].includes(canonicalMember?.org_position ?? ""));
  const [memberId, setMemberId] = useState(transaction.member_id ?? "");
  const [date, setDate] = useState(transaction.transaction_date ?? "");
  const [points, setPoints] = useState(transaction.points === null ? "" : String(transaction.points));
  const [activity, setActivity] = useState(transaction.activity ?? "");
  const [approvalStatus, setApprovalStatus] = useState(transaction.approval_status ?? "Pending");
  const action = transaction.review_status === "needs_review" && isAdmin && !transaction.source_disposition ? (
    <details className="review-control">
      <summary>Resolve</summary>
      <div className="review-popover">
        <label>Match member
          <select value={memberId} onChange={(event) => setMemberId(event.target.value)}>
            <option value="">Select identity</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
          </select>
        </label>
        <label>Verified date
          <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label>Verified points
          <input type="number" step="0.01" value={points} onChange={(event) => setPoints(event.target.value)} />
        </label>
        <label>Verified activity
          <input value={activity} maxLength={250} onChange={(event) => setActivity(event.target.value)} />
        </label>
        <label>Approval status
          <select value={approvalStatus} onChange={(event) => setApprovalStatus(event.target.value)}>
            <option>Approved</option><option>Pending</option><option>Rejected</option>
          </select>
        </label>
        <button
          className="button button-primary button-small"
          disabled={!memberId || !date || points === "" || !activity.trim()}
          onClick={() => onUpdate(
            `/api/transactions/${transaction.id}`,
            { member_id: memberId, transaction_date: date, points: Number(points), activity: activity.trim(), approval_status: approvalStatus, review_status: "resolved", review_reason: null },
            "Transaction reviewed and resolved.",
          )}
        >
          Confirm match
        </button>
      </div>
    </details>
  ) : canManageThisTransaction && transaction.approval_status?.toLowerCase() !== "approved" && transaction.review_status !== "needs_review" ? (
    <div className="row-actions">
      <button className="text-button approve-text" onClick={() => onUpdate(`/api/transactions/${transaction.id}`, { approval_status: "Approved" }, "Transaction approved.")}>Approve</button>
      <button className="text-button danger-text" onClick={() => onUpdate(`/api/transactions/${transaction.id}`, { approval_status: "Rejected" }, "Transaction rejected.")}>Reject</button>
    </div>
  ) : isAdmin && transaction.approval_status?.toLowerCase() === "approved" && transaction.review_status !== "needs_review" ? (
    <button className="text-button danger-text" onClick={() => {
      const name = canonicalMember?.name ?? transaction.member_name_as_entered;
      if (window.confirm(`Cancel ${transaction.points ?? 0} points for ${name}? They will no longer count. You can restore them with Approve.`)) {
        onUpdate(`/api/transactions/${transaction.id}`, { approval_status: "Rejected" }, "Points cancelled.");
      }
    }}>Cancel</button>
  ) : "—";

  return (
    <tr className={transaction.review_status === "needs_review" && !transaction.source_disposition ? "row-review" : ""}>
      <td className="date-cell">{dateLabel(transaction.transaction_date)}</td>
      <td><strong>{canonicalMember?.name ?? transaction.member_name_as_entered ?? "Name missing"}</strong>{canonicalMember && transaction.member_name_as_entered && canonicalMember.name !== transaction.member_name_as_entered && <small className="cell-note">Source: {transaction.member_name_as_entered}</small>}</td>
      <td>
        <span className="activity-name">{transaction.activity || "Activity missing"}</span>
        {transaction.notes && <small className="cell-note">{transaction.notes}</small>}
      </td>
      <td className={Number(transaction.points) < 0 ? "negative-points" : "points-cell"}>
        {transaction.points === null ? "—" : `${Number(transaction.points) > 0 ? "+" : ""}${Number(transaction.points)}`}
      </td>
      <td><StatusPill value={transaction.approval_status ?? "Missing"} /></td>
      <td>
        {transaction.source_disposition === "former_member_excluded"
          ? <span className="pill pill-neutral">Former member · excluded</span>
          : transaction.source_disposition === "unapproved_identity_excluded"
            ? <span className="pill pill-neutral">Not on active roster · excluded</span>
            : transaction.review_status === "needs_review"
          ? <span className="pill pill-warning" title={transaction.review_reason ?? ""}><CircleHelp size={13} /> Review</span>
          : <span className="pill pill-clear"><ShieldCheck size={13} /> Clear</span>}
      </td>
      {canManage && <td>{action}</td>}
    </tr>
  );
}

function RankingsView({ data, month }: { data: RankingsData | null; month: string }) {
  if (!data) return <EmptyState title="No ranking data" text="Select a month to view verified activity." />;
  const dateTitle = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00`));
  return (
    <>
      <section className="rankings-layout">
        <section className="panel ranking-feature">
          <NeuralLines className="ranking-feature-art" />
          <div className="ranking-feature-icon"><Trophy size={25} /></div>
          <p className="eyebrow">{dateTitle.toUpperCase()} RANKINGS</p>
          <h2>Progress worth<br />celebrating.</h2>
          <p>Members and department leads are ranked separately. Only approved, identified, reviewed transactions count; symbolic leadership values never enter competition.</p>
          <span className="ranking-feature-foot"><ShieldCheck size={15} /> Independently recalculated</span>
        </section>
        <section className="panel ranking-list-panel">
          <div className="panel-heading">
            <div><h3>Members · Monthly Top 3</h3><p>Points awarded during the selected month</p></div>
            <Trophy size={17} className="muted-icon" />
          </div>
          {data.monthlyMembers.length
            ? stableRankingOrder(data.monthlyMembers).map((member) => <PodiumRow key={member.member_id} member={member} />)
            : <EmptyState title="No scored member points" text="Approved activity will appear after administrator review." />}
          <div className="panel-divider" />
          <div className="panel-heading">
            <div><h3>Managers · Monthly Top 3</h3><p>Department leads and leadership positions</p></div>
          </div>
          {data.monthlyManagers.length
            ? stableRankingOrder(data.monthlyManagers).map((member) => <PodiumRow key={member.member_id} member={member} />)
            : <EmptyState title="No manager points this month" text="Reviewed manager activity will appear here." />}
        </section>
      </section>
      <section className="ranking-lists-grid">
        <div className="panel ranking-list-panel">
          <div className="panel-heading">
            <div><h3>Member all-time leaderboard</h3><p>Approved, reviewed member transactions</p></div>
          </div>
          {stableRankingOrder(data.allTimeMembers).map((member, index) => <LeaderRow key={member.member_id} member={member} index={index} />)}
        </div>
        <div className="panel ranking-list-panel">
          <div className="panel-heading">
            <div><h3>Manager all-time leaderboard</h3><p>Approved, reviewed manager transactions</p></div>
          </div>
          {stableRankingOrder(data.allTimeManagers).map((member, index) => <LeaderRow key={member.member_id} member={member} index={index} />)}
        </div>
      </section>
    </>
  );
}

function ReportsView({ data }: { data: ReportData | null }) {
  if (!data) return <EmptyState title="No report data" text="Select a month to build a report." />;
  const maxDepartment = Math.max(1, ...data.departmentTotals.map((item) => item.points));
  return (
    <>
      <section className="stat-grid report-stats">
        <StatCard label="Points this month" value={data.totalPoints.toLocaleString()} detail="Approved and reviewed only" icon={<Trophy size={18} />} tone="lavender" />
        <StatCard label="Transactions" value={data.totalTransactions.toLocaleString()} detail={`${data.scoredTransactions} included in score`} icon={<Activity size={18} />} tone="mint" />
        <StatCard label="Held for review" value={data.heldForReview.toLocaleString()} detail="Excluded until resolved" icon={<FileClock size={18} />} tone="amber" />
        <StatCard label="Departments" value={data.departmentTotals.length.toLocaleString()} detail="With scored activity" icon={<Users size={18} />} tone="blue" />
      </section>
      <section className="report-grid">
        <div className="panel">
          <div className="panel-heading">
            <div><h3>Points by department</h3><p>Monthly approved activity</p></div>
            <BarChart3 size={18} className="muted-icon" />
          </div>
          {data.departmentTotals.length
            ? data.departmentTotals.map((item) => (
              <div className="bar-row" key={item.department}>
                <div><span>{item.department}</span><strong>{item.points.toLocaleString()}</strong></div>
                <div className="bar-track"><span style={{ width: `${Math.min(100, Math.max(5, (item.points / maxDepartment) * 100))}%` }} /></div>
              </div>
            ))
            : <EmptyState title="No department totals" text="There is no scored activity for this month." />}
        </div>
        <div className="panel report-top">
          <div className="panel-heading">
            <div><h3>Monthly member standouts</h3><p>Top three verified contributors</p></div>
            <Trophy size={18} className="muted-icon" />
          </div>
          {data.monthlyTopThree.length
            ? stableRankingOrder(data.monthlyTopThree).map((member) => <PodiumRow key={member.member_id} member={member} />)
            : <EmptyState title="No member ranking" text="The top three will appear as activity is approved." />}
          <div className="panel-divider" />
          <div className="panel-heading"><div><h3>Monthly manager standouts</h3><p>Leads and leadership positions</p></div></div>
          {data.monthlyManagersTopThree.length
            ? stableRankingOrder(data.monthlyManagersTopThree).map((manager) => <PodiumRow key={manager.member_id} member={manager} />)
            : <p className="muted">No manager points this month.</p>}
          <div className="panel-divider" />
          <div className="panel-heading"><div><h3>Top activities</h3><p>By points awarded this month</p></div></div>
          {data.activityTotals.slice(0, 6).map((item) => (
            <div className="activity-total" key={item.activity}><span>{item.activity}</span><strong>{item.points.toLocaleString()} pts</strong></div>
          ))}
        </div>
      </section>
      <div className="report-footnote"><ShieldCheck size={15} /> This report excludes unapproved, unresolved, and invalidly dated transactions. Original imported values remain stored for audit.</div>
    </>
  );
}

function AccessView({ requests, onReview }: { requests: AccessRequest[]; onReview: (id: string, status: "approved" | "rejected") => void }) {
  return <div className="panel table-panel"><div className="table-heading"><div><h3>Access requests</h3><p>Approving a request sends a sign-in invitation to the submitted email.</p></div><span className="pill pill-neutral"><UserPlus size={14} /> {requests.filter((request) => request.status === "pending").length} pending</span></div>{requests.length ? <div className="table-scroll"><table><thead><tr><th>Applicant</th><th>Department</th><th>Requested access</th><th>Submitted</th><th>Status</th><th>Decision</th></tr></thead><tbody>{requests.map((request) => <tr key={request.id}><td><div className="table-person"><div className="avatar member-avatar">{initials(request.full_name)}</div><div><strong>{request.full_name}</strong><small>{request.email}</small>{request.message && <small>{request.message}</small>}</div></div></td><td>{request.department || "—"}</td><td>{request.requested_role}</td><td>{dateLabel(request.created_at)}</td><td><StatusPill value={request.status} /></td><td>{request.status === "pending" ? <div className="row-actions"><button className="text-button approve-text" onClick={() => onReview(request.id, "approved")}>Approve</button><button className="text-button danger-text" onClick={() => onReview(request.id, "rejected")}>Decline</button></div> : "—"}</td></tr>)}</tbody></table></div> : <EmptyState title="All caught up" text="New access requests will appear here." />}</div>;
}

function OrganizationView({
  assignments,
  members,
  departments,
  onConfirm,
}: {
  assignments: OrganizationAssignment[];
  members: OrganizationMember[];
  departments: Array<{ id: string; name: string }>;
  onConfirm: (id: string, memberId: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Record<string, string>>({});
  const departmentNames = new Map(departments.map((department) => [department.id, department.name]));
  const memberNames = new Map(members.map((member) => [member.id, member.name]));
  const assignmentsNeedingReview = assignments.filter((assignment) =>
    assignment.match_status === "needs_confirmation" ||
    (assignment.match_status === "unmatched" &&
      (assignment.matched_member_id !== null ||
        assignment.candidate_member_ids.length > 0 ||
        assignment.candidate_workbook_names.length > 0)),
  ).length;
  return <div className="panel table-panel">
    <div className="table-heading">
      <div><h3>Official organization assignments</h3><p>Confirm assignments only when workbook history provides a candidate identity.</p></div>
      <span className="pill pill-warning">{assignmentsNeedingReview} need review</span>
    </div>
    {assignments.length ? <div className="table-scroll"><table><thead><tr><th>Official name</th><th>Department / position</th><th>Intended access</th><th>Workbook match</th><th>Review action</th></tr></thead><tbody>
      {assignments.map((assignment) => {
        const selectedMemberId = selectedIds[assignment.id] ?? assignment.matched_member_id ?? assignment.candidate_member_ids[0] ?? "";
        const hasHistoricalCandidates = assignment.matched_member_id !== null ||
          assignment.candidate_member_ids.length > 0 ||
          assignment.candidate_workbook_names.length > 0;
        const displayMatchStatus = assignment.match_status === "unmatched" && !hasHistoricalCandidates
          ? "No historical records"
          : assignment.match_status;
        return <tr key={assignment.id}>
          <td><strong dir="auto">{assignment.official_name}</strong>{assignment.is_founder && <small className="cell-note">Founder</small>}</td>
          <td>{assignment.department_id ? departmentNames.get(assignment.department_id) ?? "Unassigned" : "No department"}<small className="cell-note">{assignment.org_position}</small></td>
          <td>{assignment.access_role ?? "No application role"}<small className="cell-note">Account invitation is a separate step.</small></td>
          <td><StatusPill value={displayMatchStatus} />{assignment.matched_member_id && <small className="cell-note">Linked: {memberNames.get(assignment.matched_member_id) ?? "member record"}</small>}{hasHistoricalCandidates && <small className="cell-note">{assignment.candidate_workbook_names.join(", ")}</small>}{assignment.review_note && <small className="cell-note">{assignment.review_note}</small>}</td>
          <td>{hasHistoricalCandidates ? <div className="row-actions">
            <select aria-label={`Select workbook identity for ${assignment.official_name}`} value={selectedMemberId} onChange={(event) => setSelectedIds((previous) => ({ ...previous, [assignment.id]: event.target.value }))}>
              <option value="">Select identity</option>
              {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select>
            <button className="text-button approve-text" disabled={!selectedMemberId} onClick={() => onConfirm(assignment.id, selectedMemberId)}>Confirm match</button>
          </div> : <span className="muted">No identity match needed</span>}</td>
        </tr>;
      })}
    </tbody></table></div> : <EmptyState title="Organization review is not loaded" text="The local roster becomes available after migrations and the reviewed initial import." />}
  </div>;
}

function UserAccessView({
  profiles,
  assignments,
  departments,
  isSuperAdmin,
  onUpdate,
  members,
  onLink,
}: {
  profiles: ManagedProfile[];
  assignments: Array<{ profile_id: string; department_id: string }>;
  departments: Array<{ id: string; name: string }>;
  isSuperAdmin: boolean;
  onUpdate: (id: string, body: { role: ManagedProfile["role"]; is_super_admin: boolean; department_ids: string[] }) => void;
  members: LinkableMember[];
  onLink: (profileId: string, memberId: string | null) => void;
}) {
  return <div className="panel table-panel">
    <div className="table-heading"><div><h3>Account permissions</h3><p>Managers are restricted to the departments selected here. Only a Super Admin can grant administrator or Super Admin access.</p></div><span className="pill pill-neutral">{profiles.length} accounts</span></div>
    {profiles.length ? <div className="table-scroll"><table><thead><tr><th>Account</th><th>Member</th><th>Role</th><th>Department scope</th><th>Super Admin</th><th>Save</th></tr></thead><tbody>
      {profiles.map((profile) => <UserAccessRow key={profile.id} profile={profile} initialDepartmentIds={assignments.filter((item) => item.profile_id === profile.id).map((item) => item.department_id)} departments={departments} isSuperAdmin={isSuperAdmin} onUpdate={onUpdate} members={members} onLink={onLink} />)}
    </tbody></table></div> : <EmptyState title="No account profiles" text="User profiles appear after Supabase Auth users are invited." />}
  </div>;
}

function UserAccessRow({
  profile,
  initialDepartmentIds,
  departments,
  isSuperAdmin,
  onUpdate,
  members,
  onLink,
}: {
  profile: ManagedProfile;
  initialDepartmentIds: string[];
  departments: Array<{ id: string; name: string }>;
  isSuperAdmin: boolean;
  onUpdate: (id: string, body: { role: ManagedProfile["role"]; is_super_admin: boolean; department_ids: string[] }) => void;
  members: LinkableMember[];
  onLink: (profileId: string, memberId: string | null) => void;
}) {
  const linkedId = members.find((member) => member.auth_user_id === profile.id)?.id ?? "";
  const [memberId, setMemberId] = useState(linkedId);
  const availableMembers = members.filter((member) => !member.auth_user_id || member.auth_user_id === profile.id);
  // Linking a Founder removes admin and manager permissions, so only plain member accounts may take one.
  const founderBlocked = profile.role !== "member" || profile.is_super_admin;
  const [role, setRole] = useState<ManagedProfile["role"]>(profile.role);
  const [superAdmin, setSuperAdmin] = useState(profile.is_super_admin);
  const [departmentIds, setDepartmentIds] = useState(initialDepartmentIds);
  const disabled = profile.is_super_admin && !isSuperAdmin;
  const cannotSave = disabled || (!isSuperAdmin && role === "admin");
  return <tr>
    <td><strong>{profile.display_name}</strong><small className="cell-note">{profile.email}</small></td>
    <td><select aria-label={`Member linked to ${profile.email}`} value={memberId} disabled={disabled} onChange={(event) => setMemberId(event.target.value)}>
      <option value="">Not linked</option>
      {availableMembers.map((member) => <option key={member.id} value={member.id} disabled={founderBlocked && member.org_position === "Founder"}>{member.name}{member.org_position ? ` (${member.org_position})` : ""}</option>)}
    </select> <button className="text-button" disabled={disabled || memberId === linkedId} onClick={() => onLink(profile.id, memberId || null)}>Link</button></td>
    <td><select value={role} disabled={disabled} onChange={(event) => setRole(event.target.value as ManagedProfile["role"])}>
      <option value="member">Member</option><option value="manager">Manager</option>
      <option value="admin" disabled={!isSuperAdmin}>Authorized Admin</option>
    </select></td>
    <td>{role === "manager" ? <div className="department-checkboxes">{departments.map((department) => <label key={department.id}><input type="checkbox" checked={departmentIds.includes(department.id)} disabled={disabled} onChange={(event) => setDepartmentIds((previous) => event.target.checked ? [...previous, department.id] : previous.filter((id) => id !== department.id))} />{department.name}</label>)}</div> : "Not applicable"}</td>
    <td><label><input type="checkbox" checked={superAdmin} disabled={!isSuperAdmin || disabled || role !== "admin"} onChange={(event) => setSuperAdmin(event.target.checked)} /> Super Admin</label></td>
    <td><button className="text-button" disabled={cannotSave} onClick={() => onUpdate(profile.id, { role, is_super_admin: superAdmin && role === "admin", department_ids: role === "manager" ? departmentIds : [] })}>Save</button></td>
  </tr>;
}

function AuditView({ entries }: { entries: AuditEntry[] }) {
  return <div className="panel table-panel"><div className="table-heading"><div><h3>Activity history</h3><p>Recent database changes, captured automatically.</p></div><span className="pill pill-neutral"><FileClock size={14} /> {entries.length} events</span></div>{entries.length ? <div className="table-scroll"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Details</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}><td className="date-cell">{new Date(entry.created_at).toLocaleString()}</td><td>{entry.actor_email ?? "System import"}</td><td><span className="audit-action">{entry.action}</span></td><td>{entry.entity_type} <small className="cell-note">{entry.entity_id ?? ""}</small></td><td><details className="audit-details"><summary>View changes</summary><pre>{JSON.stringify({ before: entry.before_data, after: entry.after_data }, null, 2)}</pre></details></td></tr>)}</tbody></table></div> : <EmptyState title="No activity recorded yet" text="Changes to members, rules, points, and access will be logged here." />}</div>;
}

function HistoricalArchiveView({
  rows,
  total,
  page,
  onPageChange,
}: {
  rows: HistoricalArchiveRow[];
  total: number;
  page: number;
  onPageChange: (page: number) => void;
}) {
  return <div className="panel table-panel">
    <div className="table-heading">
      <div><h3>Workbook source archive</h3><p>{total} source rows · excluded history is preserved without scoring or creating member accounts</p></div>
      <span className="pill pill-neutral"><Archive size={14} /> Administrator only</span>
    </div>
    {rows.length ? <div className="table-scroll">
      <table>
        <thead><tr><th>Source</th><th>Identity</th><th>Activity</th><th>Date / points</th><th>Classification</th><th>Disposition</th><th>Details</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <td><strong>Row {row.source_row}</strong><small className="cell-note">{row.source_sheet}</small></td>
          <td><strong dir="auto">{row.canonical_member_name ?? row.source_member_name ?? "Name missing"}</strong>{row.canonical_member_name && row.source_member_name && row.canonical_member_name !== row.source_member_name && <small className="cell-note">Source: {row.source_member_name}</small>}</td>
          <td>{row.activity ?? "Activity missing"}</td>
          <td>{row.source_date_as_entered ?? "Date missing"}<small className="cell-note">Effective: {row.effective_transaction_date ?? "Not scored"} · {row.points === null ? "No valid points" : `${row.points} pts`}</small></td>
          <td><StatusPill value={row.identity_class} /></td>
          <td><strong>{row.current_disposition.replace(/_/g, " ")}</strong>{row.original_disposition !== row.current_disposition && <small className="cell-note">Originally: {row.original_disposition.replace(/_/g, " ")}</small>}<small className="cell-note">{row.disposition_reason}</small>{row.duplicate_of_source_row && <small className="cell-note">Retained as row {row.duplicate_of_source_row}</small>}</td>
          <td><details className="audit-details"><summary>View source</summary><pre>{JSON.stringify(row.source_data, null, 2)}</pre></details></td>
        </tr>)}</tbody>
      </table>
      <div className="table-pagination">
        <span>Showing {page * 100 + 1}–{Math.min((page + 1) * 100, total)} of {total}</span>
        <div><button className="button button-secondary" disabled={page === 0} onClick={() => onPageChange(page - 1)}>Previous</button><button className="button button-secondary" disabled={(page + 1) * 100 >= total} onClick={() => onPageChange(page + 1)}>Next</button></div>
      </div>
    </div> : <EmptyState title="No archived rows match" text="Adjust the search or filters to find source history." />}
  </div>;
}

function StatusPill({ value }: { value: string }) {
  const normalized = value.toLowerCase().replace(/\s+/g, "_");
  const className = ["approved", "active", "clear", "resolved"].includes(normalized) ? "pill-clear" : ["rejected", "inactive"].includes(normalized) ? "pill-danger" : ["needs_review", "pending"].includes(normalized) ? "pill-warning" : "pill-neutral";
  return <span className={`pill ${className}`}>{value.replace(/_/g, " ")}</span>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><div className="empty-icon"><FileText size={19} /></div><strong>{title}</strong><p>{text}</p></div>;
}
