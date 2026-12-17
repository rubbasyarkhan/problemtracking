import crypto from 'node:crypto';
import { getDb } from './db.js';
import {
  detectLanguage,
  findMachineInText,
  findTemplateInText,
  findMatchingStepInText,
  getPrioritizedSteps,
  getStepText,
  getTemplateTitle,
} from './diagnosticEngine.js';
import { logger } from './logger.js';
import {
  translateFieldsToTrilingual,
  ensureDocTrilingual,
  pickLocalizedField,
} from './translator.js';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

const TOOL_DECLARATIONS = [
  {
    name: 'create_machine',
    description:
      'Create a new machine in the database when the user mentions a new machine that does not exist yet.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Machine name (e.g. Bottle, ABC, Compressor-2)' },
        model: { type: 'STRING', description: 'Optional machine type or model' },
        location: { type: 'STRING', description: 'Optional workshop location (e.g. Hall 2, Basement)' },
        aliases: { type: 'STRING', description: 'Optional comma-separated nicknames or Urdu/Roman Urdu names' },
        notes: { type: 'STRING', description: 'Optional notes about the machine' },
      },
      required: ['name'],
    },
  },
  {
    name: 'delete_machine',
    description: 'Delete a machine by name or ID when the user explicitly asks to remove/delete it.',
    parameters: {
      type: 'OBJECT',
      properties: {
        machine_name: { type: 'STRING', description: 'Name or ID of the machine to delete' },
      },
      required: ['machine_name'],
    },
  },
  {
    name: 'create_problem_checklist',
    description:
      'Create a new diagnostic problem checklist with ordered troubleshooting steps when the user describes a new type of machine issue.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title_en: { type: 'STRING', description: 'Problem title in English' },
        title_roman_ur: { type: 'STRING', description: 'Problem title in Roman Urdu' },
        title_ur: { type: 'STRING', description: 'Problem title in Urdu script' },
        title_ja: { type: 'STRING', description: 'Problem title in Japanese' },
        keywords: { type: 'STRING', description: 'Comma-separated search keywords in English, Roman Urdu, Urdu, and Japanese' },
        steps: {
          type: 'ARRAY',
          description: 'Ordered diagnostic steps to check for this problem',
          items: {
            type: 'OBJECT',
            properties: {
              title_en: { type: 'STRING' },
              title_roman_ur: { type: 'STRING' },
              title_ur: { type: 'STRING' },
              title_ja: { type: 'STRING' },
            },
            required: ['title_en'],
          },
        },
      },
      required: ['title_en', 'steps'],
    },
  },
  {
    name: 'start_diagnosis',
    description:
      'Start a prioritized diagnostic checklist for a machine and problem, automatically putting past root causes at Step #1.',
    parameters: {
      type: 'OBJECT',
      properties: {
        machine_name: { type: 'STRING', description: 'Machine name (e.g. ABC, Bottle)' },
        problem_description: { type: 'STRING', description: 'Symptom or problem description' },
      },
      required: ['machine_name', 'problem_description'],
    },
  },
  {
    name: 'log_repair',
    description:
      'Register a machine repair OR an open/in-progress/pending machine issue with all diagnostic steps checked so far, optional root cause, and fix/progress note. Automatically creates the machine and/or problem checklist if they do not exist yet. Call this SEPARATELY for EACH machine if the user mentions multiple machines.',
    parameters: {
      type: 'OBJECT',
      properties: {
        machine_name: { type: 'STRING', description: 'Name of the machine or table (e.g. Table 9, Table 11, Table 37, Laptop Table R7, ABC)' },
        location: { type: 'STRING', description: 'Workshop/office location if mentioned (e.g. Office B, Zameer Solution, Main Hall)' },
        problem_title: { type: 'STRING', description: 'Short problem/symptom title (e.g. LCD not working, 3rd screen issue, Speakers not working)' },
        status: {
          type: 'STRING',
          description: 'Status of the issue: "resolved" if fixed, "in_progress" if technician is still checking or will re-check later, or "open" if just reported and not started yet.',
        },
        steps_checked: {
          type: 'ARRAY',
          description: 'List of steps the technician checked so far (e.g. ["Checked power - OK", "Checked HDMI cable - OK", "Power cycled - still not working"])',
          items: { type: 'STRING' },
        },
        root_cause: { type: 'STRING', description: 'The faulty part/cause if known (optional for open/in_progress issues)' },
        fix_applied: { type: 'STRING', description: 'What fixed it, OR current progress/next step if still in_progress/open' },
      },
      required: ['machine_name', 'problem_title'],
    },
  },
  {
    name: 'get_machine_history',
    description: 'Fetch past repair logs and recurring faults for a specific machine.',
    parameters: {
      type: 'OBJECT',
      properties: {
        machine_name: { type: 'STRING', description: 'Name of the machine' },
      },
      required: ['machine_name'],
    },
  },
  {
    name: 'control_website',
    description:
      'Control the RepairIQ website UI directly: navigate to pages, open a machine To-Do checklist, open a machine history modal, open modals, or switch language.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          description:
            'One of: open_machines, open_steps, open_home, open_machine_checklist, open_machine_history, open_add_machine_modal, open_add_problem_modal, open_logs, switch_language',
        },
        machine_name: {
          type: 'STRING',
          description: 'Required for open_machine_checklist and open_machine_history',
        },
        language: {
          type: 'STRING',
          description: 'Required for switch_language: auto, en, roman_ur, ur, or ja',
        },
      },
      required: ['action'],
    },
  },
];

