/**
 * Servicio de Voz Híbrido con estados: 'idle' | 'listening' | 'paused'
 * - En Android (.apk con Capacitor): usa el motor nativo @capacitor-community/speech-recognition
 *   en bucle persistente para que el usuario pueda hablar con pausas y dictar varias actividades seguidas.
 * - En navegador web: usa Web Speech API en modo continuo persistente.
 * - JAMÁS envía nada automáticamente al horario; solo entrega cada frase a la bandeja de revisión.
 */
export class VoiceService {
  constructor() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.SpeechRecognition = SpeechRecognition;
    this.recognition = null;
    this.state = 'idle'; // 'idle' | 'listening' | 'paused'
    this.restartTimer = null;
    this.callbacks = {};
    this.nativeLoopToken = 0;
  }

  get isNativeAndroid() {
    return Boolean(
      window.Capacitor?.isNativePlatform?.() &&
      window.Capacitor?.Plugins?.SpeechRecognition
    );
  }

  get nativeSpeechPlugin() {
    return window.Capacitor?.Plugins?.SpeechRecognition || null;
  }

  get isSupported() {
    return this.isNativeAndroid || Boolean(this.SpeechRecognition);
  }

  get isListening() {
    return this.state === 'listening';
  }

  get isPaused() {
    return this.state === 'paused';
  }

  getPreferredLang() {
    return (navigator.language && navigator.language.startsWith('es'))
      ? navigator.language
      : 'es-ES';
  }

  createWebRecognition() {
    const rec = new this.SpeechRecognition();
    rec.lang = this.getPreferredLang();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    return rec;
  }

  /**
   * Inicia o reanuda la escucha del micrófono (nativo en Android APK o Web Speech en navegador).
   */
  startListening(callbacks = {}) {
    if (Object.keys(callbacks).length > 0) {
      this.callbacks = callbacks;
    }

    if (this.isNativeAndroid) {
      this.startNativeListening();
      return;
    }

    this.startWebListening();
  }

  /**
   * Bucle de reconocimiento nativo en Android (Capacitor SpeechRecognition).
   * Permite pausas largas entre actividades sin cerrar la sesión hasta que el usuario pulse Pausar o Enviar.
   */
  async startNativeListening() {
    const { onInterim, onSegmentFinal, onStateChange, onError } = this.callbacks;
    const plugin = this.nativeSpeechPlugin;

    try {
      const avail = await plugin.available();
      if (!avail?.available) {
        onError?.('Reconocimiento de voz no disponible en este dispositivo.', 'unsupported');
        return;
      }

      let perm = await plugin.checkPermissions();
      if (perm.speechRecognition !== 'granted') {
        perm = await plugin.requestPermissions();
      }
      if (perm.speechRecognition !== 'granted') {
        onError?.('Permiso de micrófono denegado. Actívalo en Ajustes de la app.', 'not-allowed');
        return;
      }
    } catch (err) {
      onError?.('No se pudo inicializar el micrófono en Android.', 'start-failed');
      return;
    }

    this.state = 'listening';
    const myToken = ++this.nativeLoopToken;
    onStateChange?.(this.state);

    const runLoop = async () => {
      while (this.state === 'listening' && this.nativeLoopToken === myToken) {
        try {
          const res = await plugin.start({
            language: this.getPreferredLang(),
            maxResults: 1,
            partialResults: false,
            popup: false
          });

          if (this.state !== 'listening' || this.nativeLoopToken !== myToken) {
            break;
          }

          const phrase = res?.matches?.[0]?.trim();
          onInterim?.('');
          if (phrase) {
            onSegmentFinal?.(phrase);
          }

          await this.sleep(150);
        } catch (err) {
          if (this.state !== 'listening' || this.nativeLoopToken !== myToken) {
            break;
          }
          const msg = String(err?.message || err || '').toLowerCase();
          // Silencio / sin coincidencia / motor ocupado: simplemente seguimos esperando en el bucle
          if (
            msg.includes('no speech') ||
            msg.includes('no match') ||
            msg.includes('busy') ||
            msg.includes('timeout') ||
            msg.includes('client')
          ) {
            onInterim?.('');
            await this.sleep(250);
            continue;
          }

          if (msg.includes('permission')) {
            this.state = 'idle';
            onInterim?.('');
            onStateChange?.(this.state);
            onError?.('Permiso de micrófono denegado.', 'not-allowed');
            break;
          }

          // Reintento suave ante error transitorio
          onInterim?.('');
          await this.sleep(350);
        }
      }
    };

    runLoop();
  }

  /**
   * Escucha persistente en navegadores web (Chrome / Edge).
   */
  startWebListening() {
    const { onInterim, onSegmentFinal, onStateChange, onError } = this.callbacks;

    if (!this.SpeechRecognition) {
      onError?.(
        'Tu navegador no soporta voz directa. Abre en Chrome o Edge.',
        'unsupported'
      );
      return;
    }

    this.state = 'listening';
    onStateChange?.(this.state);

    const launchCycle = () => {
      if (this.state !== 'listening') return;

      this.recognition = this.createWebRecognition();

      this.recognition.onresult = (event) => {
        if (this.state !== 'listening') return;
        let interim = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript.trim();
          if (!piece) continue;

          if (event.results[i].isFinal) {
            onSegmentFinal?.(piece);
          } else {
            interim += piece + ' ';
          }
        }

        onInterim?.(interim.trim());
      };

      this.recognition.onerror = (event) => {
        if (event.error === 'no-speech' || event.error === 'aborted') {
          return;
        }

        if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'network') {
          this.state = 'idle';
          onStateChange?.(this.state);
          const errorMap = {
            'not-allowed': 'Permiso de micrófono denegado. Actívalo en el candado de la barra superior.',
            'service-not-allowed': 'Servicio de micrófono no permitido en este navegador.',
            'network': 'Este navegador bloquea la voz web (ej. Brave). Abre en Chrome/Edge o instala el APK.'
          };
          onError?.(errorMap[event.error], event.error);
        }
      };

      this.recognition.onend = () => {
        if (this.state === 'listening') {
          if (this.restartTimer) clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => {
            if (this.state !== 'listening') return;
            try {
              launchCycle();
            } catch (_) {}
          }, 100);
        }
      };

      try {
        this.recognition.start();
      } catch (_) {
        if (this.state === 'listening') {
          this.restartTimer = setTimeout(launchCycle, 250);
        }
      }
    };

    launchCycle();
  }

  pauseListening() {
    if (this.state !== 'listening') return;
    this.state = 'paused';
    this.nativeLoopToken++;

    if (this.isNativeAndroid) {
      this.nativeSpeechPlugin.stop().catch(() => {});
    } else {
      if (this.restartTimer) {
        clearTimeout(this.restartTimer);
        this.restartTimer = null;
      }
      if (this.recognition) {
        try {
          this.recognition.onend = null;
          this.recognition.stop();
        } catch (_) {}
      }
    }

    this.callbacks.onInterim?.('');
    this.callbacks.onStateChange?.(this.state);
  }

  resumeListening() {
    if (this.state === 'listening') return;
    this.startListening(this.callbacks);
  }

  stopListening() {
    this.state = 'idle';
    this.nativeLoopToken++;

    if (this.isNativeAndroid) {
      this.nativeSpeechPlugin.stop().catch(() => {});
    } else {
      if (this.restartTimer) {
        clearTimeout(this.restartTimer);
        this.restartTimer = null;
      }
      if (this.recognition) {
        try {
          this.recognition.onend = null;
          this.recognition.stop();
        } catch (_) {}
      }
    }

    this.callbacks.onInterim?.('');
    this.callbacks.onStateChange?.(this.state);
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
