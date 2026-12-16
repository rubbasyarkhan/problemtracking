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
        keywords: { type: 'STRING', description: 'Comma-separated search keywords in English, Roman Urdu, and Urdu' },
        steps: {
          type: 'ARRAY',
          description: 'Ordered diagnostic steps to check for this problem',
          items: {
            type: 'OBJECT',
            properties: {
              title_en: { type: 'STRING' },
              title_roman_ur: { type: 'STRING' },
              title_ur: { type: 'STRING' },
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
      'Register a completed repair or machine issue with all diagnostic steps checked, the root cause found, and what fixed it. Automatically creates the machine and/or problem checklist if they do not exist yet.',
    parameters: {
      type: 'OBJECT',
      properties: {
        machine_name: { type: 'STRING', description: 'Name of the machine' },
        location: { type: 'STRING', description: 'Optional location if new machine' },
        problem_title: { type: 'STRING', description: 'Short problem/symptom title (e.g. Fan not working, Bolt #3 thread stripped)' },
        steps_checked: {
          type: 'ARRAY',
          description: 'List of steps the technician checked (e.g. ["Checked fan by hand - OK", "Checked power - OK", "Tested capacitor - Faulty"])',
          items: { type: 'STRING' },
        },
        root_cause: { type: 'STRING', description: 'The exact step or part that was faulty' },
        fix_applied: { type: 'STRING', description: 'What the technician did to fix it (e.g. Replaced bolt #3, Replaced capacitor)' },
      },
      required: ['machine_name', 'problem_title', 'root_cause', 'fix_applied'],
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
      'Control the FixTrack website UI directly: navigate to pages, open a machine To-Do checklist, open a machine history modal, open modals, or switch language.',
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
          description: 'Required for switch_language: auto, en, roman_ur, or ur',
        },
      },
      required: ['action'],
    },
  },
];

