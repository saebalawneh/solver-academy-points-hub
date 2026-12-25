export type AppRole = "super_admin" | "admin" | "manager" | "member";
export type HubSection =
  | "overview"
  | "members"
  | "transactions"
  | "rules"
  | "rankings"
  | "reports"
  | "access"
  | "organization"
  | "users"
  | "archive"
  | "audit";

export type Profile = {
  id: string;
  email: string;
  display_name: string;
  role: AppRole;
  is_super_admin: boolean;
  org_position?: string | null;
};

export type Member = {
  id: string;
  name: string;
  normalized_name: string;
  department_id: string | null;
  department: string | null;
  org_position: string | null;
  status: "active" | "inactive" | "needs_review";
  total_points?: number;
  overall_rank?: number;
};

export type PointTransaction = {
  id: string;
  member_id: string | null;
  member_name_as_entered: string | null;
  activity: string | null;
  activity_type: string | null;
  points: number | null;
  transaction_date: string | null;
  approval_status: string | null;
  approved_by: string | null;
  notes: string | null;
  review_status: "clear" | "needs_review" | "resolved";
  review_reason: string | null;
  created_at: string;
};

export type ActivityRule = {
  id: string;
  category: string;
  activity: string;
  points: number;
  active: boolean;
};
