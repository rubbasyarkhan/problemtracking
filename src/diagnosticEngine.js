import crypto from 'node:crypto';
import { getDb } from './db.js';
import { logger } from './logger.js';

const URDU_SCRIPT_REGEX = /[\u0600-\u06FF]/;
const JAPANESE_SCRIPT_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/;

const ROMAN_URDU_WORDS = new Set([
  'nahi', 'nhi', 'nai', 'nahe', 'hai', 'hain', 'he', 'tha', 'thi', 'the',
  'ka', 'ki', 'ke', 'ko', 'se', 'par', 'pe', 'mein', 'me', 'main', 'mai',
  'chal', 'raha', 'rahi', 'rahe', 'kharab', 'khraab', 'theek', 'thik',
  'pankha', 'panka', 'bijli', 'bijlee', 'haath', 'hath', 'masla', 'maslaa',
  'kar', 'kr', 'diya', 'dia', 'gaya', 'gayi', 'gya', 'pehle', 'pehlay',
  'ab', 'abhi', 'haan', 'han', 'ji', 'bhi', 'naya', 'naiya', 'laga',
  'kia', 'kya', 'dekha', 'dekhein', 'dekho', 'ghuma', 'ghumaya', 'band',
  'chalu', 'garam', 'garm', 'awaaz', 'awaz', 'mera', 'meri', 'mere',
  'yeh', 'ye', 'woh', 'wo', 'batao', 'bata', 'batayein', 'shuru', 'phir',
  'dobara', 'doobara', 'saaf', 'mitti', 'taar', 'toot', 'jala', 'jal',
  'pichli', 'baar', 'bar', 'dikhao', 'dikhayein', 'huwa', 'hua', 'hui',
  'kardia', 'kardiya', 'ho', 'hota', 'hoti', 'lekin', 'magar', 'aur',
  'or', 'ya', 'agar', 'to', 'toh', 'is', 'iss', 'us', 'uss', 'koi',
  'sab', 'bohat', 'bahut', 'zyada', 'kam', 'chota', 'bara', 'wajah',
  'badal', 'badla', 'lagaya', 'check', 'karein', 'karo', 'karen', 'salam',
  'assalam', 'shukriya', 'meherbani', 'bhai', 'ustad', 'wala', 'wali',
  'kholo', 'khol', 'kholen', 'banao', 'hatao', 'khatam', 'nayi', 'nai',
  'maine', 'mene', 'usne', 'unka', 'isko', 'usko'
]);

const FIX_INTENT_KEYWORDS = [
  'fixed', 'replaced', 'changed', 'repaired', 'solved', 'working now', 'started working',
  'was bad', 'was faulty', 'was jammed', 'cleaned', 'tightened', 'done',
  'theek ho gaya', 'thik ho gaya', 'theek kar', 'change kar', 'badal diya', 'badla',
  'laga diya', 'lagaya', 'saaf kar', 'kharab tha', 'jam tha', 'chal gaya', 'chal raha hai',
  'chal para', 'ho gaya', 'kardiya', 'kar diya', 'حل ہو گیا', 'ٹھیک ہو گیا', 'بدل دیا',
  'لگا دیا', 'خراب تھا', 'چل گیا', 'صاف کر دیا', 'جام تھا',
  '修理した', '直った', '交換した', '解決した'
];

const HISTORY_INTENT_KEYWORDS = [
  'history', 'past', 'previous', 'before', 'last time', 'log', 'logs', 'record',
  'pichli', 'pichla', 'pehle', 'pehle kya', 'dikhao', 'ہسٹری', 'پچھلی', 'پہلے', 'ریکارڈ',
  '履歴', '過去', '前回'
];

