import { logger } from './logger.js';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

/**
 * Translate a flat object of text fields into natural English (`en`),
 * natural Roman Urdu (`roman_ur`), and Urdu script (`ur`) in one fast Gemini call.
 * Preserves brand/model codes (e.g. CNC, ABC, 4µF) naturally across languages.
 */
export async function translateFieldsToTrilingual(fields) {
  const cleanFields = {};
  let hasContent = false;
  for (const [k, v] of Object.entries(fields || {})) {
    if (Array.isArray(v)) {
      const arr = v.map((x) => String(x || '').trim()).filter(Boolean);
      cleanFields[k] = arr;
      if (arr.length > 0) hasContent = true;
    } else {
      const s = String(v || '').trim();
      cleanFields[k] = s;
      if (s) hasContent = true;
    }
  }

  const fallback = {
    en: { ...cleanFields },
    roman_ur: { ...cleanFields },
    ur: { ...cleanFields },
    ja: { ...cleanFields },
  };

  if (!hasContent || !process.env.GEMINI_API_KEY) {
    return fallback;
  }

  const prompt = `Translate the values in this workshop machine-maintenance JSON object into FOUR natural languages:
1. "en": Clear, natural English.
2. "roman_ur": Natural Pakistani Roman Urdu used by workshop technicians (Latin script, e.g. "Fan ki pankhriyan terhi hain", "Capacitor badal diya").
3. "ur": Natural Urdu script (اردو, e.g. "فین کی پنکھڑیاں ٹیڑھی ہیں", "کیپیسٹر بدل دیا").
4. "ja": Natural Japanese used by workshop technicians (日本語, e.g. "ファンの羽根が曲がっています", "コンデンサを交換しました").

Rules:
- Keep technical model codes / acronyms like "CNC", "ABC", "4µF", numbers, and machine model numbers recognizable.
- Preserve the EXACT same keys and array lengths as the input JSON.
- Return ONLY valid JSON with top-level keys "en", "roman_ur", "ur", and "ja". No markdown fences or commentary.

INPUT JSON:
${JSON.stringify(cleanFields)}`;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
      process.env.GEMINI_API_KEY
    )}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!resp.ok) {
      logger.warn('I18N', 'Gemini translation request failed', { status: resp.status });
      return fallback;
    }

    const data = await resp.json();
    const rawText = (data.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    const parsed = JSON.parse(rawText);
    if (parsed && parsed.en && parsed.roman_ur && parsed.ur && parsed.ja) {
      return {
        en: { ...cleanFields, ...parsed.en },
        roman_ur: { ...cleanFields, ...parsed.roman_ur },
        ur: { ...cleanFields, ...parsed.ur },
        ja: { ...cleanFields, ...parsed.ja },
      };
    }
    return fallback;
  } catch (err) {
    logger.warn('I18N', 'Translation parse/network fallback', { error: err.message });
    return fallback;
  }
}

/**
 * Ensures a MongoDB document has an `i18n` multilingual map (en, roman_ur, ur, ja) for the given fields.
 * If missing any language, translates once via Gemini and persists `i18n` back to MongoDB.
 */
export async function ensureDocTrilingual(collection, doc, fieldExtractor) {
  if (!doc) return doc;
  if (doc.i18n && doc.i18n.en && doc.i18n.roman_ur && doc.i18n.ur && doc.i18n.ja) {
    return doc;
  }
  const fields = fieldExtractor(doc);
  const i18n = await translateFieldsToTrilingual(fields);
  doc.i18n = i18n;
  try {
    await collection.updateOne({ _id: doc._id }, { $set: { i18n } });
  } catch {
    // non-fatal
  }
  return doc;
}

export function pickLocalizedField(doc, field, lang, fallbackValue = '') {
  const l = ['en', 'roman_ur', 'ur', 'ja'].includes(lang) ? lang : 'en';
  if (doc?.i18n?.[l] && doc.i18n[l][field] !== undefined && doc.i18n[l][field] !== '') {
    return doc.i18n[l][field];
  }
  return doc?.[field] ?? fallbackValue;
}
