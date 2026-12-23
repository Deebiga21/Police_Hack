import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { investigation, updateInvestigation, type Details } from "../services/investigation";
import { isUsingMockBackend } from "../services/kavalanApi";
import type { CaseRecord } from "../types/kavalan";

interface Props {
  item: CaseRecord;
  offline: boolean;
  onThresholds: (values:number[]) => void;
  onRefresh: () => Promise<void>;
}

export default function InvestigationTools({item, offline, onThresholds, onRefresh}: Props) {
  const [data, setData] = useState<Details>();
  const [minutes, setMinutes] = useState(1440);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [votes, setVotes] = useState<Record<string, string>>({});
  const case_id = item.id;
  const flags = useMemo(() => [
    ...item.website_risk.website_red_flags.map((f,i) => ({...f, key:"website:" + i})),
    ...item.payment_intel.payment_red_flags.map((f,i) => ({...f, key:"payment:" + i})),
  ], [item]);

  useEffect(() => {
    let live = true;
    const refresh = () => { if (live) setReload(n => n + 1); };
    const timer = setInterval(refresh,60000);
    const subscription = isUsingMockBackend() ? null : listen("kavalan://monitor-alert", refresh);
    return () => { live = false; clearInterval(timer); void subscription?.then(stop => stop()); };
  }, []);

  useEffect(() => {
    let live = true;
    void investigation(case_id).then(result => {
      if (!live) return;
      setData(result);
      if (reload === 0) {
        onThresholds(result.thresholds);
        if (result.job) setMinutes(result.job.minutes);
      }
    }).catch(err => { if (live) setMessage(String(err)); });
    return () => { live = false; };
  }, [case_id, reload, item.verification, onThresholds]);

  async function perform(fn: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await fn());
      setReload(n => n + 1);
    } catch (err) { setMessage(String(err)); }
    finally { setBusy(false); }
  }

  const alerts = data?.alerts.filter(a => !a.acknowledged) ?? [];
  const saved = new Map<string,string>();
  for (const entry of data?.reviews ?? []) {
    for (const flag of entry.data.flags ?? []) if (!saved.has(flag.key)) saved.set(flag.key,flag.decision);
  }
  return <section className="dock-card review-intel investigation-tools">
    <div className="dock-card-head"><h4>Review & monitoring</h4>
      <span className="advisory-tag">{alerts.length} unread</span>
    </div>
    {message && <div role="status" className="dock-toast">{message}</div>}
    <details>
      <summary>Review individual flags ({flags.length})</summary>
      {flags.length === 0 && <p>No recorded flags to review.</p>}
      {flags.map(f => <label key={f.key}>
        <strong>{f.label}</strong> · {f.reason}
        <select value={votes[f.key] ?? ""} onChange={e => setVotes({...votes, [f.key]: e.target.value})}>
          <option value="">{saved.get(f.key) ?? "Pending"} · unchanged</option>
          <option>Confirmed</option><option>Rejected</option>
        </select>
      </label>)}
      {!!flags.length && <button disabled={busy || !Object.values(votes).some(Boolean)} onClick={() => void perform(async () => {
        const decisions = Object.fromEntries(Object.entries(votes).filter(([,v]) => v));
        await updateInvestigation("review_flags", {case_id, decisions});
        setVotes({});
        return "Flag decisions recorded. Case decision unchanged.";
      })}>Save flag decisions</button>}
    </details>
    <details>
      <summary>Officer history ({data?.reviews.length ?? 0})</summary>
      {data?.reviews.map(({id, at, data:review}) => <article key={id}>
        <strong>{at} UTC</strong>
        {review.flags?.map(f => <p key={f.key}>{f.label} · {f.decision}</p>)}
        {review.status && <p>{review.status} · {review.verified_category} · {review.reviewer_remarks}</p>}
      </article>)}
    </details>
    <details>
      <summary>Local intelligence sources ({data?.intelligence.length ?? 0})</summary>
      {data?.intelligence.map(row => <article key={row.source}>
        <strong>{row.source} · {row.status}</strong>
        <p>{row.reason} · {row.confidence}% confidence</p>{row.observed_at}
      </article>)}
      <p>Import an authorised CSV with these headers in order. Use an RFC 3339 timestamp.</p>
      <code>domain,source,reason,status,confidence,observed_at</code>
      <input aria-label="Import authorised intelligence CSV" type="file" accept=".csv" disabled={busy}
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void perform(async () => {
            if (file.size > 5000000) throw new Error("Choose a CSV up to 5 MB.");
            const n = await updateInvestigation("import_intelligence", {csv_text: await file.text()});
            await onRefresh();
            return String(n) + " source records updated.";
          });
        }} />
    </details>
    <details>
      <summary>Schedule · {data?.job ? offline ? "Paused offline" : "Active" : "Off"}</summary>
      <p>Passive checks run only while the app is open and online. Each check preserves the original evidence.</p>
      {data?.job && <p>Every {data.job.minutes} minutes · next due {data.job.due} UTC</p>}
      <label>Interval in minutes
        <input type="number" min={15} max={43200} value={minutes} onChange={e => setMinutes(Number(e.target.value))}/>
      </label>
      <button disabled={!item.raw_url || busy || !Number.isInteger(minutes) || minutes < 15 || minutes > 43200}
        onClick={() => void perform(async () => {
          await updateInvestigation("configure_monitor",{case_id,minutes});
          await onRefresh();
          return "Schedule saved. Checks require online mode.";
        })}>{data?.job ? "Update schedule" : "Enable scheduled checks"}</button>
      {data?.job && <button disabled={busy} onClick={() => void perform(async () => {
        await updateInvestigation("configure_monitor",{case_id,minutes:0});
        await onRefresh();
        return "Monitoring paused.";
      })}>Pause checks</button>}
    </details>
    <details>
      <summary>Capture history ({data?.history.length ?? 0})</summary>
      {data?.history.map(e => <details key={e.id}>
        <summary>{e.at} UTC · {e.data.changed?.join(", ") || "Snapshot"}</summary>
        {Object.entries(e.data.fields ?? {}).map(([k,v]) => <div key={k}>{k} · {JSON.stringify(v)}</div>)}
        <code>SHA-256 {e.data.sha256 ?? "unavailable"}</code>
      </details>)}
    </details>
    <details>
      <summary>Alerts across all cases ({alerts.length})</summary>
      {alerts.map(e => <article key={e.id}>
        <strong>{e.data.domain} · {e.at} UTC</strong>
        <p>{e.data.changed?.join(", ")}</p>
        {Object.entries(e.data.changes ?? {}).map(([k,[a,b]]) => <p key={k}>{k} · {JSON.stringify(a)} → {JSON.stringify(b)}</p>)}
        <button disabled={busy} onClick={() => void perform(async () => {
          await updateInvestigation("acknowledge_alert",{id:e.id});
          return "Alert acknowledged.";
        })}>Acknowledge</button>
      </article>)}
      {(["csv","xlsx"] as const).map(format => <button key={format} disabled={busy}
        onClick={() => void perform(async () => "Saved " + await updateInvestigation("export_monitoring",{format}))}>
        Export {format.toUpperCase()}</button>)}
    </details>
  </section>;
}
