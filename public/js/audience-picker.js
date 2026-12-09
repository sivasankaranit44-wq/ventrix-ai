(function () {
  const LEAD_LABELS = { FRESH_LEAD: 'Fresh leads', CUSTOMER: 'Customers', HOT_LEAD: 'Hot leads', INTERESTED: 'Interested', FOLLOW_UP: 'Follow up' };
  const RENDER_LIMIT = 200;
  const MAX_CAMPAIGN = 1000;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CSS = `
.ap-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.ap-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 8px 6px 12px;border-radius:99px;background:#eaf2ff;color:#2970ff;font-size:11px;font-weight:700}
.ap-chip button{background:none;color:inherit;font-size:15px;line-height:1;padding:0 4px}
.ap-searchbox{position:relative;margin-top:10px}
.ap-results{display:none;position:absolute;z-index:30;left:0;right:0;top:calc(100% + 4px);max-height:240px;overflow-y:auto;background:#fff;border:1px solid #e4e7ec;border-radius:9px;box-shadow:0 12px 30px rgba(16,24,40,.12)}
.ap-results.show{display:block}
.ap-res{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:10px 12px;background:#fff;text-align:left;border-bottom:1px solid #f0f2f5;font-size:12px;color:#344054}
.ap-res:hover:not(:disabled){background:#f5f7fa}
.ap-res:disabled{opacity:.55;cursor:not-allowed}
.ap-res small{color:#667085;font-size:10.5px;white-space:nowrap}
.ap-summary{margin-top:10px;padding:10px 12px;color:#075e54;background:#eaf9ef;border-radius:9px;font-size:12px;font-weight:600}
.ap-summary.warn{color:#b54708;background:#fff4e5}
.ap-summary a{color:#2970ff;cursor:pointer;text-decoration:underline}
.ap-list{display:grid;gap:6px;margin-top:10px;max-height:260px;overflow-y:auto}
.ap-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;background:#f5f7fa;border:1px solid #e4e7ec;border-radius:9px}
.ap-row.ap-out{opacity:.6}
.ap-info{min-width:0}
.ap-info strong{display:block;color:#172b4d;font-size:12.5px;word-break:break-word}
.ap-info span{color:#667085;font-size:11px}
.ap-x{flex:none;width:28px;height:28px;border-radius:7px;background:#fdecea;color:#f04438;font-size:16px;line-height:1}
.ap-x:hover{background:#f04438;color:#fff}
.ap-empty{padding:16px;text-align:center;color:#667085;font-size:12px;background:#f5f7fa;border:1px dashed #e4e7ec;border-radius:9px}
.ap-more{padding:8px;text-align:center;color:#667085;font-size:11px}`;

  function injectCss() {
    if (document.getElementById('ap-css')) return;
    const s = document.createElement('style');
    s.id = 'ap-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function mount(rootId) {
    injectCss();
    const root = document.getElementById(rootId);
    if (!root) throw new Error('AudiencePicker: #' + rootId + ' not found');

    const sources = [];            // { key, type, leadStatus, groupId, label }
    const added = new Map();       // contactId -> contact (manually added)
    const removed = new Set();     // contactIds taken out
    const optionMeta = {};         // option value -> source
    let data = { contacts: [], total: 0, willReceive: 0, skippedOptOut: 0 };
    let state = 'empty';           // empty | loading | ready | error
    let errorMsg = '';
    let reqId = 0;
    let searchTimer = null;

    root.innerHTML =
      '<label>Audience</label>' +
      '<select class="ap-add"><option value="">Loading audiences...</option></select>' +
      '<div class="ap-chips"></div>' +
      '<div class="ap-searchbox">' +
        '<input type="text" class="ap-search" placeholder="Search a contact by name or number to add..." autocomplete="off">' +
        '<div class="ap-results"></div>' +
      '</div>' +
      '<div class="ap-summary" aria-live="polite"></div>' +
      '<div class="ap-list"></div>';

    const $ = (sel) => root.querySelector(sel);
    const selectEl = $('.ap-add'), chipsEl = $('.ap-chips'), searchEl = $('.ap-search');
    const resultsEl = $('.ap-results'), summaryEl = $('.ap-summary'), listEl = $('.ap-list');

    function body() {
      return {
        sources: sources.map((s) => ({ type: s.type, leadStatus: s.leadStatus, groupId: s.groupId })),
        addContactIds: [...added.keys()],
        removeContactIds: [...removed],
      };
    }

    async function loadOptions() {
      let html = '<option value="">+ Add audience...</option><option value="ALL">All contacts</option><optgroup label="Lead status">';
      optionMeta.ALL = { key: 'ALL', type: 'ALL', label: 'All contacts' };
      Object.entries(LEAD_LABELS).forEach(([k, l]) => {
        optionMeta['LEAD:' + k] = { key: 'LEAD:' + k, type: 'LEAD_STATUS', leadStatus: k, label: l };
        html += '<option value="LEAD:' + k + '">' + esc(l) + '</option>';
      });
      html += '</optgroup>';
      try {
        const g = await api('/groups');
        if (g.groups.length) {
          html += '<optgroup label="Groups">';
          g.groups.forEach((x) => {
            optionMeta['GROUP:' + x.id] = { key: 'GROUP:' + x.id, type: 'GROUP', groupId: x.id, label: x.name };
            html += '<option value="GROUP:' + esc(x.id) + '">' + esc(x.name) + '</option>';
          });
          html += '</optgroup>';
        }
      } catch (e) {}
      selectEl.innerHTML = html;
    }

    async function refresh() {
      if (!sources.length && !added.size) {
        state = 'empty';
        data = { contacts: [], total: 0, willReceive: 0, skippedOptOut: 0 };
        draw();
        return;
      }
      const my = ++reqId;
      state = 'loading';
      draw();
      try {
        const r = await api('/audience/preview', { method: 'POST', body: body() });
        if (my !== reqId) return;
        data = r;
        state = 'ready';
      } catch (e) {
        if (my !== reqId) return;
        state = 'error';
        errorMsg = e.message || 'Could not load this audience.';
      }
      draw();
    }

    function draw() {
      // chips
      let chips = sources.map((s) =>
        '<span class="ap-chip">' + esc(s.label) + '<button type="button" data-key="' + esc(s.key) + '" aria-label="Remove">&times;</button></span>').join('');
      if (added.size) chips += '<span class="ap-chip">' + added.size + ' added manually<button type="button" data-act="clear-added" aria-label="Remove">&times;</button></span>';
      chipsEl.innerHTML = chips;

      // summary
      summaryEl.classList.remove('warn');
      if (state === 'empty') summaryEl.textContent = 'Choose who you want to message.';
      else if (state === 'loading') summaryEl.textContent = 'Loading recipients...';
      else if (state === 'error') { summaryEl.textContent = errorMsg; summaryEl.classList.add('warn'); }
      else {
        let t = '<strong>' + data.willReceive + '</strong> unique recipients will receive this';
        if (data.skippedOptOut) t += ' &middot; ' + data.skippedOptOut + ' opted out (skipped)';
        if (removed.size) t += ' &middot; <a data-act="restore">Restore ' + removed.size + ' removed</a>';
        if (data.total > MAX_CAMPAIGN) { t += '<br>Up to ' + MAX_CAMPAIGN + ' contacts per campaign for now. Remove some to continue.'; summaryEl.classList.add('warn'); }
        summaryEl.innerHTML = t;
      }

      // list
      if (state !== 'ready') { listEl.innerHTML = ''; return; }
      if (!data.contacts.length) { listEl.innerHTML = '<div class="ap-empty">No contacts in this audience.</div>'; return; }
      const rows = data.contacts.slice(0, RENDER_LIMIT).map((c) =>
        '<div class="ap-row' + (c.optedOut ? ' ap-out' : '') + '"><div class="ap-info"><strong>' + esc(c.name) + '</strong><span>' +
        esc(c.phone) + (c.language ? ' &middot; ' + esc(c.language) : '') + (c.optedOut ? ' &middot; Opted out, skipped' : '') +
        '</span></div><button type="button" class="ap-x" data-id="' + esc(c.id) + '" title="Remove from this send">&times;</button></div>').join('');
      listEl.innerHTML = rows + (data.contacts.length > RENDER_LIMIT
        ? '<div class="ap-more">Showing first ' + RENDER_LIMIT + ' of ' + data.contacts.length + '. All of them are included.</div>' : '');
    }

    // ----- events -----
    selectEl.addEventListener('change', () => {
      const m = optionMeta[selectEl.value];
      selectEl.value = '';
      if (!m || sources.some((s) => s.key === m.key)) return;
      sources.push(m);
      refresh();
    });

    chipsEl.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'clear-added') added.clear();
      else { const i = sources.findIndex((s) => s.key === b.dataset.key); if (i > -1) sources.splice(i, 1); }
      refresh();
    });

    listEl.addEventListener('click', (e) => {
      const b = e.target.closest('.ap-x');
      if (!b) return;
      const id = b.dataset.id;
      if (added.has(id)) added.delete(id); else removed.add(id);
      refresh();
    });

    summaryEl.addEventListener('click', (e) => {
      if (e.target.dataset.act === 'restore') { removed.clear(); refresh(); }
    });

    searchEl.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const q = searchEl.value.trim();
      if (!q) { resultsEl.classList.remove('show'); return; }
      searchTimer = setTimeout(async () => {
        try {
          const r = await api('/audience/contacts?q=' + encodeURIComponent(q));
          const inList = new Set(data.contacts.map((c) => c.id));
          resultsEl.innerHTML = r.contacts.length ? r.contacts.map((c) => {
            const out = c.consentStatus !== 'OPTED_IN';
            const already = inList.has(c.id) && !removed.has(c.id);
            return '<button type="button" class="ap-res" data-id="' + esc(c.id) + '"' + (out || already ? ' disabled' : '') + '>' +
              '<span>' + esc(c.name) + ' &middot; ' + esc(c.phone) + '</span><small>' + (out ? 'Opted out' : already ? 'Already included' : 'Add') + '</small></button>';
          }).join('') : '<div class="ap-empty" style="border:0">No contact found.</div>';
          resultsEl._found = r.contacts;
          resultsEl.classList.add('show');
        } catch (err) {
          resultsEl.innerHTML = '<div class="ap-empty" style="border:0">Search failed.</div>';
          resultsEl.classList.add('show');
        }
      }, 300);
    });

    resultsEl.addEventListener('click', (e) => {
      const b = e.target.closest('.ap-res');
      if (!b || b.disabled) return;
      const c = (resultsEl._found || []).find((x) => x.id === b.dataset.id);
      if (!c) return;
      added.set(c.id, c);
      removed.delete(c.id);
      searchEl.value = '';
      resultsEl.classList.remove('show');
      refresh();
    });

    document.addEventListener('click', (e) => { if (!root.contains(e.target)) resultsEl.classList.remove('show'); });

    loadOptions();
    draw();

    return {
      // null until the audience is loaded and has at least one sendable contact
      getAudience() { return state === 'ready' && data.willReceive > 0 ? body() : null; },
      getCount() { return state === 'ready' ? data.willReceive : 0; },
      getRecipients() { return data.contacts.filter((c) => !c.optedOut); },
      reset() { sources.length = 0; added.clear(); removed.clear(); refresh(); },
      refresh,
    };
  }

  window.AudiencePicker = { mount };
})();