// ── State ────────────────────────────────────────────────────────────────────
const state = {
  user: null,
  authMode: 'login', // 'login' | 'register'
  otpPendingEmail: null,
  guidedSelectedMachineId: null,
  currentView: 'diagnose',
  preferredLang: 'auto', // 'auto' | 'en' | 'roman_ur' | 'ur'
  activeLang: 'en', // tracks last detected/selected language for UI labels
  voiceLang: 'ur-PK', // 'ur-PK' | 'en-US'
  isRecording: false,
  recognition: null,
  machines: [],
  templates: [],
  messages: [],
  activeContext: {
    machineId: null,
    templateId: null,
    symptomText: null,
  },
  pendingResolve: null, // { machineId, machineName, templateId, stepId, stepTitle, language, stepsChecked }
};

// ── UI Translations ──────────────────────────────────────────────────────────
const I18N = {
  en: {
    navDiagnose: 'Fix Machine',
    navMachines: 'Machines',
    navSops: 'Steps List',
    titleDiagnose: 'Fix Machine',
    titleMachines: 'Machines & History',
    titleSops: 'Check Steps',
    quickMachines: 'Machines:',
    sopsHint: 'Standard check steps for each problem. FixTrack automatically moves past faults to Step #1.',
    inputPlaceholder: 'Speak or type machine & problem... (e.g. ABC fan not working)',
    searchMachinesPlaceholder: 'Search machine by name or location...',
    addMachineBtn: '+ Add Machine',
    addProblemBtn: '+ New Problem',
    addMachineTitle: 'Add New Machine',
    addProblemTitle: 'New Problem Checklist',
    saveFixTitle: 'Save Repair to History',
    fixNoteLabel: 'What did you fix? (Optional)',
    saveFixBtn: '✓ Save Fix',
    startDiagnosisMachine: 'Start Diagnosis on This Machine',
    passBtn: '✓ OK — Next Step',
    faultBtn: '🔧 Fault Found',
    listenBtn: 'Listen',
    pastCause: 'Past Fault',
    modelCause: 'Common on Model',
    repeatBanner: 'Repeat Failure Alert — Check underlying cause (voltage / heat)',
    noRepairs: 'No repairs logged yet',
    fixesCount: 'fixes',
    topFaultLabel: 'Top Fault',
    viewHistory: 'History',
    diagnoseNow: 'Fix Now',
    heroTitle: 'Which machine needs fixing?',
    heroSub: 'Tap the mic to speak in Urdu or English, or pick a machine below.',
    heroMicBtn: 'Tap to Speak (Urdu / English)',
    step1Label: 'Step 1 — Pick Machine',
    step2Label: 'Step 2 — Pick Problem',
    pickMachineFirst: 'First tap a machine above, then tap the problem.',
  },
  roman_ur: {
    navDiagnose: 'Machine Fix',
    navMachines: 'Machines',
    navSops: 'Steps List',
    titleDiagnose: 'Machine Fix',
    titleMachines: 'Machines aur History',
    titleSops: 'Check Steps',
    quickMachines: 'Machines:',
    sopsHint: 'Har maslay ke steps ek baar save karein. FixTrack purani history dekh kar sab se likely step pehle dikhayega.',
    inputPlaceholder: 'Bol kar ya likh kar batayein... (e.g. ABC machine ka fan nahi chal raha)',
    searchMachinesPlaceholder: 'Machine ka naam ya jagah search karein...',
    addMachineBtn: '+ Nayi Machine',
    addProblemBtn: '+ Naya Masla',
    addMachineTitle: 'Nayi Machine Add Karein',
    addProblemTitle: 'Naya Masla & Steps',
    saveFixTitle: 'Repair History Save Karein',
    fixNoteLabel: 'Kya theek kiya? (Optional)',
    saveFixBtn: '✓ Save Karein',
    startDiagnosisMachine: 'Is Machine Ki Diagnosis Shuru Karein',
    passBtn: '✓ Theek Hai — Agla',
    faultBtn: '🔧 Yahi Masla Hai',
    listenBtn: 'Sunein',
    pastCause: 'Pichli Kharabi',
    modelCause: 'Same Model Fault',
    repeatBanner: 'Bar Bar Kharabi Alert — Voltage ya heat ki asal wajah check karein',
    noRepairs: 'Abhi tak koi repair nahi',
    fixesCount: 'repairs',
    topFaultLabel: 'Aam Kharabi',
    viewHistory: 'History',
    diagnoseNow: 'Check Karein',
    heroTitle: 'Kis machine mein masla hai?',
    heroSub: 'Urdu ya English mein bolne ke liye mic dabayein, ya neeche se machine chunein.',
    heroMicBtn: 'Bolne Ke Liye Mic Dabayein (اردو / EN)',
    step1Label: 'Step 1 — Machine Chunein',
    step2Label: 'Step 2 — Masla Chunein',
    pickMachineFirst: 'Pehle upar se machine chunein, phir masla select karein.',
  },
  ur: {
    navDiagnose: 'مرمت کریں',
    navMachines: 'مشینیں',
    navSops: 'سٹیپس لسٹ',
    titleDiagnose: 'مشین کی تشخیص',
    titleMachines: 'مشینیں اور ہسٹری',
    titleSops: 'تشخیصی سٹیپس',
    quickMachines: 'مشینیں:',
    sopsHint: 'ہر مسئلے کے سٹیپس ایک بار محفوظ کریں۔ FixTrack پرانی ہسٹری کے مطابق ممکنہ خرابی سب سے پہلے دکھائے گا۔',
    inputPlaceholder: 'بول کر یا لکھ کر بتائیں... (مثلاً: ABC مشین کا پنکھا نہیں چل رہا)',
    searchMachinesPlaceholder: 'مشین کا نام یا جگہ تلاش کریں...',
    addMachineBtn: '+ نئی مشین',
    addProblemBtn: '+ نیا مسئلہ',
    addMachineTitle: 'نئی مشین شامل کریں',
    addProblemTitle: 'نیا مسئلہ اور سٹیپس',
    saveFixTitle: 'مرمت محفوظ کریں',
    fixNoteLabel: 'کیا ٹھیک کیا؟ (اختیاری)',
    saveFixBtn: '✓ محفوظ کریں',
    startDiagnosisMachine: 'اس مشین کی تشخیص شروع کریں',
    passBtn: '✓ ٹھیک ہے — اگلا',
    faultBtn: '🔧 یہی خرابی ہے',
    listenBtn: 'سنیں',
    pastCause: 'پچھلی خرابی',
    modelCause: 'اسی ماڈل میں عام',
    repeatBanner: 'بار بار خرابی کا الرٹ — وولٹیج یا گرمی کی بنیادی وجہ چیک کریں',
    noRepairs: 'ابھی کوئی مرمت درج نہیں',
    fixesCount: 'مرمتیں',
    topFaultLabel: 'عام خرابی',
    viewHistory: 'ہسٹری',
    diagnoseNow: 'چیک کریں',
    heroTitle: 'کس مشین میں مسئلہ ہے؟',
    heroSub: 'اردو یا انگریزی میں بولنے کے لیے مائیک دبائیں، یا نیچے سے مشین منتخب کریں۔',
    heroMicBtn: 'بولنے کے لیے مائیک دبائیں (اردو / EN)',
    step1Label: 'مرحلہ 1 — مشین منتخب کریں',
    step2Label: 'مرحلہ 2 — مسئلہ منتخب کریں',
    pickMachineFirst: 'پہلے اوپر سے مشین منتخب کریں، پھر مسئلہ چنیں۔',
  },
};

function t(key, langOverride) {
  const l = langOverride || state.activeLang || 'en';
  return (I18N[l] && I18N[l][key]) || I18N.en[key] || key;
}

function langLabel(lang) {
  if (lang === 'ur') return 'اردو';
  if (lang === 'roman_ur') return 'Roman Urdu';
  if (lang === 'en') return 'English';
  return 'Auto';
}

// ── API Helper ───────────────────────────────────────────────────────────────
async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    credentials: 'same-origin',
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function clientLog(level, scope, message, meta = {}) {
  const ts = new Date().toISOString();
  const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log;
  fn(`[${ts}] [${level.toUpperCase()}] [${scope}] ${message}`, meta);
  fetch('/api/logs/client', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ level, scope, message, meta }),
  }).catch(() => {});
}

