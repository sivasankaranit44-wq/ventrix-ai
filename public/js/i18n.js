(function () {
  if (window.VX_I18N) return;

  const LANGS = { en: 'English', ta: 'தமிழ்', hi: 'हिन्दी', te: 'తెలుగు' };
  const STORE = 'ventrix_lang';
  const D = { ta: {}, hi: {}, te: {} };
  const KEYS = new Set();
  let lang = 'en';
  let started = false;
  try { lang = localStorage.getItem(STORE) || 'en'; } catch (e) {}
  if (!LANGS[lang]) lang = 'en';

  // Row = [English, Tamil, Hindi, Telugu]
  const ROWS = [
    // Sidebar
    ['Main Menu', 'முதன்மை மெனு', 'मुख्य मेनू', 'ప్రధాన మెనూ'],
    ['Account', 'கணக்கு', 'खाता', 'ఖాతా'],
    ['Dashboard', 'டாஷ்போர்டு', 'डैशबोर्ड', 'డాష్‌బోర్డ్'],
    ['Inbox', 'இன்பாக்ஸ்', 'इनबॉक्स', 'ఇన్‌బాక్స్'],
    ['Templates', 'டெம்ப்ளேட்கள்', 'टेम्पलेट', 'టెంప్లేట్లు'],
    ['Contacts', 'தொடர்புகள்', 'संपर्क', 'కాంటాక్ట్‌లు'],
    ['Campaigns', 'பிரச்சாரங்கள்', 'अभियान', 'క్యాంపెయిన్‌లు'],
    ['Bulk Messages', 'மொத்த செய்திகள்', 'बल्क संदेश', 'బల్క్ సందేశాలు'],
    ['Scheduler', 'திட்டமிடல்', 'शेड्यूलर', 'షెడ్యూలర్'],
    ['AI Assistant', 'AI உதவியாளர்', 'AI सहायक', 'AI సహాయకుడు'],
    ['Support', 'ஆதரவு', 'सहायता', 'సపోర్ట్'],
    ['Analytics', 'பகுப்பாய்வு', 'एनालिटिक्स', 'అనలిటిక్స్'],
    ['Settings', 'அமைப்புகள்', 'सेटिंग्स', 'సెట్టింగ్‌లు'],
    ['Logout', 'வெளியேறு', 'लॉग आउट', 'లాగ్ అవుట్'],

    // Topbar + plan card
    ['Back', 'பின்செல்', 'वापस', 'వెనుకకు'],
    ['Home', 'முகப்பு', 'होम', 'హోమ్'],
    ['My Account', 'என் கணக்கு', 'मेरा खाता', 'నా ఖాతా'],
    ['Growth Plan', 'வளர்ச்சித் திட்டம்', 'ग्रोथ प्लान', 'గ్రోత్ ప్లాన్'],
    ['Upgrade Plan', 'திட்டத்தை மேம்படுத்து', 'प्लान अपग्रेड करें', 'ప్లాన్ అప్‌గ్రేడ్ చేయండి'],
    ['Upgrade your plan to send more messages every month.',
      'ஒவ்வொரு மாதமும் அதிக செய்திகளை அனுப்ப உங்கள் திட்டத்தை மேம்படுத்துங்கள்.',
      'हर महीने अधिक संदेश भेजने के लिए अपना प्लान अपग्रेड करें।',
      'ప్రతి నెలా ఎక్కువ సందేశాలు పంపడానికి మీ ప్లాన్‌ను అప్‌గ్రేడ్ చేయండి.'],

    // Page subtitles
    ["Welcome back — here's your marketing overview",
      'மீண்டும் வருக — உங்கள் மார்க்கெட்டிங் சுருக்கம் இதோ',
      'वापसी पर स्वागत है — यह आपका मार्केटिंग ओवरव्यू है',
      'తిరిగి స్వాగతం — మీ మార్కెటింగ్ అవలోకనం ఇదిగో'],
    ['Customer conversations and auto-reply',
      'வாடிக்கையாளர் உரையாடல்கள் மற்றும் தானியங்கி பதில்',
      'ग्राहक बातचीत और ऑटो-रिप्लाई',
      'కస్టమర్ సంభాషణలు మరియు ఆటో-రిప్లై'],
    ['Create and manage reusable message templates',
      'மீண்டும் பயன்படுத்தக்கூடிய செய்தி டெம்ப்ளேட்களை உருவாக்கி நிர்வகிக்கவும்',
      'दोबारा उपयोग होने वाले संदेश टेम्पलेट बनाएं और प्रबंधित करें',
      'మళ్లీ ఉపయోగించగల సందేశ టెంప్లేట్‌లను సృష్టించండి, నిర్వహించండి'],
    ['Manage contacts with AI-powered insights',
      'AI நுண்ணறிவுகளுடன் தொடர்புகளை நிர்வகிக்கவும்',
      'AI इनसाइट्स के साथ संपर्क प्रबंधित करें',
      'AI అంతర్దృష్టులతో కాంటాక్ట్‌లను నిర్వహించండి'],
    ['Create, send and track your WhatsApp campaigns',
      'உங்கள் WhatsApp பிரச்சாரங்களை உருவாக்கி, அனுப்பி, கண்காணிக்கவும்',
      'अपने WhatsApp अभियान बनाएं, भेजें और ट्रैक करें',
      'మీ WhatsApp క్యాంపెయిన్‌లను సృష్టించండి, పంపండి, ట్రాక్ చేయండి'],
    ['Send a message to many contacts right now',
      'பல தொடர்புகளுக்கு இப்போதே செய்தி அனுப்புங்கள்',
      'अभी कई संपर्कों को संदेश भेजें',
      'ఇప్పుడే అనేక కాంటాక్ట్‌లకు సందేశం పంపండి'],
    ['Schedule your campaigns to send at the right time',
      'சரியான நேரத்தில் அனுப்ப உங்கள் பிரச்சாரங்களை திட்டமிடுங்கள்',
      'सही समय पर भेजने के लिए अपने अभियान शेड्यूल करें',
      'సరైన సమయానికి పంపేలా మీ క్యాంపెయిన్‌లను షెడ్యూల్ చేయండి'],
    ['AI-powered insights into your WhatsApp performance',
      'உங்கள் WhatsApp செயல்திறன் பற்றிய AI நுண்ணறிவுகள்',
      'आपके WhatsApp प्रदर्शन की AI इनसाइट्स',
      'మీ WhatsApp పనితీరుపై AI అంతర్దృష్టులు'],

    // Menu tooltips
    ['Overview of your messages, leads and campaign performance.',
      'உங்கள் செய்திகள், லீட்கள் மற்றும் பிரச்சார செயல்திறனின் சுருக்கம்.',
      'आपके संदेश, लीड और अभियान प्रदर्शन का सारांश।',
      'మీ సందేశాలు, లీడ్‌లు మరియు క్యాంపెయిన్ పనితీరు యొక్క సారాంశం.'],
    ['Read and reply to WhatsApp messages from your customers.',
      'வாடிக்கையாளர்களின் WhatsApp செய்திகளைப் படித்து பதிலளிக்கவும்.',
      'अपने ग्राहकों के WhatsApp संदेश पढ़ें और जवाब दें।',
      'మీ కస్టమర్ల WhatsApp సందేశాలను చదివి, జవాబు ఇవ్వండి.'],
    ['Create and manage reusable message templates, including AI-generated ones.',
      'AI உருவாக்கியவை உட்பட, மீண்டும் பயன்படுத்தக்கூடிய செய்தி டெம்ப்ளேட்களை உருவாக்கி நிர்வகிக்கவும்.',
      'AI से बने टेम्पलेट सहित, दोबारा उपयोग होने वाले संदेश टेम्पलेट बनाएं और प्रबंधित करें।',
      'AI రూపొందించినవి సహా, మళ్లీ ఉపయోగించగల సందేశ టెంప్లేట్‌లను సృష్టించండి, నిర్వహించండి.'],
    ['Add, import and organise contacts, groups and lead statuses.',
      'தொடர்புகள், குழுக்கள் மற்றும் லீட் நிலைகளை சேர்க்கவும், இறக்குமதி செய்யவும், ஒழுங்குபடுத்தவும்.',
      'संपर्क, ग्रुप और लीड स्टेटस जोड़ें, इम्पोर्ट करें और व्यवस्थित करें।',
      'కాంటాక్ట్‌లు, గ్రూపులు మరియు లీడ్ స్టేటస్‌లను జోడించండి, దిగుమతి చేయండి, నిర్వహించండి.'],
    ['Create campaigns and track how each one performs.',
      'பிரச்சாரங்களை உருவாக்கி, ஒவ்வொன்றின் செயல்திறனைக் கண்காணிக்கவும்.',
      'अभियान बनाएं और देखें कि हर एक कैसा प्रदर्शन कर रहा है।',
      'క్యాంపెయిన్‌లను సృష్టించండి మరియు ప్రతిదాని పనితీరును ట్రాక్ చేయండి.'],
    ['Send a message to many contacts right now, 100 per click.',
      'பல தொடர்புகளுக்கு இப்போதே செய்தி அனுப்புங்கள், ஒரு கிளிக்கிற்கு 100.',
      'अभी कई संपर्कों को संदेश भेजें, एक क्लिक में 100।',
      'ఇప్పుడే అనేక కాంటాక్ట్‌లకు సందేశం పంపండి, ఒక్క క్లిక్‌కు 100.'],
    ['Schedule campaigns to go out at a set date and time.',
      'குறிப்பிட்ட தேதி மற்றும் நேரத்தில் பிரச்சாரங்கள் செல்ல திட்டமிடுங்கள்.',
      'तय तारीख और समय पर अभियान भेजने के लिए शेड्यूल करें।',
      'నిర్ణీత తేదీ మరియు సమయానికి క్యాంపెయిన్‌లు వెళ్లేలా షెడ్యూల్ చేయండి.'],
    ['Generate campaign messages with AI in English, Tamil, Hindi or Telugu.',
      'ஆங்கிலம், தமிழ், இந்தி அல்லது தெலுங்கில் AI மூலம் பிரச்சார செய்திகளை உருவாக்குங்கள்.',
      'अंग्रेज़ी, तमिल, हिंदी या तेलुगु में AI से अभियान संदेश बनाएं।',
      'ఇంగ్లీష్, తమిళం, హిందీ లేదా తెలుగులో AI తో క్యాంపెయిన్ సందేశాలను రూపొందించండి.'],
    ['Ask the AI support chat for help, read FAQs or contact our team.',
      'உதவிக்கு AI ஆதரவு அரட்டையைக் கேளுங்கள், FAQ-களைப் படியுங்கள் அல்லது எங்கள் குழுவைத் தொடர்பு கொள்ளுங்கள்.',
      'मदद के लिए AI सपोर्ट चैट से पूछें, FAQ पढ़ें या हमारी टीम से संपर्क करें।',
      'సహాయం కోసం AI సపోర్ట్ చాట్‌ను అడగండి, FAQలను చదవండి లేదా మా బృందాన్ని సంప్రదించండి.'],
    ['See sent, reply and lead numbers and trends.',
      'அனுப்பியவை, பதில்கள் மற்றும் லீட் எண்ணிக்கைகள், போக்குகளைப் பாருங்கள்.',
      'भेजे गए संदेश, जवाब और लीड के आंकड़े और ट्रेंड देखें।',
      'పంపినవి, జవాబులు మరియు లీడ్ సంఖ్యలు, ట్రెండ్‌లను చూడండి.'],

    // Common buttons
    ['Save', 'சேமி', 'सेव करें', 'సేవ్ చేయండి'],
    ['Cancel', 'ரத்து செய்', 'रद्द करें', 'రద్దు చేయండి'],
    ['Delete', 'நீக்கு', 'हटाएं', 'తొలగించు'],
    ['Edit', 'திருத்து', 'संपादित करें', 'సవరించు'],
    ['Refresh', 'புதுப்பி', 'रीफ्रेश', 'రిఫ్రెష్'],
    ['Send', 'அனுப்பு', 'भेजें', 'పంపండి'],
    ['Search', 'தேடு', 'खोजें', 'శోధించండి'],

    // Support page
    ['Get help, read FAQs or contact our team',
      'உதவி பெறுங்கள், FAQ-களைப் படியுங்கள் அல்லது எங்கள் குழுவைத் தொடர்பு கொள்ளுங்கள்',
      'मदद पाएं, FAQ पढ़ें या हमारी टीम से संपर्क करें',
      'సహాయం పొందండి, FAQలను చదవండి లేదా మా బృందాన్ని సంప్రదించండి'],
    ['Ask AI Support', 'AI ஆதரவிடம் கேளுங்கள்', 'AI सपोर्ट से पूछें', 'AI సపోర్ట్‌ను అడగండి'],
    ['Instant answers about using Ventrix AI.',
      'Ventrix AI பயன்படுத்துவது பற்றிய உடனடி பதில்கள்.',
      'Ventrix AI के उपयोग के बारे में तुरंत जवाब।',
      'Ventrix AI వాడకంపై తక్షణ సమాధానాలు.'],
    ['Hi! 👋 Ask me anything about using Ventrix AI.',
      'வணக்கம்! 👋 Ventrix AI பயன்படுத்துவது பற்றி எதுவும் கேளுங்கள்.',
      'नमस्ते! 👋 Ventrix AI के उपयोग के बारे में कुछ भी पूछें।',
      'నమస్కారం! 👋 Ventrix AI వాడకం గురించి ఏదైనా అడగండి.'],
    ['How do I import contacts?', 'தொடர்புகளை எப்படி இறக்குமதி செய்வது?', 'संपर्क कैसे इम्पोर्ट करूं?', 'కాంటాక్ట్‌లను ఎలా దిగుమతి చేయాలి?'],
    ["Why can't I reply to a customer?",
      'வாடிக்கையாளருக்கு என்னால் ஏன் பதிலளிக்க முடியவில்லை?',
      'मैं ग्राहक को जवाब क्यों नहीं दे पा रहा?',
      'నేను కస్టమర్‌కు ఎందుకు జవాబు ఇవ్వలేకపోతున్నాను?'],
    ['How do I schedule a campaign?', 'பிரச்சாரத்தை எப்படி திட்டமிடுவது?', 'अभियान कैसे शेड्यूल करूं?', 'క్యాంపెయిన్‌ను ఎలా షెడ్యూల్ చేయాలి?'],
    ['What is a template?', 'டெம்ப்ளேட் என்றால் என்ன?', 'टेम्पलेट क्या है?', 'టెంప్లేట్ అంటే ఏమిటి?'],
    ['Frequently asked questions', 'அடிக்கடி கேட்கப்படும் கேள்விகள்', 'अक्सर पूछे जाने वाले प्रश्न', 'తరచుగా అడిగే ప్రశ్నలు'],
    ['Contact our team', 'எங்கள் குழுவைத் தொடர்பு கொள்ளுங்கள்', 'हमारी टीम से संपर्क करें', 'మా బృందాన్ని సంప్రదించండి'],
    ['Need to talk to a person? Reach us here.',
      'ஒருவரிடம் பேச வேண்டுமா? இங்கே எங்களைத் தொடர்பு கொள்ளுங்கள்.',
      'किसी व्यक्ति से बात करनी है? यहां हमसे संपर्क करें।',
      'ఒక వ్యక్తితో మాట్లాడాలా? ఇక్కడ మమ్మల్ని సంప్రదించండి.'],
    ['Email support', 'ஆதரவுக்கு மின்னஞ்சல்', 'सपोर्ट को ईमेल करें', 'సపోర్ట్‌కు ఈమెయిల్'],
    ['WhatsApp us', 'WhatsApp-ல் தொடர்பு கொள்ளுங்கள்', 'WhatsApp पर संपर्क करें', 'WhatsApp లో సంప్రదించండి'],
    ['Clear', 'அழி', 'साफ़ करें', 'క్లియర్'],
    ['Type your question...', 'உங்கள் கேள்வியை தட்டச்சு செய்யுங்கள்...', 'अपना सवाल लिखें...', 'మీ ప్రశ్నను టైప్ చేయండి...'],
    ['Typing...', 'தட்டச்சு செய்கிறது...', 'टाइप कर रहा है...', 'టైప్ చేస్తోంది...'],

    // AI helper (Templates, Bulk Messages, Campaigns)
    ['AI Template Generator', 'AI டெம்ப்ளேட் உருவாக்கி', 'AI टेम्पलेट जनरेटर', 'AI టెంప్లేట్ జనరేటర్'],
    ['AI Campaign Generator', 'AI பிரச்சார உருவாக்கி', 'AI अभियान जनरेटर', 'AI క్యాంపెయిన్ జనరేటర్'],
    ['Generate', 'உருவாக்கு', 'बनाएं', 'రూపొందించు'],
    ['Suggest name', 'பெயரைப் பரிந்துரை', 'नाम सुझाएं', 'పేరు సూచించు'],
    ['Write message', 'செய்தி எழுது', 'संदेश लिखें', 'సందేశం రాయండి'],
    ['AI summary', 'AI சுருக்கம்', 'AI सारांश', 'AI సారాంశం'],
    ['Translate', 'மொழிபெயர்', 'अनुवाद करें', 'అనువదించు'],
    ['Use this', 'இதைப் பயன்படுத்து', 'इसे उपयोग करें', 'దీన్ని ఉపయోగించు'],
    ['Save as template & use', 'டெம்ப்ளேட்டாக சேமித்து பயன்படுத்து', 'टेम्पलेट के रूप में सेव करके उपयोग करें', 'టెంప్లేట్‌గా సేవ్ చేసి ఉపయోగించు'],
    ['Friendly', 'நட்பான', 'दोस्ताना', 'స్నేహపూర్వక'],
    ['Professional', 'தொழில்முறை', 'प्रोफेशनल', 'ప్రొఫెషనల్'],
    ['Urgent', 'அவசரம்', 'तत्काल', 'అత్యవసరం'],
    ['Working...', 'செய்கிறது...', 'काम हो रहा है...', 'పని జరుగుతోంది...'],
  ];

  function add(rows) {
    rows.forEach(([en, ta, hi, te]) => {
      KEYS.add(en); D.ta[en] = ta; D.hi[en] = hi; D.te[en] = te;
    });
    if (started) applyAll();
  }
  function t(en) {
    return lang === 'en' ? en : ((D[lang] && D[lang][en]) || en);
  }

  const orig = new WeakMap();      // text node -> original English text
  const origAttr = new WeakMap();  // element -> { attr: original English }
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1 };

  function textNode(n) {
    let raw = orig.get(n);
    if (raw === undefined) {
      raw = n.nodeValue;
      if (!KEYS.has(raw.trim())) return;
      orig.set(n, raw);
    }
    const key = raw.trim();
    n.nodeValue = raw.replace(key, () => t(key));
  }

  function attrs(el) {
    let saved = origAttr.get(el);
    ATTRS.forEach((a) => {
      if (!el.hasAttribute(a)) return;
      const v = (saved && saved[a] !== undefined) ? saved[a] : el.getAttribute(a);
      if (!KEYS.has(v.trim())) return;
      if (!saved) { saved = {}; origAttr.set(el, saved); }
      saved[a] = v;
      el.setAttribute(a, t(v.trim()));
    });
  }

  function walk(node) {
    if (node.nodeType === 3) {
      const p = node.parentElement;
      if (p && (SKIP[p.tagName] || p.closest('[data-no-i18n]'))) return;
      return textNode(node);
    }
    if (node.nodeType !== 1 || node.closest('[data-no-i18n]')) return;
    attrs(node);                       // placeholders/titles, even on textarea
    if (SKIP[node.tagName]) return;    // but never touch the text inside skipped tags
    node.childNodes.forEach((c) => walk(c));
  }

  const obs = new MutationObserver((records) => {
    obs.disconnect();
    records.forEach((r) => {
      if (r.type === 'childList') r.addedNodes.forEach((n) => walk(n));
      else if (r.type === 'characterData') { orig.delete(r.target); textNode(r.target); }
    });
    observe();
  });
  function observe() {
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  const baseTitle = document.title;
  function setTitle() {
    const i = baseTitle.indexOf(' — ');
    document.title = i < 0 ? t(baseTitle) : t(baseTitle.slice(0, i)) + baseTitle.slice(i);
  }

  function applyAll() {
    obs.disconnect();
    walk(document.body);
    setTitle();
    document.documentElement.lang = lang;
    document.documentElement.setAttribute('data-lang', lang);
    observe();
  }

  function setLanguage(l) {
    if (!LANGS[l]) return;
    lang = l;
    try { localStorage.setItem(STORE, l); } catch (e) {}
    const sel = document.getElementById('vxLang');
    if (sel) sel.value = l;
    applyAll();
    document.dispatchEvent(new CustomEvent('vx:lang', { detail: { lang: l } }));
  }

  function buildSwitcher() {
    if (document.getElementById('vxLang')) return;
    const sel = document.createElement('select');
    sel.id = 'vxLang';
    sel.setAttribute('aria-label', 'Language');
    sel.setAttribute('data-no-i18n', '');
    Object.keys(LANGS).forEach((k) => sel.add(new Option(LANGS[k], k)));
    sel.value = lang;
    sel.onchange = () => setLanguage(sel.value);
    const host = document.querySelector('.topbar-right');
    if (host) host.insertBefore(sel, host.firstChild);
    else {
      const h = document.querySelector('header');
      if (h) h.appendChild(sel);
    }
  }

  function init() {
    const css = document.createElement('style');
    css.textContent =
      '#vxLang{width:auto!important;min-width:0!important;padding:8px 10px!important;font-size:12px!important;' +
      'font-weight:700;color:#172b4d;background:#fff;border:1px solid #e4e7ec;border-radius:9px;cursor:pointer}' +
      'html[data-lang="ta"] body,html[data-lang="hi"] body,html[data-lang="te"] body{' +
      'font-family:Inter,"Nirmala UI","Noto Sans Tamil","Noto Sans Devanagari","Noto Sans Telugu",sans-serif}';
    document.head.appendChild(css);
    buildSwitcher();
    started = true;
    applyAll();
  }

  add(ROWS);
  window.VX_I18N = { t, add, setLanguage, get lang() { return lang; } };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();