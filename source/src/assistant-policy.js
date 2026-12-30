export const promptHistoryDays = 30;
export const assistantNoticeVersion = 3;

export function researchPrivacyHTML(){return `<p>Your question, selected public sources, workflow instructions, up to three recent exchanges and any note you explicitly select can be sent to Groq when AI is enabled. Your account ID is kept in Redmont.</p><p>Redmont encrypts prompt context and research exchanges in active storage for ${promptHistoryDays} days. The archive owner can review prompt context. Clearing a thread deletes its exchanges and linked prompt entries from active storage; provider retention and recovery backups follow their own policies. Notes and thread titles use account access controls and are not encrypted by this feature.</p><p>General guidance may use model knowledge and does not represent live web research. Source links let you check archive evidence. <a href="/ai-privacy">Read the complete AI privacy policy</a> · <a href="/ai-history">View or delete your prompt history</a></p>`;}

export const aiPrivacyNotice = `
  <p id="assistant-privacy-notice" class="assistant-notice">
    Redmont keeps your question with your account in active history for ${promptHistoryDays} days. The archive owner can review it.
    When Groq is enabled and sources match, Groq receives your question and public excerpts. Keep sensitive information out of questions.
    <a href="/ai-privacy">AI privacy policy</a>
  </p>`;

const legacyPrivacyPolicy = `
  <h1>AI privacy policy</h1>
  <section class="panel ai-policy">
    <h2>What the assistant can access</h2>
    <p>The assistant answers questions using published Redmont Project records and organization pages. It receives your question and matching published excerpts. The assistant has read-only access to those excerpts. Private drafts, account credentials, repositories, and device files are outside its permissions.</p>
    <h2>Research workspace context</h2>
    <p>In the research workspace, you can explicitly select published records and one of your own notes as context. The assistant also receives up to three earlier exchanges from the same thread. These selections, your workflow instructions, your question and the supplied context are encrypted in the prompt audit history and can be reviewed by the archive owner. Groq receives the selected context when the provider is enabled. Do not include secrets or sensitive personal information.</p>
    <p>Research answers and exchanges are encrypted and available to their owning account for 30 days. Clearing a research thread removes its exchanges and corresponding prompt audit entries from the active database. Deleting a prompt in AI history also removes its linked research exchange. Thread titles, personal notes, templates and collection metadata have account access controls but are not encrypted by this feature. General research answers may use model knowledge; they are marked separately from cited archive evidence and do not imply live web research.</p>
    <h2>What Redmont keeps</h2>
    <p>When you submit a question, Redmont keeps its text, your account ID, the time, the selected organization if any, and the result type. The archive owner can review this information to investigate misuse, troubleshoot answers, and respond to privacy concerns. Redmont encrypts the question text in its Cloudflare database and logs owner reads of individual questions.</p>
    <p>Questions are available in active history for ${promptHistoryDays} days. Expired entries are cleared when the assistant or account history is used, or when the owner runs cleanup. You can view and delete your questions sooner in <a href="/ai-history">Your AI history</a>. Cloudflare recovery backups can retain older copies for their recovery window. <a href="https://developers.cloudflare.com/d1/reference/time-travel/">Cloudflare backup policy</a></p>
    <p>When assistant service logging is enabled, the journal records the response status, time, and a request ID. Prompt text and account attribution stay in AI history. Journal entries have their own configurable expiry of 7 to 90 days.</p>
    <h2>When Groq processes questions</h2>
    <p>When the AI provider is enabled, the archive assistant sends your question and matching published excerpts to Groq. In the research workspace, general guidance and text workflows can also run without matching archive sources, and Groq receives any context you select plus recent thread exchanges. Your account ID stays in Redmont’s history. If you include personal details in the question, those details can reach Groq as part of the text. Keep passwords, recovery codes, and sensitive personal details out of questions.</p>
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

export const aiPrivacyPolicy = `<h1>AI privacy policy · Redmont Project</h1><section class="panel"><h2>Local Qwen website research</h2><p>Your prompt is sent to the project owner's local computer, live web search services, and a Qwen model running locally through Ollama. The program reads public websites and returns only links and credibility estimates. It does not receive your organization pages, notes, password, files or account credentials. Do not include sensitive information in prompts.</p><p>Redmont stores the prompt, account association, time and website/score results in its existing Cloudflare database for up to 30 days. The host operator can read prompts as they are processed. These new queue records use account access controls and are not encrypted by the historical prompt-history feature. You can view and delete your own requests at <a href="/research">Website research</a>. Deletion removes active records; a host already processing a request may have received it. Backups and third-party service retention follow their own policies.</p><p>Search engines receive the prompt. Fetched websites see a page request. No cloud AI provider receives prompts through the new research workflow. Scores are model estimates, not audited trust ratings or guarantees. Unreadable pages are excluded and truncated excerpts receive conservative scores.</p><p>The host connection token permits only research jobs. It cannot access organization pages, accounts, or admin tools. The owner can revoke it at any time.</p></section><details><summary>Historical AI history from earlier versions</summary><p>The earlier Groq generation endpoints have been retired. Existing encrypted logs and their audit/deletion tools remain available under the policy that applied when they were created.</p>${legacyPrivacyPolicy}</details>`;