// ── DOM Helpers ──────────────────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMarkdownLight(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br />');
}

function applyLanguageUI() {
  const lang = state.activeLang || 'en';
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key) el.textContent = t(key, lang);
  });

  const viewTitleKey =
    state.currentView === 'machines'
      ? 'titleMachines'
      : state.currentView === 'sops'
      ? 'titleSops'
      : 'titleDiagnose';
  $('view-title').textContent = t(viewTitleKey, lang);
  $('chat-input').placeholder = t('inputPlaceholder', lang);
  $('chat-input').dir = lang === 'ur' ? 'rtl' : 'ltr';
  if ($('machine-search-input')) {
    $('machine-search-input').placeholder = t('searchMachinesPlaceholder', lang);
  }

  const badge = $('detected-lang-badge');
  badge.textContent =
    state.preferredLang === 'auto' ? `Auto · ${langLabel(lang)}` : langLabel(state.preferredLang);

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === state.preferredLang);
  });

  if (state.messages.length === 0 && state.user) {
    renderChatFeed();
  }
}

// ── Auth Flow (Sign In + 2-Step Email OTP Signup) ────────────────────────────
function resetOtpStep() {
  state.otpPendingEmail = null;
  $('auth-credentials-wrap').classList.remove('hidden');
  $('otp-step-wrap').classList.add('hidden');
  $('auth-otp').value = '';
  $('auth-otp-info').textContent = '';
  $('auth-submit-btn').textContent =
    state.authMode === 'login' ? 'Sign In' : 'Send Verification Code (OTP)';
}

function setAuthMode(mode) {
  state.authMode = mode;
  $('tab-login').classList.toggle('active', mode === 'login');
  $('tab-register').classList.toggle('active', mode === 'register');
  $('field-name-wrap').classList.toggle('hidden', mode === 'login');
  $('auth-error').classList.add('hidden');
  resetOtpStep();
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  const errEl = $('auth-error');
  const submitBtn = $('auth-submit-btn');
  errEl.classList.add('hidden');

  try {
    if (state.authMode === 'login') {
      const email = $('auth-email').value.trim();
      const password = $('auth-password').value;
      submitBtn.disabled = true;
      const { user } = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      await enterApp(user);
      return;
    }

    // Signup Step 1: Request Email OTP
    if (!state.otpPendingEmail) {
      const name = $('auth-name').value.trim();
      const email = $('auth-email').value.trim();
      const password = $('auth-password').value;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending Code...';

      const data = await api('/api/auth/signup/request-otp', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });

      state.otpPendingEmail = data.email;
      $('auth-credentials-wrap').classList.add('hidden');
      $('otp-step-wrap').classList.remove('hidden');

      if (data.delivery === 'smtp') {
        $('auth-otp-info').textContent = `A 6-digit verification code has been emailed to ${data.email}. Check your inbox.`;
      } else {
        $('auth-otp-info').textContent = `Verification code generated for ${data.email} (Local Preview OTP: ${data.devOtpPreview}). Configure SMTP in .env for real inbox delivery.`;
      }

      submitBtn.textContent = 'Verify Code & Create Account';
      $('auth-otp').focus();
      clientLog('info', 'AUTH', 'OTP requested for signup', { email: data.email, delivery: data.delivery });
      return;
    }

    // Signup Step 2: Verify 6-Digit OTP
    const otp = $('auth-otp').value.trim();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verifying...';

    const { user } = await api('/api/auth/signup/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email: state.otpPendingEmail, otp }),
    });

    resetOtpStep();
    await enterApp(user);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
    if (state.authMode === 'register' && !state.otpPendingEmail) {
      submitBtn.textContent = 'Send Verification Code (OTP)';
    } else if (state.otpPendingEmail) {
      submitBtn.textContent = 'Verify Code & Create Account';
    }
  } finally {
    submitBtn.disabled = false;
  }
}

async function enterApp(user) {
  state.user = user;
  state.preferredLang = user.preferred_lang || 'auto';
  state.activeLang = state.preferredLang === 'auto' ? 'en' : state.preferredLang;

  $('auth-screen').classList.add('hidden');
  $('app-shell').classList.remove('hidden');
  if ($('ai-fab')) $('ai-fab').classList.remove('hidden');
  $('user-name-display').textContent = user.name;
  $('user-email-display').textContent = user.email;
  $('user-avatar').textContent = (user.name || 'T').charAt(0).toUpperCase();

  state.messages = [];
  applyLanguageUI();
  renderChatFeed();
  await Promise.all([loadMachines(), loadTemplates()]);
}

async function checkSession() {
  try {
    const { authenticated, user } = await api('/api/auth/me');
    if (authenticated && user) {
      clientLog('info', 'AUTH', 'Session restored', { email: user.email });
      await enterApp(user);
      return;
    }
  } catch (err) {
    clientLog('warn', 'AUTH', 'Session check failed', { error: err.message });
  }
  $('auth-screen').classList.remove('hidden');
  $('app-shell').classList.add('hidden');
}

// ── Navigation ───────────────────────────────────────────────────────────────
function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.view-panel').forEach((p) => p.classList.remove('active'));
  $(`view-${viewName}`).classList.add('active');

  const navHighlight = viewName === 'machine-task' ? 'machines' : viewName;
  document.querySelectorAll('.nav-item, .mobile-nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === navHighlight);
  });

  applyLanguageUI();
  if (viewName === 'machines') renderMachines();
  if (viewName === 'sops') renderTemplates();
}

// ── Data Loading ─────────────────────────────────────────────────────────────
async function loadMachines() {
  const lang = state.activeLang || 'en';
  const { machines } = await api(`/api/machines?lang=${encodeURIComponent(lang)}`);
  state.machines = machines;
  renderQuickMachineChips();
  if (state.currentView === 'machines') renderMachines();
  if (state.messages.length === 0) renderChatFeed();
}

async function loadTemplates() {
  const { templates } = await api('/api/templates');
  state.templates = templates;
  if (state.currentView === 'sops') renderTemplates();
  if (state.messages.length === 0) renderChatFeed();
}

async function loadMessages() {
  const { messages } = await api('/api/chat/messages');
  state.messages = messages;
  renderChatFeed();
}

// ── Quick Machine Chips (removed from Home to keep UI ultra-clean) ───────────
function renderQuickMachineChips() {
  const container = $('quick-machine-chips');
  if (!container) return;
  container.innerHTML = '';
}

// ── Chat Feed & Clean Home Screen Rendering ──────────────────────────────────
function renderChatFeed() {
  const feed = $('chat-feed');
  feed.innerHTML = '';

  if (state.messages.length === 0) {
    const lang = state.activeLang || 'en';
    const isRtl = lang === 'ur';
    const home = document.createElement('div');
    home.className = `clean-home ${isRtl ? 'rtl' : ''}`;

    const browseLabel =
      lang === 'ur'
        ? 'مشینیں اور ہسٹری دیکھیں ←'
        : lang === 'roman_ur'
        ? 'Machines aur History Dekhein →'
        : 'Browse Machines & History →';

    const subText =
      lang === 'ur'
        ? 'مائیک دبائیں اور آرام سے بولیں — بولنا مکمل ہونے پر Send دبائیں۔'
        : lang === 'roman_ur'
        ? 'Mic dabayein aur aaram se bolein — baat poori hone par Send dabayein.'
        : 'Tap the mic and speak freely — press Send when you finish.';

    home.innerHTML = `
      <div class="clean-home-icon" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
        </svg>
      </div>
      <div class="clean-home-title">${escapeHtml(t('heroTitle', lang))}</div>
      <div class="clean-home-sub">${escapeHtml(subText)}</div>
      <div class="clean-home-actions">
        <button id="hero-mic-btn" type="button" class="big-voice-cta">
          <span class="big-voice-cta-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>
          </span>
          <span>${escapeHtml(t('heroMicBtn', lang))}</span>
        </button>
        <button id="hero-machines-btn" type="button" class="btn btn-ghost clean-home-secondary">${escapeHtml(browseLabel)}</button>
      </div>
    `;

    home.querySelector('#hero-mic-btn').addEventListener('click', toggleRecording);
    home.querySelector('#hero-machines-btn').addEventListener('click', () => switchView('machines'));

    feed.appendChild(home);
    return;
  }

  state.messages.forEach((msg) => {
    feed.appendChild(buildMessageElement(msg));
  });

  feed.scrollTop = feed.scrollHeight;
}

