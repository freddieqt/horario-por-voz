import { ScheduleItem } from '../models/ScheduleItem.js';

// Nueva clave limpia para que inicie 100% vacío sin las actividades de ejemplo anteriores
const STORAGE_KEY = 'horario_voz_items_privado_v2';

export class StorageService {
  constructor() {
    this.storageKey = STORAGE_KEY;
    // Limpiar la clave anterior que tenía las 3 actividades de ejemplo
    try {
      localStorage.removeItem('horario_voz_items_v1');
    } catch (_) {}
  }

  /**
   * Obtiene todas las actividades guardadas únicamente en la memoria privada de este dispositivo.
   * @returns {ScheduleItem[]}
   */
  loadItems() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(item => new ScheduleItem(item));
    } catch (err) {
      console.error('Error cargando horario desde localStorage:', err);
      return [];
    }
  }

  /**
   * Guarda la lista completa de actividades en la memoria local de este dispositivo.
   * @param {ScheduleItem[]} items
   */
  saveItems(items) {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(items));
    } catch (err) {
      console.error('Error guardando horario en localStorage:', err);
    }
  }
}
