import { useEffect, useState } from "react";
import type { CaseRecord } from "../types/kavalan";
import { getCaptureScreenshot, isUsingMockBackend } from "./kavalanApi";

export function hasCapture(c: CaseRecord) {
  return c.capture.status === "Success" && hasScreenshot(c);
}

function hasScreenshot(c: CaseRecord) {
  return !!c.capture.screenshot_path &&
    /^[a-f0-9]{64}$/i.test(c.capture.screenshot_sha256 ?? "");
}

export function captureLabel(c: CaseRecord) {
  if (!c.raw_url) return "No website URL";
  if (c.capture.visible_text_excerpt?.startsWith("Offline Air-Gapped Mode active:") &&
      !c.capture.http_status && !c.capture.screenshot_path) return "Offline · not captured";
  return hasCapture(c) ? "Success" : c.capture.status === "Success" ? "Evidence missing" : c.capture.status;
}

export function riskLabel(c: CaseRecord) {
  return hasCapture(c) ? c.website_risk.risk_level : "Partial";
}

export function categoryLabel(c: CaseRecord) {
  if (!hasCapture(c) && c.website_risk.risk_level === "Low") return "Further examination required";
  return c.website_risk.fraud_type;
}

// Never render the previous case's bytes while the next IPC request is pending.
export function useScreenshot(c: CaseRecord | null) {
  const [image, setImage] = useState<{ key: string; url: string } | null>(null);
  const id = c?.id;
  const key = c && hasScreenshot(c) ? JSON.stringify([id, c.capture.screenshot_sha256]) : null;
  useEffect(() => {
    setImage(null);
    if (!id || !key || isUsingMockBackend()) return;
    let current = true;
    void getCaptureScreenshot(id).then(url => {
      if (current && url && /^data:image\/(png|jpeg);base64,/.test(url)) setImage({ key, url });
    }).catch(() => { if (current) setImage(null); });
    return () => { current = false; };
  }, [id, key]);
  if (isUsingMockBackend()) return c?.capture.screenshot_path?.startsWith("data:image/") ? c.capture.screenshot_path : null;
  return image?.key === key ? image.url : null;
}