function buildMessageElement(msg) {
  const row = document.createElement('div');
  row.className = `msg-row ${msg.role}`;
  const isRtl = msg.language === 'ur';

  const bubble = document.createElement('div');
  bubble.className = `msg-bubble ${isRtl ? 'rtl' : ''}`;
  bubble.innerHTML = formatMarkdownLight(msg.content);
  row.appendChild(bubble);

  // Embedded Interactive Diagnostic Card
  if (msg.role === 'assistant' && msg.metadata && msg.metadata.type === 'diagnostic_card') {
    row.appendChild(buildDiagnosticCard(msg.metadata, msg.language));
  }

  // Quick Symptom Pickers
  if (msg.role === 'assistant' && msg.metadata && msg.metadata.type === 'ask_symptom') {
    const opts = document.createElement('div');
    opts.className = 'chat-quick-options';
    (msg.metadata.templates || []).forEach((tpl) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quick-opt-btn ${isRtl ? 'rtl' : ''}`;
      btn.textContent = tpl.title;
      btn.addEventListener('click', () => {
        state.activeContext.machineId = msg.metadata.machineId;
        sendChatMessage(`${msg.metadata.machineName} — ${tpl.title}`);
      });
      opts.appendChild(btn);
    });
    row.appendChild(opts);
  }

  // Quick Machine Pickers
  if (msg.role === 'assistant' && msg.metadata && msg.metadata.type === 'ask_machine') {
    const opts = document.createElement('div');
    opts.className = 'chat-quick-options';
    (msg.metadata.machines || []).forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quick-opt-btn';
      btn.textContent = m.location ? `${m.name} (${m.location})` : m.name;
      btn.addEventListener('click', () => {
        state.activeContext.templateId = msg.metadata.templateId;
        sendChatMessage(`${m.name} — ${msg.metadata.templateTitle}`);
      });
      opts.appendChild(btn);
    });
    row.appendChild(opts);
  }

  // Metadata footer (language + Read Aloud)
  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  meta.innerHTML = `<span>${langLabel(msg.language)}</span>`;

  if (msg.role === 'assistant' && 'speechSynthesis' in window) {
    const speakBtn = document.createElement('button');
    speakBtn.type = 'button';
    speakBtn.className = 'speak-btn';
    speakBtn.innerHTML = `🔊 ${t('listenBtn', msg.language)}`;
    speakBtn.addEventListener('click', () => speakText(msg.content, msg.language, speakBtn));
    meta.appendChild(speakBtn);
  }

  row.appendChild(meta);
  return row;
}

function buildDiagnosticCard(meta, lang) {
  const isRtl = lang === 'ur';
  const card = document.createElement('div');
  card.className = `diag-card ${isRtl ? 'rtl' : ''}`;

  const checkedSteps = [];

  let html = `
    <div class="diag-card-header">
      <div>
        <div class="diag-card-title">${escapeHtml(meta.machineName)} · ${escapeHtml(meta.templateTitle)}</div>
        ${meta.machineLocation ? `<div class="diag-card-sub">${escapeHtml(meta.machineLocation)}</div>` : ''}
      </div>
    </div>
  `;

  if (meta.repeatWarning) {
    html += `<div class="repeat-alert">⚠️ ${escapeHtml(t('repeatBanner', lang))}</div>`;
  }

  html += `<div class="diag-steps"></div>`;
  card.innerHTML = html;

  const stepsWrap = card.querySelector('.diag-steps');
  (meta.steps || []).forEach((step, idx) => {
    const stepEl = document.createElement('div');
    stepEl.className = `diag-step ${step.isPrioritized ? 'prioritized' : ''}`;

    let badgeHtml = '';
    if (step.machineFaultCount > 0) {
      badgeHtml = `<span class="priority-badge">★ ${escapeHtml(t('pastCause', lang))} (${step.machineFaultCount}×)</span>`;
    } else if (step.modelFaultCount > 0) {
      badgeHtml = `<span class="priority-badge">★ ${escapeHtml(t('modelCause', lang))}</span>`;
    }

    stepEl.innerHTML = `
      <div class="step-top">
        <div class="step-num-title">
          <span class="step-num">${idx + 1}</span>
          <div>
            <div class="step-title">${escapeHtml(step.title)}</div>
            ${step.instruction ? `<div class="step-instruction">${escapeHtml(step.instruction)}</div>` : ''}
          </div>
        </div>
        ${badgeHtml}
      </div>
      <div class="step-actions">
        <button type="button" class="step-btn pass">${escapeHtml(t('passBtn', lang))}</button>
        <button type="button" class="step-btn fault">${escapeHtml(t('faultBtn', lang))}</button>
      </div>
    `;

    const passBtn = stepEl.querySelector('.pass');
    const faultBtn = stepEl.querySelector('.fault');

    passBtn.addEventListener('click', () => {
      stepEl.classList.toggle('passed');
      checkedSteps.push({ step_id: step.id, status: 'pass' });
    });

    faultBtn.addEventListener('click', () => {
      openResolveModal({
        machineId: meta.machineId,
        machineName: meta.machineName,
        templateId: meta.templateId,
        stepId: step.id,
        stepTitle: step.title,
        language: lang,
        stepsChecked: [...checkedSteps, { step_id: step.id, status: 'fault' }],
      });
    });

    stepsWrap.appendChild(stepEl);
  });

  return card;
}

// ── Send Chat Message ────────────────────────────────────────────────────────
async function sendChatMessage(rawText) {
  // If mic is currently recording, stop it cleanly first and send the full captured text
  if (state.userWantsRecording || state.isRecording) {
    stopVoiceRecording('send_pressed');
  }

  const text = (rawText !== undefined ? rawText : $('chat-input').value).trim();
  if (!text) return;

  $('chat-input').value = '';
  committedVoiceText = '';

  try {
    const data = await api('/api/chat/send', {
      method: 'POST',
      body: JSON.stringify({
        message: text,
        activeContext: state.activeContext,
      }),
    });

    // Dynamically switch UI language to match user's conversation language!
    if (data.detectedLanguage) {
      state.activeLang = data.detectedLanguage;
      applyLanguageUI();
    }

    // Track active context for follow-ups
    const meta = data.assistantMessage.metadata || {};
    if (meta.machineId) state.activeContext.machineId = meta.machineId;
    if (meta.templateId) state.activeContext.templateId = meta.templateId;
    if (meta.templateTitle) state.activeContext.symptomText = meta.templateTitle;

    state.messages.push(data.userMessage, data.assistantMessage);
    renderChatFeed();
    renderAiDrawerFeed();

    if (meta.type === 'repair_saved' || meta.refreshMachines) {
      await loadMachines();
    }
    if (meta.refreshTemplates) {
      await loadTemplates();
    }
    if (Array.isArray(meta.uiActions) && meta.uiActions.length > 0) {
      await executeUiActions(meta.uiActions);
    }
  } catch (err) {
    alert(err.message);
  }
}

async function executeUiActions(actions) {
  let navigated = false;
  for (const act of actions) {
    clientLog('info', 'AI_UI', `Executing AI website control action: ${act.action}`, act);
    switch (act.action) {
      case 'open_machines':
        switchView('machines');
        navigated = true;
        break;
      case 'open_steps':
        switchView('sops');
        navigated = true;
        break;
      case 'open_home':
        switchView('diagnose');
        navigated = true;
        break;
      case 'open_machine_checklist':
        if (act.machineId) await openMachineTask(act.machineId);
        else switchView('machines');
        navigated = true;
        break;
      case 'open_machine_history':
        if (act.machineId) await openMachineHistory(act.machineId);
        else switchView('machines');
        navigated = true;
        break;
      case 'open_add_machine_modal':
        switchView('machines');
        $('modal-add-machine').classList.remove('hidden');
        navigated = true;
        break;
      case 'open_add_problem_modal':
        switchView('sops');
        $('modal-add-template').classList.remove('hidden');
        navigated = true;
        break;
      case 'open_logs':
        openLogsModal();
        navigated = true;
        break;
      case 'switch_language':
        if (['auto', 'en', 'roman_ur', 'ur'].includes(act.language)) {
          state.preferredLang = act.language;
          if (act.language !== 'auto') state.activeLang = act.language;
          applyLanguageUI();
          await Promise.all([loadMachines(), loadTemplates()]);
          if (state.currentView === 'machines') renderMachines();
          if (state.currentView === 'sops') renderTemplates();
          if (state.currentView === 'machine-task' && state.activeTaskMachineId) {
            await openMachineTask(state.activeTaskMachineId, state.activeTaskTemplateId);
          }
        }
        break;
      default:
        break;
    }
  }
  if (navigated && isAiDrawerOpen()) {
    setTimeout(() => closeAiDrawer(), 450);
  }
}

// ── Resolve Fault Modal ──────────────────────────────────────────────────────
function openResolveModal(payload) {
  state.pendingResolve = payload;
  $('resolve-summary').textContent = `${payload.machineName} — Root Cause: ${payload.stepTitle}`;
  $('resolve-notes').value = '';
  $('modal-resolve-fault').classList.remove('hidden');
  $('resolve-notes').focus();
}

async function handleResolveSubmit(e) {
  e.preventDefault();
  if (!state.pendingResolve) return;

  try {
    const data = await api('/api/diagnostics/resolve', {
      method: 'POST',
      body: JSON.stringify({
        ...state.pendingResolve,
        fixNotes: $('resolve-notes').value.trim(),
      }),
    });

    closeModal('modal-resolve-fault');
    const resolved = state.pendingResolve;
    state.pendingResolve = null;

    if (state.currentView === 'machine-task' && resolved) {
      const banner = $('task-saved-banner');
      banner.textContent =
        state.activeLang === 'ur'
          ? `✅ ${resolved.machineName} کی مرمت محفوظ ہو گئی! اگلی بار یہی سٹیپ سب سے پہلے آئے گا۔`
          : state.activeLang === 'roman_ur'
          ? `✅ ${resolved.machineName} ki repair save ho gayi! Agli baar yahi step sab se pehle aayega.`
          : `✅ Repair saved for ${resolved.machineName}! This step will be prioritized first next time.`;
      banner.classList.remove('hidden');
      await loadMachines();
      await openMachineTask(resolved.machineId, resolved.templateId, true);
    } else {
      state.messages.push(data.assistantMessage);
      renderChatFeed();
      await loadMachines();
    }
  } catch (err) {
    alert(err.message);
  }
}

// ── Voice Input (Urdu ur-PK & English en-US) & Read Aloud (TTS) ──────────────
let voiceStatusTimer = null;
let cachedVoices = [];
let activeSpeakBtn = null;
let currentVoiceTranscript = '';
let sentVoiceThisSession = false;

function loadTtsVoices() {
  if (!('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length > 0) {
    cachedVoices = voices;
    const urduVoices = voices.filter((v) => /^ur/i.test(v.lang)).map((v) => `${v.name} (${v.lang})`);
    const enVoices = voices.filter((v) => /^en/i.test(v.lang)).slice(0, 4).map((v) => `${v.name} (${v.lang})`);
    clientLog('debug', 'VOICE', 'TTS voices loaded', {
      total: voices.length,
      urduVoices,
      sampleEnglishVoices: enVoices,
    });
  }
}

function showVoiceBanner(message, variant = 'recording', autoHideMs = 0) {
  if (voiceStatusTimer) {
    clearTimeout(voiceStatusTimer);
    voiceStatusTimer = null;
  }
  const pairs = [
    [$('voice-status'), $('voice-pulse-dot'), $('voice-status-text')],
    [$('ai-voice-status'), $('ai-voice-dot'), $('ai-voice-status-text')],
  ];
  for (const [el, dot, textEl] of pairs) {
    if (!el || !textEl) continue;
    el.classList.remove('hidden', 'info', 'error');
    if (variant === 'info' || variant === 'error') {
      el.classList.add(variant);
      if (dot) dot.classList.add('hidden');
    } else {
      if (dot) dot.classList.remove('hidden');
    }
    textEl.textContent = message;
  }

  if (autoHideMs > 0) {
    voiceStatusTimer = setTimeout(() => {
      hideVoiceBanner();
    }, autoHideMs);
  }
}

function hideVoiceBanner() {
  if (voiceStatusTimer) {
    clearTimeout(voiceStatusTimer);
    voiceStatusTimer = null;
  }
  if ($('voice-status')) $('voice-status').classList.add('hidden');
  if ($('ai-voice-status')) $('ai-voice-status').classList.add('hidden');
}

function updateVoiceLangButton() {
  const btn = $('voice-lang-toggle');
  if (!btn) return;
  btn.textContent = state.voiceLang === 'ur-PK' ? 'اردو' : 'EN';
  btn.title =
    state.voiceLang === 'ur-PK'
      ? 'Voice language: Urdu (ur-PK) — Click to switch to English'
      : 'Voice language: English (en-US) — Click to switch to Urdu';
}

function setupVoiceRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  updateVoiceLangButton();

  if ('speechSynthesis' in window) {
    loadTtsVoices();
    window.speechSynthesis.onvoiceschanged = loadTtsVoices;
  }

  clientLog('info', 'VOICE', 'Voice subsystem initialized', {
    speechRecognitionSupported: Boolean(SpeechRecognition),
    speechSynthesisSupported: 'speechSynthesis' in window,
    mediaDevicesSupported: Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    isSecureContext: window.isSecureContext,
    defaultVoiceLang: state.voiceLang,
  });

  if (!SpeechRecognition) {
    $('mic-btn').title = 'Voice recognition requires Chrome, Edge, or Safari';
  }
}

function formatVoiceErrorMessage(errorCode) {
  const isUrdu = state.voiceLang === 'ur-PK';
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return isUrdu
        ? 'مائیکروفون کی اجازت نہیں ملی۔ براؤزر میں Microphone Allow کریں۔'
        : 'Microphone permission denied. Please allow microphone access in your browser.';
    case 'audio-capture':
      return isUrdu
        ? 'کوئی مائیکروفون نہیں ملا۔ مائیک چیک کریں یا ٹائپ کریں۔'
        : 'No microphone detected on this device. Please check your mic or type instead.';
    case 'no-speech':
      return isUrdu
        ? 'آواز سنائی نہیں دی۔ دوبارہ مائیک دبا کر صاف بولیں۔'
        : 'No speech detected. Tap the mic and speak clearly.';
    case 'network':
      return isUrdu
        ? 'وائس سروس کے لیے انٹرنیٹ کنکشن ضروری ہے۔ براہ کرم انٹرنیٹ چیک کریں۔'
        : 'Speech recognition requires an active internet connection. Please check your network.';
    default:
      return isUrdu
        ? `وائس میں مسئلہ آیا (${errorCode})۔ دوبارہ کوشش کریں یا ٹائپ کریں۔`
        : `Voice input error (${errorCode}). Please try again or type your message.`;
  }
}

let voiceSessionCounter = 0;
let committedVoiceText = '';
let voiceRestartTimer = null;

function cleanupRecognitionInstance(rec) {
  if (!rec) return;
  rec.onstart = null;
  rec.onaudiostart = null;
  rec.onspeechstart = null;
  rec.onresult = null;
  rec.onerror = null;
  rec.onend = null;
  try {
    rec.abort();
  } catch {
    // ignore
  }
}

function launchRecognitionSession(isAutoRestart = false) {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    clientLog('warn', 'VOICE', 'SpeechRecognition API unavailable in this browser');
    showVoiceBanner(
      state.voiceLang === 'ur-PK'
        ? 'اس براؤزر میں وائس سپورٹ نہیں ہے۔ Chrome یا Edge استعمال کریں۔'
        : 'Voice input is not supported in this browser. Use Chrome, Edge, or Safari.',
      'error',
      6000
    );
    state.userWantsRecording = false;
    return;
  }

  if (state.recognition) {
    cleanupRecognitionInstance(state.recognition);
    state.recognition = null;
  }

  const sessionId = ++voiceSessionCounter;
  const recognition = new SpeechRecognition();
  recognition.lang = state.voiceLang; // 'ur-PK' or 'en-US'
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let sessionFinalText = '';

  recognition.onstart = () => {
    if (sessionId !== voiceSessionCounter || !state.userWantsRecording) return;
    state.isRecording = true;
    $('mic-btn').classList.add('recording');
    if ($('ai-mic-btn')) $('ai-mic-btn').classList.add('recording');
    const listenMsg =
      state.voiceLang === 'ur-PK'
        ? 'سن رہا ہوں (اردو)... آرام سے بولیں، مکمل ہونے پر Send دبائیں'
        : 'Listening (English)... Pause anytime, press Send when done';
    showVoiceBanner(listenMsg, 'recording');
    if (!isAutoRestart) {
      clientLog('info', 'VOICE', 'Continuous speech recognition started', {
        sessionId,
        lang: recognition.lang,
      });
    }
  };

  recognition.onresult = (event) => {
    if (sessionId !== voiceSessionCounter || !state.userWantsRecording) return;
    let finalChunk = '';
    let interimChunk = '';
    for (let i = 0; i < event.results.length; i++) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalChunk += piece + ' ';
      } else {
        interimChunk += piece;
      }
    }

    sessionFinalText = finalChunk.trim();
    const fullText = [committedVoiceText, sessionFinalText, interimChunk.trim()]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const targetInput = isAiDrawerOpen() ? $('ai-chat-input') : $('chat-input');
    if (targetInput) {
      targetInput.value = fullText;
      targetInput.dir = state.voiceLang === 'ur-PK' ? 'rtl' : 'ltr';
    }
  };

  recognition.onerror = (event) => {
    if (sessionId !== voiceSessionCounter) return;
    if (event.error === 'no-speech' && state.userWantsRecording) {
      clientLog('debug', 'VOICE', 'Pause detected (no-speech), keeping mic active', { sessionId });
      return;
    }

    clientLog('error', 'VOICE', 'Speech recognition error', {
      sessionId,
      lang: recognition.lang,
      error: event.error,
      message: event.message || '',
    });

    if (event.error !== 'aborted') {
      state.userWantsRecording = false;
      stopRecordingUI();
      if (state.recognition === recognition) state.recognition = null;
      showVoiceBanner(formatVoiceErrorMessage(event.error), 'error', 6000);
    }
  };

  recognition.onend = () => {
    if (sessionId !== voiceSessionCounter) return;
    if (state.recognition === recognition) state.recognition = null;

    if (sessionFinalText) {
      committedVoiceText = [committedVoiceText, sessionFinalText].filter(Boolean).join(' ').trim();
      const targetInput = isAiDrawerOpen() ? $('ai-chat-input') : $('chat-input');
      if (targetInput) targetInput.value = committedVoiceText;
    }

    if (state.userWantsRecording) {
      clientLog('debug', 'VOICE', 'Auto-continuing mic after pause', {
        sessionId,
        accumulatedLength: committedVoiceText.length,
      });
      voiceRestartTimer = setTimeout(() => {
        if (state.userWantsRecording) {
          launchRecognitionSession(true);
        }
      }, 180);
      return;
    }

    stopRecordingUI();
  };

  state.recognition = recognition;
  try {
    recognition.start();
  } catch (err) {
    clientLog('error', 'VOICE', 'Failed to start SpeechRecognition', { sessionId, error: err.message });
    cleanupRecognitionInstance(recognition);
    state.recognition = null;
    state.userWantsRecording = false;
    stopRecordingUI();
    showVoiceBanner(formatVoiceErrorMessage('start-failed'), 'error', 5000);
  }
}

function startVoiceRecognition() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (voiceRestartTimer) {
    clearTimeout(voiceRestartTimer);
    voiceRestartTimer = null;
  }
  const targetInput = isAiDrawerOpen() ? $('ai-chat-input') : $('chat-input');
  committedVoiceText = targetInput ? targetInput.value.trim() : '';
  state.userWantsRecording = true;
  launchRecognitionSession(false);
}

function stopVoiceRecording(reason = 'manual_stop') {
  state.userWantsRecording = false;
  if (voiceRestartTimer) {
    clearTimeout(voiceRestartTimer);
    voiceRestartTimer = null;
  }
  if (state.recognition) {
    cleanupRecognitionInstance(state.recognition);
    state.recognition = null;
  }
  stopRecordingUI();
  const targetInput = isAiDrawerOpen() ? $('ai-chat-input') : $('chat-input');
  clientLog('info', 'VOICE', 'Voice recording stopped', {
    reason,
    transcriptLength: targetInput ? targetInput.value.trim().length : 0,
  });
}

function toggleRecording() {
  if (state.userWantsRecording || state.isRecording) {
    stopVoiceRecording('mic_toggled_off');
  } else {
    startVoiceRecognition();
  }
}

function stopRecordingUI() {
  state.isRecording = false;
  $('mic-btn').classList.remove('recording');
  if ($('ai-mic-btn')) $('ai-mic-btn').classList.remove('recording');
  hideVoiceBanner();
}

function pickBestVoice(lang) {
  const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;

  if (lang === 'ur') {
    return (
      voices.find((v) => /^ur-PK/i.test(v.lang)) ||
      voices.find((v) => /^ur/i.test(v.lang)) ||
      voices.find((v) => /^hi-IN/i.test(v.lang)) ||
      voices.find((v) => /^ar/i.test(v.lang)) ||
      null
    );
  }
  if (lang === 'roman_ur') {
    return (
      voices.find((v) => /^en-(IN|PK)/i.test(v.lang)) ||
      voices.find((v) => /^en-GB/i.test(v.lang)) ||
      voices.find((v) => /^en-US/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang)) ||
      null
    );
  }
  return (
    voices.find((v) => /^en-US/i.test(v.lang)) ||
    voices.find((v) => /^en-GB/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null
  );
}

function speakText(text, lang, buttonEl = null) {
  if (!('speechSynthesis' in window)) {
    clientLog('warn', 'VOICE', 'SpeechSynthesis unavailable in this browser');
    return;
  }

  // If clicking the same button while speaking, stop playback
  if (window.speechSynthesis.speaking && activeSpeakBtn && activeSpeakBtn === buttonEl) {
    window.speechSynthesis.cancel();
    activeSpeakBtn.innerHTML = `🔊 ${t('listenBtn', lang)}`;
    activeSpeakBtn = null;
    clientLog('info', 'VOICE', 'TTS playback stopped by user');
    return;
  }

  window.speechSynthesis.cancel();
  if (activeSpeakBtn) {
    activeSpeakBtn.innerHTML = `🔊 ${t('listenBtn', state.activeLang)}`;
    activeSpeakBtn = null;
  }

  const clean = text.replace(/\*\*/g, '').replace(/[•⚠️✅★]/g, '').trim();
  const utter = new SpeechSynthesisUtterance(clean);
  const voice = pickBestVoice(lang);
  if (voice) {
    utter.voice = voice;
    utter.lang = voice.lang;
  } else {
    utter.lang = lang === 'ur' ? 'ur-PK' : 'en-US';
  }
  utter.rate = lang === 'ur' ? 0.95 : 1.0;

  utter.onstart = () => {
    if (buttonEl) {
      activeSpeakBtn = buttonEl;
      buttonEl.innerHTML = '⏹ Stop';
    }
    clientLog('info', 'VOICE', 'TTS playback started', {
      lang,
      utterLang: utter.lang,
      voiceName: voice ? voice.name : 'browser-default',
    });
  };

  utter.onend = () => {
    if (buttonEl) {
      buttonEl.innerHTML = `🔊 ${t('listenBtn', lang)}`;
    }
    if (activeSpeakBtn === buttonEl) activeSpeakBtn = null;
    clientLog('debug', 'VOICE', 'TTS playback ended');
  };

  utter.onerror = (e) => {
    if (buttonEl) {
      buttonEl.innerHTML = `🔊 ${t('listenBtn', lang)}`;
    }
    if (activeSpeakBtn === buttonEl) activeSpeakBtn = null;
    clientLog('error', 'VOICE', 'TTS playback error', { error: e.error, lang });
  };

  // Delay 60ms after cancel() to avoid Chrome's speechSynthesis swallow bug
  setTimeout(() => {
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utter);
  }, 60);
}

// ── Machines View ────────────────────────────────────────────────────────────
function renderMachines() {
  const query = ($('machine-search-input').value || '').trim().toLowerCase();
  const grid = $('machines-grid');
  grid.innerHTML = '';

  const filtered = state.machines.filter((m) => {
    if (!query) return true;
    const hay = `${m.name} ${m.model} ${m.location} ${m.aliases}`.toLowerCase();
    return hay.includes(query);
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<p class="panel-hint">No machines found. Click "+ Add Machine" to add one.</p>`;
    return;
  }

  filtered.forEach((m) => {
    const card = document.createElement('div');
    card.className = 'machine-card';

    const faultTitle = m.topFault
      ? state.activeLang === 'ur'
        ? m.topFault.title_ur
        : state.activeLang === 'roman_ur'
        ? m.topFault.title_roman_ur
        : m.topFault.title_en
      : null;

    card.innerHTML = `
      <div class="machine-card-top">
        <div>
          <div class="machine-name">${escapeHtml(m.name)}</div>
          <div class="machine-meta">${escapeHtml([m.model, m.location].filter(Boolean).join(' · ') || 'Workshop Machine')}</div>
        </div>
        <span class="repair-badge">${m.repair_count || 0} ${escapeHtml(t('fixesCount'))}</span>
      </div>
      ${
        faultTitle
          ? `<div class="top-fault-pill">★ ${escapeHtml(t('topFaultLabel'))}: <strong>${escapeHtml(faultTitle)}</strong> (${m.topFault.cnt}×)</div>`
          : `<div class="machine-meta">${escapeHtml(t('noRepairs'))}</div>`
      }
      <div class="machine-card-actions">
        <button type="button" class="btn btn-ghost btn-sm btn-history">${escapeHtml(t('viewHistory'))}</button>
        <button type="button" class="btn btn-primary btn-sm btn-diagnose">${escapeHtml(t('diagnoseNow'))}</button>
      </div>
    `;

    card.querySelector('.btn-history').addEventListener('click', () => openMachineHistory(m.id));
    card.querySelector('.btn-diagnose').addEventListener('click', () => openMachineTask(m.id));

    grid.appendChild(card);
  });
}

async function openMachineTask(machineId, templateId = null, keepBanner = false) {
  state.activeTaskMachineId = machineId;
  state.activeTaskTemplateId = templateId;
  switchView('machine-task');

  if (!keepBanner) {
    $('task-saved-banner').classList.add('hidden');
  }

  const container = $('task-checklist-container');
  container.innerHTML = `<p class="panel-hint">Loading checklist...</p>`;

  try {
    const lang = state.activeLang || 'en';
    const qs = new URLSearchParams({ machineId, lang });
    if (templateId) qs.set('templateId', templateId);
    const data = await api(`/api/diagnostics/checklist?${qs.toString()}`);

    state.activeTaskTemplateId = data.activeTemplate?.id || null;
    $('task-machine-name').textContent = data.machine.name;
    $('task-machine-meta').textContent =
      [data.machine.model, data.machine.location].filter(Boolean).join(' · ') || 'Workshop Machine';
    $('task-history-btn').onclick = () => openMachineHistory(data.machine.id);

    // Render problem switcher pills
    const pillsWrap = $('task-problem-pills');
    pillsWrap.innerHTML = '';
    (data.templates || []).forEach((tpl) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `task-pill ${data.activeTemplate && data.activeTemplate.id === tpl.id ? 'active' : ''}`;
      pill.textContent = tpl.title;
      pill.addEventListener('click', () => openMachineTask(machineId, tpl.id));
      pillsWrap.appendChild(pill);
    });

    // Render prioritized diagnostic to-do checklist card
    container.innerHTML = '';
    if (!data.activeTemplate || !data.steps || data.steps.length === 0) {
      container.innerHTML = `<p class="panel-hint">No checklist steps found for this problem yet.</p>`;
      return;
    }

    const card = buildDiagnosticCard(
      {
        machineId: data.machine.id,
        machineName: data.machine.name,
        machineLocation: data.machine.location,
        templateId: data.activeTemplate.id,
        templateTitle: data.activeTemplate.title,
        repeatWarning: data.repeatWarning,
        steps: data.steps,
      },
      lang
    );
    container.appendChild(card);
  } catch (err) {
    container.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
  }
}

