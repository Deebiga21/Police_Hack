import test from "node:test";
import assert from "node:assert/strict";
import { graphLinks, relatedCases } from "./relationships.ts";

function sample(id, domain = "") {
  return {id, domain, complaint_id:"", raw_url:"", final_url:"", related_domains:[],
    domain_intel:{resolved_ips:[],nameservers:[]}, payment_intel:{upi_ids:[]},
    indicators:{upi_ids:[],social_handles:[],phones:[],emails:[],telegram:[],whatsapp:[]}};
}

test("blank, unavailable or different-case paths do not link", () => {
  const a=sample(1),b=sample(2);
  a.raw_url="https://shop.test/One";
  b.raw_url="https://shop.test/one";
  a.domain_intel.nameservers=b.domain_intel.nameservers=["Unknown"];
  assert.deepEqual(relatedCases(a,[a,b]),[]);
});

test("evidence supports distinct relationship types", () => {
  const a=sample(1,"market.test"),b=sample(2,"makret.test");
  a.payment_intel.upi_ids=["shop@upi"];
  b.indicators.upi_ids=["SHOP@upi"];
  a.domain_intel=b.domain_intel={nameservers:["ns.test"],resolved_ips:["192.0.2.1"],certificate_sha256:"a".repeat(64)};
  a.final_url="https://makret.test/End";
  const types=graphLinks(a,relatedCases(a,[a,b])).map(l=>l.relation_type);
  assert.deepEqual(types.sort(),["Look-alike","Redirect","Shared IP","Shared NS","Shared SSL","Shared UPI"]);
  assert.equal(relatedCases(a,[sample(3,"market.example")])[0].reasons[0].label,"Same label, different suffix");
});
