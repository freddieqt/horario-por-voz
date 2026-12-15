import { StorageService } from './services/StorageService.js';
import { ParserService } from './services/ParserService.js';
import { VoiceService } from './services/VoiceService.js';
import { ScheduleService } from './services/ScheduleService.js';
import { NotificationService } from './services/NotificationService.js';
import { ScheduleView } from './views/ScheduleView.js';
import { AppController } from './controllers/AppController.js';

const isNativeApp = Boolean(window.Capacitor?.isNativePlatform?.());

// En navegador web, desregistrar cualquier Service Worker viejo para que nunca bloquee actualizaciones
if (!isNativeApp && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister();
    }
  });
  if ('caches' in window) {
    caches.keys().then((keys) => {
      for (const key of keys) {
        caches.delete(key);
      }
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const storageService = new StorageService();
  const parserService = new ParserService();
  const voiceService = new VoiceService();
  const scheduleService = new ScheduleService(storageService);
  const notificationService = new NotificationService();
  const view = new ScheduleView();

  const app = new AppController({
    scheduleService,
    parserService,
    voiceService,
    notificationService,
    view
  });

  app.init();
});
