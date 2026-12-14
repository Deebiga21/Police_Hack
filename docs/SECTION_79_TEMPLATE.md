---
template_id: tn-cybercrime-sec79-3b-takedown
template_version: "1.0.0"
contract_version: "1.0.0"
language: en
status: DRAFT-FOR-LEGAL-REVIEW
placeholder_syntax: "double-brace dotted keys"
registry: docs/CONTRACTS.md#13-notice-placeholder-registry-used-by-docssection_79_templatemd
---

<!--
DRAFTING NOTES — stripped from DOCX/PDF output (HTML comments are never rendered)

1. STATUS: This is a DRAFT template. It must be reviewed by the Cyber Crime Wing's legal
   advisor / competent authority before operational use. Kavalan only fills placeholders;
   it never decides wording, legal sections, or whether a notice is issued.

2. ISSUING AUTHORITY: Rule 3(1)(d) of the IT (Intermediary Guidelines and Digital Media
   Ethics Code) Rules, 2021, as amended in October 2025, requires a reasoned, URL-specific
   intimation issued by an officer of prescribed seniority (for police: Deputy Inspector
   General or above), with periodic senior review. The app enforces the rank gate
   (AGENTS.md H5). The investigating officer prepares; the qualifying authority signs.

3. COMPLIANCE WINDOW: {{notice.compliance_window_hours}} is read from app settings and has
   NO built-in default. Public reporting indicates 36 hours under the October 2025 amendment
   and a later reduction reported in 2026. The maintainer MUST confirm the figure currently
   in force in the Gazette before each release.

4. PRESERVATION PERIOD: {{notice.preservation_days}} is a settings value (default 180).
   Confirm against the currently applicable rule.

5. LEGAL PROVISIONS: {{fraud.legal_provisions}} is officer-entered at verification. Examples
   an officer might select (to be confirmed by the officer / legal advisor, not auto-applied):
   BNS 2023 s.318(4) (cheating), s.319(2) (cheating by personation), s.336(3) (forgery for
   purpose of cheating); IT Act 2000 s.66C (identity theft), s.66D (cheating by personation
   using computer resource).

6. NOT A SECTION 69A ORDER: This notice does not invoke Section 69A blocking procedure.
   Do not add 69A language without legal advice.

7. BILINGUAL: A Tamil rendering may be added in a later minor version (language: "ta").

8. Every placeholder in this template must be supplied by the application (CONTRACTS.md §13). A missing
   or empty value stops generation.
-->

**GOVERNMENT OF TAMIL NADU**
**TAMIL NADU POLICE — CYBER CRIME WING**

{{notice.letterhead_address}}

---

**Reference No.:** {{notice.reference_no}}  
**Date:** {{notice.date}}  
**Place:** {{notice.place}}

**TO,**  
The Nodal Officer / Grievance Officer  
{{intermediary.name}} ({{intermediary.type}})  
{{intermediary.address}}  
Email: {{intermediary.email}}  
Portal: {{intermediary.portal_url}}

---

## NOTICE UNDER SECTION 79(3)(b) OF THE INFORMATION TECHNOLOGY ACT, 2000, READ WITH RULE 3(1)(d) OF THE INFORMATION TECHNOLOGY (INTERMEDIARY GUIDELINES AND DIGITAL MEDIA ETHICS CODE) RULES, 2021

**Subject:** Intimation for expeditious removal / disabling of access to unlawful information — fraudulent website **{{target.url}}** — NCRP Complaint ID **{{complaint.id}}**

---

### 1. Authority

1.1 The undersigned is an officer of the Tamil Nadu Police, an agency of the appropriate Government, authorised to issue intimations to intermediaries under Section 79(3)(b) of the Information Technology Act, 2000 ("the Act") read with Rule 3(1)(d) of the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021 ("the Rules"), holding the rank of **{{officer.issuing.rank}}**.

1.2 This notice is issued in the course of the investigation of the complaint referred to below and constitutes a reasoned written intimation of the specific information, data and communication link identified in Paragraph 3.

### 2. Background

2.1 A complaint bearing National Cyber Crime Reporting Portal (NCRP) Complaint ID **{{complaint.id}}**, registered on **{{complaint.date}}**, reports financial fraud in which the website identified below was used to induce the complainant to part with money.

2.2 The website was examined by the Cyber Crime Wing using passive observation only. No credentials were entered, no payments were made and no forms were submitted on the website during examination.

2.3 The case was reviewed and **verified by a human officer** (Verification Ref. **{{verification.id}}**, dated **{{verification.date}}**), who confirmed the evidence captured and classified the website as: **{{fraud.category}}** ({{fraud.subcategory}}).

### 3. Particulars of the unlawful information

| Item | Particulars |
|---|---|
| Complaint ID | {{complaint.id}} |
| Internal case reference | {{case.id}} |
| URL reported | {{target.url}} |
| Final redirected URL | {{target.final_url}} |
| Domain | {{target.domain}} |
| IP address(es) | {{target.ip}} |
| Hosting network / ASN | {{target.asn_org}} |
| Domain registrar | {{target.registrar}} |
| Domain registered on | {{target.registered_on}} |
| Verified fraud category | {{fraud.category}} |
| Evidence captured on | {{evidence.captured_at_ist}} ({{evidence.captured_at_utc}}) |
| **SHA-256 evidence hash** (screenshot) | `{{evidence.sha256}}` |