async function openMachineHistory(machineId) {
  state.openHistoryMachineId = machineId;
  const lang = state.activeLang || 'en';
  const { machine, logs } = await api(`/api/machines/${machineId}/history?lang=${encodeURIComponent(lang)}`);
  $('history-modal-title').textContent = machine.name;
  $('history-modal-subtitle').textContent = [machine.model, machine.location]
    .filter(Boolean)
    .join(' · ');

  const body = $('history-modal-body');
  if (logs.length === 0) {
    body.innerHTML = `<p class="panel-hint">No repair history recorded for ${escapeHtml(machine.name)} yet.</p>`;
  } else {
    body.innerHTML = '';
    const items = logs.map((l) => ({
      date: (l.created_at || '').slice(0, 10),
      problem: l.symptom_text || 'Machine Issue',
      root_cause:
        l.root_cause_text ||
        (lang === 'ur' ? l.step_ur : lang === 'roman_ur' ? l.step_roman_ur : l.step_en) ||
        '—',
      fix: l.fix_applied || '',
      steps_checked: Array.isArray(l.steps_checked) ? l.steps_checked : [],
    }));
    body.appendChild(
      buildHistoryAccordionElement(
        { machineName: machine.name, machineLocation: machine.location || '', items },
        lang
      )
    );
  }

  $('history-diagnose-btn').onclick = () => {
    closeModal('modal-machine-history');
    openMachineTask(machine.id);
  };

  $('modal-machine-history').classList.remove('hidden');
}

