import type { CaseRecord, RelatedDomain, DomainRelationType } from "../types/kavalan";

type Link = { label: string; value: string };
export type Match = { record: CaseRecord; reasons: Link[] };

function keys(c: CaseRecord) {
  const result = new Map<string, Link>();
  function add(label: string, values: string[], literal = false) {
    for (const raw of values) {
      const value = raw.trim();
      if (!value || /^(unknown|none|n\/a|not available|-)$/i.test(value)) continue;
      result.set(label + "|" + (literal ? value : value.toLowerCase()), { label, value });
    }
  }
  add("Complaint", [c.complaint_id], true);
  add("Domain", [c.domain]);
  add("URL", [c.raw_url, c.final_url], true);
  add("Certificate", [c.domain_intel.certificate_sha256 ?? ""]);
  add("IP", c.domain_intel.resolved_ips);
  add("Nameserver", c.domain_intel.nameservers);
  add("UPI", [...c.indicators.upi_ids, ...c.payment_intel.upi_ids]);
  add("Social profile", c.indicators.social_handles);
  add("Telegram", c.indicators.telegram);
  add("WhatsApp", c.indicators.whatsapp);
  add("Email", c.indicators.emails);
  add("Phone", c.indicators.phones.map(v => v.replace(/[^0-9]/g, "")));
  add("Gateway", c.payment_intel.gateway_domain ? [c.payment_intel.gateway_domain] : []);
  return result;
}

function similar(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  if (a.length < b.length) return similar(b, a);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i + 1) === b.slice(i);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && b[i] === a[i + 1] && a.slice(i + 2) === b.slice(i + 2));
}

export function relatedCases(selected: CaseRecord, cases: CaseRecord[]): Match[] {
  const index = keys(selected);
  const matches: Match[] = [];
  const domain = selected.domain.toLowerCase().replace(/^www\./, "");
  const stem = domain.split(".")[0];
  for (const record of cases) {
    if (selected.id === record.id) continue;
    const reasons: Link[] = [];
    for (const [k, link] of keys(record)) if (index.has(k)) reasons.push(link);
    const other = record.domain.toLowerCase().replace(/^www\./, "");
    if (other !== domain && domain.includes(".") && other.includes(".") &&
        !/^\d+\./.test(domain) && !/^\d+\./.test(other)) {
      const redirectsTo = (source: CaseRecord, target: string) =>
        [source.final_url, ...(source.capture?.redirect_chain ?? [])].some(url => {
          try { return new URL(url).hostname.replace(/^www\./, "") === target; } catch { return false; }
        });
      if (redirectsTo(selected, other) || redirectsTo(record, domain)) reasons.push({label:"Redirect",value:other});
      const otherStem = other.split(".")[0];
      if (domain.split(".").length === 2 && other.split(".").length === 2 && similar(stem, otherStem)) reasons.push({
        label: stem === otherStem ? "Same label, different suffix" : "Similar spelling",
        value: other,
      });
      for (const rel of selected.related_domains) {
        if (rel.domain.toLowerCase().replace(/^www\./, "") === other)
          reasons.push({ label: rel.relation_type, value: other });
      }
    }
    if (reasons.length) matches.push({ record, reasons });
  }
  return matches.sort((a, b) => b.reasons.length - a.reasons.length);
}

const relations: Record<string, DomainRelationType> = {
  Redirect: "Redirect", Certificate: "Shared SSL", IP: "Shared IP", Nameserver: "Shared NS", UPI: "Shared UPI",
  "Similar spelling": "Look-alike", "Same label, different suffix": "Look-alike",
};

export function graphLinks(selected: CaseRecord, matches: Match[]): RelatedDomain[] {
  const links = new Map<string, RelatedDomain>();
  function add(link: RelatedDomain) {
    if (!link.domain || link.domain === selected.domain) return;
    links.set(link.domain + "|" + link.relation_type, link);
  }
  selected.related_domains.forEach(add);
  for (const {record, reasons} of matches) {
    for (const {label} of reasons) {
      if (relations[label]) add({domain: record.domain, relation_type: relations[label]});
    }
  }
  return Array.from(links.values());
}

export function searchCases(cases: CaseRecord[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return cases;
  return cases.filter(c => [c.complaint_id, c.domain, c.raw_url, c.final_url,
    c.website_risk.fraud_type, c.verification.status, c.verification.verified_category,
    ...Object.values(c.indicators).flat(), ...c.payment_intel.upi_ids,
    ...c.domain_intel.resolved_ips].some(value => value?.toLowerCase().includes(q)));
}
