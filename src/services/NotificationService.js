import { DAYS_OF_WEEK, formatTime12h } from '../models/ScheduleItem.js';

const ENABLED_STORAGE_KEY = 'horario_voz_notif_enabled_v1';
const SILENT_CHANNEL_ID = 'horario_silencioso_v1';

// Mapeo exacto a java.util.Calendar.DAY_OF_WEEK usado por Capacitor LocalNotifications DateMatch
const DAY_TO_CAPACITOR_WEEKDAY = {
  domingo: 1,
  lunes: 2,
  martes: 3,
  miercoles: 4,
  jueves: 5,
  viernes: 6,
  sabado: 7
};

/**
 * Servicio de Notificaciones Silenciosas a la Hora Exacta:
 * - En Android (.apk con Capacitor): usa LocalNotifications + AlarmManager exacto (setExactAndAllowWhileIdle)
 *   en un canal IMPORTANCE_LOW (100% silencioso, sin sonido ni vibración).
 *   Funciona incluso con la app cerrada, pantalla apagada o modo ahorro.
 * - En navegador web (GitHub Pages): usa Web Notification API silenciosa mientras la pestaña esté abierta.
 */
export class NotificationService {
  constructor() {
    this.webTimer = null;
    this.lastWebTriggeredKeys = new Set();
    this.channelReady = false;
  }

  get isNativeAndroid() {
    return Boolean(
      window.Capacitor?.isNativePlatform?.() &&
      window.Capacitor?.Plugins?.LocalNotifications
    );
  }

  get nativePlugin() {
    return window.Capacitor?.Plugins?.LocalNotifications || null;
  }

  isEnabled() {
    try {
      const saved = localStorage.getItem(ENABLED_STORAGE_KEY);
      // En Android nativo las activamos por defecto (pedirá permiso al iniciar/activar);
      // en web las dejamos desactivadas hasta que el usuario toque la campanita.
      if (saved === null) return this.isNativeAndroid;
      return saved === 'true';
    } catch (_) {
      return false;
    }
  }