async function handleAddMachine(e) {
  e.preventDefault();
  try {
    await api('/api/machines', {
      method: 'POST',
      body: JSON.stringify({
        name: $('m-name').value.trim(),
        model: $('m-model').value.trim(),
        location: $('m-location').value.trim(),
        aliases: $('m-aliases').value.trim(),
        notes: $('m-notes').value.trim(),
      }),
    });
    e.target.reset();
    closeModal('modal-add-machine');
    await loadMachines();
  } catch (err) {
    alert(err.message);
  }
}

// ── Templates (SOPs) View ────────────────────────────────────────────────────
function renderTemplates() {
  const list = $('templates-list');
  list.innerHTML = '';

  state.templates.forEach((tpl) => {
    const card = document.createElement('div');
    card.className = 'template-card';

    const title =
      state.activeLang === 'ur'
        ? tpl.title_ur
        : state.activeLang === 'roman_ur'
        ? tpl.title_roman_ur
        : tpl.title_en;

    const stepsHtml = (tpl.steps || [])
      .map((s, idx) => {
        const sTitle =
          state.activeLang === 'ur'
            ? s.title_ur
            : state.activeLang === 'roman_ur'
            ? s.title_roman_ur
            : s.title_en;
        return `
          <li class="sop-step-item ${state.activeLang === 'ur' ? 'rtl' : ''}">
            <span class="step-num">${idx + 1}</span>
            <span>${escapeHtml(sTitle)}</span>
          </li>
        `;
      })
      .join('');

    card.innerHTML = `
      <div class="template-header">
        <div>
          <div class="template-title ${state.activeLang === 'ur' ? 'rtl' : ''}">${escapeHtml(title)}</div>
          <div class="template-sub">${escapeHtml(tpl.title_en)} · ${escapeHtml(tpl.title_roman_ur)}</div>
        </div>
        <span class="repair-badge">${(tpl.steps || []).length} steps</span>
      </div>
      <ol class="sop-steps-ol">${stepsHtml}</ol>
    `;
    list.appendChild(card);
  });
}

