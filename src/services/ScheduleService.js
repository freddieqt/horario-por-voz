import { DAYS_OF_WEEK, ScheduleItem, timeToMinutes } from '../models/ScheduleItem.js';

/**
 * Servicio de dominio encargado de organizar las actividades de Lunes a Domingo,
 * ordenarlas cronológicamente por hora de inicio y detectar choques de horario.
 */
export class ScheduleService {
  /**
   * @param {import('./StorageService.js').StorageService} storageService
   */
  constructor(storageService) {
    this.storage = storageService;
    this.items = this.storage.loadItems();
  }

  /**
   * Devuelve todos los ítems ordenados por día y hora.
   */
  getAllSorted() {
    const dayOrder = Object.fromEntries(DAYS_OF_WEEK.map(d => [d.id, d.index]));
    return [...this.items].sort((a, b) => {
      if (dayOrder[a.day] !== dayOrder[b.day]) {
        return dayOrder[a.day] - dayOrder[b.day];
      }
      if (a.startMinutes !== b.startMinutes) {
        return a.startMinutes - b.startMinutes;
      }
      return a.endMinutes - b.endMinutes;
    });
  }

  /**
   * Devuelve las actividades de un día específico ordenadas de temprano a tarde.
   * @param {string} dayId ('lunes' .. 'domingo')
   * @returns {ScheduleItem[]}
   */
  getItemsByDay(dayId) {
    return this.items
      .filter(item => item.day === dayId)
      .sort((a, b) => {
        if (a.startMinutes !== b.startMinutes) {
          return a.startMinutes - b.startMinutes;
        }
        return a.endMinutes - b.endMinutes;
      });
  }

  /**
   * Devuelve un mapa con los 7 días de Lunes a Domingo y sus actividades ya ordenadas.
   */
  getWeeklySchedule() {
    const map = {};
    for (const day of DAYS_OF_WEEK) {
      map[day.id] = this.getItemsByDay(day.id);
    }
    return map;
  }

  /**
   * Busca si un bloque horario choca (se solapa) con alguna actividad existente en ese mismo día.
   * Dos intervalos [A_start, A_end) y [B_start, B_end) se solapan si A_start < B_end y A_end > B_start.
   * @param {Object} candidate
   * @param {string} candidate.day
   * @param {string} candidate.startTime
   * @param {string} candidate.endTime
   * @param {string|null} excludeId ID a ignorar (útil cuando estamos editando una actividad existente)
   * @returns {ScheduleItem[]} Lista de actividades con las que choca
   */
  findConflicts({ day, startTime, endTime }, excludeId = null) {
    const startMin = timeToMinutes(startTime);
    const endMin = timeToMinutes(endTime);

    return this.getItemsByDay(day).filter(existing => {
      if (excludeId && existing.id === excludeId) return false;
      return startMin < existing.endMinutes && endMin > existing.startMinutes;
    });
  }

  /**
   * Verifica choques para múltiples días a la vez (ej. cuando el usuario dicta "De lunes a viernes a las 8am").
   */
  findConflictsForMultipleDays({ days, startTime, endTime }, excludeId = null) {
    const conflicts = [];
    for (const day of days) {
      const dayConflicts = this.findConflicts({ day, startTime, endTime }, excludeId);
      conflicts.push(...dayConflicts);
    }
    return conflicts;
  }

  /**
   * Agrega una o varias actividades (por ejemplo si se dictó para varios días) y persiste.
   * @returns {ScheduleItem[]} Ítems creados
   */
  addItemsForDays({ title, days, startTime, endTime, category, notes = '' }) {
    const created = [];
    for (const day of days) {
      const newItem = new ScheduleItem({
        title,
        day,
        startTime,
        endTime,
        category,
        notes
      });
      this.items.push(newItem);
      created.push(newItem);
    }
    this.storage.saveItems(this.items);
    return created;
  }

  /**
   * Actualiza una actividad existente por su ID.
   */
  updateItem(id, changes) {
    const idx = this.items.findIndex(item => item.id === id);
    if (idx === -1) return null;

    const current = this.items[idx];
    const updated = new ScheduleItem({
      id: current.id,
      title: changes.title ?? current.title,
      day: changes.day ?? current.day,
      startTime: changes.startTime ?? current.startTime,
      endTime: changes.endTime ?? current.endTime,
      category: changes.category ?? current.category,
      notes: changes.notes ?? current.notes,
      createdAt: current.createdAt
    });

    this.items[idx] = updated;
    this.storage.saveItems(this.items);
    return updated;
  }

  /**
   * Elimina una actividad por su ID.
   */
  deleteItem(id) {
    const before = this.items.length;
    this.items = this.items.filter(item => item.id !== id);
    if (this.items.length !== before) {
      this.storage.saveItems(this.items);
      return true;
    }
    return false;
  }

  /**
   * Vacía todo el horario de la semana.
   */
  clearAll() {
    this.items = [];
    this.storage.saveItems(this.items);
  }

  /**
   * Obtiene una actividad por su ID.
   */
  getById(id) {
    return this.items.find(item => item.id === id) || null;
  }
}
