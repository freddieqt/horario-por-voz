import { DAYS_OF_WEEK, minutesToTime, timeToMinutes } from '../models/ScheduleItem.js';

const NUMBER_WORDS = {
  'una': 1, 'uno': 1, 'dos': 2, 'tres': 3, 'cuatro': 4, 'cinco': 5,
  'seis': 6, 'siete': 7, 'ocho': 8, 'nueve': 9, 'diez': 10,
  'once': 11, 'doce': 12, 'veinte': 20, 'treinta': 30, 'cuarenta': 40,
  'cincuenta': 50, 'media': 30, 'cuarto': 15
};

/**
 * Servicio encargado de interpretar lenguaje natural (por voz o teclado).
 * Soporta tanto una sola frase como múltiples actividades dichas de corrido:
 * Ej: "jueves de 8 a 9 universidad jueves de 9:20 a 10 universidad"
 */
export class ParserService {
  /**
   * Divide un texto largo si el usuario dictó o escribió varias actividades en un mismo bloque
   * y devuelve un arreglo de actividades detectadas.
   * @param {string} rawText
   * @param {string} fallbackDay
   */
  parseMultipleInputs(rawText, fallbackDay = 'lunes') {
    if (!rawText || !rawText.trim()) return [];

    // Si el usuario dijo varias frases seguidas que empiezan por un día + rango de hora
    // Ej: "jueves de 8 a 9 universidad jueves de 9:20 a 10 universidad"
    // separamos antes de cada aparición de un día seguido de hora (salvo cuando es "de lunes a viernes" o "lunes y martes")
    const splitRegex = /\s+(?=(?:el\s+|los\s+)?(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)\s+(?:de\s+|desde\s+|a\s+las?\s+|\d{1,2}))/i;
    const chunks = rawText
      .split(/(?:[;\n]+|\s+luego\s+|\s+despu[eé]s\s+|\s+tamb[ií]en\s+)/i)
      .flatMap(part => part.split(splitRegex))
      .map(s => s.trim())
      .filter(Boolean);

    return chunks.map(chunk => this.parseInput(chunk, fallbackDay));
  }

  /**
   * Analiza una frase individual y extrae: Día(s), Hora Inicio, Hora Fin y Nombre de Actividad.
   */
  parseInput(rawText, fallbackDay = 'lunes') {
    if (!rawText || !rawText.trim()) {
      return {
        isValid: false,
        rawText: '',
        days: [fallbackDay],
        startTime: '08:00',
        endTime: '09:00',
        title: ''
      };
    }

    let workingText = this.normalizeSpokenNumbers(rawText.trim());

    // 1. Extraer día o días
    const dayResult = this.extractDays(workingText, fallbackDay);
    workingText = dayResult.cleanedText;

    // 2. Extraer rango de horas (ej: "de 8 a 9", "de 9:20 a 10", "a las 4 pm")
    const timeResult = this.extractTimes(workingText);
    workingText = timeResult.cleanedText;

    // 3. Limpiar conectores para dejar el nombre de la actividad
    const title = this.cleanActivityTitle(workingText) || 'Actividad';

    return {
      isValid: true,
      rawText,
      days: dayResult.days,
      usedFallbackDay: dayResult.usedFallback,
      startTime: timeResult.startTime,
      endTime: timeResult.endTime,
      detectedTime: timeResult.detected,
      title
    };
  }

