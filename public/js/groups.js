(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const contactsCard = document.getElementById('contactTable')?.closest('.card');
  if (!contactsCard) return;

  // ---------- styles (uses the page's own colour variables) ----------
  const style = document.createElement('style');
  style.textContent = `
    .g-head-actions{display:flex;flex-wrap:wrap;gap:8px}
    .gtabs{display:flex;gap:8px;margin:0 0 18px}
    .gtab{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:0 18px;border-radius:9px;font-size:12px;font-weight:800;color:var(--muted);background:#fff;border:1px solid var(--border);transition:.2s}
    .gtab:hover{color:var(--navy);border-color:var(--blue)}
    .gtab.active{color:#fff;background:var(--blue);border-color:var(--blue)}

    .g-scroll{overflow-x:auto}
    .g-empty{text-align:center;padding:34px 12px;color:var(--muted);font-size:12.5px}
    .g-empty i{display:block;margin-bottom:8px;font-size:30px;color:var(--green-dark)}

    /* modal: header + scrolling body + fixed footer */
    .g-modal-box{display:flex;flex-direction:column;max-width:560px;max-height:92vh;max-height:92dvh;overflow:hidden}
    .g-body{flex:1;min-height:0;overflow-y:auto;padding:0 2px 2px}
    .g-modal-box .modal-actions{flex:none;padding-top:14px;margin-top:0;border-top:1px solid var(--border)}
    .g-hint{margin-top:5px;color:var(--muted);font-size:10.5px}
    .g-tools{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 10px;margin-top:8px;font-size:11px;color:var(--muted)}
    .g-tools button{background:none;color:var(--blue);font-size:11px;font-weight:700;padding:6px 4px}
    .g-list{max-height:250px;overflow-y:auto;margin-top:6px;border:1px solid var(--border);border-radius:9px;-webkit-overflow-scrolling:touch}
    .g-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;margin:0;padding:10px 12px;min-height:44px;font-weight:500;border-bottom:1px solid #f0f2f5;cursor:pointer}
    .g-row:last-child{border-bottom:0}
    .g-row:hover{background:#f8fcfa}
    .g-row input[type=checkbox]{width:18px;height:18px;padding:0;flex:none;accent-color:var(--green-dark)}
    .g-row .nm{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--navy);font-size:12.5px;font-weight:600}
    .g-row .ph{flex:none;margin-left:auto;color:var(--muted);font-size:11.5px}
    .g-err{min-height:18px;margin-top:10px;color:var(--danger);font-size:12px;font-weight:600}
    .g-toast{position:fixed;right:20px;bottom:20px;z-index:3000;padding:11px 16px;color:#fff;background:var(--navy);border-radius:10px;font-size:12px;font-weight:600;box-shadow:var(--shadow);animation:popIn .3s ease}

    /* ---------- mobile ---------- */
    @media (max-width:640px){
      .gtab{flex:1;padding:0 10px}
      .g-head-btn{width:100%;justify-content:center}

      /* group table -> cards */
      .g-table thead{display:none}
      .g-table,.g-table tbody,.g-table tr,.g-table td{display:block;width:100%}
      .g-table tr{margin-bottom:10px;padding:10px 14px;background:#fff;border:1px solid var(--border);border-radius:12px}
      .g-table tr:hover td{background:none}
      .g-table td{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:7px 0;border:0;font-size:12.5px}
      .g-table td::before{content:attr(data-label);flex:none;color:var(--muted);font-size:9.5px;font-weight:800;letter-spacing:.4px;text-transform:uppercase}
      .g-table .actions button{width:40px;height:40px;font-size:14px}

      /* modal -> bottom sheet */
      .modal.g-modal{align-items:flex-end;padding:0}
      .g-modal-box{max-width:100%;border-radius:18px 18px 0 0;padding:18px 16px calc(14px + env(safe-area-inset-bottom))}
      .g-modal-box h3{font-size:15px;margin-bottom:6px}
      .g-modal-box input,.g-modal-box select{font-size:16px}
      .g-list{max-height:34vh}
      .g-row .ph{flex-basis:100%;margin-left:28px;text-align:left}
      .g-modal-box .modal-actions{gap:8px}
      .g-modal-box .modal-actions .btn{flex:1;justify-content:center;min-height:44px}

      .g-toast{left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));text-align:center}
    }
  `;
  document.head.appendChild(style);

  // ---------- tabs + groups panel (created here, so no HTML edits needed) ----------
  const tabs = document.createElement('div');
  tabs.className = 'gtabs';
  tabs.innerHTML = `
    <button type="button" class="gtab active" data-tab="contacts"><i class="bi bi-people"></i> Contacts</button>
    <button type="button" class="gtab" data-tab="groups"><i class="bi bi-collection"></i> Groups</button>`;

  const panel = document.createElement('div');
  panel.hidden = true;

  contactsCard.before(tabs);
  contactsCard.after(panel);

  let groups = [];

  tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.gtab');
    if (!btn) return;
    const showGroups = btn.dataset.tab === 'groups';
    tabs.querySelectorAll('.gtab').forEach((b) => b.classList.toggle('active', b === btn));
    contactsCard.hidden = showGroups;
    panel.hidden = !showGroups;
    if (showGroups) loadGroups();
  });

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'g-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }

  const fmtDate = (d) =>
    new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  // ---------- group list ----------
  async function loadGroups() {
    panel.innerHTML = '<div class="card"><div class="g-empty">Loading groups...</div></div>';
    try {
      const res = await api('/groups');
      groups = Array.isArray(res.groups) ? res.groups : [];
      renderGroups();
    } catch (e) {
      const msg = e.status === 401 ? 'Please log in to view your groups.' : e.message || 'Unable to load groups.';
      panel.innerHTML = `<div class="card"><div class="g-empty">${esc(msg)}</div></div>`;
    }
  }

  function renderGroups() {
    const body = groups.length
      ? `<div class="g-scroll"><table class="g-table">
          <thead><tr><th>Group name</th><th>Members</th><th>Last updated</th><th>Actions</th></tr></thead>
          <tbody>${groups
            .map(
              (g) => `<tr>
                <td data-label="Group"><span><strong style="color:var(--navy)">${esc(g.name)}</strong>${
                  g.whatsappLink ? ' <i class="bi bi-link-45deg" title="WhatsApp invite link saved"></i>' : ''
                }</span></td>
                <td data-label="Members"><span class="pill p-blue">${g.memberCount}</span></td>
                <td data-label="Updated">${fmtDate(g.updatedAt)}</td>
                <td data-label="Actions"><div class="actions">
                  <button type="button" title="Edit group" data-act="edit" data-id="${esc(g.id)}"><i class="bi bi-pencil"></i></button>
                  <button type="button" class="del" title="Delete group" data-act="delete" data-id="${esc(g.id)}"><i class="bi bi-trash"></i></button>
                </div></td></tr>`
            )
            .join('')}</tbody></table></div>`
      : `<div class="g-empty"><i class="bi bi-collection"></i>
          <strong style="color:var(--navy)">No groups yet</strong><br>
          Create a group from your saved contacts. You can then use it in Bulk Messages and Scheduler.</div>`;

    panel.innerHTML = `
      <div class="card">
        <div class="card-head">
          <div>
            <h3>Groups</h3>
            <div class="sub">Ventrix audience lists. These are not live WhatsApp groups.</div>
          </div>
           <div class="g-head-actions">
            <button type="button" class="btn btn-outline g-head-btn" data-act="import"><i class="bi bi-upload"></i> Import Group List</button>
            <button type="button" class="btn btn-blue g-head-btn" data-act="create"><i class="bi bi-plus-lg"></i> Create Group</button>
          </div>
        </div>
        ${body}
      </div>`;
  }

  panel.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const { act, id } = btn.dataset;

    if (act === 'create') return openModal(null);
    if (act === 'edit') return openModal(id);
    if (act === 'import') return window.VentrixImport && window.VentrixImport.groupList(loadGroups);

    if (act === 'delete') {
      const g = groups.find((x) => x.id === id);
      if (!g) return;
      if (!confirm(`Delete group "${g.name}"?\n\nThe contacts inside it will NOT be deleted.`)) return;
      try {
        await api('/groups/' + encodeURIComponent(id), { method: 'DELETE' });
        toast('Group deleted');
        loadGroups();
      } catch (err) {
        toast(err.message || 'Could not delete the group.');
      }
    }
  });

  // ---------- create / edit modal ----------
  async function fetchAllContacts() {
    const all = [];
    let page = 1;
    let totalPages = 1;
    do {
      const res = await api('/contacts?limit=100&page=' + page);
      all.push(...(res.contacts || []));
      totalPages = (res.pagination && res.pagination.totalPages) || 1;
      page++;
    } while (page <= totalPages);
    return all;
  }

  async function openModal(groupId) {
    const overlay = document.createElement('div');
    overlay.className = 'modal g-modal show';
    overlay.innerHTML = '<div class="modal-box g-modal-box"><p style="font-size:13px">Loading...</p></div>';
    document.body.appendChild(overlay);

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', (e) => e.target === overlay && close());

    const box = overlay.firstElementChild;
    let contacts, group;

    try {
      const [c, g] = await Promise.all([fetchAllContacts(), groupId ? api('/groups/' + encodeURIComponent(groupId)) : null]);
      contacts = c;
      group = g && g.group;
    } catch (e) {
      box.innerHTML = `<h3>Something went wrong</h3><p class="g-err">${esc(e.message || 'Could not load data.')}</p>
        <div class="modal-actions"><button type="button" class="btn btn-outline" id="gClose">Close</button></div>`;
      $('#gClose', box).onclick = close;
      return;
    }

    const original = new Set((group?.members || []).map((m) => m.id));
    const selected = new Set(original);

    box.innerHTML = `
      <h3><i class="bi bi-collection" style="color:var(--green-dark)"></i> ${groupId ? 'Edit Group' : 'Create Group'}</h3>
      <div class="g-body">
        <label>Group name</label>
        <input id="gName" maxlength="100" placeholder="e.g. Hot Leads" value="${esc(group?.name || '')}">
        <label>WhatsApp group link (optional)</label>
        <input id="gLink" placeholder="https://chat.whatsapp.com/..." value="${esc(group?.whatsappLink || '')}">
        <div class="g-hint">Saved for reference only. Ventrix cannot read or send messages into this WhatsApp group.</div>
        <label>Members <span id="gCount" style="color:var(--muted);font-weight:600"></span></label>
        <input id="gSearch" type="search" placeholder="Search contacts by name or number">
        <div class="g-tools"><span id="gShown"></span>
          <span><button type="button" id="gAll">Select all shown</button><button type="button" id="gNone">Clear all</button></span></div>
        <div class="g-list" id="gList"></div>
        <div class="g-hint">Opted-out contacts can stay in a group, but they will be skipped when you send.</div>
        <p class="g-err" id="gErr"></p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-green" id="gSave"><i class="bi bi-check2"></i> ${groupId ? 'Save changes' : 'Create group'}</button>
        <button type="button" class="btn btn-outline" id="gCancel"><i class="bi bi-x"></i> Cancel</button>
      </div>`;

    const list = $('#gList', box);
    const search = $('#gSearch', box);
    const count = $('#gCount', box);
    const shown = $('#gShown', box);
    const err = $('#gErr', box);
    const saveBtn = $('#gSave', box);
    let visible = [];

    const updateCount = () => (count.textContent = `(${selected.size} selected)`);

    function renderList() {
      const q = search.value.trim().toLowerCase();
      visible = contacts.filter((c) => !q || c.name.toLowerCase().includes(q) || c.phone.includes(q));
      shown.textContent = `${visible.length} of ${contacts.length} contacts`;
      list.innerHTML = visible.length
        ? visible
            .map(
              (c) => `<label class="g-row">
                <input type="checkbox" data-id="${esc(c.id)}" ${selected.has(c.id) ? 'checked' : ''}>
                <span class="nm">${esc(c.name)}</span>
                ${c.consentStatus === 'OPTED_OUT' ? '<span class="pill p-orange">Opted out</span>' : ''}
                <span class="ph">${esc(c.phone)}</span></label>`
            )
            .join('')
        : '<div class="g-empty" style="padding:18px">No contacts found.</div>';
      updateCount();
    }

    list.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      if (!id) return;
      e.target.checked ? selected.add(id) : selected.delete(id);
      updateCount();
    });
    search.addEventListener('input', renderList);
    $('#gAll', box).onclick = () => {
      visible.forEach((c) => selected.add(c.id));
      renderList();
    };
    $('#gNone', box).onclick = () => {
      selected.clear();
      renderList();
    };
    $('#gCancel', box).onclick = close;

    saveBtn.onclick = async () => {
      const name = $('#gName', box).value.trim();
      const whatsappLink = $('#gLink', box).value.trim();
      err.textContent = '';

      if (!name) {
        err.textContent = 'Group name is required.';
        return;
      }
      if (whatsappLink && !whatsappLink.startsWith('https://chat.whatsapp.com/')) {
        err.textContent = 'Enter a valid WhatsApp group invite link (https://chat.whatsapp.com/...).';
        return;
      }

      saveBtn.disabled = true;
      try {
        if (!groupId) {
          await api('/groups', { method: 'POST', body: { name, whatsappLink, contactIds: [...selected] } });
        } else {
          const addContactIds = [...selected].filter((id) => !original.has(id));
          const removeContactIds = [...original].filter((id) => !selected.has(id));
          await api('/groups/' + encodeURIComponent(groupId), {
            method: 'PUT',
            body: { name, whatsappLink, addContactIds, removeContactIds },
          });
        }
        close();
        toast(groupId ? 'Group updated' : 'Group created');
        loadGroups();
      } catch (e) {
        err.textContent = e.message || 'Could not save the group.';
        saveBtn.disabled = false;
      }
    };

    renderList();
    // don't auto-focus on touch devices, it pops the keyboard and hides the list
    if (window.matchMedia('(min-width:641px)').matches) $('#gName', box).focus();
  }
})();