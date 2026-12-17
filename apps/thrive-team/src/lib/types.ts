export interface Company {
  user_id: string;
  business_id: string | null;
  name: string | null;
  owner_email: string;
  step: string;
  signed_up_at: string;
  last_login_at: string | null;
  facebook: { page: string | null; ad_account: string | null } | null;
  budget: { weekly_amount_cents: number; currency: string } | null;
  places_kept: number;
  last_lookup: { at: string; status: string | null } | null;
}

export interface CompanyList {
  page: number;
  has_more: boolean;
  counts: { all: number; done: number; setup: number };
  companies: Company[];
}

export interface Place {
  id: string;
  kind: string;
  name: string;
  label: string;
  url: string | null;
  phone: string | null;
  source: "lookup" | "user";
  confidence: "low" | "medium" | "high" | string;
  confirmed: boolean;
}

export interface Run {
  id: string;
  type: "crawl";
  status: string;
  attempt: number;
  query: string;
  hint: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  cost_usd: number | null;
  pages_read: number | null;
  searches: number | null;
  stopped_by: string | null;
  error: string | null;
}

export interface CompanyDetail extends Company {
  phone: string | null;
  presence: string | null;
  owner_notes: string | null;
  places: Place[];
  runs: Run[];
  facts: unknown[];
  assets: unknown[];
  past_ads: unknown[];
}