async function findOrCreateMachine(db, userId, { name, model = '', location = '', aliases = '', notes = '' }) {
  const machines = await db.collection('machines').find({}).toArray();
  const existing = findMachineInText(name, machines) ||
    machines.find((m) => m.name.toLowerCase() === String(name).trim().toLowerCase());
  if (existing) {
    return { machine: existing, created: false };
  }

  const doc = {
    _id: `machine_${crypto.randomUUID()}`,
    name: String(name).trim().slice(0, 100),
    model: String(model || '').trim().slice(0, 100),
    location: String(location || '').trim().slice(0, 100),
    aliases: String(aliases || '').trim().slice(0, 200),
    notes: String(notes || '').trim().slice(0, 500),
    created_by: userId,
    created_at: new Date(),
  };
  await db.collection('machines').insertOne(doc);
  logger.info('AI', 'Created machine via AI tool', { machineId: doc._id, name: doc.name });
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
      machine: { id: machine._id, name: machine.name, location: machine.location, model: machine.model },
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
    const titleEn = String(args.title_en || '').trim().slice(0, 120);
    const code =
      titleEn.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') +
      '_' +
      Date.now().toString(36);
    const steps = (Array.isArray(args.steps) ? args.steps : []).map((s, idx) => ({
      id: `step_${crypto.randomUUID()}`,
      step_order: idx + 1,
      title_en: String(s.title_en || '').trim().slice(0, 160),
      title_roman_ur: String(s.title_roman_ur || s.title_en || '').trim().slice(0, 160),
      title_ur: String(s.title_ur || s.title_en || '').trim().slice(0, 160),
      instruction_en: '',
      instruction_roman_ur: '',
      instruction_ur: '',
      keywords: String(s.title_en || '').toLowerCase(),
    }));
    const doc = {
      _id: `tpl_${crypto.randomUUID()}`,
      code,
      title_en: titleEn,
      title_roman_ur: String(args.title_roman_ur || titleEn).trim().slice(0, 120),
      title_ur: String(args.title_ur || titleEn).trim().slice(0, 120),
      keywords: String(args.keywords || titleEn).trim().slice(0, 300),
      steps,
      created_at: new Date(),
    };
    await db.collection('diagnostic_templates').insertOne(doc);
    sideEffects.refreshTemplates = true;
    return { ok: true, templateId: doc._id, title: doc.title_en, stepCount: steps.length };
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
      machineName: machine.name,
      machineLocation: machine.location,
      templateId: template._id,
      templateTitle: getTemplateTitle(template, lang),
      repeatWarning,
      steps,
    };
    sideEffects.activeMachineId = machine._id;
    sideEffects.activeTemplateId = template._id;
    return {
      ok: true,
      machine: machine.name,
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

    const checkedList = Array.isArray(args.steps_checked) ? args.steps_checked : [];

    if (!template) {
      // Automatically create a reusable diagnostic template from the steps they checked + root cause!
      const uniqueSteps = [];
      const seen = new Set();
      for (const s of [...checkedList, args.root_cause]) {
        const clean = String(s || '').trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          uniqueSteps.push(clean);
        }
      }
      const stepDocs = uniqueSteps.map((s, idx) => ({
        id: `step_${crypto.randomUUID()}`,
        step_order: idx + 1,
        title_en: s,
        title_roman_ur: s,
        title_ur: s,
        instruction_en: '',
        instruction_roman_ur: '',
        instruction_ur: '',
        keywords: s.toLowerCase(),
      }));
      const code =
        String(args.problem_title || 'custom_issue')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_|_$/g, '') +
        '_' +
        Date.now().toString(36);

      template = {
        _id: `tpl_${crypto.randomUUID()}`,
        code,
        title_en: String(args.problem_title).trim().slice(0, 120),
        title_roman_ur: String(args.problem_title).trim().slice(0, 120),
        title_ur: String(args.problem_title).trim().slice(0, 120),
        keywords: `${args.problem_title}, ${args.root_cause}`.toLowerCase().slice(0, 300),
        steps: stepDocs,
        created_at: new Date(),
      };
      await db.collection('diagnostic_templates').insertOne(template);
      rootCauseStep = stepDocs[stepDocs.length - 1] || null;
      sideEffects.refreshTemplates = true;
    } else {
      rootCauseStep = findMatchingStepInText(args.root_cause, template.steps || []);
      if (!rootCauseStep && args.root_cause) {
        // Add the newly discovered root-cause step to the template so it gets prioritized next time!
        const newStep = {
          id: `step_${crypto.randomUUID()}`,
          step_order: (template.steps || []).length + 1,
          title_en: String(args.root_cause).trim().slice(0, 160),
          title_roman_ur: String(args.root_cause).trim().slice(0, 160),
          title_ur: String(args.root_cause).trim().slice(0, 160),
          instruction_en: '',
          instruction_roman_ur: '',
          instruction_ur: '',
          keywords: String(args.root_cause).toLowerCase(),
        };
        await db
          .collection('diagnostic_templates')
          .updateOne({ _id: template._id }, { $push: { steps: newStep } });
        rootCauseStep = newStep;
        sideEffects.refreshTemplates = true;
      }
    }

    const logId = `log_${crypto.randomUUID()}`;
    await db.collection('repair_logs').insertOne({
      _id: logId,
      machine_id: machine._id,
      template_id: template ? template._id : null,
      root_cause_step_id: rootCauseStep ? rootCauseStep.id : null,
      symptom_text: String(args.problem_title || '').trim(),
      root_cause_text: rootCauseStep ? getStepText(rootCauseStep, lang).title : String(args.root_cause || '').trim(),
      fix_applied: String(args.fix_applied || '').trim(),
      steps_checked: checkedList.map((s) => ({ step: s, status: 'checked' })),
      reported_by: user.id,
      language: lang,
      created_at: new Date(),
    });

    sideEffects.refreshMachines = true;
    sideEffects.activeMachineId = machine._id;
    sideEffects.activeTemplateId = template ? template._id : null;
    sideEffects.repairSaved = { repairLogId: logId, machineId: machine._id, machineName: machine.name };

    logger.info('AI', 'Repair & checked steps logged via AI tool', {
      logId,
      machine: machine.name,
      machineCreated,
      stepsCheckedCount: checkedList.length,
      rootCause: args.root_cause,
    });

    return {
      ok: true,
      repairLogId: logId,
      machineName: machine.name,
      machineCreated,
      stepsCheckedRecorded: checkedList.length,
      rootCause: args.root_cause,
      fixApplied: args.fix_applied,
    };
  }

  if (name === 'get_machine_history') {
    const machines = await db.collection('machines').find({}).toArray();
    const machine = findMachineInText(args.machine_name, machines);
    if (!machine) return { ok: false, error: `Machine "${args.machine_name}" not found.` };

    const logs = await db
      .collection('repair_logs')
      .find({ machine_id: machine._id })
      .sort({ created_at: -1 })
      .limit(15)
      .toArray();

    const formattedLogs = logs.map((l) => ({
      date: l.created_at instanceof Date ? l.created_at.toISOString().slice(0, 10) : String(l.created_at || '').slice(0, 10),
      problem: l.symptom_text || 'Machine Issue',
      root_cause: l.root_cause_text || 'Resolved',
      fix: l.fix_applied || '',
      steps_checked: Array.isArray(l.steps_checked)
        ? l.steps_checked.map((s) => (typeof s === 'string' ? s : s.step || `Step ${s.step_order || ''} (${s.status || 'checked'})`))
        : [],
    }));

    sideEffects.historyAccordion = {
      machineId: machine._id,
      machineName: machine.name,
      machineLocation: machine.location || '',
      items: formattedLogs,
    };

    return {
      ok: true,
      machine: machine.name,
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
  const lang = detectLanguage(message, user.preferred_lang || 'auto');

  const [machines, templates, recentMsgs] = await Promise.all([
    db.collection('machines').find({}).sort({ created_at: 1 }).toArray(),
    db.collection('diagnostic_templates').find({}).sort({ created_at: 1 }).toArray(),
    db
      .collection('chat_messages')
      .find({ user_id: user.id })
      .sort({ created_at: -1 })
      .limit(6)
      .toArray(),
  ]);

  const machineSummary = machines
    .map((m) => `- ${m.name} (location: ${m.location || 'N/A'}, model: ${m.model || 'N/A'}, aliases: ${m.aliases || 'none'})`)
    .join('\n');

  const templateSummary = templates
    .map((t) => `- ${t.title_en} / ${t.title_roman_ur} / ${t.title_ur} (steps: ${(t.steps || []).map((s) => s.title_en).join(' -> ')})`)
    .join('\n');

  const langInstruction =
    lang === 'ur'
      ? 'Reply strictly in natural Urdu script (اردو).'
      : lang === 'roman_ur'
      ? 'Reply strictly in natural, friendly Roman Urdu.'
      : 'Reply strictly in clear, concise English.';

  const systemInstruction = `You are FixTrack Voice Assistant. You ONLY control FixTrack (machines, machine problems, diagnostic checklists, repair logs, past machine history, and FixTrack pages/language).

STRICT RULES:
1. ${langInstruction}
2. STRICT SCOPE GUARDRAIL: If the user asks for ANYTHING unrelated to FixTrack machines, repairs, diagnostics, or FixTrack app navigation (for example: general knowledge, weather, jokes, news, coding, math, stories, personal chat, or external tasks), DO NOT answer it and DO NOT call any tool. Simply reply:
   - In English: "I cannot do this. I only help with FixTrack machines, repairs, and diagnostics."
   - In Roman Urdu: "Main ye nahi kar sakta. Main sirf FixTrack machines, repairs aur diagnostics mein madad kar sakta hoon."
   - In Urdu: "میں یہ نہیں کر سکتا۔ میں صرف FixTrack مشینوں، مرمت اور تشخیص میں مدد کر سکتا ہوں۔"
3. ALWAYS execute the matching tool for valid FixTrack commands—never pretend you saved or opened something without calling the tool!
4. When the user mentions a new machine, call \`create_machine\` (or \`log_repair\` if they also report a problem/fix on it—\`log_repair\` auto-creates the machine).
5. When the user reports what they checked and how they fixed a problem, ALWAYS call \`log_repair\` with ALL \`steps_checked\`, \`root_cause\`, and \`fix_applied\`.
6. When the user asks about past problems on a machine (e.g. "tell me the problems that were on this machine before", "pehle kya maslay aaye thay"), ALWAYS call \`get_machine_history\` and give a 1-sentence summary (the UI renders the full expandable accordion list automatically!).
7. When the user asks to open a page or switch language, call \`control_website\`.
8. Keep your text reply ultra-short (1–2 sentences) because this is a voice-first command overlay, not a long chat.

CURRENT MACHINES IN DATABASE:
${machineSummary || '(none)'}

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

  // Up to 3 tool-calling rounds
  for (let round = 0; round < 3; round++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: [{ function_declarations: TOOL_DECLARATIONS }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 600 },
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