export function detectLanguage(text, preferredLang = 'auto') {
  const clean = (text || '').trim();
  const lower = clean.toLowerCase();

  // 1. Explicit in-message language switch request always wins
  if (/(speak|reply|talk|switch|change).*(japanese|nihongo)|\bin japanese\b|japanese mein|جاپانی میں|日本語で|日本語に/i.test(clean)) {
    return 'ja';
  }
  if (/(speak|reply|talk|switch|change).*(english)|\bin english\b|english mein|انگریزی میں|英語で|英語に/i.test(clean)) {
    return 'en';
  }
  if (/roman\s*urdu/i.test(clean)) {
    return 'roman_ur';
  }
  if (/(speak|reply|talk|switch|change).*(urdu)|اردو میں|ウルドゥー語で/i.test(clean)) {
    return URDU_SCRIPT_REGEX.test(clean) ? 'ur' : 'roman_ur';
  }

  // 2. If user explicitly selected a language in the UI (not 'auto'), ALWAYS honor it!
  if (preferredLang && preferredLang !== 'auto' && ['en', 'roman_ur', 'ur', 'ja'].includes(preferredLang)) {
    return preferredLang;
  }

  // 3. Auto-detect when preferredLang === 'auto'
  if (JAPANESE_SCRIPT_REGEX.test(clean)) {
    return 'ja';
  }
  if (URDU_SCRIPT_REGEX.test(clean)) {
    return 'ur';
  }

  const tokens = lower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  let romanScore = 0;
  for (const token of tokens) {
    if (ROMAN_URDU_WORDS.has(token)) {
      romanScore += 1;
    }
  }

  if (romanScore >= 2 || (tokens.length <= 4 && romanScore >= 1)) {
    return 'roman_ur';
  }

  return 'en';
}

export function formatRelativeDays(dateVal, lang) {
  if (!dateVal) return '';
  const dt = dateVal instanceof Date ? dateVal : new Date(dateVal);
  const diffDays = Math.max(0, Math.floor((Date.now() - dt.getTime()) / (1000 * 60 * 60 * 24)));

  if (lang === 'ja') {
    if (diffDays === 0) return '今日';
    if (diffDays === 1) return '昨日';
    return `${diffDays}日前`;
  }
  if (lang === 'ur') {
    if (diffDays === 0) return 'آج';
    if (diffDays === 1) return 'کل';
    return `${diffDays} دن پہلے`;
  }
  if (lang === 'roman_ur') {
    if (diffDays === 0) return 'aaj';
    if (diffDays === 1) return 'kal';
    return `${diffDays} din pehle`;
  }
  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  return `${diffDays} days ago`;
}

export function getStepText(step, lang) {
  if (lang === 'ja') {
    return { title: step.title_ja || step.title_en, instruction: step.instruction_ja || step.instruction_en };
  }
  if (lang === 'ur') {
    return { title: step.title_ur || step.title_en, instruction: step.instruction_ur || step.instruction_en };
  }
  if (lang === 'roman_ur') {
    return { title: step.title_roman_ur || step.title_en, instruction: step.instruction_roman_ur || step.instruction_en };
  }
  return { title: step.title_en, instruction: step.instruction_en };
}

export function getTemplateTitle(tpl, lang) {
  if (lang === 'ja') return tpl.title_ja || tpl.title_en;
  if (lang === 'ur') return tpl.title_ur || tpl.title_en;
  if (lang === 'roman_ur') return tpl.title_roman_ur || tpl.title_en;
  return tpl.title_en;
}

function normalizeUrduPhonetics(text) {
  return (text || '')
    .toLowerCase()
    .replace(/اے\s*بی\s*سی/g, ' abc ')
    .replace(/چلر/g, ' chiller ')
    .replace(/جنریٹر/g, ' generator ')
    .replace(/مین\s*ہال/g, ' main hall ')
    .replace(/بیسمنٹ/g, ' basement ')
    .replace(/[-_]/g, ' ');
}

export function findMachineInText(text, machines) {
  const normalized = normalizeUrduPhonetics(text);
  let bestMatch = null;
  let bestScore = 0;

  for (const m of machines) {
    const candidates = [m.name, m.location, ...(m.aliases || '').split(',')]
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    for (const cand of candidates) {
      const candNorm = cand.replace(/[-_]/g, ' ');
      const escaped = candNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryRegex = new RegExp(`(^|\\s|[^a-z0-9\\u0600-\\u06FF])${escaped}($|\\s|[^a-z0-9\\u0600-\\u06FF])`, 'i');
      if (boundaryRegex.test(normalized)) {
        const isExactName = candNorm === m.name.toLowerCase().replace(/[-_]/g, ' ');
        const score = candNorm.length + (isExactName ? 20 : 10);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = m;
        }
      } else if (candNorm.length >= 3 && normalized.includes(candNorm)) {
        const score = candNorm.length;
        if (score > bestScore) {
          bestScore = score;
          bestMatch = m;
        }
      }
    }
  }
  return bestMatch;
}

