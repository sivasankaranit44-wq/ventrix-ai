(function () {
  const MENU = [
    ['dashboard.html',    'bi-grid-1x2-fill',     'Dashboard',     'Overview of your messages, leads and campaign performance.'],
    ['inbox.html',        'bi-chat-left-text',    'Inbox',         'Read and reply to WhatsApp messages from your customers.'],
    ['templates.html',    'bi-file-earmark-text', 'Templates',     'Create and manage reusable message templates, including AI-generated ones.'],
    ['contacts.html',     'bi-people',            'Contacts',      'Add, import and organise contacts, groups and lead statuses.'],
    ['campaigns.html',    'bi-megaphone',         'Campaigns',     'Create campaigns and track how each one performs.'],
    ['bulk-messages.html','bi-send',              'Bulk Messages', 'Send a message to many contacts right now, 100 per click.'],
    ['scheduler.html',    'bi-calendar3',         'Scheduler',     'Schedule campaigns to go out at a set date and time.'],
    ['support.html',      'bi-headset',           'Support',       'Ask the AI support chat for help, read FAQs or contact our team.'],
    ['analytics.html',    'bi-bar-chart',         'Analytics',     'See sent, reply and lead numbers and trends.']
  ];

  let list = document.querySelector('.sidebar .nav-list');
  let wrap = true;

  if (!list) {
    // Flat structure: direct <a> links under the "Main Menu" label
    const label = document.querySelector('.sidebar .menu-label');
    if (!label) return;
    let n = label.nextElementSibling;
    while (n && !n.classList.contains('menu-label')) {
      const next = n.nextElementSibling;
      n.remove();
      n = next;
    }
    list = document.createElement('div');
    list.className = 'nav-list';
    list.style.cssText = 'display:flex;flex-direction:column;gap:4px';
    label.after(list);
    wrap = false;
  }

  const current = location.pathname.split('/').pop() || 'dashboard.html';
  list.innerHTML = MENU.map(([href, icon, label, tip]) => {
    const a = `<a class="nav-link${href === current ? ' active' : ''}" href="${href}" data-tip="${tip}">` +
              `<i class="bi ${icon}"></i> ${label}</a>`;
    return wrap ? `<li>${a}</li>` : a;
  }).join('');

  // Language support: loads i18n.js once (translates the page and adds the language dropdown)
  if (!window.VX_I18N && !document.getElementById('vxI18nScript')) {
    const s = document.createElement('script');
    s.id = 'vxI18nScript';
    s.src = 'js/i18n.js?v=4';
    document.head.appendChild(s);
  }

  const style = document.createElement('style');
  style.textContent =
    '.nav-tip{position:fixed;z-index:2000;max-width:230px;padding:9px 12px;color:#fff;background:#101828;' +
    'border:1px solid rgba(255,255,255,.12);border-radius:9px;font-size:11px;line-height:1.5;' +
    'box-shadow:0 10px 24px rgba(0,0,0,.25);opacity:0;visibility:hidden;pointer-events:none;transition:opacity .15s}' +
    '.nav-tip.show{opacity:1;visibility:visible}' +
    '.sidebar{height:100vh;height:100dvh}' +
    '@media(max-width:899px){.sidebar{animation:none!important}}';
  document.head.appendChild(style);

  const tip = document.createElement('div');
  tip.className = 'nav-tip';
  tip.setAttribute('data-no-i18n', '');
  document.body.appendChild(tip);

  // No hover on phones, so tooltips are for desktop only
  if (!window.matchMedia('(hover:hover)').matches) return;

  list.querySelectorAll('.nav-link').forEach((a) => {
    const show = () => {
      const r = a.getBoundingClientRect();
      tip.textContent = window.VX_I18N ? window.VX_I18N.t(a.dataset.tip) : a.dataset.tip;
      tip.style.left = r.right + 12 + 'px';
      tip.style.top = r.top + r.height / 2 - 18 + 'px';
      tip.classList.add('show');
    };
    const hide = () => tip.classList.remove('show');
    a.addEventListener('mouseenter', show);
    a.addEventListener('focus', show);
    a.addEventListener('mouseleave', hide);
    a.addEventListener('blur', hide);
    a.addEventListener('click', hide);
  });
})();