  setEnabled(enabled) {
    try {
      localStorage.setItem(ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch (_) {}
  }

  /**
   * Genera un ID entero positivo de 32 bits estable a partir del ID string de la actividad.
   */
  hashIdToInt32(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    const positive = Math.abs(hash);
    return positive === 0 ? 1 : (positive % 2147483000) + 1;
  }

  /**
   * Crea el canal silencioso en Android 8+ (importance: 2 = IMPORTANCE_LOW => cero sonido y cero vibración).
   */
  async ensureSilentChannel() {
    if (!this.isNativeAndroid || this.channelReady) return;
    try {
      await this.nativePlugin.createChannel({
        id: SILENT_CHANNEL_ID,
        name: 'Horario (Silencioso)',
        description: 'Notificaciones silenciosas al iniciar cada actividad del horario',
        importance: 2, // IMPORTANCE_LOW: aparece en barra y bandeja SIN sonido ni vibración
        visibility: 1, // VISIBILITY_PUBLIC: visible en pantalla de bloqueo
        vibration: false,
        lights: false
      });
      this.channelReady = true;
    } catch (err) {
      console.warn('No se pudo crear canal silencioso:', err);
    }
  }

  /**
   * Solicita permisos de notificación (y alarma exacta en Android 12+ si hace falta).
   * @returns {Promise<{ granted: boolean, needsExactAlarmPrompt?: boolean, message?: string }>}
   */
  async requestPermission() {
    if (this.isNativeAndroid) {
      try {
        let perm = await this.nativePlugin.checkPermissions();
        if (perm.display !== 'granted') {
          perm = await this.nativePlugin.requestPermissions();
        }
        if (perm.display !== 'granted') {
          return {
            granted: false,
            message: 'Permiso de notificaciones denegado. Actívalo en Ajustes de la app.'
          };
        }

        await this.ensureSilentChannel();

        // Revisar permiso de alarmas exactas en Android 12+ (SCHEDULE_EXACT_ALARM)
        let needsExactAlarmPrompt = false;
        try {
          const exactStatus = await this.nativePlugin.checkExactNotificationSetting();
          if (exactStatus?.exact_alarm && exactStatus.exact_alarm !== 'granted') {
            needsExactAlarmPrompt = true;
          }
        } catch (_) {
          // En Android < 12 no aplica
        }

        return { granted: true, needsExactAlarmPrompt };
      } catch (err) {
        console.error('Error solicitando permiso nativo:', err);
        return { granted: false, message: 'No se pudo activar las notificaciones.' };
      }
    }

    // Fallback Web Notification API
    if (!('Notification' in window)) {
      return {
        granted: false,
        message: 'Este navegador no soporta notificaciones.'
      };
    }

    if (Notification.permission === 'granted') {
      return { granted: true };
    }

    const result = await Notification.requestPermission();
    if (result === 'granted') {
      return { granted: true };
    }
    return {
      granted: false,
      message: 'Permiso de notificaciones bloqueado en el navegador.'
    };
  }

  /**
   * Abre los ajustes de Android para permitir "Alarmas y recordatorios exactos" (Android 12+).
   */
  async openExactAlarmSettings() {
    if (!this.isNativeAndroid) return;
    try {
      await this.nativePlugin.changeExactNotificationSetting();
    } catch (_) {}
  }

  /**
   * Cancela todas las notificaciones programadas actualmente.
   */
  async cancelAll() {
    this.stopWebWatcher();
    if (!this.isNativeAndroid) return;

    try {
      const pending = await this.nativePlugin.getPending();
      if (pending?.notifications?.length > 0) {
        await this.nativePlugin.cancel({
          notifications: pending.notifications.map(n => ({ id: n.id }))
        });
      }
    } catch (err) {
      console.warn('Error cancelando notificaciones pendientes:', err);
    }
  }

  /**
   * Sincroniza todo el horario con las notificaciones silenciosas exactas.
   * Debe llamarse al iniciar la app y cada vez que se crea, edita o elimina una actividad.
   * @param {import('../models/ScheduleItem.js').ScheduleItem[]} items
   */
  async syncSchedule(items = []) {
    if (!this.isEnabled()) {
      await this.cancelAll();
      return { scheduledCount: 0 };
    }

    if (this.isNativeAndroid) {
      try {
        const perm = await this.nativePlugin.checkPermissions();
        if (perm.display !== 'granted') {
          return { scheduledCount: 0, missingPermission: true };
        }

        await this.ensureSilentChannel();
        await this.cancelAll();

        if (!items || items.length === 0) {
          return { scheduledCount: 0 };
        }

        const notifications = items
          .map(item => {
            const weekday = DAY_TO_CAPACITOR_WEEKDAY[item.day];
            if (!weekday || !item.startTime) return null;
            const [hour, minute] = item.startTime.split(':').map(Number);
            if (isNaN(hour) || isNaN(minute)) return null;

            const dayLabel = DAYS_OF_WEEK.find(d => d.id === item.day)?.label || item.day;
            const timeRange = `${formatTime12h(item.startTime)} - ${formatTime12h(item.endTime)}`;
            const body = item.notes
              ? `${dayLabel} · ${timeRange} · ${item.notes}`
              : `${dayLabel} · ${timeRange}`;

            return {
              id: this.hashIdToInt32(item.id),
              title: item.title,
              body,
              channelId: SILENT_CHANNEL_ID,
              autoCancel: true,
              extra: {
                itemId: item.id,
                day: item.day
              },
              schedule: {
                on: {
                  weekday,
                  hour,
                  minute,
                  second: 0
                },
                allowWhileIdle: true
              }
            };
          })
          .filter(Boolean);

        if (notifications.length > 0) {
          await this.nativePlugin.schedule({ notifications });
        }
        return { scheduledCount: notifications.length };
      } catch (err) {
        console.error('Error programando notificaciones nativas:', err);
        return { scheduledCount: 0, error: err?.message };
      }
    }

    // Modo Web: revisar cada 15 segundos si acaba de empezar alguna actividad
    this.startWebWatcher(items);
    return { scheduledCount: items.length };
  }

  /**
   * Vigilante web silencioso (funciona mientras la pestaña/PWA está abierta).
   */
  startWebWatcher(items) {
    this.stopWebWatcher();
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    const jsDayToId = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

    const checkNow = () => {
      const now = new Date();
      const todayId = jsDayToId[now.getDay()];
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const currentHHMM = `${hh}:${mm}`;
      const dateStamp = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;

      for (const item of items) {
        if (item.day === todayId && item.startTime === currentHHMM) {
          const triggerKey = `${dateStamp}_${item.id}_${currentHHMM}`;
          if (!this.lastWebTriggeredKeys.has(triggerKey)) {
            this.lastWebTriggeredKeys.add(triggerKey);
            try {
              new Notification(item.title, {
                body: `Empieza ahora · ${formatTime12h(item.startTime)} - ${formatTime12h(item.endTime)}`,
                silent: true,
                tag: item.id
              });
            } catch (_) {}
          }
        }
      }
    };

    checkNow();
    this.webTimer = setInterval(checkNow, 15000);
  }

  stopWebWatcher() {
    if (this.webTimer) {
      clearInterval(this.webTimer);
      this.webTimer = null;
    }
  }
}
