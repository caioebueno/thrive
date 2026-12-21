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
  last_active_at: string;
  /** The newest open help request, else the newest handled one. */
  help: HelpRequest | null;
  open_help: number;
  /** Current facts by confidence; null before the first crawl or read. */
  fact_counts: { high: number; medium: number; low: number } | null;
}

export interface HelpRequest {
  id: string;
  reason: string | null;
  name: string | null;
  /** phone or email */
  channel: string;
  contact: string;
  note: string | null;
  step: string;
  created_at: string;
  handled_at: string | null;
  handled_by: string | null;
}

export interface CompanyList {
  page: number;
  has_more: boolean;
  counts: { all: number; done: number; setup: number; help: number };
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

export interface CrawlRun {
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
  facts_found: number | null;
  assets_found: number | null;
  stopped_by: string | null;
  error: string | null;
}

export interface MetaRun {
  id: string;
  type: "meta";
  status: string;
  trigger: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  cost_usd: number;
  ad_accounts: number | null;
  ads: number | null;
  month_rows: number | null;
  stopped_by: string | null;
  error: string | null;
}

export interface SocialRun {
  id: string;
  type: "social";
  status: string;
  trigger: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  /** Estimated from the scraping credits used. */
  cost_usd: number | null;
  credits: number | null;
  accounts: number | null;
  posts: number | null;
  stopped_by: string | null;
  error: string | null;
}

export type Run = CrawlRun | MetaRun | SocialRun;

export interface SocialAccount {
  network: string;
  handle: string;
  url: string;
  name: string | null;
  bio: string | null;
  followers: number | null;
  posts_count: number | null;
  posts_read: number;
  found_from: string;
  /** read, not_found, failed or skipped */
  status: string;
}

export type FactValue = string | string[];
export type FactSource = "owner" | "crawl" | "meta" | "social" | "web";

export interface ProfileEntry {
  key: string;
  value: FactValue;
  confidence: string;
  source: FactSource;
  source_url: string | null;
  observed_at: string;
}

export interface Fact {
  id: string;
  key: string;
  value: FactValue;
  confidence: string;
  source: FactSource;
  source_url: string | null;
  evidence: string | null;
  observed_at: string;
  replaced: boolean;
}

export interface Asset {
  id: string;
  kind: "photo" | "video" | "logo";
  url: string;
  page_url: string | null;
  description: string | null;
  source: FactSource;
}

export interface PastAd {
  ad_id: string;
  ad_name: string;
  ad_account_id: string;
  ad_account_name: string;
  campaign_name: string;
  adset_name: string;
  objective: string | null;
  status: string | null;
  title: string | null;
  body: string | null;
  link_url: string | null;
  thumbnail_url: string | null;
  first_month: string;
  last_month: string;
  months: number;
  currency: string;
  spend_cents: number;
  impressions: number;
  clicks: number;
  results: { sales: number; sign_ups: number; calls: number; messages: number };
}

export interface CompanyDetail extends Company {
  phone: string | null;
  presence: string | null;
  owner_notes: string | null;
  description: string | null;
  city: string | null;
  help_requests: HelpRequest[];
  places: Place[];
  runs: Run[];
  social_accounts: SocialAccount[];
  profile: ProfileEntry[];
  facts: Fact[];
  assets: Asset[];
  past_ads: PastAd[];
  past_ads_summary: {
    ad_accounts: number;
    ads: number;
    spend: { currency: string; cents: number }[];
    last_read_at: string | null;
  };
}

export type PlanRunStatus = "queued" | "running" | "waiting_owner" | "done" | "failed";

/** One run of the ad-plan agents, as listed on the company page. */
export interface PlanRun {
  id: string;
  status: PlanRunStatus;
  /** 1 Gather facts … 5 Write journal */
  step: number;
  trigger: string;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  cost_usd: number | null;
}

export interface PlanRunMessage {
  id: string;
  step: number;
  /** Agent id, like coordinator or planner_promo */
  from: string;
  to: string[];
  text: string;
  attachment: string | null;
  data: unknown;
  at: string;
}

export interface PlanRunDetail extends PlanRun {
  company: { user_id: string; name: string | null };
  stopped_agents: string[];
  result: { winner?: { agent: string; version: number }; journal_entry_id?: string | null } | null;
  messages: PlanRunMessage[];
}
