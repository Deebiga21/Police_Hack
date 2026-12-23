import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "silent",
});

const api = await server.ssrLoadModule("/src/services/kavalanApi.ts");

test.after(async () => {
  await server.close();
});

test("startup Online is off, Allow once turns Online on and rejects reuse", async () => {
  const off = await api.setNotepadOnline(false);
  assert.equal(off, false);

  const ask = await api.askNotepadAgent("case-001", "Please inspect https://example.test/login");
  assert.equal(ask.online_enabled, false);
  assert.ok(ask.pending_inspection, "should stage pending approval without fetching");
  assert.equal(ask.pending_inspection.url, "https://example.test/login");
  assert.equal(ask.inspection_result, null);

  const allowRes = await api.resolveUrlInspection(ask.pending_inspection.approval_id, true);
  assert.equal(allowRes.online_enabled, true, "Allow once should turn Online toggle on");
  assert.equal(allowRes.action_taken, "inspected_url");
  assert.ok(allowRes.inspection_result);

  await assert.rejects(
    () => api.resolveUrlInspection(ask.pending_inspection.approval_id, true),
    /No active URL inspection approval/
  );
});

test("Deny clears approval and leaves no capture", async () => {
  await api.setNotepadOnline(false);
  const ask = await api.askNotepadAgent("case-001", "Inspect https://example.test/phish");
  assert.ok(ask.pending_inspection);

  const denyRes = await api.resolveUrlInspection(ask.pending_inspection.approval_id, false);
  assert.equal(denyRes.action_taken, "denied_url_inspection");
  assert.equal(denyRes.inspection_result, null);

  await assert.rejects(
    () => api.resolveUrlInspection(ask.pending_inspection.approval_id, true),
    /No active URL inspection approval/
  );
});

test("Toggling Online off or sending a new message clears pending approval", async () => {
  await api.setNotepadOnline(true);
  const ask1 = await api.askNotepadAgent("case-001", "Check https://example.test/one");
  assert.ok(ask1.pending_inspection);

  const toggled = await api.setNotepadOnline(false);
  assert.equal(toggled, false);
  await assert.rejects(
    () => api.resolveUrlInspection(ask1.pending_inspection.approval_id, true),
    /No active URL inspection approval/
  );

  const ask2 = await api.askNotepadAgent("case-001", "Check https://example.test/two");
  assert.ok(ask2.pending_inspection);

  // Sending a new message clears ask2's approval
  const offlineChat = await api.askNotepadAgent("case-001", "Why is this high risk?");
  assert.equal(offlineChat.pending_inspection, null);
  assert.match(offlineChat.reply, /System assessment/);

  await assert.rejects(
    () => api.resolveUrlInspection(ask2.pending_inspection.approval_id, true),
    /No active URL inspection approval/
  );
});

test("Private/localhost URLs are blocked and query PII triggers warning", async () => {
  await api.setNotepadOnline(false);
  const priv = await api.askNotepadAgent("case-001", "Check http://127.0.0.1:8765/health");
  assert.equal(priv.action_taken, "blocked_url");
  assert.equal(priv.pending_inspection, null);

  const pii = await api.askNotepadAgent(
    "case-001",
    "Inspect https://example.test/track?email=victim@example.test&phone=9876543210"
  );
  assert.ok(pii.pending_inspection);
  assert.ok(pii.pending_inspection.pii_warning, "should warn when query string holds personal data");
});

test("Batch ingest stays offline until one-time batch approval and rejects reuse", async () => {
  await api.ingestNcrpFile("sample_ncrp_daily.csv");
  const pending = await api.getPendingBatchUrls();
  assert.ok(pending);
  assert.ok(pending.items.length >= 1);

  const approvedCases = await api.resolveBatchInspection(pending.batch_id, true);
  assert.ok(approvedCases.length >= 1);
  assert.equal(await api.getPendingBatchUrls(), null);

  await assert.rejects(
    () => api.resolveBatchInspection(pending.batch_id, true),
    /No pending batch approval/
  );
});

test("Authorised historical sources are empty by default, reject private URLs, and manage CRUD", async () => {
  assert.deepEqual(await api.listHistoricalSources(), []);

  await assert.rejects(
    () => api.saveHistoricalSource("Bad", "https://pdns.example.test/no-placeholder", null, null, true),
    /\{domain\}/
  );
  await assert.rejects(
    () => api.saveHistoricalSource("Local", "http://127.0.0.1:9000/{domain}", null, null, true),
    /Blocked target/
  );

  const saved = await api.saveHistoricalSource(
    "Authorised PDNS",
    "https://pdns.example.test/lookup/{domain}",
    null,
    null,
    true
  );
  assert.equal(saved.enabled, true);
  assert.equal((await api.listHistoricalSources()).length, 1);

  await api.toggleHistoricalSource(saved.id, false);
  assert.equal((await api.listHistoricalSources())[0].enabled, false);

  await api.deleteHistoricalSource(saved.id);
  assert.deepEqual(await api.listHistoricalSources(), []);
});