  /**
   * Convierte números hablados en español a formato numérico de hora:
   * - "nueve veinte" / "9 20" -> "9:20"
   * - "ocho y media" -> "8:30"
   * - "a las ocho" -> "a las 8"
   */
  normalizeSpokenNumbers(text) {
    let result = text;

    result = result.replace(/\b(al\s+)?mediod[ií]a\b/gi, 'a las 12:00 pm');
    result = result.replace(/\b(a\s+la\s+)?medianoche\b/gi, 'a las 00:00 am');

    const hourWords = 'una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce';
    const minWords = 'diez|quince|veinte|veinticinco|treinta|cuarenta|cincuenta|media|cuarto';

    const minMap = {
      ...NUMBER_WORDS,
      'quince': 15,
      'veinticinco': 25
    };

    // "nueve y media", "nueve veinte", "ocho y cuarto"
    const regexWordHourAndMin = new RegExp(`\\b(${hourWords})(?:\\s+y)?\\s+(${minWords})\\b`, 'gi');
    result = result.replace(regexWordHourAndMin, (_, hWord, mWord) => {
      const h = NUMBER_WORDS[hWord.toLowerCase()];
      const m = minMap[mWord.toLowerCase()];
      return `${h}:${String(m).padStart(2, '0')}`;
    });

    // "9 y media", "9 veinte"
    const regexDigitHourAndMin = new RegExp(`\\b(\\d{1,2})(?:\\s+y)?\\s+(${minWords})\\b`, 'gi');
    result = result.replace(regexDigitHourAndMin, (_, h, mWord) => {
      const m = minMap[mWord.toLowerCase()];
      return `${h}:${String(m).padStart(2, '0')}`;
    });

    // Cuando el reconocimiento de voz transcribe "9 20" en vez de "9:20"
    result = result.replace(/\b(\d{1,2})\s+(05|10|15|20|25|30|35|40|45|50|55)\b/g, '$1:$2');

    // Reemplazar horas en palabras ("de ocho a nueve" -> "de 8 a 9")
    const regexSingleHourWords = new RegExp(`\\b(de|desde|a|hasta|las?)\\s+(${hourWords})\\b`, 'gi');
    result = result.replace(regexSingleHourWords, (_, prefix, hWord) => {
      const h = NUMBER_WORDS[hWord.toLowerCase()];
      return `${prefix} ${h}`;
    });

    return result;
  }

  extractDays(text, fallbackDay) {
    const normalized = text.toLowerCase();
    const dayAliases = [
      { id: 'lunes', regex: /\b(el\s+|los\s+)?lunes\b/gi, plain: 'lunes', idx: 0 },
      { id: 'martes', regex: /\b(el\s+|los\s+)?martes\b/gi, plain: 'martes', idx: 1 },
      { id: 'miercoles', regex: /\b(el\s+|los\s+)?mi[eé]rcoles\b/gi, plain: 'mi[eé]rcoles', idx: 2 },
      { id: 'jueves', regex: /\b(el\s+|los\s+)?jueves\b/gi, plain: 'jueves', idx: 3 },
      { id: 'viernes', regex: /\b(el\s+|los\s+)?viernes\b/gi, plain: 'viernes', idx: 4 },
      { id: 'sabado', regex: /\b(el\s+|los\s+)?s[aá]bados?\b/gi, plain: 's[aá]bados?', idx: 5 },
      { id: 'domingo', regex: /\b(el\s+|los\s+)?domingos?\b/gi, plain: 'domingos?', idx: 6 }
    ];

    let cleanedText = text;
    let foundDays = [];

    if (/\b(todos\s+los\s+d[ií]as|diario|de\s+lunes\s+a\s+domingo)\b/i.test(normalized)) {
      cleanedText = cleanedText.replace(/\b(todos\s+los\s+d[ií]as|diario|de\s+lunes\s+a\s+domingo)\b/gi, ' ');
      return { days: DAYS_OF_WEEK.map(d => d.id), usedFallback: false, cleanedText };
    }

    if (/\b(el\s+)?fin\s+de\s+semana\b/i.test(normalized)) {
      cleanedText = cleanedText.replace(/\b(el\s+)?fin\s+de\s+semana\b/gi, ' ');
      return { days: ['sabado', 'domingo'], usedFallback: false, cleanedText };
    }

    const rangeRegex = /\b(?:de|desde\s+el|desde)\s+(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)\s+(?:a|hasta\s+el|hasta|al)\s+(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)\b/i;
    const rangeMatch = cleanedText.match(rangeRegex);
    if (rangeMatch) {
      const startDayObj = dayAliases.find(d => new RegExp(d.plain, 'i').test(rangeMatch[1]));
      const endDayObj = dayAliases.find(d => new RegExp(d.plain, 'i').test(rangeMatch[2]));
      if (startDayObj && endDayObj) {
        const s = startDayObj.idx;
        const e = endDayObj.idx;
        if (s <= e) {
          for (let i = s; i <= e; i++) foundDays.push(DAYS_OF_WEEK[i].id);
        } else {
          for (let i = s; i < 7; i++) foundDays.push(DAYS_OF_WEEK[i].id);
          for (let i = 0; i <= e; i++) foundDays.push(DAYS_OF_WEEK[i].id);
        }
        cleanedText = cleanedText.replace(rangeRegex, ' ');
      }
    }

    for (const d of dayAliases) {
      if (d.regex.test(cleanedText)) {
        if (!foundDays.includes(d.id)) {
          foundDays.push(d.id);
        }
        cleanedText = cleanedText.replace(d.regex, ' ');
      }
    }

    cleanedText = cleanedText.replace(/^\s*(y|e|,)\s+/i, ' ');

    if (foundDays.length === 0) {
      return { days: [fallbackDay], usedFallback: true, cleanedText };
    }

    return { days: foundDays, usedFallback: false, cleanedText };
  }

