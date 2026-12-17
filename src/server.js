import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, hashPassword, verifyPassword } from './db.js';
import {
  processChatMessage,
  getPrioritizedSteps,
  getStepText,
  getTemplateTitle,
} from './diagnosticEngine.js';
import { runAiAssistant, transcribeIndustrialAudio } from './aiAgent.js';
import {
  translateFieldsToTrilingual,
  ensureDocTrilingual,
  pickLocalizedField,
} from './translator.js';
import { logger } from './logger.js';
import {
  sha256,
  generateOtpCode,
  hashOtp,
  verifyOtpHash,
  securityHeaders,
  csrfOriginCheck,
  createRateLimiter,
  checkLoginLockout,
  recordFailedLogin,
  clearFailedLogins,
  validatePasswordStrength,
  sendOtpEmail,
} from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(securityHeaders);
app.use(csrfOriginCheck);
app.use('/api/voice/transcribe', express.json({ limit: '4mb' }));
app.use(express.json({ limit: '64kb' }));

const apiLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 120, scope: 'API' });
const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 20, scope: 'AUTH' });
app.use('/api/', apiLimiter);

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Persist important logs to MongoDB so logs are shared across all Vercel instances
function persistLogToMongo(entry) {
  getDb()
    .then((db) =>
      db.collection('system_logs').insertOne({
        ts: entry.ts,
        level: entry.level,
        scope: entry.scope,
        message: entry.message,
        meta: entry.meta || {},
        created_at: new Date(),
      })
    )
    .catch(() => {});
}

// Request & response logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    if (req.path === '/api/logs/client' && res.statusCode < 400) return;
    if (req.path.startsWith('/api/') || res.statusCode >= 400) {
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      const entry = logger[level]('HTTP', `${req.method} ${req.path} -> ${res.statusCode}`, {
        durationMs: Date.now() - start,
        status: res.statusCode,
      });
      if (res.statusCode >= 400 || req.path !== '/api/logs') {
        persistLogToMongo(entry);
      }
    }
  });
  next();
});

app.use(express.static(publicDir));

const SESSION_COOKIE = 'pt_session';
const SESSION_TTL_DAYS = 14;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      cookies[key] = val;
    }
  }
  return cookies;
}

function isHttpsRequest(req) {
  return Boolean(req.secure || req.headers['x-forwarded-proto'] === 'https');
}

