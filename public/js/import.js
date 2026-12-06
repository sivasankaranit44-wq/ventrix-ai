(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const style = document.createElement('style');
  style.textContent = `
    .im-box{display:flex;flex-direction:column;max-width:640px;max-height:92vh;max-height:92dvh;overflow:hidden}
    .im-body{flex:1;min-height:0;overflow-y:auto}
    .im-box .modal-actions{flex:none;flex-wrap:wrap;margin-top:0;padding-top:14px;border-top:1px solid var(--border)}
    .im-help{color:var(--muted);font-size:12.5px;line-height:1.55}
    .im-pick{display:flex;flex-direction:column;align-items:center;gap:6px;margin:14px 0 4px;padding:26px 12px;color:var(--muted);font-size:12.5px;text-align:center;border:2px dashed var(--border);border-radius:12px;cursor:pointer;transition:.2s}
    .im-pick:hover{border-color:var(--blue);color:var(--blue)}
    .im-pick i{font-size:30px;color:var(--green-dark)}
    .im-file{margin-bottom:4px;color:var(--navy);font-size:12px;font-weight:700;word-break:break-all}
    .im-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:10px;margin:10px 0}
    .im-tile{padding:12px 8px;text-align:center;border:1px solid var(--border);border-radius:11px}
    .im-tile b{display:block;font-size:20px;color:var(--navy)}
    .im-tile span{color:var(--muted);font-size:10.5px}
    .im-tile.ok b{color:var(--success)}.im-tile.warn b{color:var(--warning)}.im-tile.bad b{color:var(--danger)}
    .im-sec{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:14px 0 6px;color:var(--navy);font-size:12px;font-weight:800}
    .im-sec button{background:none;color:var(--blue);font-size:11px;font-weight:700}
    .im-scroll{max-height:170px;overflow:auto;border:1px solid var(--border);border-radius:9px}
    .im-scroll table{font-size:11.5px}
    .im-scroll th,.im-scroll td{padding:8px 10px;white-space:nowrap}
    .im-more{padding:8px 10px;color:var(--muted);font-size:11px}
    .im-consent{display:flex;align-items:flex-start;gap:10px;margin:14px 0 0;padding:12px;color:var(--navy);font-size:12px;font-weight:600;line-height:1.45;background:#f8fcfa;border:1px solid var(--border);border-radius:10px;cursor:pointer}
    .im-consent input{flex:none;width:18px;height:18px;margin-top:1px;padding:0;accent-color:var(--green-dark)}
    .im-err{min-height:18px;margin-top:10px;color:var(--danger);font-size:12px;font-weight:600}
    .im-toast{position:fixed;right:20px;bottom:20px;z-index:3000;max-width:420px;padding:11px 16px;color:#fff;background:var(--navy);border-radius:10px;font-size:12px;font-weight:600;box-shadow:var(--shadow);animation:popIn .3s ease}
    @media (max-width:640px){
      .modal.im-modal{align-items:flex-end;padding:0}
      .im-box{max-width:100%;padding:18px 16px calc(14px + env(safe-area-inset-bottom));border-radius:18px 18px 0 0}
      .im-box h3{font-size:15px}
      .im-box .modal-actions{gap:8px}
      .im-box .modal-actions .btn{flex:1 1 100%;justify-content:center;min-height:44px}
      .im-toast{left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));max-width:none;text-align:center}
    }
  `;
  document.head.appendChild(style);

  const CONFIGS = {
    contacts: {
      title: 'Import Contacts',
      help: 'Upload a file with these columns: name, phone and language (optional).',
      note: 'Tip: format the phone column as Text in Excel and include the country code, e.g. +91 98765 43210.',
      template: 'name,phone,language\r\nAsha Rao,+91 98765 43210,Telugu\r\nRavi Kumar,+91 98765 43211,English\r\n',
      templateFile: 'ventrix-contacts-template.csv',
      pick: {
        name: ['name', 'full name'],
        phone: ['phone', 'mobile', 'whatsapp', 'phone number'],
        language: ['language'],
      },
      required: ['name', 'phone'],
      max: 1000,
      key: 'contacts',
      previewPath: '/contacts/import/preview',
      importPath: '/contacts/import',
      done: (r) => `Imported ${r.imported} · Already existed ${r.alreadyExisted} · Skipped ${r.invalid.length}`,
    },
    groups: {
      title: 'Import Group List',
      help: 'One row per member. Columns: group_name, phone and name (name is needed only for numbers that are not in your Contacts yet).',
      note: 'This creates Ventrix audience lists from your file. It does not connect to live WhatsApp groups. If a group already exists, the members are added to it.',
      template:
        'group_name,phone,name\r\nHot Leads,+91 98765 43210,Asha Rao\r\nHot Leads,+91 98765 43211,Ravi Kumar\r\nExisting Customers,+91 98765 43210,\r\n',
      templateFile: 'ventrix-group-list-template.csv',
      pick: {
        group: ['group', 'group name', 'group_name'],
        phone: ['phone', 'mobile', 'whatsapp', 'phone number'],
        name: ['name', 'full name', 'contact name'],
      },
      required: ['group', 'phone'],
      max: 2000,
      key: 'rows',
      previewPath: '/groups/import/preview',
      importPath: '/groups/import',
      done: (r) =>
        `${r.groupsCreated} group(s) created · ${r.groupsUpdated} updated · ${r.membersAdded} members added · ${r.contactsCreated} new contacts`,
    },
  };

  // ---------- file reading ----------
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    text = text.replace(/^\uFEFF/, '');

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ',') {
        row.push(cell);
        cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell);
        cell = '';
        rows.push(row);
        row = [];
      } else {
        cell += ch;
      }
    }
    row.push(cell);
    rows.push(row);
    return rows;
  }

  async function readMatrix(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'csv') return parseCsv(await file.text());

    if (ext === 'xlsx' || ext === 'xls') {
      if (!window.XLSX) throw new Error('Excel support did not load. Check your internet and refresh the page.');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      // raw:true keeps long phone numbers as numbers (not 9.19E+11)
      return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    }
    throw new Error('Upload a .csv, .xlsx or .xls file.');
  }

  const cellText = (v) => (typeof v === 'number' ? String(v) : String(v ?? '').trim());

  function toRows(matrix, cfg) {
    if (matrix.length < 2) throw new Error('The file needs a header row and at least one data row.');

    const head = matrix[0].map((h) => cellText(h).toLowerCase());
    const idx = {};
    Object.entries(cfg.pick).forEach(([field, names]) => {
      idx[field] = head.findIndex((h) => names.includes(h));
    });

    const missing = cfg.required.filter((f) => idx[f] === -1);
    if (missing.length) {
      throw new Error('Missing column(s): ' + missing.join(', ') + '. Download the template to see the format.');
    }

    const out = [];
    matrix.slice(1).forEach((r, i) => {
      const obj = { row: i + 2 }; // spreadsheet row number
      Object.keys(idx).forEach((f) => {
        obj[f] = idx[f] === -1 ? '' : cellText(r[idx[f]]);
      });
      if (Object.keys(idx).some((f) => obj[f] !== '')) out.push(obj);
    });

    if (!out.length) throw new Error('No data rows found in the file.');
    if (out.length > cfg.max) {
      throw new Error(`This file has ${out.length} rows. Import up to ${cfg.max} at a time, so please split the file.`);
    }
    return out;
  }

  // ---------- helpers ----------
  function download(name, text) {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  const csvCell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

  function downloadErrorReport(invalid) {
    const lines = [['Row', 'Name / Group', 'Phone', 'Problem']]
      .concat(invalid.map((x) => [x.row, x.name ?? x.group ?? '', x.phone, x.reason]))
      .map((r) => r.map(csvCell).join(','));
    download('ventrix-import-errors.csv', lines.join('\r\n'));
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'im-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 5000);
  }

  function makeBtn(label, cls, icon, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ' + cls;
    b.innerHTML = (icon ? `<i class="bi ${icon}"></i> ` : '') + esc(label);
    b.addEventListener('click', onClick);
    return b;
  }

  // ---------- the import dialog ----------
  function openImport(kind, onDone) {
    const cfg = CONFIGS[kind];

    const overlay = document.createElement('div');
    overlay.className = 'modal im-modal show';
    overlay.innerHTML = '<div class="modal-box im-box"><h3></h3><div class="im-body"></div><div class="modal-actions"></div></div>';
    document.body.appendChild(overlay);

    const box = overlay.firstElementChild;
    const body = $('.im-body', box);
    const actions = $('.modal-actions', box);
    $('h3', box).innerHTML = `<i class="bi bi-upload" style="color:var(--green-dark)"></i> ${esc(cfg.title)}`;

    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('mousedown', (e) => e.target === overlay && close());

    const setActions = (list) => actions.replaceChildren(...list);

    function stepPick(message) {
      body.innerHTML = `
        <p class="im-help">${esc(cfg.help)}</p>
        <p class="im-help" style="margin-top:8px">${esc(cfg.note)}</p>
        <div class="im-pick" id="imPick"><i class="bi bi-file-earmark-spreadsheet"></i>
          <div>Tap to choose a CSV or Excel file</div></div>
        <p class="im-err">${esc(message || '')}</p>`;

      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.csv,.xlsx,.xls';
      input.hidden = true;
      input.addEventListener('change', () => input.files[0] && handleFile(input.files[0]));
      body.appendChild(input);
      $('#imPick', body).addEventListener('click', () => input.click());

      setActions([
        makeBtn('Choose file', 'btn-green', 'bi-folder2-open', () => input.click()),
        makeBtn('Download template', 'btn-outline', 'bi-download', () => download(cfg.templateFile, cfg.template)),
        makeBtn('Cancel', 'btn-outline', 'bi-x', close),
      ]);
    }

    async function handleFile(file) {
      body.innerHTML = '<p class="im-help">Reading and checking your file...</p>';
      setActions([]);
      try {
        const rows = toRows(await readMatrix(file), cfg);
        const data = await api(cfg.previewPath, { method: 'POST', body: { [cfg.key]: rows } });
        stepPreview(file.name, rows, data);
      } catch (e) {
        stepPick(e.message || 'Could not read the file.');
      }
    }

    function stepPreview(fileName, rows, data) {
      const isContacts = kind === 'contacts';
      const invalid = data.invalid || [];
      const count = isContacts ? data.summary.willImport : data.totals.members;

      const tiles = isContacts
        ? [
            ['ok', data.summary.willImport, 'Ready to import'],
            ['warn', data.summary.alreadyExisted, 'Already exist'],
            ['bad', data.summary.invalid, 'Problems'],
          ]
        : [
            ['ok', data.totals.groups, 'Groups'],
            ['ok', data.totals.members, 'Memberships'],
            ['warn', data.totals.newContacts, 'New contacts'],
            ['bad', data.totals.invalid, 'Problems'],
          ];

      let detail = '';
      if (isContacts && data.fresh.length) {
        const rowsHtml = data.fresh
          .slice(0, 8)
          .map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${esc(c.language || '—')}</td></tr>`)
          .join('');
        const more = data.fresh.length > 8 ? `<div class="im-more">+ ${data.fresh.length - 8} more</div>` : '';
        detail = `<div class="im-sec">Will be imported</div><div class="im-scroll"><table>
          <thead><tr><th>Name</th><th>Phone</th><th>Language</th></tr></thead><tbody>${rowsHtml}</tbody></table>${more}</div>`;
      }
      if (!isContacts && data.groups.length) {
        const rowsHtml = data.groups
          .map(
            (g) => `<tr><td>${esc(g.name)}</td>
              <td><span class="pill ${g.exists ? 'p-orange' : 'p-green'}">${g.exists ? 'Existing: members added' : 'New group'}</span></td>
              <td>${g.members}</td><td>${g.newContacts}</td></tr>`
          )
          .join('');
        detail = `<div class="im-sec">Groups in this file</div><div class="im-scroll"><table>
          <thead><tr><th>Group</th><th>Status</th><th>Members</th><th>New contacts</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
      }

      let problems = '';
      if (invalid.length) {
        const rowsHtml = invalid
          .slice(0, 50)
          .map(
            (x) => `<tr><td>${esc(x.row)}</td><td>${esc(x.name ?? x.group ?? '')}</td><td>${esc(x.phone)}</td><td>${esc(x.reason)}</td></tr>`
          )
          .join('');
        const more = invalid.length > 50 ? `<div class="im-more">+ ${invalid.length - 50} more in the error report</div>` : '';
        problems = `<div class="im-sec"><span>Rows with problems (these will be skipped)</span>
          <button type="button" id="imReport">Download error report</button></div>
          <div class="im-scroll"><table><thead><tr><th>Row</th><th>${isContacts ? 'Name' : 'Group'}</th><th>Phone</th><th>Problem</th></tr></thead>
          <tbody>${rowsHtml}</tbody></table>${more}</div>`;
      }

      body.innerHTML = `
        <div class="im-file"><i class="bi bi-file-earmark-check"></i> ${esc(fileName)} · ${rows.length} rows</div>
        <div class="im-tiles">${tiles.map(([c, n, l]) => `<div class="im-tile ${c}"><b>${n}</b><span>${l}</span></div>`).join('')}</div>
        ${detail}${problems}
        <label class="im-consent"><input type="checkbox" id="imConsent">
          <span>I confirm these contacts agreed to receive my WhatsApp messages.</span></label>
        <p class="im-err" id="imErr"></p>`;

      if (invalid.length) $('#imReport', body).addEventListener('click', () => downloadErrorReport(invalid));

      const consent = $('#imConsent', body);
      const err = $('#imErr', body);
      const confirmBtn = makeBtn(`Confirm import (${count})`, 'btn-green', 'bi-check2', async () => {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Importing...';
        err.textContent = '';
        try {
          const result = await api(cfg.importPath, {
            method: 'POST',
            body: { consentConfirmed: true, [cfg.key]: rows },
          });
          close();
          toast(cfg.done(result));
          if (typeof onDone === 'function') onDone();
        } catch (e) {
          err.textContent = e.message || 'Import failed.';
          confirmBtn.disabled = false;
          confirmBtn.innerHTML = `<i class="bi bi-check2"></i> Confirm import (${count})`;
        }
      });

      const sync = () => (confirmBtn.disabled = !consent.checked || count === 0);
      consent.addEventListener('change', sync);
      sync();

      setActions([
        confirmBtn,
        makeBtn('Choose another file', 'btn-outline', 'bi-arrow-repeat', () => stepPick()),
        makeBtn('Cancel', 'btn-outline', 'bi-x', close),
      ]);
    }

    stepPick();
  }

  // Replaces the old CSV-only import button handler on the Contacts page
  window.importContacts = () =>
    openImport('contacts', () => {
      if (typeof loadContacts === 'function') loadContacts();
    });

  window.VentrixImport = { groupList: (onDone) => openImport('groups', onDone) };
})();