  /**
   * Extrae rangos como "de 8 a 9", "de 9:20 a 10", "de 3 a 5 pm" o una hora simple.
   */
  extractTimes(text) {
    let cleanedText = text;
    let startTime = '08:00';
    let endTime = '09:00';
    let detected = false;

    const rangePattern = /\b(?:de|desde)?(?:\s+las?)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|de\s+la\s+ma[ñn]ana|de\s+la\s+tarde|de\s+la\s+noche)?\s*(?:a|hasta|-)(?:\s+las?)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|de\s+la\s+ma[ñn]ana|de\s+la\s+tarde|de\s+la\s+noche|horas|hrs)?\b/i;
    const rangeMatch = cleanedText.match(rangePattern);

    if (rangeMatch) {
      const [, h1, m1, mer1, h2, m2, mer2] = rangeMatch;
      const effectiveMer1 = mer1 || mer2 || '';
      startTime = this.build24hTime(h1, m1 || '00', effectiveMer1);
      endTime = this.build24hTime(h2, m2 || '00', mer2 || effectiveMer1);

      if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
        const adjusted = timeToMinutes(endTime) + 12 * 60;
        if (adjusted <= 23 * 60 + 59) {
          endTime = minutesToTime(adjusted);
        } else {
          endTime = minutesToTime(timeToMinutes(startTime) + 60);
        }
      }

      cleanedText = cleanedText.replace(rangePattern, ' ');
      return { startTime, endTime, detected: true, cleanedText };
    }

    const singlePattern = /\b(?:a\s+las?\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|de\s+la\s+ma[ñn]ana|de\s+la\s+tarde|de\s+la\s+noche|en\s+punto|horas|hrs)\b|\b(?:a\s+las?)\s*(\d{1,2})(?::(\d{2}))?\b|\b(\d{1,2}):(\d{2})\b/i;
    const singleMatch = cleanedText.match(singlePattern);

    if (singleMatch) {
      let h, m, mer;
      if (singleMatch[1]) {
        h = singleMatch[1];
        m = singleMatch[2] || '00';
        mer = singleMatch[3] || '';
      } else if (singleMatch[4]) {
        h = singleMatch[4];
        m = singleMatch[5] || '00';
        mer = '';
      } else {
        h = singleMatch[6];
        m = singleMatch[7] || '00';
        mer = '';
      }

      startTime = this.build24hTime(h, m, mer);
      endTime = minutesToTime(timeToMinutes(startTime) + 60);
      detected = true;
      cleanedText = cleanedText.replace(singlePattern, ' ');
    }

    return { startTime, endTime, detected, cleanedText };
  }

  build24hTime(hourStr, minStr, meridiemStr = '') {
    let h = parseInt(hourStr, 10);
    let m = parseInt(minStr, 10);
    if (isNaN(h)) h = 8;
    if (isNaN(m)) m = 0;

    const mer = meridiemStr.toLowerCase();
    const isPM = /(pm|p\.m\.|tarde|noche)/.test(mer);
    const isAM = /(am|a\.m\.|ma[ñn]ana)/.test(mer);

    if (h <= 12) {
      if (isPM && h < 12) {
        h += 12;
      } else if (isAM && h === 12) {
        h = 0;
      } else if (!isAM && !isPM) {
        // Si dice "de 1 a 5" suele ser tarde, si dice "de 7 a 12" suele ser mañana
        if (h >= 1 && h <= 6) {
          h += 12;
        }
      }
    }

    h = Math.max(0, Math.min(23, h));
    m = Math.max(0, Math.min(59, m));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  cleanActivityTitle(text) {
    let t = text.replace(/\s+/g, ' ').trim();
    t = t.replace(/^(?:por\s+favor\s+)?(?:agrega(?:r)?|pon(?:er|me)?|anota(?:r)?|programa(?:r)?|registra(?:r)?|tengo\s+que|tengo|ir\s+a(?:l)?)\s+/i, '');
    t = t.replace(/^(?:el|los|la|las|a|de|en|para|por|y|,|-|:)\s+/i, '');
    t = t.replace(/\s+(?:el|los|la|las|a|de|en|para|por|y|,|-|:)$/i, '');
    t = t.trim();
    if (!t) return '';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
}
