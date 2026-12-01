import {aiPrivacyNotice, assistantNoticeVersion, promptHistoryDays, promptResultLabels} from './assistant-policy.js';

export function assistantForm(user) {
  const login = '/login?next=' + encodeURIComponent(location.pathname + location.search + '#archive-assistant');
  return `<section class="panel archive-assistant" id="archive-assistant">
    <h2>Archive assistant</h2>
    <form id="assistant-form" method="post">
      <label for="assistant-question">Your question</label>
      <textarea id="assistant-question" name="question" required minlength="3" maxlength="1000" rows="3"
        aria-describedby="assistant-privacy-notice" placeholder="Ask about a published record" ${user ? '' : 'disabled'}></textarea>
      ${aiPrivacyNotice}
      <div class="actions">
        ${user ? '<button type="submit" class="primary">Ask assistant</button><a href="/ai-history">Your AI history</a>'
          : '<a class="button secondary" href="' + login + '">Log in to ask</a>'}
      </div>
      <p id="assistant-access" class="muted" role="status"></p>
    </form>
    <div id="assistant-answer" aria-live="polite"></div>
  </section>`;
}

export function wireAssistant({api, send, esc, sourceList, user, organization}) {
  if (!user) return;
  const form = document.getElementById('assistant-form');
  const question = form.elements.question;
  const button = form.querySelector('[type="submit"]');
  const status = document.getElementById('assistant-access');
  const answer = document.getElementById('assistant-answer');
  api('/api/ai-access').then(access => {
    if (!access.allowed) {
      question.disabled = button.disabled = true;
      status.textContent = access.reason;
    }
  }).catch(() => {});
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    answer.textContent = 'Checking published sources…';
    try {
      const result = await send('/api/ask', {question: question.value, organization, noticeVersion: assistantNoticeVersion});
      const label = result.mode === 'ai' ? 'AI answer' : 'Matching archive passages';
      answer.innerHTML = `<div class="assistant-result"><h3>${label}</h3><p class="answer-text">${esc(result.answer)}</p>${sourceList(result.sources)}</div>`;
    } catch (error) {
      answer.textContent = error.message;
    } finally {
      button.disabled = question.disabled;
    }
  });
}

export async function promptHistoryPage({api, send, esc, page}) {
  page(`<h1>Your AI history</h1>
    <section class="panel">
      <p>Your assistant questions are available here for ${promptHistoryDays} days. <a href="/ai-privacy">AI privacy policy</a></p>
      <div class="actions"><a class="button secondary" href="/search#archive-assistant">Ask assistant</a>
        <button type="button" class="secondary" id="clear-questions">Delete all history</button></div>
      <p id="history-status" role="status"></p>
      <div id="prompt-history"></div>
      <div class="pagination" aria-label="History pages" id="history-pages"></div>
    </section>`);
  const endpoint = '/api/ai-history';
  const host = document.getElementById('prompt-history');
  const status = document.getElementById('history-status');
  const clear = document.getElementById('clear-questions');
  const pages = document.getElementById('history-pages');
  const cursors = [''];
  const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});
  let view = 0;
  let busy = false;

  async function load() {
    clear.disabled = true;
    const cursor = cursors[view];
    const {prompts, next} = await api(endpoint + (cursor ? '?before=' + encodeURIComponent(cursor) : ''));
    if (!prompts.length && view > 0) {
      view--;
      return load();
    }
    host.innerHTML = prompts.length ? prompts.map(prompt => `<article class="history-entry">
      <div class="member-row"><span>${esc(date.format(prompt.submitted_at))} · ${promptResultLabels[prompt.result]}
      ${prompt.organization ? ' · ' + esc(prompt.organization) : ''}</span>
      <button type="button" class="small secondary" data-delete="${esc(prompt.id)}" aria-label="Delete question from ${esc(date.format(prompt.submitted_at))}">Delete</button></div>
      <details data-id="${esc(prompt.id)}"><summary>View question</summary><p class="answer-text"></p></details>
    </article>`).join('') : '<p class="muted">Your active history is empty.</p>';
    clear.disabled = !prompts.length;
    pages.innerHTML = `<button type="button" class="small secondary" data-direction="previous" ${view === 0 ? 'disabled' : ''}>Previous</button>
      <button type="button" class="small secondary" data-direction="next" ${next ? '' : 'disabled'}>Next</button>`;
    cursors[view + 1] = next;
    for (const details of host.querySelectorAll('details')) {
      details.addEventListener('toggle', async () => {
        if (!details.open) return;
        const content = details.querySelector('p');
        if (content.dataset.loaded) return;
        content.textContent = 'Opening question…';
        try {
          const {question} = await api(endpoint + '/' + encodeURIComponent(details.dataset.id));
          content.textContent = question;
          content.dataset.loaded = 'true';
        } catch (error) {
          content.textContent = error.message;
        }
      });
    }
  }

  async function perform(button, work) {
    if (busy) return;
    busy = button.disabled = true;
    status.textContent = '';
    try {
      await work();
      await load();
    } catch (error) {
      status.textContent = error.message;
      if (button.isConnected) button.disabled = false;
    } finally {
      busy = false;
    }
  }

  host.addEventListener('click', event => {
    const button = event.target.closest('button[data-delete]');
    if (!button || !confirm('Delete this question from Redmont’s active history?')) return;
    perform(button, async () => {
      await send(endpoint + '/' + encodeURIComponent(button.dataset.delete), {}, 'DELETE');
      status.textContent = 'Question deleted.';
    });
  });
  clear.addEventListener('click', () => {
    if (!confirm('Delete all of your assistant questions from Redmont’s active history?')) return;
    perform(clear, async () => {
      await send(endpoint, {}, 'DELETE');
      view = 0;
      status.textContent = 'AI history cleared.';
    });
  });
  pages.addEventListener('click', event => {
    const button = event.target.closest('button[data-direction]');
    if (!button) return;
    perform(button, () => { view += button.dataset.direction === 'next' ? 1 : -1; });
  });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  try {
    await load();
  } catch (error) {
    status.textContent = error.message;
  }
}
