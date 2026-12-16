import type { CaseRecord } from "../types/kavalan";

function makeMockScreenshotDataUrl(
  title: string,
  domain: string,
  accent: string,
  headline: string,
  badge: string,
  gradCam = false
): string {
  const heatmapLayer = gradCam
    ? `<defs>
         <radialGradient id="heat1" cx="32%" cy="66%" r="28%">
           <stop offset="0%" stop-color="#ef4444" stop-opacity="0.72"/>
           <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.38"/>
           <stop offset="100%" stop-color="#22c55e" stop-opacity="0"/>
         </radialGradient>
         <radialGradient id="heat2" cx="28%" cy="35%" r="24%">
           <stop offset="0%" stop-color="#ef4444" stop-opacity="0.62"/>
           <stop offset="65%" stop-color="#eab308" stop-opacity="0.25"/>
           <stop offset="100%" stop-color="#22c55e" stop-opacity="0"/>
         </radialGradient>
       </defs>
       <rect x="48" y="76" width="704" height="340" rx="12" fill="url(#heat1)"/>
       <rect x="48" y="76" width="704" height="340" rx="12" fill="url(#heat2)"/>
       <rect x="530" y="92" width="196" height="24" rx="5" fill="#0f172a" stroke="#f59e0b"/>
       <text x="542" y="108" fill="#fde68a" font-family="monospace" font-size="11" font-weight="bold">GRAD-CAM SALIENCY</text>`
    : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="460" viewBox="0 0 800 460">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#1e293b"/>
      </linearGradient>
    </defs>
    <rect width="800" height="460" fill="url(#bg)"/>
    <rect width="800" height="44" fill="#0b1120"/>
    <circle cx="24" cy="22" r="6" fill="#ef4444"/>
    <circle cx="44" cy="22" r="6" fill="#f59e0b"/>
    <circle cx="64" cy="22" r="6" fill="#22c55e"/>
    <rect x="92" y="10" width="540" height="24" rx="6" fill="#1e293b"/>
    <text x="108" y="26" fill="#94a3b8" font-family="monospace" font-size="12">https://${domain}/checkout</text>
    <rect x="48" y="76" width="704" height="340" rx="12" fill="#111827" stroke="${accent}" stroke-width="2"/>
    <rect x="76" y="102" width="160" height="26" rx="13" fill="${accent}" opacity="0.2"/>
    <text x="92" y="119" fill="${accent}" font-family="sans-serif" font-size="12" font-weight="bold">${badge}</text>
    <text x="76" y="168" fill="#f8fafc" font-family="sans-serif" font-size="28" font-weight="bold">${title}</text>
    <text x="76" y="204" fill="#cbd5e1" font-family="sans-serif" font-size="16">${headline}</text>
    <rect x="76" y="236" width="310" height="136" rx="8" fill="#1e293b"/>
    <text x="96" y="268" fill="#e2e8f0" font-family="sans-serif" font-size="14" font-weight="bold">Instant Verification / Fee</text>
    <text x="96" y="296" fill="#94a3b8" font-family="monospace" font-size="13">UPI: pay.verify@ybl</text>
    <rect x="96" y="318" width="180" height="34" rx="6" fill="${accent}"/>
    <text x="132" y="340" fill="#ffffff" font-family="sans-serif" font-size="14" font-weight="bold">PROCEED TO PAY</text>
    <rect x="418" y="236" width="304" height="136" rx="8" fill="#0f172a" stroke="#334155"/>
    <text x="438" y="268" fill="#94a3b8" font-family="sans-serif" font-size="13">PASSIVE CAPTURE SNAPSHOT</text>
    <text x="438" y="296" fill="#64748b" font-family="monospace" font-size="12">No forms submitted</text>
    <text x="438" y="320" fill="#64748b" font-family="monospace" font-size="12">GET-only isolated browser</text>
    <text x="438" y="344" fill="#64748b" font-family="monospace" font-size="12">SHA-256 sealed evidence</text>
    ${heatmapLayer}
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function getGradCamPreviewUrl(caseItem: CaseRecord): string {
  const accentMap = {
    Critical: "#ef4444",
    High: "#f97316",
    Medium: "#eab308",
    Low: "#22c55e",
  } as const;
  return makeMockScreenshotDataUrl(
    caseItem.capture.page_title ?? caseItem.domain,
    caseItem.domain,
    accentMap[caseItem.website_risk.risk_level],
    caseItem.website_risk.fraud_type,
    `${caseItem.website_risk.risk_level.toUpperCase()} SALIENCY`,
    true
  );
}

export const MOCK_CASES: CaseRecord[] = [
  {
    id: "case-001",
    complaint_id: "NCRP-2026-4018",
    raw_url: "https://tn-ebill-quickpay.test/pay?ref=8821",
    final_url: "https://tn-ebill-quickpay.test/checkout/upi",
    domain: "tn-ebill-quickpay.test",
    indicators: {
      urls: [
        "https://tn-ebill-quickpay.test/pay?ref=8821",
        "https://cdn-assets-ebill.test/static/qr.png",
      ],
      social_handles: ["@tneb_helpdesk_fake"],
      telegram: ["@ebill_support_bot"],
      whatsapp: ["+91-90000-11223"],
      emails: ["support@tn-ebill-quickpay.test"],
      phones: ["+91-90000-11223", "+91-90000-44556"],
      upi_ids: ["tneb.quick@ybl", "merchant8821@axl"],
    },
    intel_status: "Under Monitoring",
    blacklist_status: "Confirmed Blacklisted",
    blacklist_source: "TN-CCW-Feed-v2",
    capture: {
      status: "Success",
      http_status: 200,
      screenshot_path: makeMockScreenshotDataUrl(
        "TANGEDCO Quick Bill Portal",
        "tn-ebill-quickpay.test",
        "#ef4444",
        "Disconnection notice: Pay overdue electricity bill within 2 hours.",
        "IMPERSONATION ALERT"
      ),
      screenshot_sha256:
        "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      page_title: "TN Electricity Quick Pay — Urgent Settlement",
      visible_text_excerpt:
        "Your electricity connection will be disconnected tonight at 9:30 PM unless consumer fee of Rs. 2,450 is settled immediately via UPI.",
      captured_at: "2026-12-14T08:15:00Z",
    },
    domain_intel: {
      registrar: "Example Registrar Pvt Ltd",
      created_at: "2026-12-09T11:20:00Z",
      expires_at: "2027-12-09T11:20:00Z",
      domain_age_days: 5,
      nameservers: ["ns1.bulletproof-dns.example", "ns2.bulletproof-dns.example"],
      mx_records: ["mail.tn-ebill-quickpay.test"],
      resolved_ips: ["198.51.100.42"],
      hosting_org: "SynthCloud Hosting Ltd",
      asn: "AS64512",
      ssl_issuer: "Let's Encrypt E6",
      ssl_valid_to: "2027-03-09T11:20:00Z",
    },
    payment_intel: {
      modes: ["UPI", "QR Code"],
      gateway: "Unverified Direct VPA",
      gateway_domain: "pay-relay.invalid",
      beneficiary_visible: false,
      anonymous_indicator: true,
      suspicious_indicator: true,
      illegal_gateway_indicator: "Yes",
      upi_ids: ["tneb.quick@ybl", "merchant8821@axl"],
      qr_image_path: null,
      payment_red_flags: [
        {
          code: "PAY_ANON_VPA",
          label: "Personal VPA posing as utility portal",
          weight: 28,
          reason: "Beneficiary name hidden; personal @ybl handle used for state utility.",
        },
        {
          code: "PAY_UNREGISTERED_RELAY",
          label: "Unlicensed payment relay domain",
          weight: 22,
          reason: "Checkout redirects to pay-relay.invalid without RBI PA/PG registration.",
        },
      ],
      payment_risk_score: 88,
    },
    website_risk: {
      website_type: "Utility Bill Impersonation",
      fraud_type: "Phishing / Fake Utility Payment",
      ai_confidence: 0.942,
      website_red_flags: [
        {
          category: "Domain",
          label: "Newly registered domain (5 days)",
          weight: 25,
          reason: "Registered 5 days prior to NCRP complaint spike.",
        },
        {
          category: "Content",
          label: "Urgency & disconnection coercion",
          weight: 20,
          reason: "Threatens immediate power disconnection to force UPI transfer.",
        },
        {
          category: "Payment",
          label: "Personal UPI handle for government utility",
          weight: 28,
          reason: "Official TANGEDCO portals never collect via personal @ybl VPAs.",
        },
        {
          category: "Correlation",
          label: "Shared IP with 3 blacklisted domains",
          weight: 18,
          reason: "198.51.100.42 hosts multiple active utility-scam sites.",
        },
      ],
      red_flag_percentage: 94.2,
      risk_level: "Critical",
    },
    related_domains: [
      { domain: "tneb-online-bill.test", relation_type: "Shared IP" },
      { domain: "chennai-watertax.test", relation_type: "Shared NS" },
      { domain: "pay-relay.invalid", relation_type: "Redirect" },
      { domain: "ebill-tn-portal.example", relation_type: "Look-alike" },
      { domain: "fast-upi-settle.test", relation_type: "Shared UPI" },
    ],
    verification: {
      status: "Pending",
      verified_category: null,
      reviewer_remarks: "",
      action_recommended: "Notice",
    },
    narration_excerpt:
      "Complainant received SMS claiming TNEB disconnection; clicked link and was prompted for instant UPI fee via pay-relay.invalid.",
  },
  {
    id: "case-002",
    complaint_id: "NCRP-2026-4119",
    raw_url: "https://apex-quant-returns.example/vip-join",
    final_url: "https://apex-quant-returns.example/vip-join",
    domain: "apex-quant-returns.example",
    indicators: {
      urls: ["https://apex-quant-returns.example/vip-join"],
      social_handles: ["@apex_quant_official"],
      telegram: ["@apex_vip_signals", "@mentor_arjun_trade"],
      whatsapp: ["+91-90000-77881"],
      emails: ["desk@apex-quant-returns.example"],
      phones: ["+91-90000-77881"],
      upi_ids: ["apex.desk99@okicici"],
    },
    intel_status: "Blacklisted",
    blacklist_status: "Reported",
    blacklist_source: "I4C-Mule-Watch",
    capture: {
      status: "Success",
      http_status: 200,
      screenshot_path: makeMockScreenshotDataUrl(
        "Apex Quant VIP Trading",
        "apex-quant-returns.example",
        "#f97316",
        "Guaranteed 32% weekly institutional returns via AI algo desk.",
        "HIGH RISK INVESTMENT"
      ),
      screenshot_sha256:
        "4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a",
      page_title: "Apex Quant — Institutional AI Trading Desk",
      visible_text_excerpt:
        "Join our SEBI-exempt VIP pool. Minimum deposit Rs. 25,000. Instant withdrawal guaranteed after 7-day lock-in.",
      captured_at: "2026-12-14T07:50:00Z",
    },
    domain_intel: {
      registrar: "Offshore Domains Inc",
      created_at: "2026-11-28T06:00:00Z",
      expires_at: "2027-11-28T06:00:00Z",
      domain_age_days: 16,
      nameservers: ["ns1.cdn-shield.example", "ns2.cdn-shield.example"],
      mx_records: [],
      resolved_ips: ["203.0.113.84"],
      hosting_org: "CloudEdge Transit",
      asn: "AS64520",
      ssl_issuer: "ZeroSSL RSA",
      ssl_valid_to: "2027-02-26T06:00:00Z",
    },
    payment_intel: {
      modes: ["UPI", "IMPS", "USDT"],
      gateway: "P2P Mule Rotation",
      gateway_domain: null,
      beneficiary_visible: false,
      anonymous_indicator: true,
      suspicious_indicator: true,
      illegal_gateway_indicator: "Requires Verification",
      upi_ids: ["apex.desk99@okicici"],
      qr_image_path: null,
      payment_red_flags: [
        {
          code: "PAY_MULE_ROTATION",
          label: "Rotating personal UPI / IMPS accounts",
          weight: 26,
          reason: "Account details change per session; no corporate merchant ID.",
        },
      ],
      payment_risk_score: 76,
    },
    website_risk: {
      website_type: "Fake Investment / Pig Butchering",
      fraud_type: "Investment Fraud",
      ai_confidence: 0.89,
      website_red_flags: [
        {
          category: "Content",
          label: "Unrealistic guaranteed return claim (32%/wk)",
          weight: 24,
          reason: "Promises guaranteed institutional profits without SEBI registration.",
        },
        {
          category: "Domain",
          label: "Young domain (16 days) with privacy proxy",
          weight: 18,
          reason: "Registrant masked; no verifiable corporate address.",
        },
        {
          category: "Payment",
          label: "Telegram-coordinated mule UPI deposits",
          weight: 26,
          reason: "Directs victims to Telegram handlers for deposit VPAs.",
        },
      ],
      red_flag_percentage: 78,
      risk_level: "High",
    },
    related_domains: [
      { domain: "quant-alpha-pro.test", relation_type: "Shared SSL" },
      { domain: "vip-signals-in.example", relation_type: "Shared NS" },
    ],
    verification: {
      status: "Confirmed",
      verified_category: "Investment Fraud",
      reviewer_remarks: "Verified against 4 linked NCRP complaints from Coimbatore.",
      action_recommended: "Notice",
    },
    transactions: [
      {
        id: "txn-201",
        amount_inr: 25000,
        timestamp: "2026-12-13T10:15:00Z",
        upi_id: "apex.desk99@okicici",
        beneficiary_label: "Mule Account A (Coimbatore)",
        utr_ref: "634819204411",
      },
      {
        id: "txn-202",
        amount_inr: 75000,
        timestamp: "2026-12-14T08:30:00Z",
        upi_id: "apex.desk99@okicici",
        beneficiary_label: "Mule Account B (IMPS Relay)",
        utr_ref: "634901882734",
      },
    ],
    narration_excerpt:
      "Victim was added to Telegram VIP signals group and instructed to transfer Rs. 25,000 + Rs. 75,000 to rotating UPI VPA apex.desk99@okicici.",
  },
  {
    id: "case-003",
    complaint_id: "NCRP-2026-4135",
    raw_url: "https://courier-customs-clearance.test/track/TN904",
    final_url: "https://courier-customs-clearance.test/track/TN904",
    domain: "courier-customs-clearance.test",
    indicators: {
      urls: ["https://courier-customs-clearance.test/track/TN904"],
      social_handles: [],
      telegram: [],
      whatsapp: ["+91-90000-33221"],
      emails: ["customs-hold@courier-customs-clearance.test"],
      phones: ["+91-90000-33221"],
      upi_ids: ["parcel.fee@paytm"],
    },
    intel_status: "Under Monitoring",
    blacklist_status: "Suspected",
    blacklist_source: null,
    capture: {
      status: "CAPTCHA",
      http_status: 403,
      screenshot_path: makeMockScreenshotDataUrl(
        "Express Customs Hold",
        "courier-customs-clearance.test",
        "#eab308",
        "Bot challenge encountered — recorded as CAPTCHA (no evasion attempted).",
        "BOT CHALLENGE"
      ),
      screenshot_sha256:
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      page_title: "Security Check | Parcel Clearance",
      visible_text_excerpt:
        "Please complete verification to view parcel customs duty status.",
      captured_at: "2026-12-14T08:05:00Z",
    },
    domain_intel: {
      registrar: "GlobalNic Test",
      created_at: "2026-10-20T09:00:00Z",
      expires_at: "2027-10-20T09:00:00Z",
      domain_age_days: 55,
      nameservers: ["ns1.example-host.test", "ns2.example-host.test"],
      mx_records: ["mx.courier-customs-clearance.test"],
      resolved_ips: ["192.0.2.77"],
      hosting_org: "TestNet Hosting",
      asn: "AS64533",
      ssl_issuer: "Let's Encrypt R11",
      ssl_valid_to: "2027-01-18T09:00:00Z",
    },
    payment_intel: {
      modes: ["UPI"],
      gateway: null,
      gateway_domain: null,
      beneficiary_visible: true,
      anonymous_indicator: false,
      suspicious_indicator: true,
      illegal_gateway_indicator: "No",
      upi_ids: ["parcel.fee@paytm"],
      qr_image_path: null,
      payment_red_flags: [
        {
          code: "PAY_SMALL_FEE_LURE",
          label: "Micro-fee parcel clearance lure",
          weight: 16,
          reason: "Requests Rs. 49 customs re-delivery fee via consumer VPA.",
        },
      ],
      payment_risk_score: 52,
    },
    website_risk: {
      website_type: "Delivery / Customs Phishing",
      fraud_type: "Courier Scam",
      ai_confidence: 0.72,
      website_red_flags: [
        {
          category: "Content",
          label: "Fake customs hold notice",
          weight: 22,
          reason: "Impersonates national courier customs clearance.",
        },
        {
          category: "Domain",
          label: "Hyphenated look-alike domain",
          weight: 14,
          reason: "Mimics official logistics terminology.",
        },
      ],
      red_flag_percentage: 56,
      risk_level: "Medium",
    },
    related_domains: [
      { domain: "express-parcel-duty.test", relation_type: "Shared IP" },
      { domain: "tn-ebill-quickpay.test", relation_type: "Shared NS" },
    ],
    verification: {
      status: "Further Examination",
      verified_category: "Courier Scam",
      reviewer_remarks: "CAPTCHA blocked full page capture; awaiting officer review.",
      action_recommended: "Verify",
    },
    linked_complaint_ids: ["NCRP-2026-4135", "NCRP-2026-4141", "NCRP-2026-4148"],
    narration_excerpt:
      "Three separate complainants reported identical customs duty links resolving to 192.0.2.77 and express-parcel-duty.test.",
  },
  {
    id: "case-004",
    complaint_id: "NCRP-2026-4150",
    raw_url: "https://madras-book-fair.example/schedule",
    final_url: "https://madras-book-fair.example/schedule",
    domain: "madras-book-fair.example",
    indicators: {
      urls: ["https://madras-book-fair.example/schedule"],
      social_handles: ["@madrasbookfair"],
      telegram: [],
      whatsapp: [],
      emails: ["info@madras-book-fair.example"],
      phones: [],
      upi_ids: [],
    },
    intel_status: "Whitelisted",
    blacklist_status: "Not Found",
    blacklist_source: null,
    capture: {
      status: "Success",
      http_status: 200,
      screenshot_path: makeMockScreenshotDataUrl(
        "Madras Book Fair 2026",
        "madras-book-fair.example",
        "#22c55e",
        "Official exhibition stall directory and public schedule.",
        "LOW RISK / BENIGN"
      ),
      screenshot_sha256:
        "2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae",
      page_title: "Madras Book Fair — Official Schedule",
      visible_text_excerpt:
        "Welcome to the annual Madras Book Fair. Entry tickets available at the venue counters.",
      captured_at: "2026-12-14T06:40:00Z",
    },
    domain_intel: {
      registrar: "INRegistry Partner",
      created_at: "2020-01-12T10:00:00Z",
      expires_at: "2028-01-12T10:00:00Z",
      domain_age_days: 2528,
      nameservers: ["ns1.civic-dns.example", "ns2.civic-dns.example"],
      mx_records: ["mail.madras-book-fair.example"],
      resolved_ips: ["198.51.100.200"],
      hosting_org: "National Civic Cloud",
      asn: "AS64540",
      ssl_issuer: "DigiCert Global G2",
      ssl_valid_to: "2027-06-01T10:00:00Z",
    },
    payment_intel: {
      modes: [],
      gateway: null,
      gateway_domain: null,
      beneficiary_visible: true,
      anonymous_indicator: false,
      suspicious_indicator: false,
      illegal_gateway_indicator: "No",
      upi_ids: [],
      qr_image_path: null,
      payment_red_flags: [],
      payment_risk_score: 5,
    },
    website_risk: {
      website_type: "Informational / Event",
      fraud_type: "None Detected",
      ai_confidence: 0.91,
      website_red_flags: [
        {
          category: "Domain",
          label: "Established domain (> 6 years)",
          weight: 0,
          reason: "Long-standing registration with valid organization SSL.",
        },
      ],
      red_flag_percentage: 8,
      risk_level: "Low",
    },
    related_domains: [],
    verification: {
      status: "Benign",
      verified_category: "Benign / False Positive",
      reviewer_remarks: "Verified legitimate event site; mistakenly typed in complaint.",
      action_recommended: "Other",
    },
  },
  {
    id: "case-005",
    complaint_id: "NCRP-2026-4182",
    raw_url: "https://rto-echallan-verify.test/download/app",
    final_url: "https://apk-mirror-rto.test/dl/rto-echallan-v4.apk",
    domain: "rto-echallan-verify.test",
    indicators: {
      urls: [
        "https://rto-echallan-verify.test/download/app",
        "https://apk-mirror-rto.test/dl/rto-echallan-v4.apk",
      ],
      social_handles: [],
      telegram: ["@rto_challan_bot"],
      whatsapp: ["+91-90000-55119"],
      emails: [],
      phones: ["+91-90000-55119"],
      upi_ids: [],
    },
    intel_status: "Blacklisted",
    blacklist_status: "Confirmed Blacklisted",
    blacklist_source: "TN-CyberWing-Malware-Watch",
    capture: {
      status: "Success",
      http_status: 200,
      screenshot_path: makeMockScreenshotDataUrl(
        "RTO e-Challan APK Portal",
        "rto-echallan-verify.test",
        "#ef4444",
        "Download RTO e-Challan verification APK to clear pending traffic fine.",
        "MALWARE / APK DROPPER"
      ),
      screenshot_sha256:
        "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      page_title: "Parivahan e-Challan Notice — Download App",
      visible_text_excerpt:
        "Pending vehicle challan Rs. 2,000. Install rto-echallan-v4.apk immediately to view photo evidence and pay.",
      captured_at: "2026-12-15T11:20:00Z",
    },
    domain_intel: {
      registrar: "AnonHost Registry",
      created_at: "2026-12-10T04:00:00Z",
      expires_at: "2027-12-10T04:00:00Z",
      domain_age_days: 5,
      nameservers: ["ns1.fastflux-dns.test", "ns2.fastflux-dns.test"],
      mx_records: [],
      resolved_ips: ["198.51.100.142", "198.51.100.143"],
      hosting_org: "BulletProof Transit",
      asn: "AS64555",
      ssl_issuer: "Let's Encrypt R10",
      ssl_valid_to: "2027-03-10T04:00:00Z",
    },
    payment_intel: {
      modes: [],
      gateway: null,
      gateway_domain: null,
      beneficiary_visible: false,
      anonymous_indicator: true,
      suspicious_indicator: true,
      illegal_gateway_indicator: "Requires Verification",
      upi_ids: [],
      qr_image_path: null,
      payment_red_flags: [],
      payment_risk_score: 40,
    },
    website_risk: {
      website_type: "Malicious APK Dropper",
      fraud_type: "Malware / SMS Stealer APK",
      ai_confidence: 0.96,
      website_red_flags: [
        {
          category: "Content",
          label: "Direct APK download impersonating government RTO",
          weight: 30,
          reason: "Serves sideloaded Android APK requesting SMS & install permissions.",
        },
        {
          category: "Domain",
          label: "Newly registered dropper domain (5 days)",
          weight: 22,
          reason: "Multi-A fast-flux DNS pointing to bulletproof ASN.",
        },
      ],
      red_flag_percentage: 89,
      risk_level: "Critical",
    },
    related_domains: [
      { domain: "apk-mirror-rto.test", relation_type: "Redirect" },
      { domain: "parivahan-fine-check.example", relation_type: "Look-alike" },
    ],
    verification: {
      status: "Pending",
      verified_category: null,
      reviewer_remarks: "",
      action_recommended: "Block",
    },
    apk_evidence: {
      filename: "rto-echallan-v4.apk",
      package_name: "com.rto.challan.helper.test",
      sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      download_url: "https://apk-mirror-rto.test/dl/rto-echallan-v4.apk",
      permissions_flagged: ["READ_SMS", "RECEIVE_SMS", "REQUEST_INSTALL_PACKAGES"],
    },
    narration_excerpt:
      "WhatsApp message sent fake traffic challan APK; passive capture intercepted download URL without writing binary to disk.",
  },
];
