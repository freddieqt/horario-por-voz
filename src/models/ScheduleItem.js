export const DAYS_OF_WEEK = [
  { id: 'lunes', label: 'Lunes', short: 'L', index: 0 },
  { id: 'martes', label: 'Martes', short: 'M', index: 1 },
  { id: 'miercoles', label: 'Miércoles', short: 'X', index: 2 },
  { id: 'jueves', label: 'Jueves', short: 'J', index: 3 },
  { id: 'viernes', label: 'Viernes', short: 'V', index: 4 },
  { id: 'sabado', label: 'Sábado', short: 'S', index: 5 },
  { id: 'domingo', label: 'Domingo', short: 'D', index: 6 }
];

export const CATEGORIES = [
  { id: 'work', label: 'Trabajo / Estudio', color: '#6366f1', bg: 'rgba(99, 102, 241, 0.16)', icon: '💼' },
  { id: 'health', label: 'Salud / Deporte', color: '#10b981', bg: 'rgba(16, 185, 129, 0.16)', icon: '🏃' },
  { id: 'personal', label: 'Personal / Hogar', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)', icon: '🏠' },
  { id: 'leisure', label: 'Ocio / Social', color: '#ec4899', bg: 'rgba(236, 72, 153, 0.16)', icon: '🎉' },
  { id: 'other', label: 'General', color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.16)', icon: '📌' }
];

/**
 * Convierte "HH:MM" a minutos desde las 00:00 para comparar y ordenar con precisión.
 */
export function timeToMinutes(timeStr) {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Convierte minutos desde las 00:00 a formato "HH:MM".
 */
export function minutesToTime(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Formatea "HH:MM" a formato amigable 12h (ej: "08:30 AM", "03:00 PM")
 */
export function formatTime12h(timeStr) {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

/**
 * Detecta automáticamente una categoría según palabras clave en el título.
 */
export function inferCategory(title = '') {
  const t = title.toLowerCase();
  if (/(gym|gimnasio|entrenar|correr|deporte|yoga|futbol|fútbol|natacion|natación|médico|medico|doctor|salud|caminata|crossfit|pesas)/.test(t)) {
    return 'health';
  }
  if (/(clase|curso|universidad|colegio|estudio|estudiar|examen|trabajo|reunión|reunion|junta|oficina|proyecto|cliente|inglés|ingles|programar|taller|laboratorio)/.test(t)) {
    return 'work';
  }
  if (/(cine|fiesta|salida|amigos|cena|juego|jugar|serie|película|pelicula|paseo|concierto|descanso|bar)/.test(t)) {
    return 'leisure';
  }
  if (/(comprar|supermercado|limpiar|casa|cocinar|almuerzo|desayuno|merienda|familia|banco|trámite|tramite|lavar)/.test(t)) {
    return 'personal';
  }
  return 'other';
}

export class ScheduleItem {
  constructor({
    id = null,
    title = '',
    day = 'lunes',
    startTime = '08:00',
    endTime = null,
    category = null,
    notes = '',
    createdAt = null
  }) {
    this.id = id || `item_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.title = title.trim();
    this.day = day;
    this.startTime = startTime;

    // Si no se especifica hora fin o es menor/igual a la de inicio, asignamos 1 hora por defecto
    const startMin = timeToMinutes(this.startTime);
    const endMin = endTime ? timeToMinutes(endTime) : startMin + 60;
    this.endTime = endMin > startMin ? minutesToTime(endMin) : minutesToTime(startMin + 60);

    this.category = category || inferCategory(this.title);
    this.notes = notes.trim();
    this.createdAt = createdAt || Date.now();
  }

  get startMinutes() {
    return timeToMinutes(this.startTime);
  }

  get endMinutes() {
    return timeToMinutes(this.endTime);
  }

  get durationMinutes() {
    return this.endMinutes - this.startMinutes;
  }

  get categoryInfo() {
    return CATEGORIES.find(c => c.id === this.category) || CATEGORIES[4];
  }
}