test("Local threat feeds reject remote URLs and recheck returns indicator-only blacklist intel", async () => {
  await assert.rejects(
    () => api.addAndLoadThreatFeed("Remote", "https://evil.example/feed.json", "High"),
    /local copies on disk/
  );

  const feed = await api.addAndLoadThreatFeed(
    "Local Seed",
    "scripts/seed_blacklist.json",
    "High"
  );
  assert.equal(feed.enabled, true);
  assert.equal((await api.listThreatFeeds()).length, 1);

  await api.toggleThreatFeed(feed.id, false);
  assert.equal((await api.listThreatFeeds())[0].enabled, false);

  const checked = await api.recheckCaseBlacklist("case-001");
  assert.ok(checked.blacklist_intel);
  assert.equal(checked.blacklist_intel.is_indicator_only, true);
  assert.ok(checked.blacklist_intel.checked_at);

  await api.deleteThreatFeed(feed.id);
  assert.deepEqual(await api.listThreatFeeds(), []);
});

test("Only authorised Supervisor can update scoring weights and thresholds", async () => {
  const io = await api.switchActiveOfficer("officer-io");
  assert.equal(io.is_authorised_config, false);

  await assert.rejects(
    () => api.updateScoringWeights(JSON.stringify({ threshold_critical: 80 })),
    /not authorised/
  );

  const sup = await api.switchActiveOfficer("officer-admin");
  assert.equal(sup.is_authorised_config, true);

  await assert.rejects(
    () =>
      api.updateScoringWeights(
        JSON.stringify({ threshold_medium: 60, threshold_high: 50, threshold_critical: 75 })
      ),
    /Thresholds must satisfy/
  );

  await api.updateScoringWeights(
    JSON.stringify({ weight_domain_age: 20, threshold_critical: 80 })
  );
  const cfg = await api.getScoringWeights();
  assert.equal(cfg.weight_domain_age, 20);
  assert.equal(cfg.threshold_critical, 80);

  // Restore default officer
  await api.switchActiveOfficer("officer-io");
});

test("Configurable 21+ classification types require Supervisor and classifyCase preserves original AI result", async () => {
  const types = await api.listClassificationTypes();
  assert.equal(types.length, 21);

  await api.switchActiveOfficer("officer-io");
  await assert.rejects(
    () => api.addClassificationType("Sextortion", "both"),
    /Authorised supervisor role required/
  );

  await api.switchActiveOfficer("officer-admin");
  const added = await api.addClassificationType("Sextortion", "both");
  assert.equal(added.enabled, true);
  assert.equal((await api.listClassificationTypes()).length, 22);

  await api.toggleClassificationType(added.id, false);
  const toggled = (await api.listClassificationTypes()).find((t) => t.id === added.id);
  assert.equal(toggled.enabled, false);

  const classified = await api.classifyCase("case-001");
  assert.ok(classified.website_risk.website_type);
  assert.ok(classified.website_risk.fraud_type);
  assert.ok(classified.website_risk.ai_reasons.length >= 1);
  assert.ok(classified.website_risk.ai_original_fraud_type);

  await api.switchActiveOfficer("officer-io");
});

test("Human verification enforces screenshot viewed + override remark, keeps original AI, confirms flags, and logs audit", async () => {
  const before = await api.getCaseDetail("case-002");
  const origFraud = before.website_risk.fraud_type;

  // H2: Confirmed requires screenshotViewed = true
  await assert.rejects(
    () =>
      api.verifyCase("case-002", "Confirmed", origFraud, "ok", "Notice", {
        screenshotViewed: false,
      }),
    /screenshot_viewed/
  );

  // H4: Override without remarks fails
  await assert.rejects(
    () =>
      api.verifyCase("case-002", "Confirmed", "Impersonation", "", "Notice", {
        screenshotViewed: true,
      }),
    /remark is mandatory/
  );

  const verified = await api.verifyCase(
    "case-002",
    "Confirmed",
    "Impersonation",
    "Officer verified fake portal after reviewing capture",
    "Notice",
    {
      websiteType: "Fake Government",
      screenshotViewed: true,
      supportingEvidence: ["page.png SHA256", "WHOIS"],
      confirmedRedFlags: [
        { flag_label: "Credential harvesting", category: "Content", decision: "Confirmed", note: "" },
      ],
    }
  );
  assert.equal(verified.verification.status, "Confirmed");
  assert.equal(verified.verification.overrode_system, true);
  assert.equal(verified.verification.verified_website_type, "Fake Government");
  assert.equal(verified.website_risk.ai_original_fraud_type, origFraud);
  assert.equal(verified.verification.confirmed_red_flags.length, 1);

  const audits = await api.listAuditEntries("case-002", 10);
  assert.ok(audits.length >= 1);
  assert.ok(audits[0].payload.includes("overrode_system"));
});

