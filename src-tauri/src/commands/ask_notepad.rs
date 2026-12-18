use crate::contracts::case_record::CaseRecord;
use crate::db::connection::open_db;
use crate::db::cases::get_case;
use crate::error::Result;
use tauri::State;

#[derive(serde::Serialize)]
pub struct NotepadResponse {
    pub reply: String,
    pub action_taken: Option<String>,
}

#[tauri::command(rename_all = "snake_case")]
pub fn ask_notepad_agent(
    case_id: Option<String>,
    prompt: String,
    state: State<'_, super::ingest::AppState>,
) -> Result<NotepadResponse> {
    // Build context from active case if provided
    let case_context = if let Some(cid) = &case_id {
        let conn = open_db()?;
        match get_case(&conn, cid)? {
            Some(c) => Some(format_case_context(&c)),
            None => None,
        }
    } else {
        None
    };

    let full_prompt = match &case_context {
        Some(ctx) => format!(
            "CASE CONTEXT:\n{ctx}\n\nOFFICER QUERY: {prompt}\n\nAnswer based only on the case context above. Do not invent facts.",
        ),
        None => prompt,
    };

    // Query Ollama with graceful offline fallback
    let reply = state.ollama.generate_json(&full_prompt, None)
        .unwrap_or_else(|_| {
            "AI assistant is offline. Using rule-based response: I cannot process your request without Ollama. Please ensure Ollama is running with model gemma4:e4b.".to_string()
        });

    let action_taken = if case_id.is_some() {
        Some(format!("queried_case_{}", case_id.unwrap()))
    } else {
        None
    };

    Ok(NotepadResponse { reply, action_taken })
}

fn format_case_context(c: &CaseRecord) -> String {
    format!(
        "Case ID: {}\n\
         Complaint ID: {}\n\
         Domain: {}\n\
         URLs: {}\n\
         Emails: {}\n\
         Phones: {}\n\
         UPI IDs: {}\n\
         Blacklist Status: {:?}\n\
         Risk Level: {:?}\n\
         Payment Risk Score: {:.1}%\n\
         Red Flag Percentage: {:.1}%\n\
         Fraud Type: {}\n\
         Verification: {:?}\n",
        c.id,
        c.complaint_id,
        c.domain,
        c.indicators.urls.join(", "),
        c.indicators.emails.join(", "),
        c.indicators.phones.join(", "),
        c.indicators.upi_ids.join(", "),
        c.blacklist_status,
        c.website_risk.risk_level,
        c.payment_intel.payment_risk_score,
        c.website_risk.red_flag_percentage,
        c.website_risk.fraud_type,
        c.verification.status
    )
}
