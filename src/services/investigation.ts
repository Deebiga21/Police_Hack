import { invoke } from "@tauri-apps/api/core";
import { isUsingMockBackend } from "./kavalanApi";

export interface Entry {
  id: number;
  case_id: string;
  at: string;
  kind: string;
  acknowledged: boolean;
  data: {
    changed?: string[];
    changes?: Record<string, [unknown, unknown]>;
    fields?: Record<string, unknown>;
    sha256?: string;
    domain?: string;
    flags?: { key: string; label: string; decision: string }[];
    status?: string;
    verified_category?: string;
    reviewer_remarks?: string;
  };
}
export interface Details {
  job: { minutes: number; due: string } | null;
  history: Entry[];
  alerts: Entry[];
  reviews: Entry[];
  intelligence: {source:string;status:string;reason:string;observed_at:string;confidence:number}[];
  thresholds: number[];
}

type Actions = {
  configure_monitor: {case_id:string; minutes:number};
  acknowledge_alert: {id:number};
  import_intelligence: {csv_text:string};
  review_flags: {case_id:string; decisions:Record<string,string>};
  export_monitoring: {format:"csv"|"xlsx"};
};

export async function investigation(caseId: string): Promise<Details> {
  if (isUsingMockBackend()) return {job:null,history:[],alerts:[],reviews:[],intelligence:[],thresholds:[25,50,75]};
  return invoke("investigation", {case_id: caseId});
}

export async function updateInvestigation<K extends keyof Actions>(command: K, args: Actions[K]) {
  if (isUsingMockBackend()) throw new Error("This operation needs the local desktop database.");
  return invoke<string | number | null>(command, args);
}