test("Infrastructure correlation explains links and marks shared CDN/hosting IP alone as Weak", async () => {
  const checked = await api.recheckCaseBlacklist("case-001");
  const sharedIp = checked.related_domains.find((r) => r.relation_type === "Shared IP");
  assert.ok(sharedIp);
  assert.equal(sharedIp.strength, "Weak");
  assert.match(sharedIp.reason, /weak link/i);

  const sharedUpi = checked.related_domains.find((r) => r.relation_type === "Shared UPI");
  assert.ok(sharedUpi);
  assert.equal(sharedUpi.strength, "Strong");
});

test("Section N: Evidence file vault, hash verification, and audit RBAC", async () => {
  await api.switchActiveOfficer("officer-io");

  const files = await api.listEvidenceFiles("case-001");
  assert.ok(files.length >= 3);
  assert.ok(files.some((f) => f.file_kind === "qr_image"));

  const integrity = await api.verifyEvidenceIntegrity("case-001");
  assert.equal(integrity.all_valid, true);
  assert.equal(integrity.mismatch_count, 0);
  assert.ok(integrity.checked_count >= 3);

  // Investigator cannot fetch global cross-case audit log (caseId = null)
  await assert.rejects(
    () => api.listAuditEntries(null, 20),
    /RBAC: only Supervisor/
  );

  // Investigator CAN read case-scoped audit log
  const caseAudit = await api.listAuditEntries("case-001", 20);
  assert.ok(caseAudit.some((a) => a.action === "verify_evidence_integrity"));

  // Supervisor CAN read global audit log
  await api.switchActiveOfficer("officer-admin");
  const globalAudit = await api.listAuditEntries(null, 20);
  assert.ok(globalAudit.length >= 1);

  await api.switchActiveOfficer("officer-io");
});

test("Section O: Approved category templates, H5 rank gate, missing markers, and DRAFT notice export", async () => {
  await api.switchActiveOfficer("officer-io");
  const tpl = await api.saveNoticeTemplate(
    "Crypto Scam",
    "TN-Crypto-Sec79-v1",
    "# Category Crypto Notice\n{{complaint.id}} | {{target.domain}} | {{fraud.legal_provisions}}"
  );
  assert.equal(tpl.is_approved, false);

  // Confirm case-001 (which is Confirmed in mocks? ensure Confirmed after viewing)
  await api.verifyCase("case-001", "Confirmed", "Crypto Scam", "Verified crypto fraud", "Notice", {
    screenshotViewed: true,
    websiteType: "Investment",
  });

  // H5: Investigator cannot issue Section 79(3)(b) notice
  await assert.rejects(
    () => api.generateNotice("case-001", "docx"),
    /H5: Section 79\(3\)\(b\) notice issuance requires rank Deputy Inspector General/
  );

  // Switch to DIG/Supervisor: unapproved category template must still block generation!
  await api.switchActiveOfficer("officer-admin");
  await assert.rejects(
    () => api.generateNotice("case-001", "docx"),
    /not yet approved/
  );

  // Approve template as Supervisor, then generate DOCX & PDF drafts
  const approved = await api.approveNoticeTemplate("Crypto Scam", true);
  assert.equal(approved.is_approved, true);

  const res = await api.generateNotice("case-001", "pdf", {});
  assert.equal(res.watermarked_draft, true);
  assert.equal(res.auto_sent, false);
  assert.equal(res.status, "DRAFT_UNSIGNED");
  assert.ok(res.missing_fields.includes("fraud.legal_provisions"));
  assert.match(res.template_used, /TN-Crypto-Sec79-v1/);

  await api.switchActiveOfficer("officer-io");
});

test("Section P & Expected Output: Separate revocable monitoring approval, history, alerts, and 24-column output", async () => {
  // Unapproved monitoring run must be refused
  await assert.rejects(
    () => api.runMonitoringCheck(),
    /No active approved monitoring URLs/
  );

  // Approve only case-001 (separate from ingest/notepad approvals)
  const approved = await api.approveMonitoringBatch(["case-001"], 15);
  assert.equal(approved.length, 1);
  assert.equal(approved[0].is_active, true);
  assert.equal(approved[0].interval_minutes, 15);

  const summary = await api.runMonitoringCheck();
  assert.equal(summary.checked_count, 1);

  const hist = await api.listMonitoringHistory("case-001", 10);
  assert.ok(hist.length >= 1);

  const monCsv = await api.exportMonitoringReport("csv");
  const monXlsx = await api.exportMonitoringReport("xlsx");
  assert.match(monCsv, /\.csv$/);
  assert.match(monXlsx, /\.xlsx$/);

  // Revoke monitoring approval and confirm future checks refuse it
  const revoked = await api.revokeMonitoringBatch(["case-001"]);
  assert.equal(revoked[0].is_active, false);
  assert.ok(revoked[0].revoked_at);

  await assert.rejects(
    () => api.runMonitoringCheck(),
    /No active approved monitoring URLs/
  );

  // Expected Output: exact 24 headers & populated row per case
  assert.equal(api.EXPECTED_OUTPUT_HEADERS.length, 24);
  const cases = await api.listCases();
  const row = api.buildExpectedOutputRow(cases[0]);
  assert.equal(Object.keys(row).length, 24);
  assert.ok(row.complaint_id);
  assert.ok(row.capture_timestamp);
});