async function handleAddTemplate(e) {
  e.preventDefault();
  const lines = $('t-steps-lines')
    .value.split('\n')
    .map((l) => l.replace(/^\d+[\.\)\-\s]+/, '').trim())
    .filter(Boolean);

  try {
    await api('/api/templates', {
      method: 'POST',
      body: JSON.stringify({
        title_en: $('t-title-en').value.trim(),
        title_roman_ur: $('t-title-roman').value.trim() || $('t-title-en').value.trim(),
        keywords: $('t-keywords').value.trim(),
        steps: lines.map((line) => ({ title_en: line, title_roman_ur: line, title_ur: line })),
      }),
    });
    e.target.reset();
    closeModal('modal-add-template');
    await loadTemplates();
  } catch (err) {
    alert(err.message);
  }
}

// ── Modals & Logs Viewer ─────────────────────────────────────────────────────
function closeModal(id) {
  $(id).classList.add('hidden');
}

async function refreshLogs() {
  const viewer = $('logs-viewer');
  const infoEl = $('logs-db-info');
  viewer.textContent = 'Loading logs...';
  try {
    const data = await api('/api/logs?limit=150');
    infoEl.textContent = `Database: ${data.dbEngine} · File: ${data.dbPath}`;
    if (!data.logs || data.logs.length === 0) {
      viewer.textContent = 'No logs recorded yet.';
      return;
    }
    viewer.innerHTML = data.logs
      .slice()
      .reverse()
      .map((entry) => {
        const metaStr =
          entry.meta && Object.keys(entry.meta).length > 0 ? ` ${JSON.stringify(entry.meta)}` : '';
        return `<div class="log-line"><span class="log-level-${escapeHtml(entry.level)}">[${escapeHtml(entry.level)}]</span> [${escapeHtml(entry.scope)}] ${escapeHtml(entry.ts.slice(11, 19))} ${escapeHtml(entry.message)}${escapeHtml(metaStr)}</div>`;
      })
      .join('');
  } catch (err) {
    viewer.textContent = `Failed to load logs: ${err.message}`;
  }
}

