export const promptHistoryDays = 30;
export const assistantNoticeVersion = 2;

export const aiPrivacyNotice = `
  <p id="assistant-privacy-notice" class="assistant-notice">
    Redmont keeps your question with your account in active history for ${promptHistoryDays} days. The archive owner can review it.
    When Groq is enabled and sources match, Groq receives your question and public excerpts. Keep sensitive information out of questions.
    <a href="/ai-privacy">AI privacy policy</a>
  </p>`;

export const aiPrivacyPolicy = `
  <h1>AI privacy policy</h1>
  <section class="panel ai-policy">
    <h2>What the assistant can access</h2>
    <p>The assistant answers questions using published Redmont Archives records and organization pages. It receives your question and matching published excerpts. The assistant has read-only access to those excerpts. Private drafts, account credentials, repositories, and device files are outside its permissions.</p>
    <h2>What Redmont keeps</h2>
    <p>When you submit a question, Redmont keeps its text, your account ID, the time, the selected organization if any, and the result type. The archive owner can review this information to investigate misuse, troubleshoot answers, and respond to privacy concerns. Redmont encrypts the question text in its Cloudflare database and logs owner reads of individual questions.</p>
    <p>Questions are available in active history for ${promptHistoryDays} days. Expired entries are cleared when the assistant or account history is used, or when the owner runs cleanup. You can view and delete your questions sooner in <a href="/ai-history">Your AI history</a>. Cloudflare recovery backups can retain older copies for their recovery window. <a href="https://developers.cloudflare.com/d1/reference/time-travel/">Cloudflare backup policy</a></p>
    <p>When assistant service logging is enabled, the journal records the response status, time, and a request ID. Prompt text and account attribution stay in AI history. Journal entries have their own configurable expiry of 7 to 90 days.</p>
    <h2>When Groq processes questions</h2>
    <p>When the AI provider is enabled and published sources match, Redmont sends your question and the matching excerpts with their titles to Groq to generate an answer. Your account ID stays in Redmont’s history. If you include personal details in the question, those details can reach Groq as part of the text. Keep passwords, recovery codes, and sensitive personal details out of questions.</p>
    <p>Groq may retain inference content for up to 30 days for reliability or abuse monitoring, depending on the service settings. Deleting your Redmont history removes it from Redmont’s active database. Groq follows its own retention rules. <a href="https://console.groq.com/docs/your-data">Groq data policy</a></p>
    <h2>Privacy and security laws</h2>
    <p>Where applicable, Section 5 of the U.S. Federal Trade Commission Act governs unfair or deceptive practices, including misleading privacy statements. <a href="https://www.ftc.gov/legal-library/browse/statutes/federal-trade-commission-act">FTC Act</a></p>
    <p>New York’s SHIELD Act requires reasonable safeguards for covered private information and notice of qualifying breaches. Redmont limits access to prompt history, encrypts prompt text, and removes expired entries from active history. <a href="https://www.nysenate.gov/legislation/laws/GBS/899-BB">New York GBS § 899-bb</a> · <a href="https://www.nysenate.gov/legislation/laws/GBS/899-AA">New York GBS § 899-aa</a></p>
  </section>`;

export const promptResultLabels = {
  pending: 'Received',
  ai: 'AI answer',
  'archive-excerpts': 'Archive excerpts',
  failed: 'Failed'
};
