export interface SettingsPlace {
  id: string;
  kind: string;
  name: string;
  label: string;
  detail: string;
  url: string | null;
  phone: string | null;
}

export interface FoundPlace extends SettingsPlace {
  listed: boolean;
}

export interface Settings {
  facebook: {
    connected: boolean;
    user_name: string | null;
    page: { id: string; name: string } | null;
    ad_account: { id: string; name: string; currency: string } | null;
  };
  business: { name: string };
  places: SettingsPlace[];
  budget: { weekly_amount_cents: number | null; currency: string; min_cents: number | null };
}

export interface Assets {
  ad_accounts: {
    id: string;
    name: string;
    currency: string;
    has_payment_method: boolean;
    payment_label: string | null;
    can_advertise: boolean;
  }[];
  pages: { id: string; name: string; followers: number | null }[];
}
