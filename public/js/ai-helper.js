(function () {
  if (window.VX_AI) return;

  const css = document.createElement('style');
  css.textContent = `
.vx-form{display:flex;gap:10px;flex-wrap:wrap;margin-top:14px}
.vx-form input{flex:1;min-width:220px;padding:12px 14px;color:#344054;background:#fff;border:0;border-radius:10px;font-size:13px}
.vx-form select{width:auto;min-width:130px;padding:12px 14px;color:#344054;background:#fff;border:0;border-radius:10px;font-size:13px}
.vx-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:0 15px;color:#fff;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.45);border-radius:9px;font-size:11px;font-weight:800;cursor:pointer}
.vx-btn:disabled{opacity:.6;cursor:not-allowed}
.vx-names{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.vx-chip{padding:8px 13px;color:#075e54;background:#fff;border:0;border-radius:99px;font-size:11.5px;font-weight:700;cursor:pointer}
.vx-status{margin-top:10px;color:rgba(255,255,255,.95);font-size:12px;line-height:1.5}
.vx-options{display:grid;gap:10px;margin-top:12px}
.vx-opt{padding:14px;color:#344054;background:#fff;border-radius:12px}
.vx-opt strong{display:block;margin-bottom:6px;color:#172b4d!important;font-size:12.5px}
.vx-opt p{margin:0 0 10px;color:#344054!important;font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word}
.ai-summary{margin-top:12px;padding:12px 14px;color:#344054;background:#eaf2ff;border:1px solid #c7d7fe;border-radius:10px;font-size:12px;line-height:1.6;white-space:pre-wrap}
@media(min-width:900px){.vx-options{grid-template-columns:repeat(3,1fr)}}
@media(max-width:640px){
  .vx-form select,.vx-form .vx-btn{width:100%}
  .vx-form input{min-width:0;flex:1 1 100%}
  .vx-form input,.vx-form select{font-size:16px}
  .vx-btn{min-height:44px}
}
`;
  document.head.appendChild(css);

  const UI = { en: 'English', ta: 'Tamil', hi: 'Hindi', te: 'Telugu' };
  const uiLanguage = () => UI[(window.VX_I18N && window.VX_I18N.lang) || 'en'] || 'English';
  const slug = (s, max = 30) =>
    String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max);

  // Direct call so the real server message (rate limit, AI error...) is shown instead of "Something went wrong"
  async function post(path, body) {
    let res;
    try {
      res = await fetch('/api/v1' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
    } catch (e) {
      throw new Error('Network problem. Check your internet and try again.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* not JSON */ }
    if (!res.ok) {
      const msg = data && (data.error || data.message);
      throw new Error(msg || 'Something went wrong (' + res.status + ').');
    }
    return data;
  }

  async function run(btn, work) {
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Working...'; }
    try { return await work(); }
    finally { if (btn) { btn.disabled = false; btn.innerHTML = old; } }
  }

  const generate = (goal, tone, language) =>
    post('/ai/campaign', { goal, tone, language }).then((r) => r.options || []);
  const translate = (text, to, from) =>
    post('/ai/translate', from ? { text, to, from } : { text, to }).then((r) => r.text);
  const names = (goal, language) =>
    post('/ai/names', { goal, language }).then((r) => r.names || []);
  const summary = (c, language = uiLanguage()) =>
    post('/ai/summary', {
      name: c.name, status: c.status, total: c.totalCount, sent: c.sentCount,
      failed: c.failedCount, skipped: c.skippedCount, language,
    }).then((r) => r.summary);

  // "AI Campaign Generator" box (Bulk Messages and Campaigns).
  // Page needs these ids: aiPrompt, aiLang, aiNames, aiStatus, aiOptions, campName
  // opts.prefix  = name prefix for saved templates ('bulk_' keeps them on the Bulk page only)
  // opts.onSaved = async (name, language) => ...
  function hero(opts) {
    const $ = (id) => document.getElementById(id);
    const prefix = (opts && opts.prefix) || '';
    const status = (t) => { $('aiStatus').textContent = t; };

    async function suggestName(btn) {
      const goal = $('aiPrompt').value.trim();
      if (goal.length < 3) return status('Type what you want to send.');
      $('aiNames').textContent = '';
      status('Thinking of names...');
      try {
        const list = await run(btn, () => names(goal, $('aiLang').value));
        if (!list.length) return status('AI had no name suggestions. Try again.');
        $('campName').value = list[0];
        list.forEach((n) => {
          const c = document.createElement('button');
          c.type = 'button';
          c.className = 'vx-chip';
          c.textContent = n;
          c.addEventListener('click', () => { $('campName').value = n; });
          $('aiNames').appendChild(c);
        });
        status('Tap a name to use it.');
      } catch (err) { status(err.message || 'AI could not suggest names.'); }
    }

    async function save(btn, o, language) {
      const name = prefix + (slug(o.title) || 'ai_message') + '_' + Math.random().toString(36).slice(2, 6);
      try {
        await run(btn, () => post('/templates', { name, language, category: 'MARKETING', body: o.message }));
        if (opts && opts.onSaved) await opts.onSaved(name, language);
        status('Saved and selected below.');
      } catch (err) { status(err.message || 'Could not save the template.'); }
    }

    async function writeMessage(btn) {
      const goal = $('aiPrompt').value.trim();
      if (goal.length < 5) return status('Describe what you want to send in a few words.');
      const language = $('aiLang').value;
      $('aiOptions').textContent = '';
      status('Writing messages...');
      try {
        const list = await run(btn, () => generate(goal, 'friendly', language));
        status(list.length ? 'Pick one to save it as a template and use it here.' : 'AI had no suggestions. Try again.');
        list.forEach((o) => {
          const card = document.createElement('div');
          card.className = 'vx-opt';
          const h = document.createElement('strong');
          h.textContent = o.title;
          const p = document.createElement('p');
          p.textContent = o.message;
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-green';
          b.textContent = 'Save as template & use';
          b.addEventListener('click', () => save(b, o, language));
          card.append(h, p, b);
          $('aiOptions').appendChild(card);
        });
      } catch (err) { status(err.message || 'AI could not write messages.'); }
    }

    return { suggestName, writeMessage };
  }

  window.VX_AI = { run, post, generate, translate, names, summary, hero, uiLanguage };
})();