async function findOrCreateMachine(db, userId, { name, model = '', location = '', aliases = '', notes = '' }) {
  const machines = await db.collection('machines').find({}).toArray();
  const existing =
    findMachineInText(name, machines) ||
    machines.find((m) => m.name.toLowerCase() === String(name).trim().toLowerCase());
  if (existing) {
    return { machine: existing, created: false };
  }

  const i18n = await translateFieldsToTrilingual({
    name: String(name).trim().slice(0, 100),
    model: String(model || '').trim().slice(0, 100),
    location: String(location || '').trim().slice(0, 100),
    notes: String(notes || '').trim().slice(0, 500),
  });

  const combinedAliases = [
    aliases,
    i18n.en.name,
    i18n.roman_ur.name,
    i18n.ur.name,
    i18n.ja?.name,
  ]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(', ');

  const doc = {
    _id: `machine_${crypto.randomUUID()}`,
    name: String(name).trim().slice(0, 100),
    model: String(model || '').trim().slice(0, 100),
    location: String(location || '').trim().slice(0, 100),
    aliases: combinedAliases.slice(0, 320),
    notes: String(notes || '').trim().slice(0, 500),
    i18n,
    created_by: userId,
    created_at: new Date(),
  };
  await db.collection('machines').insertOne(doc);
  logger.info('AI', 'Created multilingual machine via AI tool', { machineId: doc._id, name: doc.name });
  return { machine: doc, created: true };
}

