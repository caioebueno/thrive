"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { dateTime, shortDate } from "@/lib/format";
import type { DataStore } from "@/lib/dataStores";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle } from "./icons";
import { NewDataStore } from "./NewDataStore";
import { TopBar } from "./TopBar";
import d from "./dataStores.module.css";
import s from "./team.module.css";

/** Every data store: one per customer site that sends visits to Thrive. Admins can make new ones. */
export function DataStoresScreen() {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const [rows, setRows] = useState<DataStore[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!email) return;
    api<{ data_stores: DataStore[] }>("/v1/team/data-stores").then((res) => {
      if (res.ok) setRows(res.data.data_stores);
      else if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
      else setError(res.error.message);
    });
  }, [email, router]);

  if (!email) return null;

  return (
    <div className={s.page}>
      <TopBar email={email} environment={me?.environment} />
      <main className={`${s.main} ${s.listPage}`}>
        <div className={`${s.pageHead} ${s.pageHeadRow}`}>
          <div>
            <h1 className={`serif ${s.pageTitle}`}>Data stores</h1>
            <p className={s.pageLead}>Each customer site that sends visits and screen recordings to Thrive.</p>
          </div>
          {me?.role === "admin" && <NewDataStore onCreated={(store) => router.push(`/data-stores/${store.id}?new=1`)} />}
        </div>

        {error ? (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        ) : (
          <div className={s.scroll} aria-busy={rows === null}>
            <table className={`${s.table} ${d.stores}`}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "22%" }}>Name</th>
                  <th scope="col" style={{ width: "18%" }}>Company</th>
                  <th scope="col" style={{ width: "22%" }}>Domains</th>
                  <th scope="col" style={{ width: "9%" }}>Status</th>
                  <th scope="col" style={{ width: "10%" }} className={s.num}>Visits, 7 days</th>
                  <th scope="col" style={{ width: "11%" }}>Last visit</th>
                  <th scope="col" style={{ width: "8%" }}>Created</th>
                </tr>
              </thead>
              <tbody>
                {(rows ?? []).map((r) => {
                  const href = `/data-stores/${encodeURIComponent(r.id)}`;
                  return (
                    <tr key={r.id} className={s.rowLink} onClick={() => router.push(href)}>
                      <td>
                        <Link href={href} className={s.rowName}>
                          {r.name}
                        </Link>
                        <div className={d.keySmall}>{r.key}</div>
                      </td>
                      <td className={r.business ? undefined : s.muted}>{r.business?.name ?? "Not a customer"}</td>
                      <td className={s.muted}>{r.allowed_domains.length ? r.allowed_domains.join(", ") : "Any site"}</td>
                      <td>
                        <StatusPill status={r.status} />
                      </td>
                      <td className={s.num}>{(r.sessions_7d ?? 0).toLocaleString("en-US")}</td>
                      <td className={r.last_seen_at ? undefined : s.muted}>{r.last_seen_at ? dateTime(r.last_seen_at) : "Nothing yet"}</td>
                      <td>{shortDate(r.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows?.length === 0 && (
              <p className={s.empty}>No data stores yet. Make one for a customer, then put its key in their site.</p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export function StatusPill({ status }: { status: DataStore["status"] }) {
  return <span className={status === "active" ? d.pillOn : d.pillOff}>{status === "active" ? "Recording" : "Paused"}</span>;
}