export function findTemplateInText(text, templates) {
  const lower = (text || '').toLowerCase();
  let best = null;
  let bestScore = 0;

  for (const tpl of templates) {
    const keywords = [
      tpl.title_en,
      tpl.title_roman_ur,
      tpl.title_ur,
      tpl.title_ja,
      ...(tpl.keywords || '').split(','),
    ]
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        score += kw.length > 4 ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = tpl;
    }
  }
  return bestScore > 0 ? best : null;
}

export function findMatchingStepInText(text, steps) {
  const lower = (text || '').toLowerCase();
  let best = null;
  let bestScore = 0;

  for (const step of steps) {
    const keywords = [
      step.title_en,
      step.title_roman_ur,
      step.title_ur,
      step.title_ja,
      ...(step.keywords || '').split(','),
    ]
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    let score = 0;
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        score += kw.length > 4 ? 3 : 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = step;
    }
  }
  return bestScore > 0 ? best : null;
}

export async function getPrioritizedSteps(machineId, templateId, lang = 'en') {
  const db = await getDb();
  const machine = await db.collection('machines').findOne({ _id: machineId });
  const template = await db.collection('diagnostic_templates').findOne({ _id: templateId });
  const steps = (template?.steps || []).slice().sort((a, b) => a.step_order - b.step_order);

  // Past root causes on THIS exact machine
  const machineStats = await db
    .collection('repair_logs')
    .aggregate([
      {
        $match: {
          machine_id: machineId,
          template_id: templateId,
          root_cause_step_id: { $ne: null },
        },
      },
      {
        $group: {
          _id: '$root_cause_step_id',
          fault_count: { $sum: 1 },
          last_seen: { $max: '$created_at' },
        },
      },
    ])
    .toArray();

  const machineMap = new Map(machineStats.map((r) => [r._id, r]));

  // Secondary signal: same machine model
  const modelMap = new Map();
  if (machine && machine.model && machine.model.trim()) {
    const sameModelMachines = await db
      .collection('machines')
      .find({ model: machine.model, _id: { $ne: machineId } }, { projection: { _id: 1 } })
      .toArray();
    const otherIds = sameModelMachines.map((m) => m._id);

    if (otherIds.length > 0) {
      const modelStats = await db
        .collection('repair_logs')
        .aggregate([
          {
            $match: {
              machine_id: { $in: otherIds },
              template_id: templateId,
              root_cause_step_id: { $ne: null },
            },
          },
          {
            $group: {
              _id: '$root_cause_step_id',
              fault_count: { $sum: 1 },
            },
          },
        ])
        .toArray();

      for (const r of modelStats) {
        modelMap.set(r._id, r.fault_count);
      }
    }
  }

  const enriched = steps.map((step) => {
    const mStat = machineMap.get(step.id);
    const modelFaults = modelMap.get(step.id) || 0;
    const text = getStepText(step, lang);
    return {
      id: step.id,
      step_order: step.step_order,
      title: text.title,
      instruction: text.instruction,
      title_en: step.title_en,
      title_roman_ur: step.title_roman_ur,
      title_ur: step.title_ur,
      machineFaultCount: mStat ? mStat.fault_count : 0,
      lastSeen: mStat ? mStat.last_seen : null,
      lastSeenRelative: mStat ? formatRelativeDays(mStat.last_seen, lang) : null,
      modelFaultCount: modelFaults,
      isPrioritized: Boolean((mStat && mStat.fault_count > 0) || modelFaults > 0),
    };
  });

  enriched.sort((a, b) => {
    if (b.machineFaultCount !== a.machineFaultCount) {
      return b.machineFaultCount - a.machineFaultCount;
    }
    if (a.lastSeen && b.lastSeen && a.lastSeen !== b.lastSeen) {
      return new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime();
    }
    if (b.modelFaultCount !== a.modelFaultCount) {
      return b.modelFaultCount - a.modelFaultCount;
    }
    return a.step_order - b.step_order;
  });

  const topStep = enriched[0] || null;
  const repeatWarning = Boolean(topStep && topStep.machineFaultCount >= 2);

  logger.info('ENGINE', 'Prioritized diagnostic steps', {
    machineId,
    machineName: machine?.name,
    templateId,
    lang,
    topStep: topStep?.title_en,
    topStepFaultCount: topStep?.machineFaultCount || 0,
    repeatWarning,
  });

  return { steps: enriched, topStep, repeatWarning };
}