async function createSession(userId, req, res) {
  const db = await getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.collection('sessions').insertOne({
    _id: tokenHash,
    user_id: userId,
    created_at: new Date(),
    expires_at: expiresAt,
  });

  const secureFlag = isHttpsRequest(req) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${rawToken}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_DAYS * 86400}${secureFlag}`
  );
  return rawToken;
}

async function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE];
  if (!rawToken || rawToken.length < 32) return null;

  const db = await getDb();
  const tokenHash = sha256(rawToken);
  const session = await db.collection('sessions').findOne({ _id: tokenHash });
  if (!session) return null;

  if (new Date(session.expires_at).getTime() < Date.now()) {
    await db.collection('sessions').deleteOne({ _id: tokenHash });
    return null;
  }

  const user = await db.collection('users').findOne({ _id: session.user_id });
  if (!user) return null;

  return {
    id: user._id,
    name: user.name,
    email: user.email,
    preferred_lang: user.preferred_lang || 'auto',
  };
}

const requireAuth = asyncHandler(async (req, res, next) => {
  const user = await getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.user = user;
  next();
});

// ── Auth Routes (Email OTP Signup + Brute-Force Protected Login) ─────────────

app.post(
  '/api/auth/signup/request-otp',
  authLimiter,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { name, email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(name || '').trim().slice(0, 80) || cleanEmail.split('@')[0];

    if (!EMAIL_REGEX.test(cleanEmail) || cleanEmail.length > 160) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const pwdError = validatePasswordStrength(password);
    if (pwdError) {
      return res.status(400).json({ error: pwdError });
    }

    const existingUser = await db.collection('users').findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    }

    const existingOtp = await db.collection('email_otps').findOne({ _id: cleanEmail });
    if (existingOtp && existingOtp.created_at) {
      const ageMs = Date.now() - new Date(existingOtp.created_at).getTime();
      if (ageMs < 30 * 1000) {
        const waitSec = Math.ceil((30 * 1000 - ageMs) / 1000);
        return res.status(429).json({ error: `Please wait ${waitSec}s before requesting a new OTP code.` });
      }
    }

    const otp = generateOtpCode();
    const otpHash = hashOtp(cleanEmail, otp);
    const passwordHash = hashPassword(password);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await db.collection('email_otps').updateOne(
      { _id: cleanEmail },
      {
        $set: {
          name: cleanName,
          password_hash: passwordHash,
          otp_hash: otpHash,
          attempts: 0,
          expires_at: expiresAt,
          created_at: new Date(),
        },
      },
      { upsert: true }
    );

    const result = await sendOtpEmail(cleanEmail, cleanName, otp);
    return res.json({
      ok: true,
      email: cleanEmail,
      delivery: result.delivery,
      expiresInMinutes: 10,
      ...(result.devOtp ? { devOtpPreview: result.devOtp } : {}),
    });
  })
);

app.post(
  '/api/auth/signup/verify-otp',
  authLimiter,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { email, otp } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanOtp = String(otp || '').trim();

    if (!EMAIL_REGEX.test(cleanEmail) || !/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ error: 'Please enter a valid 6-digit OTP code.' });
    }

    const pending = await db.collection('email_otps').findOne({ _id: cleanEmail });
    if (!pending) {
      return res.status(400).json({ error: 'No active verification code found. Please request a new OTP.' });
    }

    if (new Date(pending.expires_at).getTime() < Date.now()) {
      await db.collection('email_otps').deleteOne({ _id: cleanEmail });
      return res.status(400).json({ error: 'OTP code has expired. Please request a new one.' });
    }

    if (pending.attempts >= 5) {
      await db.collection('email_otps').deleteOne({ _id: cleanEmail });
      persistLogToMongo(logger.warn('SECURITY', 'OTP invalidated after 5 failed attempts', { email: cleanEmail }));
      return res.status(429).json({ error: 'Too many wrong OTP attempts. Please request a new code.' });
    }

    if (!verifyOtpHash(cleanEmail, cleanOtp, pending.otp_hash)) {
      await db.collection('email_otps').updateOne({ _id: cleanEmail }, { $inc: { attempts: 1 } });
      return res.status(400).json({
        error: `Incorrect OTP code. ${Math.max(0, 4 - pending.attempts)} attempts remaining.`,
      });
    }

    const existing = await db.collection('users').findOne({ email: cleanEmail });
    if (existing) {
      await db.collection('email_otps').deleteOne({ _id: cleanEmail });
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const userId = `user_${crypto.randomUUID()}`;
    await db.collection('users').insertOne({
      _id: userId,
      name: pending.name,
      email: cleanEmail,
      password_hash: pending.password_hash,
      preferred_lang: 'auto',
      created_at: new Date(),
    });

    await db.collection('email_otps').deleteOne({ _id: cleanEmail });
    await createSession(userId, req, res);

    persistLogToMongo(
      logger.info('AUTH', 'Verified technician account created via Email OTP', { userId, email: cleanEmail })
    );

    res.status(201).json({
      user: { id: userId, name: pending.name, email: cleanEmail, preferred_lang: 'auto' },
    });
  })
);

app.post(
  '/api/auth/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanEmail || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const lock = checkLoginLockout(cleanEmail);
    if (lock.locked) {
      return res.status(429).json({
        error: `Account temporarily locked due to failed logins. Try again in ${lock.retryMinutes} minute(s).`,
      });
    }

    const user = await db.collection('users').findOne({ email: cleanEmail });
    if (!user || !verifyPassword(password, user.password_hash)) {
      recordFailedLogin(cleanEmail);
      persistLogToMongo(logger.warn('AUTH', 'Failed login attempt', { email: cleanEmail }));
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    clearFailedLogins(cleanEmail);
    await createSession(user._id, req, res);
    persistLogToMongo(logger.info('AUTH', 'User logged in', { userId: user._id, email: user.email }));

    res.json({
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        preferred_lang: user.preferred_lang || 'auto',
      },
    });
  })
);

app.post(
  '/api/auth/logout',
  asyncHandler(async (req, res) => {
    const user = await getAuthenticatedUser(req);
    const cookies = parseCookies(req);
    if (cookies[SESSION_COOKIE]) {
      const db = await getDb();
      await db.collection('sessions').deleteOne({ _id: sha256(cookies[SESSION_COOKIE]) });
    }
    persistLogToMongo(logger.info('AUTH', 'User logged out', { userId: user?.id || null }));
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
    res.json({ ok: true });
  })
);

app.get(
  '/api/auth/me',
  asyncHandler(async (req, res) => {
    const user = await getAuthenticatedUser(req);
    if (!user) return res.json({ authenticated: false, user: null });
    res.json({ authenticated: true, user });
  })
);

app.patch(
  '/api/auth/language',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { preferred_lang } = req.body || {};
    const allowed = ['auto', 'en', 'roman_ur', 'ur', 'ja'];
    if (!allowed.includes(preferred_lang)) {
      return res.status(400).json({ error: 'Invalid language option.' });
    }
    const db = await getDb();
    await db.collection('users').updateOne({ _id: req.user.id }, { $set: { preferred_lang } });
    res.json({ preferred_lang });
  })
);

// ── Chat & Diagnostic Routes ─────────────────────────────────────────────────

app.get(
  '/api/chat/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const rows = await db
      .collection('chat_messages')
      .find({ user_id: req.user.id })
      .sort({ created_at: 1 })
      .limit(100)
      .toArray();

    const messages = rows.map((r) => ({
      id: r._id,
      role: r.role,
      content: r.content,
      language: r.language,
      metadata: r.metadata || {},
      created_at: r.created_at,
    }));

    res.json({ messages });
  })
);

app.delete(
  '/api/chat/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    await db.collection('chat_messages').deleteMany({ user_id: req.user.id });
    res.json({ ok: true });
  })
);

app.post(
  '/api/voice/transcribe',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { audioBase64, mimeType, preferredLang } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 100) {
      return res.status(400).json({ error: 'Audio recording is too short or empty.' });
    }
    if (audioBase64.length > 3.8 * 1024 * 1024) {
      return res.status(413).json({ error: 'Audio recording is too long. Please keep clips under 2 minutes.' });
    }
    const allowedMimes = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/mpeg', 'audio/mp3', 'audio/aac'];
    const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    if (!allowedMimes.includes(cleanMime)) {
      return res.status(400).json({ error: 'Unsupported audio format.' });
    }

    const lang = ['auto', 'en', 'roman_ur', 'ur', 'ja'].includes(preferredLang)
      ? preferredLang
      : req.user.preferred_lang || 'auto';

    const result = await transcribeIndustrialAudio({
      audioBase64,
      mimeType: cleanMime,
      preferredLang: lang,
    });

    persistLogToMongo(
      logger.info('VOICE', 'Industrial Noise-Shield transcription completed', {
        userId: req.user.id,
        hasSpeech: result.hasSpeech,
        confidence: result.confidence,
        chars: result.transcript.length,
        lang,
      })
    );

    res.json(result);
  })
);

app.post(
  '/api/chat/send',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { message, activeContext } = req.body || {};
    const text = String(message || '').trim().slice(0, 4000);
    if (!text) {
      return res.status(400).json({ error: 'Message cannot be empty.' });
    }

    const aiResult = await runAiAssistant(req.user, text, activeContext || {});
    const result = aiResult || (await processChatMessage(req.user, text, activeContext || {}));
    const db = await getDb();

    const now = new Date();
    const userMsgDoc = {
      _id: `msg_${crypto.randomUUID()}`,
      user_id: req.user.id,
      role: 'user',
      content: text,
      language: result.lang,
      metadata: {},
      created_at: now,
    };
    const botMsgDoc = {
      _id: `msg_${crypto.randomUUID()}`,
      user_id: req.user.id,
      role: 'assistant',
      content: result.reply,
      language: result.lang,
      metadata: result.metadata || {},
      created_at: new Date(now.getTime() + 1),
    };

    await db.collection('chat_messages').insertMany([userMsgDoc, botMsgDoc]);

    res.json({
      detectedLanguage: result.lang,
      userMessage: {
        id: userMsgDoc._id,
        role: 'user',
        content: text,
        language: result.lang,
        metadata: {},
      },
      assistantMessage: {
        id: botMsgDoc._id,
        role: 'assistant',
        content: result.reply,
        language: result.lang,
        metadata: result.metadata || {},
      },
    });
  })
);

app.get(
  '/api/diagnostics/checklist',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const machineId = String(req.query.machineId || '').trim();
    const requestedTemplateId = String(req.query.templateId || '').trim();
    const lang = ['en', 'roman_ur', 'ur', 'ja'].includes(String(req.query.lang))
      ? String(req.query.lang)
      : 'en';

    const machinesCol = db.collection('machines');
    const templatesCol = db.collection('diagnostic_templates');

    const rawMachine = await machinesCol.findOne({ _id: machineId });
    if (!rawMachine) return res.status(404).json({ error: 'Machine not found.' });
    const machine = await ensureDocTrilingual(machinesCol, rawMachine, (doc) => ({
      name: doc.name || '',
      model: doc.model || '',
      location: doc.location || '',
      notes: doc.notes || '',
    }));

    const rawTemplates = await templatesCol.find({}).sort({ created_at: 1 }).toArray();
    const templates = await Promise.all(rawTemplates.map((t) => ensureTemplateTrilingual(templatesCol, t)));
    if (templates.length === 0) {
      return res.json({
        machine: {
          id: machine._id,
          name: pickLocalizedField(machine, 'name', lang, machine.name),
          model: pickLocalizedField(machine, 'model', lang, machine.model || ''),
          location: pickLocalizedField(machine, 'location', lang, machine.location || ''),
          notes: pickLocalizedField(machine, 'notes', lang, machine.notes || ''),
        },
        templates: [],
        activeTemplate: null,
        steps: [],
      });
    }

    // Pick requested template, OR the most recent problem logged on this machine, OR first template
    let activeTemplate = templates.find((t) => t._id === requestedTemplateId) || null;
    if (!activeTemplate) {
      const latestLog = await db
        .collection('repair_logs')
        .find({ machine_id: machine._id, template_id: { $ne: null } })
        .sort({ created_at: -1 })
        .limit(1)
        .toArray();
      if (latestLog[0]) {
        activeTemplate = templates.find((t) => t._id === latestLog[0].template_id) || null;
      }
    }
    if (!activeTemplate) activeTemplate = templates[0];

    const { steps, topStep, repeatWarning } = await getPrioritizedSteps(
      machine._id,
      activeTemplate._id,
      lang
    );

    res.json({
      machine: {
        id: machine._id,
        name: pickLocalizedField(machine, 'name', lang, machine.name),
        model: pickLocalizedField(machine, 'model', lang, machine.model || ''),
        location: pickLocalizedField(machine, 'location', lang, machine.location || ''),
        notes: pickLocalizedField(machine, 'notes', lang, machine.notes || ''),
      },
      templates: templates.map((t) => ({
        id: t._id,
        title: getTemplateTitle(t, lang),
      })),
      activeTemplate: {
        id: activeTemplate._id,
        title: getTemplateTitle(activeTemplate, lang),
      },
      topStep,
      repeatWarning,
      steps,
    });
  })
);

app.post(
  '/api/diagnostics/resolve',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { machineId, templateId, stepId, fixNotes, stepsChecked, language } = req.body || {};
    const lang = language || 'en';

    const machine = await db.collection('machines').findOne({ _id: machineId });
    if (!machine) return res.status(404).json({ error: 'Machine not found.' });

    const template = templateId
      ? await db.collection('diagnostic_templates').findOne({ _id: templateId })
      : null;
    const step =
      template && stepId ? (template.steps || []).find((s) => s.id === stepId) || null : null;

    const symptomText = template ? getTemplateTitle(template, lang) : 'Machine Issue';
    const rootCauseText = step ? getStepText(step, lang).title : 'Resolved';
    const fixText =
      String(fixNotes || '').trim().slice(0, 500) ||
      (lang === 'ja'
        ? `${rootCauseText} の修理・交換を完了しました。`
        : lang === 'ur'
        ? `${rootCauseText} کی مرمت / تبدیلی کر دی گئی۔`
        : lang === 'roman_ur'
        ? `${rootCauseText} theek / replace kar diya gaya.`
        : `Fixed / replaced issue found at: ${rootCauseText}`);

    const repairLogId = `log_${crypto.randomUUID()}`;
    const repairI18n = await translateFieldsToTrilingual({
      symptom_text: symptomText,
      root_cause_text: rootCauseText,
      fix_applied: fixText,
    });

    await db.collection('repair_logs').insertOne({
      _id: repairLogId,
      machine_id: machine._id,
      template_id: template ? template._id : null,
      root_cause_step_id: step ? step.id : null,
      symptom_text: repairI18n.en.symptom_text,
      root_cause_text: repairI18n.en.root_cause_text,
      fix_applied: repairI18n.en.fix_applied,
      steps_checked: Array.isArray(stepsChecked) ? stepsChecked : [],
      i18n: repairI18n,
      reported_by: req.user.id,
      language: lang,
      created_at: new Date(),
    });

    const confirmText =
      lang === 'ja'
        ? `✅ **${machine.name}** の修理を記録しました！\n• **原因:** ${rootCauseText}\n• **対応:** ${fixText}\n\n次回同じ症状が出た時は、この手順が最初に表示されます。`
        : lang === 'ur'
        ? `✅ **${machine.name}** کی مرمت محفوظ ہو گئی!\n• **اصل خرابی:** ${rootCauseText}\n• **نوٹ:** ${fixText}\n\nاگلی بار یہی مسئلہ آنے پر یہ سٹیپ سب سے اوپر دکھایا جائے گا۔`
        : lang === 'roman_ur'
        ? `✅ **${machine.name}** ki repair save ho gayi!\n• **Asal Kharabi:** ${rootCauseText}\n• **Note:** ${fixText}\n\nAgli baar yahi masla aane par ye step sab se upar aayega.`
        : `✅ Repair logged for **${machine.name}**!\n• **Root Cause:** ${rootCauseText}\n• **Fix:** ${fixText}\n\nNext time this symptom occurs on ${machine.name}, this step will appear first.`;

    const botMsgId = `msg_${crypto.randomUUID()}`;
    await db.collection('chat_messages').insertOne({
      _id: botMsgId,
      user_id: req.user.id,
      role: 'assistant',
      content: confirmText,
      language: lang,
      metadata: { type: 'repair_saved', repairLogId, machineId: machine._id },
      created_at: new Date(),
    });

    persistLogToMongo(
      logger.info('DB', 'Repair logged', {
        repairLogId,
        machine: machine.name,
        rootCause: rootCauseText,
        userId: req.user.id,
      })
    );

    res.status(201).json({
      repairLogId,
      assistantMessage: {
        id: botMsgId,
        role: 'assistant',
        content: confirmText,
        language: lang,
        metadata: { type: 'repair_saved', machineId: machine._id },
      },
    });
  })
);

// ── Machines & History Routes ────────────────────────────────────────────────

app.get(
  '/api/machines',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const lang = ['en', 'roman_ur', 'ur', 'ja'].includes(String(req.query.lang))
      ? String(req.query.lang)
      : 'en';

    const machinesCol = db.collection('machines');
    const templatesCol = db.collection('diagnostic_templates');
    const logsCol = db.collection('repair_logs');

    const [rawMachines, rawTemplates, rawLogs] = await Promise.all([
      machinesCol.find({}).toArray(),
      templatesCol.find({}).toArray(),
      logsCol.find({}).sort({ created_at: -1 }).toArray(),
    ]);

    // Auto-backfill multilingual fields for any legacy machines
    const machines = await Promise.all(
      rawMachines.map((m) =>
        ensureDocTrilingual(machinesCol, m, (doc) => ({
          name: doc.name || '',
          model: doc.model || '',
          location: doc.location || '',
          notes: doc.notes || '',
        }))
      )
    );

    const templates = await Promise.all(rawTemplates.map((t) => ensureTemplateTrilingual(templatesCol, t)));

    const stepMap = new Map();
    for (const t of templates) {
      for (const s of t.steps || []) stepMap.set(s.id, s);
    }

    const logsByMachine = new Map();
    for (const l of rawLogs) {
      if (!logsByMachine.has(l.machine_id)) logsByMachine.set(l.machine_id, []);
      logsByMachine.get(l.machine_id).push(l);
    }

    const enriched = await Promise.all(
      machines.map(async (m) => {
        const mLogs = logsByMachine.get(m._id) || [];
        const counts = new Map();
        const sampleLogByKey = new Map();
        for (const l of mLogs) {
          const key = l.root_cause_step_id || l.root_cause_text;
          counts.set(key, (counts.get(key) || 0) + 1);
          if (!sampleLogByKey.has(key)) sampleLogByKey.set(key, l);
        }

        let topFault = null;
        let maxCnt = 0;
        for (const [key, cnt] of counts.entries()) {
          if (cnt > maxCnt) {
            maxCnt = cnt;
            const st = stepMap.get(key);
            if (st) {
              topFault = {
                title_en: st.title_en,
                title_roman_ur: st.title_roman_ur,
                title_ur: st.title_ur,
                title_ja: st.title_ja || st.title_en,
                cnt,
              };
            } else {
              const logDoc = await ensureDocTrilingual(logsCol, sampleLogByKey.get(key), (doc) => ({
                symptom_text: doc.symptom_text || '',
                root_cause_text: doc.root_cause_text || '',
                fix_applied: doc.fix_applied || '',
              }));
              topFault = {
                title_en: pickLocalizedField(logDoc, 'root_cause_text', 'en', key),
                title_roman_ur: pickLocalizedField(logDoc, 'root_cause_text', 'roman_ur', key),
                title_ur: pickLocalizedField(logDoc, 'root_cause_text', 'ur', key),
                title_ja: pickLocalizedField(logDoc, 'root_cause_text', 'ja', key),
                cnt,
              };
            }
          }
        }

        return {
          id: m._id,
          name: pickLocalizedField(m, 'name', lang, m.name),
          model: pickLocalizedField(m, 'model', lang, m.model || ''),
          location: pickLocalizedField(m, 'location', lang, m.location || ''),
          aliases: m.aliases || '',
          notes: pickLocalizedField(m, 'notes', lang, m.notes || ''),
          repair_count: mLogs.length,
          open_issues_count: mLogs.filter((l) => l.status === 'open' || l.status === 'in_progress').length,
          last_repair_at: mLogs[0]?.created_at || null,
          created_at: m.created_at,
          topFault,
        };
      })
    );

    enriched.sort((a, b) => {
      const ta = new Date(a.last_repair_at || a.created_at || 0).getTime();
      const tb = new Date(b.last_repair_at || b.created_at || 0).getTime();
      return tb - ta;
    });

    res.json({ machines: enriched });
  })
);

app.post(
  '/api/machines',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { name, model, location, aliases, notes } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 100);
    if (!cleanName) {
      return res.status(400).json({ error: 'Machine name is required.' });
    }

    const i18n = await translateFieldsToTrilingual({
      name: cleanName,
      model: String(model || '').trim().slice(0, 100),
      location: String(location || '').trim().slice(0, 100),
      notes: String(notes || '').trim().slice(0, 500),
    });

    const combinedAliases = [aliases, i18n.en.name, i18n.roman_ur.name, i18n.ur.name, i18n.ja?.name]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(', ');

    const doc = {
      _id: `machine_${crypto.randomUUID()}`,
      name: cleanName,
      model: String(model || '').trim().slice(0, 100),
      location: String(location || '').trim().slice(0, 100),
      aliases: combinedAliases.slice(0, 320),
      notes: String(notes || '').trim().slice(0, 500),
      i18n,
      created_by: req.user.id,
      created_at: new Date(),
    };

    await db.collection('machines').insertOne(doc);
    persistLogToMongo(logger.info('DB', 'Machine added', { machineId: doc._id, name: doc.name }));
    res.status(201).json({ machine: { id: doc._id, ...doc } });
  })
);

app.get(
  '/api/machines/:id/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const lang = ['en', 'roman_ur', 'ur', 'ja'].includes(String(req.query.lang))
      ? String(req.query.lang)
      : 'en';

    const machinesCol = db.collection('machines');
    const logsCol = db.collection('repair_logs');

    const rawMachine = await machinesCol.findOne({ _id: req.params.id });
    if (!rawMachine) return res.status(404).json({ error: 'Machine not found.' });

    const machine = await ensureDocTrilingual(machinesCol, rawMachine, (doc) => ({
      name: doc.name || '',
      model: doc.model || '',
      location: doc.location || '',
      notes: doc.notes || '',
    }));

    const templates = await db.collection('diagnostic_templates').find({}).toArray();
    const stepMap = new Map();
    for (const t of templates) {
      for (const s of t.steps || []) stepMap.set(s.id, s);
    }

    const rawLogs = await logsCol
      .find({ machine_id: machine._id })
      .sort({ created_at: -1 })
      .toArray();

    const localizedLogs = await Promise.all(
      rawLogs.map((l) =>
        ensureDocTrilingual(logsCol, l, (doc) => ({
          symptom_text: doc.symptom_text || 'Machine Issue',
          root_cause_text: doc.root_cause_text || 'Resolved',
          fix_applied: doc.fix_applied || '',
          steps_checked: Array.isArray(doc.steps_checked)
            ? doc.steps_checked.map((s) => (typeof s === 'string' ? s : s.step || '')).filter(Boolean)
            : [],
        }))
      )
    );

    const logs = localizedLogs.map((l) => {
      const st = stepMap.get(l.root_cause_step_id);
      return {
        id: l._id,
        status: l.status || 'resolved',
        symptom_text: pickLocalizedField(l, 'symptom_text', lang, l.symptom_text),
        root_cause_text: pickLocalizedField(l, 'root_cause_text', lang, l.root_cause_text),
        fix_applied: pickLocalizedField(l, 'fix_applied', lang, l.fix_applied),
        steps_checked: Array.isArray(l.i18n?.[lang]?.steps_checked)
          ? l.i18n[lang].steps_checked
          : [],
        step_en: st?.title_en || null,
        step_roman_ur: st?.title_roman_ur || null,
        step_ur: st?.title_ur || null,
        step_ja: st?.title_ja || null,
        created_at: l.created_at instanceof Date ? l.created_at.toISOString() : String(l.created_at || ''),
      };
    });

    res.json({
      machine: {
        id: machine._id,
        name: pickLocalizedField(machine, 'name', lang, machine.name),
        model: pickLocalizedField(machine, 'model', lang, machine.model || ''),
        location: pickLocalizedField(machine, 'location', lang, machine.location || ''),
        aliases: machine.aliases || '',
      },
      logs,
    });
  })
);

app.delete(
  '/api/machines/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    await db.collection('machines').deleteOne({ _id: req.params.id });
    await db.collection('repair_logs').deleteMany({ machine_id: req.params.id });
    res.json({ ok: true });
  })
);

// ── Diagnostic Templates (SOPs) Routes ───────────────────────────────────────

async function ensureTemplateTrilingual(templatesCol, tpl) {
  if (!tpl) return tpl;
  const needsTranslate =
    !tpl.i18n ||
    !tpl.i18n.ja ||
    !tpl.title_ja ||
    (tpl.title_en === tpl.title_ur && tpl.title_en === tpl.title_roman_ur && tpl.title_en.length > 0);
  if (!needsTranslate) return tpl;

  const rawSteps = (tpl.steps || []).map((s) => s.title_en || s.title_ur || s.title_roman_ur || '');
  const tr = await translateFieldsToTrilingual({
    title: tpl.title_en || tpl.title_ur || tpl.title_roman_ur || '',
    steps: rawSteps,
  });

  const updatedSteps = (tpl.steps || []).map((s, idx) => ({
    ...s,
    title_en: tr.en.steps?.[idx] || s.title_en,
    title_roman_ur: tr.roman_ur.steps?.[idx] || s.title_roman_ur,
    title_ur: tr.ur.steps?.[idx] || s.title_ur,
    title_ja: tr.ja?.steps?.[idx] || s.title_ja || s.title_en,
  }));

  const updated = {
    ...tpl,
    title_en: tr.en.title || tpl.title_en,
    title_roman_ur: tr.roman_ur.title || tpl.title_roman_ur,
    title_ur: tr.ur.title || tpl.title_ur,
    title_ja: tr.ja?.title || tpl.title_ja || tpl.title_en,
    steps: updatedSteps,
    i18n: tr,
  };

  try {
    await templatesCol.updateOne(
      { _id: tpl._id },
      {
        $set: {
          title_en: updated.title_en,
          title_roman_ur: updated.title_roman_ur,
          title_ur: updated.title_ur,
          title_ja: updated.title_ja,
          steps: updatedSteps,
          i18n: tr,
        },
      }
    );
  } catch {
    // non-fatal
  }
  return updated;
}

app.get(
  '/api/templates',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const templatesCol = db.collection('diagnostic_templates');
    const rawDocs = await templatesCol.find({}).sort({ created_at: 1 }).toArray();
    const docs = await Promise.all(rawDocs.map((t) => ensureTemplateTrilingual(templatesCol, t)));

    const templates = docs.map((t) => ({
      id: t._id,
      code: t.code,
      title_en: t.title_en,
      title_roman_ur: t.title_roman_ur,
      title_ur: t.title_ur,
      title_ja: t.title_ja || t.title_en,
      keywords: t.keywords,
      steps: (t.steps || []).slice().sort((a, b) => a.step_order - b.step_order),
    }));
    res.json({ templates });
  })
);

app.post(
  '/api/templates',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = await getDb();
    const { title_en, title_roman_ur, title_ur, title_ja, keywords, steps } = req.body || {};
    if (!title_en || !String(title_en).trim()) {
      return res.status(400).json({ error: 'Problem title is required.' });
    }

    const cleanTitle = String(title_en).trim().slice(0, 120);
    const rawStepTitles = Array.isArray(steps)
      ? steps.filter((s) => s && s.title_en && String(s.title_en).trim()).map((s) => String(s.title_en).trim().slice(0, 160))
      : [];

    const tr = await translateFieldsToTrilingual({
      title: cleanTitle,
      steps: rawStepTitles,
    });

    const code =
      (tr.en.title || cleanTitle)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') +
      '_' +
      Date.now().toString(36);

    const parsedSteps = rawStepTitles.map((s, idx) => ({
      id: `step_${crypto.randomUUID()}`,
      step_order: idx + 1,
      title_en: tr.en.steps?.[idx] || s,
      title_roman_ur: tr.roman_ur.steps?.[idx] || s,
      title_ur: tr.ur.steps?.[idx] || s,
      title_ja: tr.ja?.steps?.[idx] || s,
      instruction_en: '',
      instruction_roman_ur: '',
      instruction_ur: '',
      instruction_ja: '',
      keywords: [tr.en.steps?.[idx], tr.roman_ur.steps?.[idx], tr.ur.steps?.[idx], tr.ja?.steps?.[idx]].filter(Boolean).join(', ').toLowerCase(),
    }));

    const doc = {
      _id: `tpl_${crypto.randomUUID()}`,
      code,
      title_en: tr.en.title || cleanTitle,
      title_roman_ur: String(title_roman_ur || tr.roman_ur.title || cleanTitle).trim().slice(0, 120),
      title_ur: String(title_ur || tr.ur.title || cleanTitle).trim().slice(0, 120),
      title_ja: String(title_ja || tr.ja?.title || cleanTitle).trim().slice(0, 120),
      keywords: [keywords, tr.en.title, tr.roman_ur.title, tr.ur.title, tr.ja?.title].filter(Boolean).join(', ').slice(0, 400),
      steps: parsedSteps,
      i18n: tr,
      created_at: new Date(),
    };

    await db.collection('diagnostic_templates').insertOne(doc);
    res.status(201).json({ template: { id: doc._id, ...doc } });
  })
);

// ── Logging & System Info Routes ─────────────────────────────────────────────

app.post(
  '/api/logs/client',
  asyncHandler(async (req, res) => {
    const { level = 'info', scope = 'CLIENT', message = '', meta = {} } = req.body || {};
    const allowedLevels = ['info', 'warn', 'error', 'debug'];
    const lvl = allowedLevels.includes(String(level).toLowerCase()) ? String(level).toLowerCase() : 'info';
    const user = await getAuthenticatedUser(req);
    const entry = logger[lvl](String(scope).slice(0, 24) || 'CLIENT', String(message).slice(0, 400), {
      ...meta,
      userId: user?.id || null,
    });
    persistLogToMongo(entry);
    res.json({ ok: true });
  })
);

app.get(
  '/api/logs',
  requireAuth,
  asyncHandler(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 100, 200);
    const db = await getDb();
    const docs = await db
      .collection('system_logs')
      .find({})
      .sort({ created_at: -1 })
      .limit(limit)
      .toArray();

    res.json({
      dbEngine: 'MongoDB Atlas (problemtracking)',
      dbPath: 'MongoDB Atlas Cluster',
      logs: docs.reverse().map((d) => ({
        ts: d.ts,
        level: d.level,
        scope: d.scope,
        message: d.message,
        meta: d.meta || {},
      })),
    });
  })
);

// Global error handler
app.use((err, req, res, _next) => {
  const entry = logger.error('SERVER', 'Unhandled Express error', {
    method: req.method,
    path: req.path,
    error: err?.message || String(err),
  });
  persistLogToMongo(entry);
  res.status(500).json({ error: 'Internal server error' });
});

// Fallback to SPA index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

if (!process.env.VERCEL) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, '0.0.0.0', async () => {
    logger.info('SERVER', `RepairIQ server listening on http://localhost:${PORT}`, {
      port: PORT,
      dbEngine: 'MongoDB Atlas (problemtracking)',
    });
    try {
      await getDb();
    } catch (err) {
      logger.error('DB', 'Initial MongoDB connection failed', { error: err.message });
    }
  });
}

export default app;
