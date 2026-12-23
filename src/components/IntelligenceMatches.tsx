import { useState } from "react";
import type { CaseRecord } from "../types/kavalan";
import type { Match } from "../services/relationships";

interface Props {
  selected: CaseRecord;
  matches: Match[];
  onSelect: (c: CaseRecord) => void;
}

export function IntelligenceMatches({ selected, matches, onSelect }: Props) {
  const [limit, setLimit] = useState(5);
  const {capture,domain_intel:d,website_risk:r} = selected;
  const flags = selected.website_risk.website_red_flags;
  return <section className="dock-card review-intel">
    <div className="dock-card-head"><h4>Local intelligence</h4>
      <span className="dock-mini-stat">{matches.length} related records</span>
    </div>
    <div>{selected.intel_status} · {selected.verification.status}</div>
    <div>Blacklist · {selected.blacklist_status} {selected.blacklist_source}</div>
    <details>
      <summary>Domain & capture details</summary>
      {Object.entries({"Captured":capture.captured_at,Failure:capture.failure_reason,Redirects:capture.redirect_chain?.join(" → "),
        "HTML SHA-256":capture.html_sha256,Status:d.status,MX:d.mx_records.join(", "),CDN:d.cdn,
        "Abuse email":d.abuse_email,"Contact email":d.contact_email,"Certificate from":d.ssl_valid_from,
        "Certificate SHA-256":d.certificate_sha256}).map(([key,value]) =>
        <p key={key}>{key} · {value || "Unavailable"}</p>)}
    </details>
    <details>
      <summary>Website flags ({flags.length})</summary>
      <p>Criterion groups evaluated · {r.evaluated == null ? "Unavailable" : r.evaluated + " / " + r.applicable} · Weighted score {r.weighted_score ?? "unavailable"}</p>
      <p>{r.source} {r.rationale}</p>
      {flags.length === 0 && <p>No flags recorded. Missing data can limit this assessment.</p>}
      {flags.map((f, i) => <p key={i}><strong>{f.label} · +{f.weight}</strong><br/>{f.reason}</p>)}
    </details>
    <details>
      <summary>Matching cases ({matches.length})</summary>
      <p>Shared services and similar names alone cannot establish common ownership.</p>
      {matches.slice(0, limit).map(({record, reasons}) =>
        <button className="case-match" type="button" key={record.id} onClick={() => onSelect(record)}>
          <strong>{record.complaint_id} · {record.domain || "No domain"}</strong>
          <span>{record.verification.status} · {record.blacklist_status}</span>
          {reasons.map(({label, value}, i) => <span key={i}>{label} · {value}</span>)}
        </button>)}
      {matches.length > limit && <button type="button" className="case-match"
        onClick={() => setLimit(limit + 10)}>Show more matches</button>}
    </details>
  </section>;
}
