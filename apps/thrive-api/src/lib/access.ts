/**
 * Who can call the API. There are two kinds of account, kept fully apart:
 *
 * - owner: a business owner using thrive-web. Signs in at /v1/auth/*, session cookie "thrive_session"
 *   holding their user id. Can only reach their own data (/v1/me, /v1/business, /v1/budget, ...).
 * - team: Thrive staff using thrive-team. Signs in at /v1/team/auth/*, session cookie "thrive_team"
 *   holding their email. Reaches /v1/team/* only, read-only, and every company they open is logged.
 *
 * A team session never opens owner routes and an owner session never opens team routes: they are
 * different cookies checked by different guards (requireUserId vs requireTeam).
 *
 * Team members come from config, not the database, for now: one admin, TEAM_ADMIN_EMAIL. Each team
 * route names the roles it accepts, so adding roles (or moving members to a table) later means
 * changing the roster, not the routes.
 */

export type AccountType = "owner" | "team";

/** Only "admin" today. Add roles here, e.g. "viewer" for read-only staff, and list them on each route. */
export type TeamRole = "admin";

export interface TeamMember {
  email: string;
  role: TeamRole;
}

/** The team, built from config. No admin email: nobody can sign in to the team area. */
export function teamRoster(adminEmail: string | undefined): TeamMember[] {
  return adminEmail ? [{ email: adminEmail.trim().toLowerCase(), role: "admin" }] : [];
}

export type DeployEnv = "local" | "staging" | "production";

/** Reset data (wipe every owner account) exists only off production. */
export function canResetData(env: DeployEnv): boolean {
  return env === "staging" || env === "local";
}

export function findMember(roster: TeamMember[], email: string): TeamMember | null {
  const e = email.trim().toLowerCase();
  return roster.find((m) => m.email === e) ?? null;
}