async function executeToolCall(name, args, user, lang, sideEffects) {
  const db = await getDb();

  if (name === 'create_machine') {
    const { machine, created } = await findOrCreateMachine(db, user.id, args);
    sideEffects.refreshMachines = true;
    sideEffects.activeMachineId = machine._id;
    return {
      ok: true,
      created,
      machine: {
        id: machine._id,
        name: pickLocalizedField(machine, 'name', lang, machine.name),
        location: pickLocalizedField(machine, 'location', lang, machine.location),
        model: pickLocalizedField(machine, 'model', lang, machine.model),
      },
    };
  }

  if (name === 'delete_machine') {
    const machines = await db.collection('machines').find({}).toArray();
    const target =
      findMachineInText(args.machine_name, machines) ||
      machines.find((m) => m._id === args.machine_name);
    if (!target) return { ok: false, error: `Machine "${args.machine_name}" not found.` };
    await db.collection('machines').deleteOne({ _id: target._id });
    await db.collection('repair_logs').deleteMany({ machine_id: target._id });
    sideEffects.refreshMachines = true;
    return { ok: true, deleted: target.name };
  }

  if (name === 'create_problem_checklist') {
    const rawTitle = String(args.title_en || '').trim().slice(0, 120);
    const rawSteps = (Array.isArray(args.steps) ? args.steps : []).map((s) =>
      String(s.title_en || '').trim().slice(0, 160)
    );
    const tr = await translateFieldsToTrilingual({ title: rawTitle, steps: rawSteps });
    const code =
      (tr.en.title || rawTitle).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') +
      '_' +
      Date.now().toString(36);
    const steps = rawSteps.map((s, idx) => ({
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
      title_en: tr.en.title || rawTitle,
      title_roman_ur: tr.roman_ur.title || rawTitle,
      title_ur: tr.ur.title || rawTitle,
      title_ja: tr.ja?.title || rawTitle,
      keywords: [args.keywords, tr.en.title, tr.roman_ur.title, tr.ur.title, tr.ja?.title].filter(Boolean).join(', ').slice(0, 400),
      steps,
      i18n: tr,
      created_at: new Date(),
    };
    await db.collection('diagnostic_templates').insertOne(doc);
    sideEffects.refreshTemplates = true;
    return { ok: true, templateId: doc._id, title: getTemplateTitle(doc, lang), stepCount: steps.length };
  }

  if (name === 'start_diagnosis') {
    const machines = await db.collection('machines').find({}).toArray();
    const templates = await db.collection('diagnostic_templates').find({}).toArray();
    const machine = findMachineInText(args.machine_name, machines);
    if (!machine) return { ok: false, error: `Machine "${args.machine_name}" not found.` };

    const template = findTemplateInText(args.problem_description, templates) || templates[0];
    if (!template) return { ok: false, error: 'No diagnostic checklists found.' };

    const { steps, topStep, repeatWarning } = await getPrioritizedSteps(machine._id, template._id, lang);
    sideEffects.diagnosticCard = {
      type: 'diagnostic_card',
      machineId: machine._id,
      machineName: pickLocalizedField(machine, 'name', lang, machine.name),
      machineLocation: pickLocalizedField(machine, 'location', lang, machine.location),
      templateId: template._id,
      templateTitle: getTemplateTitle(template, lang),
      repeatWarning,
      steps,
    };
    sideEffects.activeMachineId = machine._id;
    sideEffects.activeTemplateId = template._id;
    return {
      ok: true,
      machine: pickLocalizedField(machine, 'name', lang, machine.name),
      problem: getTemplateTitle(template, lang),
      repeatWarning,
      topStep: topStep ? { title: topStep.title, pastFaults: topStep.machineFaultCount } : null,
      stepsCount: steps.length,
    };
  }

  if (name === 'log_repair') {
    const { machine, created: machineCreated } = await findOrCreateMachine(db, user.id, {
      name: args.machine_name,
      location: args.location || '',
    });

    const templates = await db.collection('diagnostic_templates').find({}).toArray();
    let template = findTemplateInText(args.problem_title, templates);
    let rootCauseStep = null;

    const checkedList = Array.isArray(args.steps_checked) ? args.steps_checked.map((s) => String(s || '').trim()).filter(Boolean) : [];

    // Translate problem, root cause, fix, and checked steps into all 3 languages in ONE call!
    const repairI18n = await translateFieldsToTrilingual({
      symptom_text: String(args.problem_title || '').trim(),
      root_cause_text: String(args.root_cause || '').trim(),
      fix_applied: String(args.fix_applied || '').trim(),
      steps_checked: checkedList,
    });

    if (!template) {
      const uniqueEn = [];
      const uniqueRoman = [];
      const uniqueUr = [];
      const uniqueJa = [];
      const seen = new Set();

      const totalSteps = checkedList.length + 1;
      for (let i = 0; i < totalSteps; i++) {
        const isRoot = i === checkedList.length;
        const sEn = isRoot ? repairI18n.en.root_cause_text : repairI18n.en.steps_checked?.[i] || checkedList[i];
        const sRom = isRoot ? repairI18n.roman_ur.root_cause_text : repairI18n.roman_ur.steps_checked?.[i] || checkedList[i];
        const sUr = isRoot ? repairI18n.ur.root_cause_text : repairI18n.ur.steps_checked?.[i] || checkedList[i];
        const sJa = isRoot ? repairI18n.ja?.root_cause_text : repairI18n.ja?.steps_checked?.[i] || checkedList[i];
        const key = String(sEn || '').trim().toLowerCase();
        if (key && !seen.has(key)) {
          seen.add(key);
          uniqueEn.push(sEn);
          uniqueRoman.push(sRom || sEn);
          uniqueUr.push(sUr || sEn);
          uniqueJa.push(sJa || sEn);
        }
      }

      const stepDocs = uniqueEn.map((s, idx) => ({
        id: `step_${crypto.randomUUID()}`,
        step_order: idx + 1,
        title_en: s,
        title_roman_ur: uniqueRoman[idx],
        title_ur: uniqueUr[idx],
        title_ja: uniqueJa[idx],
        instruction_en: '',
        instruction_roman_ur: '',
        instruction_ur: '',
        instruction_ja: '',
        keywords: [s, uniqueRoman[idx], uniqueUr[idx], uniqueJa[idx]].join(', ').toLowerCase(),
      }));

      const code =
        String(repairI18n.en.symptom_text || 'custom_issue')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '') +
        '_' +
        Date.now().toString(36);

      template = {
        _id: `tpl_${crypto.randomUUID()}`,
        code,
        title_en: repairI18n.en.symptom_text.slice(0, 120),
        title_roman_ur: repairI18n.roman_ur.symptom_text.slice(0, 120),
        title_ur: repairI18n.ur.symptom_text.slice(0, 120),
        title_ja: (repairI18n.ja?.symptom_text || repairI18n.en.symptom_text).slice(0, 120),
        keywords: [
          repairI18n.en.symptom_text,
          repairI18n.roman_ur.symptom_text,
          repairI18n.ur.symptom_text,
          repairI18n.ja?.symptom_text,
          repairI18n.en.root_cause_text,
        ]
          .filter(Boolean)
          .join(', ')
          .toLowerCase()
          .slice(0, 400),
        steps: stepDocs,
        i18n: {
          en: { title: repairI18n.en.symptom_text },
          roman_ur: { title: repairI18n.roman_ur.symptom_text },
          ur: { title: repairI18n.ur.symptom_text },
          ja: { title: repairI18n.ja?.symptom_text || repairI18n.en.symptom_text },
        },
        created_at: new Date(),
      };
      await db.collection('diagnostic_templates').insertOne(template);
      rootCauseStep = stepDocs[stepDocs.length - 1] || null;
      sideEffects.refreshTemplates = true;
    } else {
      rootCauseStep = findMatchingStepInText(args.root_cause, template.steps || []);
      if (!rootCauseStep && args.root_cause) {
        const newStep = {
          id: `step_${crypto.randomUUID()}`,
          step_order: (template.steps || []).length + 1,
          title_en: repairI18n.en.root_cause_text.slice(0, 160),
          title_roman_ur: repairI18n.roman_ur.root_cause_text.slice(0, 160),
          title_ur: repairI18n.ur.root_cause_text.slice(0, 160),
          title_ja: (repairI18n.ja?.root_cause_text || repairI18n.en.root_cause_text).slice(0, 160),
          instruction_en: '',
          instruction_roman_ur: '',
          instruction_ur: '',
          instruction_ja: '',
          keywords: [
            repairI18n.en.root_cause_text,
            repairI18n.roman_ur.root_cause_text,
            repairI18n.ur.root_cause_text,
            repairI18n.ja?.root_cause_text,
          ]
            .filter(Boolean)
            .join(', ')
            .toLowerCase(),
        };
        await db
          .collection('diagnostic_templates')
          .updateOne({ _id: template._id }, { $push: { steps: newStep } });
        rootCauseStep = newStep;
        sideEffects.refreshTemplates = true;
      }
    }

    const rawStatus = String(args.status || '').trim().toLowerCase();
    const status = ['open', 'in_progress', 'resolved'].includes(rawStatus)
      ? rawStatus
      : args.fix_applied
      ? 'resolved'
      : 'in_progress';

    const logId = `log_${crypto.randomUUID()}`;
    await db.collection('repair_logs').insertOne({
      _id: logId,
      machine_id: machine._id,
      template_id: template ? template._id : null,
      root_cause_step_id: rootCauseStep ? rootCauseStep.id : null,
      status,
      symptom_text: repairI18n.en.symptom_text,
      root_cause_text:
        rootCauseStep
          ? rootCauseStep.title_en
          : repairI18n.en.root_cause_text || (status === 'resolved' ? 'Resolved' : 'Under investigation'),
      fix_applied:
        repairI18n.en.fix_applied || (status === 'resolved' ? 'Fixed' : 'In progress — pending follow-up'),
      steps_checked: checkedList.map((s) => ({ step: s, status: 'checked' })),
      i18n: repairI18n,
      reported_by: user.id,
      language: lang,
      created_at: new Date(),
    });

    sideEffects.refreshMachines = true;
    sideEffects.activeMachineId = machine._id;
    sideEffects.activeTemplateId = template ? template._id : null;
    sideEffects.repairSaved = {
      repairLogId: logId,
      machineId: machine._id,
      machineName: pickLocalizedField(machine, 'name', lang, machine.name),
      status,
    };

    logger.info('AI', 'Multilingual issue/repair logged via AI tool', {
      logId,
      machine: machine.name,
      status,
      machineCreated,
      stepsCheckedCount: checkedList.length,
    });

    return {
      ok: true,
      repairLogId: logId,
      machineName: pickLocalizedField(machine, 'name', lang, machine.name),
      location: pickLocalizedField(machine, 'location', lang, machine.location || ''),
      status,
      machineCreated,
      stepsCheckedRecorded: checkedList.length,
      rootCause: repairI18n[lang]?.root_cause_text || args.root_cause || (status === 'resolved' ? 'Resolved' : 'Under investigation'),
      fixApplied: repairI18n[lang]?.fix_applied || args.fix_applied || '',
    };
  }

  if (name === 'get_machine_history') {
    const machines = await db.collection('machines').find({}).toArray();
    const machine = findMachineInText(args.machine_name, machines);
    if (!machine) return { ok: false, error: `Machine "${args.machine_name}" not found.` };

    // Always update activeMachineId so follow-up questions reference THIS machine!
    sideEffects.activeMachineId = machine._id;

    const logsCol = db.collection('repair_logs');
    const rawLogs = await logsCol
      .find({ machine_id: machine._id })
      .sort({ created_at: -1 })
      .limit(15)
      .toArray();

    // Ensure every log has multilingual i18n translations (auto-backfills legacy records!)
    const logs = await Promise.all(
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

    const formattedLogs = logs.map((l) => ({
      date: l.created_at instanceof Date ? l.created_at.toISOString().slice(0, 10) : String(l.created_at || '').slice(0, 10),
      status: l.status || 'resolved',
      problem: pickLocalizedField(l, 'symptom_text', lang, l.symptom_text || 'Machine Issue'),
      root_cause: pickLocalizedField(l, 'root_cause_text', lang, l.root_cause_text || 'Resolved'),
      fix: pickLocalizedField(l, 'fix_applied', lang, l.fix_applied || ''),
      steps_checked: Array.isArray(l.i18n?.[lang]?.steps_checked)
        ? l.i18n[lang].steps_checked
        : Array.isArray(l.steps_checked)
        ? l.steps_checked.map((s) => (typeof s === 'string' ? s : s.step || '')).filter(Boolean)
        : [],
    }));

    sideEffects.historyAccordion = {
      machineId: machine._id,
      machineName: pickLocalizedField(machine, 'name', lang, machine.name),
      machineLocation: pickLocalizedField(machine, 'location', lang, machine.location),
      items: formattedLogs,
    };

    return {
      ok: true,
      machine: pickLocalizedField(machine, 'name', lang, machine.name),
      location: pickLocalizedField(machine, 'location', lang, machine.location || ''),
      totalLogs: formattedLogs.length,
      logs: formattedLogs,
    };
  }

  if (name === 'control_website') {
    const action = String(args.action || '');
    let machineId = null;
    if (args.machine_name) {
      const machines = await db.collection('machines').find({}).toArray();
      const m = findMachineInText(args.machine_name, machines);
      if (m) machineId = m._id;
    }
    sideEffects.uiActions.push({
      action,
      machineId,
      machineName: args.machine_name || null,
      language: args.language || null,
    });
    return { ok: true, executedUiAction: action, machineId };
  }

  return { ok: false, error: `Unknown tool: ${name}` };
}

export async function runAiAssistant(user, message, activeContext = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null; // Caller will fall back to smart local parser
  }

  const db = await getDb();
  const effectivePreferredLang = activeContext.preferredLang || user.preferred_lang || 'auto';
  const lang = detectLanguage(message, effectivePreferredLang);

  const [machines, templates, recentMsgs, openLogs] = await Promise.all([
    db.collection('machines').find({}).sort({ created_at: 1 }).toArray(),
    db.collection('diagnostic_templates').find({}).sort({ created_at: 1 }).toArray(),
    db
      .collection('chat_messages')
      .find({ user_id: user.id })
      .sort({ created_at: -1 })
      .limit(16)
      .toArray(),
    db
      .collection('repair_logs')
      .find({ status: { $in: ['open', 'in_progress'] } })
      .sort({ created_at: -1 })
      .limit(20)
      .toArray(),
  ]);

  const machineById = new Map(machines.map((m) => [m._id, m]));

  const machineSummary = machines
    .map((m) => `- ${m.name} (location: ${m.location || 'N/A'}, model: ${m.model || 'N/A'}, aliases: ${m.aliases || 'none'})`)
    .join('\n');

  const openIssuesSummary = openLogs
    .map((l) => {
      const m = machineById.get(l.machine_id);
      const mName = m ? m.name : l.machine_id;
      const mLoc = m?.location ? ` @ ${m.location}` : '';
      return `- [${l.status}] ${mName}${mLoc}: ${l.symptom_text} | Progress: ${l.fix_applied || 'Pending'}`;
    })
    .join('\n');

  const templateSummary = templates
    .map((t) => `- ${t.title_en} / ${t.title_roman_ur} / ${t.title_ur} / ${t.title_ja || ''} (steps: ${(t.steps || []).map((s) => s.title_en).join(' -> ')})`)
    .join('\n');

  const langInstruction =
    lang === 'ja'
      ? 'Reply strictly in natural, polite Japanese (日本語).'
      : lang === 'ur'
      ? 'Reply strictly in natural Urdu script (اردو).'
      : lang === 'roman_ur'
      ? 'Reply strictly in natural, friendly Roman Urdu using ONLY standard Latin A-Z letters (never mix Hindi, Gujarati, Arabic, or Urdu script characters).'
      : 'Reply strictly in clear, concise English.';

  const systemInstruction = `You are RepairIQ Voice Assistant. You ONLY control RepairIQ (machines, machine problems, diagnostic checklists, repair logs, past machine history, and RepairIQ pages/language).

STRICT RULES:
1. ${langInstruction}
2. STRICT SCOPE GUARDRAIL: If the user asks for ANYTHING unrelated to RepairIQ machines, repairs, diagnostics, or RepairIQ app navigation (for example: general knowledge, weather, jokes, news, coding, math, stories, personal chat, or external tasks), DO NOT answer it and DO NOT call any tool. Simply reply:
   - In English: "I cannot do this. I only help with RepairIQ machines, repairs, and diagnostics."
   - In Roman Urdu: "Main ye nahi kar sakta. Main sirf RepairIQ machines, repairs aur diagnostics mein madad kar sakta hoon."
   - In Urdu: "میں یہ نہیں کر سکتا۔ میں صرف RepairIQ مشینوں، مرمت اور تشخیص میں مدد کر سکتا ہوں۔"
   - In Japanese: "申し訳ありませんが、これは対応できません。RepairIQの機械、修理、診断のみサポートしています。"
3. ALWAYS execute the matching tool for valid RepairIQ commands—never pretend you saved or opened something without calling the tool!
4. MULTI-MACHINE & PENDING ISSUES RULE (CRITICAL):
   - If the user mentions MULTIPLE machines or tables in one message (for example: Table 9 still pending AND Table 11 fixed, or Table 37 unresolved AND Table R7 fixed), you MUST call \`log_repair\` SEPARATELY for EVERY SINGLE machine mentioned! NEVER skip an unresolved/pending machine!
   - Always include \`location\` (e.g. "Office B", "Zameer Solution") on every machine when mentioned so related machines at the same site can be recalled later.
   - For fixed issues: call \`log_repair\` with \`status: "resolved"\`, \`steps_checked\`, \`root_cause\`, and \`fix_applied\`.
   - For ongoing/pending/unresolved issues (e.g. "abhi check kar raha hoon", "wapsi mein dekhenge", "still not fixed"): call \`log_repair\` with \`status: "in_progress"\` (or \`"open"\`), ALL \`steps_checked\` so far, and put the current progress/next step in \`fix_applied\`.
5. When the user mentions a new machine without a problem yet, call \`create_machine\`.
6. When the user asks about past problems or progress on a machine (e.g. "tell me the problems that were on this machine before", "pehle kya maslay aaye thay", "Table 9 ki progress kya hai"), ALWAYS call \`get_machine_history\` and give a 1-sentence summary (the UI renders the full expandable accordion list automatically!).
7. When the user asks to open a page or switch language, call \`control_website\`.
8. Keep your text reply short (1–3 sentences) because this is a voice-first command overlay, not a long chat.

CURRENT MACHINES IN DATABASE:
${machineSummary || '(none)'}

OPEN / IN-PROGRESS ISSUES:
${openIssuesSummary || '(none)'}

CURRENT DIAGNOSTIC CHECKLISTS:
${templateSummary || '(none)'}

ACTIVE CONTEXT:
${JSON.stringify(activeContext || {})}`;

  const contents = recentMsgs
    .reverse()
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
  contents.push({ role: 'user', parts: [{ text: message }] });

  const sideEffects = {
    uiActions: [],
    diagnosticCard: null,
    historyAccordion: null,
    refreshMachines: false,
    refreshTemplates: false,
    repairSaved: null,
    activeMachineId: activeContext.machineId || null,
    activeTemplateId: activeContext.templateId || null,
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  // Up to 5 tool-calling rounds (supports multi-machine logging in a single voice note)
  for (let round = 0; round < 5; round++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ function_declarations: TOOL_DECLARATIONS }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      logger.error('AI', 'Gemini API error', { status: resp.status, body: errBody.slice(0, 300) });
      return null;
    }

    const data = await resp.json();
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const functionCalls = parts.filter((p) => p.functionCall);

    if (functionCalls.length === 0) {
      const textReply = parts
        .map((p) => p.text || '')
        .join('\n')
        .trim();

      const metadata = sideEffects.diagnosticCard
        ? {
            ...sideEffects.diagnosticCard,
            historyAccordion: sideEffects.historyAccordion,
            uiActions: sideEffects.uiActions,
            refreshMachines: sideEffects.refreshMachines,
            refreshTemplates: sideEffects.refreshTemplates,
          }
        : {
            type: sideEffects.historyAccordion
              ? 'history_accordion'
              : sideEffects.repairSaved
              ? 'repair_saved'
              : 'ai_reply',
            machineId: sideEffects.activeMachineId,
            templateId: sideEffects.activeTemplateId,
            historyAccordion: sideEffects.historyAccordion,
            uiActions: sideEffects.uiActions,
            refreshMachines: sideEffects.refreshMachines,
            refreshTemplates: sideEffects.refreshTemplates,
          };

      return {
        lang,
        reply: textReply || 'Done!',
        metadata,
      };
    }

    // Add model's function-call turn
    contents.push({ role: 'model', parts });

    // Execute every tool call and return results to Gemini
    const responseParts = [];
    for (const fc of functionCalls) {
      const { name, args } = fc.functionCall;
      logger.info('AI', `Executing tool: ${name}`, { args });
      const toolResult = await executeToolCall(name, args || {}, user, lang, sideEffects);
      responseParts.push({
        functionResponse: {
          name,
          response: toolResult,
        },
      });
    }
    contents.push({ role: 'user', parts: responseParts });
  }

  return null;
}