function openLogsModal() {
  $('modal-logs').classList.remove('hidden');
  refreshLogs();
}

// ── Event Wiring ─────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  setupVoiceRecognition();

  // Auth events
  $('tab-login').addEventListener('click', () => setAuthMode('login'));
  $('tab-register').addEventListener('click', () => setAuthMode('register'));
  $('auth-form').addEventListener('submit', handleAuthSubmit);
  $('otp-back-btn').addEventListener('click', () => {
    resetOtpStep();
    $('auth-error').classList.add('hidden');
  });
  $('fill-demo-btn').addEventListener('click', () => {
    setAuthMode('login');
    $('auth-email').value = 'tech@workshop.com';
    $('auth-password').value = 'password123';
  });

  async function doLogout() {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    $('app-shell').classList.add('hidden');
    $('auth-screen').classList.remove('hidden');
  }

  $('logout-btn').addEventListener('click', doLogout);
  if ($('mobile-logout-btn')) {
    $('mobile-logout-btn').addEventListener('click', doLogout);
  }

  // Quick-fix chips in Save Repair modal
  document.querySelectorAll('.quick-fix-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.quick-fix-chip').forEach((c) => c.classList.remove('selected'));
      chip.classList.add('selected');
      $('resolve-notes').value = chip.dataset.fix || chip.textContent;
    });
  });

  // Navigation
  document.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('task-back-btn').addEventListener('click', () => switchView('machines'));

  // Language switcher — converts all UI AND user data into EN / Roman Urdu / Urdu!
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const lang = btn.dataset.lang;
      state.preferredLang = lang;
      if (lang !== 'auto') state.activeLang = lang;
      if (lang === 'ur') {
        state.voiceLang = 'ur-PK';
        updateVoiceLangButton();
      } else if (lang === 'en') {
        state.voiceLang = 'en-US';
        updateVoiceLangButton();
      }
      clientLog('info', 'UI', 'Language switched', { preferredLang: lang, voiceLang: state.voiceLang });
      applyLanguageUI();

      // Reload localized data from MongoDB for the newly selected language
      await Promise.all([loadMachines(), loadTemplates()]);
      if (state.currentView === 'machines') renderMachines();
      if (state.currentView === 'sops') renderTemplates();
      if (state.currentView === 'machine-task' && state.activeTaskMachineId) {
        openMachineTask(state.activeTaskMachineId, state.activeTaskTemplateId);
      }
      if (
        state.openHistoryMachineId &&
        !$('modal-machine-history').classList.contains('hidden')
      ) {
        openMachineHistory(state.openHistoryMachineId);
      }
      try {
        await api('/api/auth/language', {
          method: 'PATCH',
          body: JSON.stringify({ preferred_lang: lang }),
        });
      } catch {
        // ignore if offline
      }
    });
  });

  // Logs modal
  $('open-logs-btn').addEventListener('click', openLogsModal);
  $('refresh-logs-btn').addEventListener('click', refreshLogs);

  // Chat composer
  $('send-btn').addEventListener('click', () => sendChatMessage());
  $('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendChatMessage();
    }
  });

  $('clear-chat-btn').addEventListener('click', async () => {
    await api('/api/chat/messages', { method: 'DELETE' });
    state.messages = [];
    state.activeContext = { machineId: null, templateId: null, symptomText: null };
    renderQuickMachineChips();
    renderChatFeed();
    clientLog('info', 'CHAT', 'Conversation cleared');
  });

  // Voice controls
  $('mic-btn').addEventListener('click', toggleRecording);
  $('voice-lang-toggle').addEventListener('click', () => {
    state.voiceLang = state.voiceLang === 'ur-PK' ? 'en-US' : 'ur-PK';
    updateVoiceLangButton();
    clientLog('info', 'VOICE', 'Voice input language toggled', { voiceLang: state.voiceLang });
    showVoiceBanner(
      state.voiceLang === 'ur-PK'
        ? 'Voice input set to Urdu (اردو)'
        : 'Voice input set to English (EN)',
      'info',
      2500
    );
  });

  // Machines & Templates actions
  $('machine-search-input').addEventListener('input', renderMachines);
  $('open-add-machine-btn').addEventListener('click', () => $('modal-add-machine').classList.remove('hidden'));
  $('add-machine-form').addEventListener('submit', handleAddMachine);

  $('open-add-template-btn').addEventListener('click', () => $('modal-add-template').classList.remove('hidden'));
  $('add-template-form').addEventListener('submit', handleAddTemplate);

  $('resolve-fault-form').addEventListener('submit', handleResolveSubmit);

  // Close modals
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  // Draggable Gemini-Style Floating AI Orb & Native Voice Sheet wiring
  setupDraggableFab();
  $('ai-drawer-close').addEventListener('click', closeAiDrawer);
  $('ai-drawer-backdrop').addEventListener('click', (e) => {
    if (e.target === $('ai-drawer-backdrop')) closeAiDrawer();
  });

  $('ai-send-btn').addEventListener('click', () => runVoiceCommand());
  $('ai-chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      runVoiceCommand();
    }
  });

  $('ai-mic-btn').addEventListener('click', () => {
    toggleRecording();
    updateGeminiOrbState(state.userWantsRecording ? 'listening' : 'idle');
  });

  $('ai-voice-lang-btn').addEventListener('click', () => {
    const wasRecording = state.userWantsRecording;
    if (wasRecording) stopVoiceRecording('lang_switch');
    state.voiceLang = state.voiceLang === 'ur-PK' ? 'en-US' : 'ur-PK';
    updateVoiceLangButton();
    if ($('ai-voice-lang-btn')) {
      $('ai-voice-lang-btn').textContent = state.voiceLang === 'ur-PK' ? 'اردو' : 'EN';
    }
    if (wasRecording) {
      startVoiceRecognition();
      updateGeminiOrbState('listening');
    }
  });

  checkSession();
});

// ── Draggable Floating AI Button (Touch + Mouse, Persisted) ──────────────────
function setupDraggableFab() {
  const fab = $('ai-fab');
  if (!fab) return;

  // Restore saved position if valid
  try {
    const saved = JSON.parse(localStorage.getItem('fixtrack_fab_pos') || 'null');
    if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
      const clamped = clampFabPosition(saved.left, saved.top, fab);
      fab.style.left = `${clamped.left}px`;
      fab.style.top = `${clamped.top}px`;
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
  } catch {
    // ignore
  }

  let isDragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;

  fab.addEventListener('pointerdown', (e) => {
    isDragging = true;
    moved = false;
    const rect = fab.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    fab.setPointerCapture(e.pointerId);
  });

  fab.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) > 6) {
      moved = true;
      fab.classList.add('dragging');
    }
    if (moved) {
      const clamped = clampFabPosition(origLeft + dx, origTop + dy, fab);
      fab.style.left = `${clamped.left}px`;
      fab.style.top = `${clamped.top}px`;
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
  });

  function finishDrag(e) {
    if (!isDragging) return;
    isDragging = false;
    fab.classList.remove('dragging');
    try {
      fab.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (moved) {
      const rect = fab.getBoundingClientRect();
      try {
        localStorage.setItem('fixtrack_fab_pos', JSON.stringify({ left: rect.left, top: rect.top }));
      } catch {
        // ignore
      }
    } else {
      openAiDrawer();
    }
  }

  fab.addEventListener('pointerup', finishDrag);
  fab.addEventListener('pointercancel', finishDrag);

  window.addEventListener('resize', () => {
    if (fab.style.left && fab.style.top) {
      const clamped = clampFabPosition(parseFloat(fab.style.left), parseFloat(fab.style.top), fab);
      fab.style.left = `${clamped.left}px`;
      fab.style.top = `${clamped.top}px`;
    }
  });
}