### 4. Reasons for the intimation

4.1 Summary of the unlawful use of the information and communication link:

> {{fraud.summary}}

4.2 On the material available, the above information is being used to commit acts punishable under: **{{fraud.legal_provisions}}**.

4.3 The intermediary is informed that this intimation provides it with actual knowledge, for the purposes of Section 79(3)(b) of the Act, that the information, data or communication link identified in Paragraph 3, residing in or connected to a computer resource controlled by the intermediary, is being used to commit an unlawful act.

### 5. Action required

5.1 The intermediary is requested to **expeditiously remove or disable access** to the information, data and communication link identified in Paragraph 3 (including the domain, hosting, content delivery and any associated sub-pages or mirrors serving the same content, to the extent controlled by the intermediary), within **{{notice.compliance_window_hours}} hours** of receipt of this notice, as required under Rule 3(1)(d) of the Rules as in force on the date of this notice.

5.2 Such removal or disabling must be carried out **without vitiating the evidence in any manner**, as provided in Section 79(3)(b) of the Act.

5.3 The intermediary is further requested to **preserve**, and not delete or alter, all information and associated records relating to the above (including account/subscriber and registration details, payment and billing records, access and server logs, IP address logs, and content) for **{{notice.preservation_days}} days**, or such longer period as may be notified, for the purposes of investigation, and to make them available to the undersigned on lawful request.

5.4 Please confirm compliance, with the date and time of action taken, in writing to the undersigned at **{{officer.issuing.email}}** with a copy to **{{officer.prepared.email}}**, quoting Reference No. **{{notice.reference_no}}**.

### 6. Consequence of non-compliance

6.1 Under Section 79(3)(b) of the Act, an intermediary that, upon receiving actual knowledge or being notified by the appropriate Government or its agency, fails to expeditiously remove or disable access to the material in question without vitiating the evidence, does not qualify for the exemption from liability under Section 79(1) of the Act in respect of that material.

6.2 This notice is issued without prejudice to any other right, remedy or action available to the Government of Tamil Nadu, the Tamil Nadu Police or any other competent authority under the Act or any other law.

### 7. Integrity of evidence

7.1 The screenshot annexed to this notice was captured by the Kavalan system on **{{evidence.captured_at_ist}}** (HTTP status **{{evidence.http_status}}**, page title "{{evidence.page_title}}") using: {{evidence.tool_versions}}.

7.2 The SHA-256 hash of the screenshot file is **`{{evidence.sha256}}`**. Any alteration of the file will change this value. The hash was verified by the undersigned's office against the stored evidence before this notice was generated.

---

**Issued by (Authorised Officer):**

&nbsp;

&nbsp;

(Signature)

**{{officer.issuing.name}}**  
{{officer.issuing.rank}} — {{officer.issuing.designation}}  
{{officer.issuing.unit}}  
Badge / ID No.: {{officer.issuing.badge_no}}  
Email: {{officer.issuing.email}} | Phone: {{officer.issuing.phone}}

**Prepared by (Investigating Officer):**  
{{officer.prepared.name}}, {{officer.prepared.rank}} — {{officer.prepared.designation}}  
Badge / ID No.: {{officer.prepared.badge_no}}  
Email: {{officer.prepared.email}} | Phone: {{officer.prepared.phone}}

**Copy to:** Case file — Complaint ID {{complaint.id}}

---

## ANNEXURE A — Evidence particulars

| Field | Value |
|---|---|
| Case reference | {{case.id}} |
| Requested URL | {{target.url}} |
| Final URL after redirects | {{target.final_url}} |
| Domain | {{target.domain}} |
| IP address(es) | {{target.ip}} |
| TLS certificate issuer | {{target.ssl_issuer}} |
| Registrar / registration date | {{target.registrar}} / {{target.registered_on}} |
| Capture time (IST / UTC) | {{evidence.captured_at_ist}} / {{evidence.captured_at_utc}} |
| Screenshot file | {{evidence.screenshot_filename}} |
| **SHA-256** | `{{evidence.sha256}}` |
| Capture method | Passive, read-only browser capture; no form submission, no credentials, no payment |

## ANNEXURE B — Verification record

| Field | Value |
|---|---|
| Verification reference | {{verification.id}} |
| Verified on | {{verification.date}} |
| Verified fraud category | {{fraud.category}} / {{fraud.subcategory}} |
| Legal provisions identified by the officer | {{fraud.legal_provisions}} |
| Verifying officer | {{officer.issuing.name}} ({{officer.issuing.rank}}) |

## ANNEXURE C — Screenshot of the website

{{evidence.screenshot_image}}

*Screenshot SHA-256: `{{evidence.sha256}}`*

---

*DRAFT generated by Kavalan for officer review and signature. This document has no legal effect until signed by the authorised officer and issued through the official channel. Kavalan does not transmit this notice.*