/**
 * Factory-grade noise-resilient speech transcription using Gemini multimodal audio.
 * Filters out loud industrial machinery noise and uses existing workshop machine names
 * as vocabulary hints to avoid mishearing names/parts.
 */
export async function transcribeIndustrialAudio({ audioBase64, mimeType = 'audio/webm', preferredLang = 'auto' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured for Noise-Shield audio transcription.');
  }

  const db = await getDb();
  const machines = await db
    .collection('machines')
    .find({}, { projection: { name: 1, location: 1, aliases: 1 } })
    .limit(50)
    .toArray();

  const knownMachines = machines
    .map((m) => [m.name, m.location, m.aliases].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ');

  const langHint =
    preferredLang === 'ja'
      ? 'The technician is speaking Japanese (日本語). Output the transcript in natural Japanese.'
      : preferredLang === 'ur'
      ? 'The technician is speaking Urdu (اردو). Output the transcript in clean Urdu script.'
      : preferredLang === 'roman_ur'
      ? 'The technician is speaking Urdu/Roman Urdu. Output the transcript in clean Roman Urdu (Latin A-Z script).'
      : preferredLang === 'en'
      ? 'The technician is speaking English. Output the transcript in clean English.'
      : 'Detect the technician language (English, Urdu, Roman Urdu, or Japanese) and transcribe faithfully in that language.';

  const prompt = `You are an industrial workshop speech-to-text specialist working in a LOUD factory environment.

CRITICAL INSTRUCTIONS:
1. IGNORE all background factory/machine noise (motors, fans, compressors, metal clanking, HVAC roar, distant chatter).
2. Transcribe ONLY the clear foreground speech of the technician speaking directly into the microphone.
3. ${langHint}
4. Known workshop machines & locations for accurate spelling: ${knownMachines || '(none yet)'}.
   Common workshop terms: machine, table, fan, motor, capacitor, bearing, belt, breaker, voltage, wiring, sensor, LCD, speaker, CNC, compressor, pump, jammed, overheating, pending, fixed, replaced.
5. NEVER invent or hallucinate words if the audio only contains machine noise or unintelligible sound. If there is no clear human speech, return {"hasSpeech": false, "confidence": "low", "transcript": ""}.
6. Return ONLY valid JSON with keys:
   - "hasSpeech": boolean
   - "confidence": "high" | "medium" | "low"
   - "transcript": string (clean transcription of what the technician actually said, no extra commentary)`;

  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: cleanMime, data: audioBase64 } },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.0,
        responseMimeType: 'application/json',
        maxOutputTokens: 500,
      },
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    logger.error('VOICE', 'Gemini audio transcription failed', { status: resp.status, body: errText.slice(0, 240) });
    throw new Error(`Audio transcription failed (${resp.status}). Please try again.`);
  }

  const data = await resp.json();
  const rawText = (data.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(rawText);
    const transcript = String(parsed.transcript || '').trim();
    const hasSpeech = Boolean(parsed.hasSpeech && transcript.length >= 2);
    const confidence = ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'medium';
    logger.info('VOICE', 'Noise-Shield audio transcribed', {
      hasSpeech,
      confidence,
      chars: transcript.length,
      mimeType: cleanMime,
      preferredLang,
    });
    return { hasSpeech, confidence, transcript };
  } catch (err) {
    logger.warn('VOICE', 'Failed to parse Gemini audio JSON', { error: err.message, rawPreview: rawText.slice(0, 120) });
    return { hasSpeech: false, confidence: 'low', transcript: '' };
  }
}