export async function processChatMessage(user, message, activeContext = {}) {
  const db = await getDb();
  const effectivePreferredLang = activeContext.preferredLang || user.preferred_lang || 'auto';
  const lang = detectLanguage(message, effectivePreferredLang);
  const lower = (message || '').toLowerCase();

  const machines = await db.collection('machines').find({}).sort({ created_at: 1 }).toArray();
  const templates = await db.collection('diagnostic_templates').find({}).sort({ created_at: 1 }).toArray();

  const mentionedMachine = findMachineInText(message, machines);
  const activeMachine =
    mentionedMachine ||
    (activeContext.machineId ? machines.find((m) => m._id === activeContext.machineId) : null);

  const mentionedTemplate = findTemplateInText(message, templates);
  const activeTemplate =
    mentionedTemplate ||
    (activeContext.templateId ? templates.find((t) => t._id === activeContext.templateId) : null);

  const isFixIntent = FIX_INTENT_KEYWORDS.some((kw) => lower.includes(kw));
  const isHistoryIntent = HISTORY_INTENT_KEYWORDS.some((kw) => lower.includes(kw));

  logger.info('ENGINE', 'Processed chat message', {
    userId: user.id,
    detectedLang: lang,
    preferredLang: user.preferred_lang,
    matchedMachine: activeMachine?.name || null,
    matchedTemplate: activeTemplate?.code || null,
    isFixIntent,
    isHistoryIntent,
    messagePreview: (message || '').slice(0, 80),
  });

  // 0A. Direct UI Navigation commands
  if (/(open|show|go to|kholo|dikhao|کھولیں|دکھائیں).*(machines|مشینیں)/i.test(message) && !activeMachine) {
    const reply =
      lang === 'ur'
        ? 'مشینوں کا صفحہ کھول دیا گیا ہے۔'
        : lang === 'roman_ur'
        ? 'Machines wala page khol diya hai.'
        : 'Opening the Machines page.';
    return { lang, reply, metadata: { type: 'ai_reply', uiActions: [{ action: 'open_machines' }] } };
  }
  if (/(open|show|go to|kholo|dikhao|کھولیں|دکھائیں).*(steps|checklist|سٹیپس|چیک لسٹ)/i.test(message)) {
    if (activeMachine) {
      const reply =
        lang === 'ur'
          ? `**${activeMachine.name}** کی چیک لسٹ کھول دی گئی ہے۔`
          : lang === 'roman_ur'
          ? `**${activeMachine.name}** ki checklist khol di hai.`
          : `Opening the checklist for **${activeMachine.name}**.`;
      return {
        lang,
        reply,
        metadata: {
          type: 'ai_reply',
          machineId: activeMachine._id,
          uiActions: [{ action: 'open_machine_checklist', machineId: activeMachine._id }],
        },
      };
    }
    const reply =
      lang === 'ur'
        ? 'سٹیپس لسٹ کھول دی گئی ہے۔'
        : lang === 'roman_ur'
        ? 'Steps list khol di hai.'
        : 'Opening the Steps List page.';
    return { lang, reply, metadata: { type: 'ai_reply', uiActions: [{ action: 'open_steps' }] } };
  }

  // 0B. Creating a new machine via voice/text (English, Roman Urdu, Urdu)
  const newMachinePatterns = [
    /(?:نئی\s*مشین|نیو\s*مشین).*?(?:نام\s*(?:ہے)?)\s+([^\s،,.]+(?:\s+[^\s،,.]+)?)/i,
    /(?:nayi|nai|new)\s+machine.*?(?:naam|name|named|called)\s+(?:hai\s+)?([a-z0-9\-_]+(?:\s+[a-z0-9\-_]+)?)/i,
    /(?:add|create|register)\s+(?:a\s+)?(?:new\s+)?machine\s+(?:named\s+|called\s+)?([a-z0-9\-_]+(?:\s+[a-z0-9\-_]+)?)/i,
  ];

  for (const rx of newMachinePatterns) {
    const match = message.match(rx);
    if (match && match[1]) {
      const rawName = match[1]
        .replace(/\b(aur|and|hai|is|mein|in|ka|ki|ke|اور|ہے|میں)\b.*$/i, '')
        .trim()
        .slice(0, 60);
      if (rawName) {
        const existingM = machines.find((m) => m.name.toLowerCase() === rawName.toLowerCase());
        let savedMachine = existingM;
        if (!savedMachine) {
          savedMachine = {
            _id: `machine_${crypto.randomUUID()}`,
            name: rawName,
            model: '',
            location: '',
            aliases: rawName.toLowerCase(),
            notes: message.trim().slice(0, 400),
            created_by: user.id,
            created_at: new Date(),
          };
          await db.collection('machines').insertOne(savedMachine);
        }

        // If the message also describes a problem/fix, log it immediately on the new machine!
        const hasExtraDetail = message.trim().length > rawName.length + 28;
        if (hasExtraDetail) {
          const logId = `log_${crypto.randomUUID()}`;
          await db.collection('repair_logs').insertOne({
            _id: logId,
            machine_id: savedMachine._id,
            template_id: activeTemplate ? activeTemplate._id : null,
            root_cause_step_id: null,
            symptom_text: message.trim().slice(0, 140),
            root_cause_text: isFixIntent ? 'Fixed / Logged via voice' : 'Reported issue',
            fix_applied: message.trim(),
            steps_checked: [],
            reported_by: user.id,
            language: lang,
            created_at: new Date(),
          });
        }

        const reply =
          lang === 'ur'
            ? `✅ نئی مشین **${savedMachine.name}** محفوظ ہو گئی ہے!${hasExtraDetail ? '\nآپ کی بتائی گئی تفصیل بھی اس کی ہسٹری میں درج کر دی گئی ہے۔' : ''}`
            : lang === 'roman_ur'
            ? `✅ Nayi machine **${savedMachine.name}** save ho gayi hai!${hasExtraDetail ? '\nAap ki batayi hui detail bhi is ki history mein save kar di gayi hai.' : ''}`
            : `✅ New machine **${savedMachine.name}** has been saved!${hasExtraDetail ? '\nYour reported issue/details have also been logged in its history.' : ''}`;

        return {
          lang,
          reply,
          metadata: {
            type: 'repair_saved',
            machineId: savedMachine._id,
            refreshMachines: true,
          },
        };
      }
    }
  }

  // Helper map of stepId -> step doc
  const stepMap = new Map();
  for (const t of templates) {
    for (const s of t.steps || []) {
      stepMap.set(s.id, { ...s, template_id: t._id });
    }
  }

  // 1. History inquiry
  if (isHistoryIntent && activeMachine && !mentionedTemplate) {
    const logs = await db
      .collection('repair_logs')
      .find({ machine_id: activeMachine._id })
      .sort({ created_at: -1 })
      .limit(5)
      .toArray();

    if (logs.length === 0) {
      const reply =
        lang === 'ur'
          ? `مشین **${activeMachine.name}** کی ابھی تک کوئی پرانی مرمت کی ہسٹری موجود نہیں ہے۔`
          : lang === 'roman_ur'
          ? `Machine **${activeMachine.name}** ki abhi tak koi purani repair history nahi mili.`
          : `No past repair history recorded yet for **${activeMachine.name}**.`;
      return { lang, reply, metadata: { type: 'history', machineId: activeMachine._id, logs: [] } };
    }

    const lines = logs.map((l, idx) => {
      const st = stepMap.get(l.root_cause_step_id);
      const cause = st ? getStepText(st, lang).title : l.root_cause_text;
      const when = formatRelativeDays(l.created_at, lang);
      return `${idx + 1}. **${cause}** (${when}) — ${l.fix_applied}`;
    });

    const header =
      lang === 'ur'
        ? `مشین **${activeMachine.name}** کی حالیہ ہسٹری:`
        : lang === 'roman_ur'
        ? `Machine **${activeMachine.name}** ki haaliya repair history:`
        : `Recent repair history for **${activeMachine.name}**:`;

    return {
      lang,
      reply: `${header}\n\n${lines.join('\n')}`,
      metadata: { type: 'history', machineId: activeMachine._id },
    };
  }

  // 2. Logging a fix / root cause via chat or voice
  if (isFixIntent && activeMachine) {
    let matchedStep = null;
    if (activeTemplate) {
      matchedStep = findMatchingStepInText(message, activeTemplate.steps || []);
    } else {
      matchedStep = findMatchingStepInText(message, Array.from(stepMap.values()));
    }

    const templateId = activeTemplate ? activeTemplate._id : matchedStep ? matchedStep.template_id : null;
    const tpl = templateId ? templates.find((t) => t._id === templateId) : null;
    const rootCauseText = matchedStep
      ? getStepText(matchedStep, lang).title
      : lang === 'ur'
      ? 'تکنیکی خرابی'
      : lang === 'roman_ur'
      ? 'Fault resolved'
      : 'Fault resolved';

    const symptomText = tpl ? getTemplateTitle(tpl, lang) : activeContext.symptomText || 'General Repair';
    const logId = `log_${crypto.randomUUID()}`;

    await db.collection('repair_logs').insertOne({
      _id: logId,
      machine_id: activeMachine._id,
      template_id: templateId,
      root_cause_step_id: matchedStep ? matchedStep.id : null,
      symptom_text: symptomText,
      root_cause_text: rootCauseText,
      fix_applied: message.trim(),
      steps_checked: [],
      reported_by: user.id,
      language: lang,
      created_at: new Date(),
    });

    const reply =
      lang === 'ur'
        ? `زبردست! **${activeMachine.name}** کی مرمت محفوظ ہو گئی ہے۔\n• **اصل خرابی:** ${rootCauseText}\n• **تفصیل:** ${message.trim()}\n\nاگلی بار جب **${activeMachine.name}** میں یہی مسئلہ آئے گا تو میں سب سے پہلے یہی سٹیپ بتاؤں گا۔`
        : lang === 'roman_ur'
        ? `Shabash! **${activeMachine.name}** ki repair save ho gayi hai.\n• **Asal Masla:** ${rootCauseText}\n• **Detail:** ${message.trim()}\n\nAgli baar jab **${activeMachine.name}** par yahi masla aayega, main sab se pehle yahi step check karne ko kahunga.`
        : `Saved! Repair logged for **${activeMachine.name}**.\n• **Root Cause:** ${rootCauseText}\n• **Fix:** ${message.trim()}\n\nNext time **${activeMachine.name}** has this issue, this step will be prioritized first.`;

    return {
      lang,
      reply,
      metadata: {
        type: 'repair_saved',
        repairLogId: logId,
        machineId: activeMachine._id,
        templateId,
      },
    };
  }

  // 3. Starting / continuing a diagnosis when machine + symptom are known
  if (activeMachine && activeTemplate) {
    const { steps, topStep, repeatWarning } = await getPrioritizedSteps(
      activeMachine._id,
      activeTemplate._id,
      lang
    );
    const tplTitle = getTemplateTitle(activeTemplate, lang);

    let reply = '';
    if (topStep && topStep.machineFaultCount > 0) {
      if (lang === 'ur') {
        reply = `**${activeMachine.name}** — ${tplTitle}\nپچھلی بار (${topStep.lastSeenRelative}) اس مشین میں **${topStep.title}** کی خرابی نکلی تھی (اب تک **${topStep.machineFaultCount} بار**). پہلے یہی چیک کریں!`;
        if (repeatWarning) {
          reply += `\n⚠️ **بار بار خرابی کا الرٹ:** یہ پرزہ ${topStep.machineFaultCount} بار خراب ہو چکا ہے — وولٹیج یا بنیادی وجہ بھی ضرور چیک کریں۔`;
        }
      } else if (lang === 'roman_ur') {
        reply = `**${activeMachine.name}** — ${tplTitle}\nPichli baar (${topStep.lastSeenRelative}) is machine par **${topStep.title}** ka masla nikla tha (ab tak **${topStep.machineFaultCount} baar**). Pehle yahi check karein!`;
        if (repeatWarning) {
          reply += `\n⚠️ **Repeat Failure Alert:** Ye part ${topStep.machineFaultCount} baar kharab ho chuka hai — voltage ya overheating ki bunyadi wajah bhi check karein.`;
        }
      } else {
        reply = `**${activeMachine.name}** — ${tplTitle}\nLast time (${topStep.lastSeenRelative}) on this machine, the root cause was **${topStep.title}** (**${topStep.machineFaultCount}×** previously). Check this first!`;
        if (repeatWarning) {
          reply += `\n⚠️ **Repeat Failure Alert:** This part has failed ${topStep.machineFaultCount} times on ${activeMachine.name} — inspect underlying causes like voltage spikes or overheating.`;
        }
      }
    } else {
      if (lang === 'ur') {
        reply = `**${activeMachine.name}** — ${tplTitle}\nاس مشین پر اس مسئلے کی پرانی ہسٹری نہیں ملی۔ نیچے دیے گئے سٹیپس ترتیب سے چیک کریں:`;
      } else if (lang === 'roman_ur') {
        reply = `**${activeMachine.name}** — ${tplTitle}\nIs machine par is maslay ki purani history nahi mili. Neeche diye gaye steps tarteeb se check karein:`;
      } else {
        reply = `**${activeMachine.name}** — ${tplTitle}\nNo prior history for this issue on ${activeMachine.name}. Follow the diagnostic steps below:`;
      }
    }

    return {
      lang,
      reply,
      metadata: {
        type: 'diagnostic_card',
        machineId: activeMachine._id,
        machineName: activeMachine.name,
        machineLocation: activeMachine.location,
        templateId: activeTemplate._id,
        templateTitle: tplTitle,
        repeatWarning,
        steps,
      },
    };
  }

  // 4. Machine known, symptom not clear
  if (activeMachine && !activeTemplate) {
    const reply =
      lang === 'ur'
        ? `ٹھیک ہے، مشین **${activeMachine.name}** منتخب ہو گئی ہے۔ اس میں کیا مسئلہ آ رہا ہے؟`
        : lang === 'roman_ur'
        ? `Theek hai, machine **${activeMachine.name}** select ho gayi hai. Is mein kya masla aa raha hai?`
        : `Got it — **${activeMachine.name}** selected. What problem is it having?`;

    return {
      lang,
      reply,
      metadata: {
        type: 'ask_symptom',
        machineId: activeMachine._id,
        machineName: activeMachine.name,
        templates: templates.map((t) => ({ id: t._id, title: getTemplateTitle(t, lang) })),
      },
    };
  }

  // 5. Symptom known, machine not specified
  if (!activeMachine && activeTemplate) {
    const tplTitle = getTemplateTitle(activeTemplate, lang);
    const reply =
      lang === 'ur'
        ? `مسئلہ سمجھ آ گیا (**${tplTitle}**)۔ یہ کس مشین میں آ رہا ہے؟ نیچے سے مشین منتخب کریں یا نام لکھیں:`
        : lang === 'roman_ur'
        ? `Masla samajh aa gaya (**${tplTitle}**). Ye kis machine mein aa raha hai? Neeche se machine select karein ya naam likhein:`
        : `Understood (**${tplTitle}**). Which machine is having this issue? Pick one below or type its name:`;

    return {
      lang,
      reply,
      metadata: {
        type: 'ask_machine',
        templateId: activeTemplate._id,
        templateTitle: tplTitle,
        machines: machines.slice(0, 8).map((m) => ({ id: m._id, name: m.name, location: m.location })),
      },
    };
  }

  // 6. General greeting / guidance
  const reply =
    lang === 'ur'
      ? `السلام علیکم! میں آپ کا سمارٹ مشین ڈائیگناسٹک اسسٹنٹ ہوں۔\nمشین کا نام اور مسئلہ بول کر یا لکھ کر بتائیں، مثلاً:\n• **"ABC مشین کا پنکھا نہیں چل رہا"**\n• **"ABC کی ہسٹری دکھائیں"**`
      : lang === 'roman_ur'
      ? `Assalam-o-Alaikum! Main aap ka smart machine diagnostic assistant hoon.\nMachine ka naam aur masla bol kar ya likh kar batayein, maslan:\n• **"ABC machine ka fan nahi chal raha"**\n• **"ABC ki history dikhao"**`
      : `Hello! I'm your smart machine diagnostic assistant.\nTell me the machine name and symptom (by typing or voice), for example:\n• **"ABC machine fan is not working"**\n• **"Show history for ABC"**`;

  return {
    lang,
    reply,
    metadata: {
      type: 'greeting',
      machines: machines.slice(0, 6).map((m) => ({ id: m._id, name: m.name, location: m.location })),
    },
  };
}