function clampFabPosition(left, top, fab) {
  const w = fab.offsetWidth || 58;
  const h = fab.offsetHeight || 58;
  const pad = 10;
  return {
    left: Math.max(pad, Math.min(window.innerWidth - w - pad, left)),
    top: Math.max(pad, Math.min(window.innerHeight - h - pad, top)),
  };
}

// ── Native Gemini Voice Command Overlay (No Chat Thread) ─────────────────────
function isAiDrawerOpen() {
  const el = $('ai-drawer-backdrop');
  return Boolean(el && !el.classList.contains('hidden'));
}

function updateGeminiOrbState(mode) {
  const orb = $('gemini-orb');
  if (!orb) return;
  orb.classList.remove('listening', 'thinking', 'idle');
  orb.classList.add(mode);
}

function openAiDrawer() {
  $('ai-drawer-backdrop').classList.remove('hidden');
  if ($('gemini-voice-sheet')) $('gemini-voice-sheet').classList.remove('has-result');
  if ($('ai-voice-lang-btn')) {
    $('ai-voice-lang-btn').textContent = state.voiceLang === 'ur-PK' ? 'اردو' : 'EN';
  }
  $('ai-chat-input').value = '';
  $('ai-result-panel').classList.add('hidden');
  $('ai-result-panel').innerHTML = '';
  updateGeminiOrbState('listening');

  // Start native continuous voice listening immediately on tap!
  startVoiceRecognition();
}

function closeAiDrawer() {
  if (state.userWantsRecording || state.isRecording) {
    stopVoiceRecording('voice_overlay_closed');
  }
  updateGeminiOrbState('idle');
  $('ai-drawer-backdrop').classList.add('hidden');
}

function renderAiDrawerFeed() {
  // No chat feed in native voice mode — kept as safe no-op for shared callers
}

async function runVoiceCommand() {
  if (state.userWantsRecording || state.isRecording) {
    stopVoiceRecording('voice_command_run');
  }

  const input = $('ai-chat-input');
  const text = (input ? input.value : '').trim();
  if (!text) return;

  const runBtn = $('ai-send-btn');
  const runLabel = $('ai-send-label');
  const resultPanel = $('ai-result-panel');

  runBtn.disabled = true;
  runLabel.textContent = state.voiceLang === 'ur-PK' ? 'عمل ہو رہا ہے...' : 'Working...';
  updateGeminiOrbState('thinking');
  showVoiceBanner(
    state.voiceLang === 'ur-PK' ? 'آپ کی ہدایت پر عمل ہو رہا ہے...' : 'Executing your instruction...',
    'info'
  );

  try {
    const data = await api('/api/chat/send', {
      method: 'POST',
      body: JSON.stringify({
        message: text,
        activeContext: {
          ...state.activeContext,
          machineId: state.activeTaskMachineId || state.activeContext.machineId,
        },
      }),
    });

    if (data.detectedLanguage) {
      state.activeLang = data.detectedLanguage;
      applyLanguageUI();
    }

    const meta = data.assistantMessage.metadata || {};
    const lang = data.detectedLanguage || state.activeLang || 'en';
    if (meta.machineId) state.activeContext.machineId = meta.machineId;
    if (meta.templateId) state.activeContext.templateId = meta.templateId;

    // Render clean single-action result (NOT a chat thread!)
    resultPanel.innerHTML = '';
    resultPanel.classList.remove('hidden');
    if ($('gemini-voice-sheet')) $('gemini-voice-sheet').classList.add('has-result');

    const msgDiv = document.createElement('div');
    msgDiv.className = `gemini-result-msg ${lang === 'ur' ? 'rtl' : ''}`;
    msgDiv.innerHTML = formatMarkdownLight(data.assistantMessage.content);
    resultPanel.appendChild(msgDiv);

    // If user asked for past machine problems, show clean expandable Accordion list!
    if (meta.historyAccordion) {
      resultPanel.appendChild(buildHistoryAccordionElement(meta.historyAccordion, lang));
    }

    // If AI returned a prioritized diagnostic checklist, render it cleanly
    if (meta.type === 'diagnostic_card') {
      resultPanel.appendChild(buildDiagnosticCard(meta, lang));
    }

    // Refresh data if AI created/modified machines or templates
    if (meta.type === 'repair_saved' || meta.refreshMachines) {
      await loadMachines();
    }
    if (meta.refreshTemplates) {
      await loadTemplates();
    }
    if (Array.isArray(meta.uiActions) && meta.uiActions.length > 0) {
      await executeUiActions(meta.uiActions);
    }

    input.value = '';
    committedVoiceText = '';
    updateGeminiOrbState('idle');
    hideVoiceBanner();
  } catch (err) {
    resultPanel.innerHTML = `<div class="form-error">${escapeHtml(err.message)}</div>`;
    resultPanel.classList.remove('hidden');
    updateGeminiOrbState('idle');
  } finally {
    runBtn.disabled = false;
    runLabel.textContent = 'Done · Run';
  }
}

// ── Expandable Accordion / Dropdown List for Past Machine Problems ───────────
function buildHistoryAccordionElement(accordionData, lang = 'en') {
  const isRtl = lang === 'ur';
  const wrap = document.createElement('div');
  wrap.className = `history-accordion ${isRtl ? 'rtl' : ''}`;

  const items = accordionData.items || [];
  const headerText =
    lang === 'ur'
      ? `${accordionData.machineName} — پرانے مسائل (${items.length})`
      : lang === 'roman_ur'
      ? `${accordionData.machineName} — Purane Maslay (${items.length})`
      : `${accordionData.machineName} — Past Problems (${items.length})`;

  const header = document.createElement('div');
  header.className = 'history-accordion-header';
  header.textContent = headerText;
  wrap.appendChild(header);

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'panel-hint';
    empty.textContent =
      lang === 'ur'
        ? 'اس مشین پر ابھی تک کوئی پرانا مسئلہ درج نہیں ہے۔'
        : lang === 'roman_ur'
        ? 'Is machine par abhi tak koi purana masla darj nahi hai.'
        : 'No past problems recorded for this machine yet.';
    wrap.appendChild(empty);
    return wrap;
  }

  const rootLabel = lang === 'ur' ? 'اصل خرابی:' : lang === 'roman_ur' ? 'Asal Kharabi:' : 'Root Cause:';
  const fixLabel = lang === 'ur' ? 'کیسے ٹھیک ہوا:' : lang === 'roman_ur' ? 'Kaise Theek Hua:' : 'How Fixed:';
  const stepsLabel = lang === 'ur' ? 'چیک کیے گئے سٹیپس:' : lang === 'roman_ur' ? 'Check Kiye Gaye Steps:' : 'Steps Checked:';

  items.forEach((item, idx) => {
    const details = document.createElement('details');
    details.className = 'acc-item';
    if (idx === 0) details.open = true; // Expand most recent problem by default

    const stepsHtml =
      Array.isArray(item.steps_checked) && item.steps_checked.length > 0
        ? `<div class="acc-row"><strong>${escapeHtml(stepsLabel)}</strong> ${escapeHtml(item.steps_checked.join(' → '))}</div>`
        : '';

    details.innerHTML = `
      <summary class="acc-summary">
        <div class="acc-summary-left">
          <span class="acc-problem">${escapeHtml(item.problem || 'Machine Issue')}</span>
          <span class="acc-date">${escapeHtml(item.date || '')}</span>
        </div>
        <span class="acc-chevron" aria-hidden="true">▾</span>
      </summary>
      <div class="acc-body">
        <div class="acc-row"><strong>${escapeHtml(rootLabel)}</strong> ${escapeHtml(item.root_cause || '—')}</div>
        <div class="acc-row"><strong>${escapeHtml(fixLabel)}</strong> ${escapeHtml(item.fix || '—')}</div>
        ${stepsHtml}
      </div>
    `;
    wrap.appendChild(details);
  });

  return wrap;
}
