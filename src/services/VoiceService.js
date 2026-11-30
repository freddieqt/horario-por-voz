/**
 * Servicio de Voz con estados: 'idle' | 'listening' | 'paused'
 * - JAMÁS envía nada automáticamente.
 * - Si está en 'listening' y el usuario se queda callado, el motor se auto-reconecta
 *   en segundo plano sin cortar la sesión.
 * - Si el usuario presiona "Pausar", pasa a estado 'paused' (conserva todo lo dicho)
 *   y puede presionar "Continuar" para seguir dictando.
 */
export class VoiceService {
  constructor() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.SpeechRecognition = SpeechRecognition;
    this.isSupported = Boolean(SpeechRecognition);
    this.recognition = null;
    this.state = 'idle'; // 'idle' | 'listening' | 'paused'
    this.restartTimer = null;
    this.callbacks = {};
  }

  get isListening() {
    return this.state === 'listening';
  }

  get isPaused() {
    return this.state === 'paused';
  }

  createRecognition() {
    const rec = new this.SpeechRecognition();
    const navLang = (navigator.language && navigator.language.startsWith('es'))
      ? navigator.language
      : 'es-ES';
    rec.lang = navLang;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    return rec;
  }

  /**
   * Inicia o reanuda la escucha del micrófono.
   */
  startListening(callbacks = {}) {
    if (Object.keys(callbacks).length > 0) {
      this.callbacks = callbacks;
    }
    const { onInterim, onSegmentFinal, onStateChange, onError } = this.callbacks;

    if (!this.isSupported) {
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

      this.recognition = this.createRecognition();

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
        // Silencio ('no-speech') o reinicio ('aborted'): NO cerramos la sesión
        if (event.error === 'no-speech' || event.error === 'aborted') {
          return;
        }

        if (event.error === 'not-allowed' || event.error === 'service-not-allowed' || event.error === 'network') {
          this.state = 'idle';
          onStateChange?.(this.state);
          const errorMap = {
            'not-allowed': 'Permiso de micrófono denegado. Actívalo en el candado de la barra superior.',
            'service-not-allowed': 'Servicio de micrófono no permitido en este navegador.',
            'network': 'Este navegador bloquea la voz web (ej. Brave). Abre http://localhost:8080 en Chrome o Edge.'
          };
          onError?.(errorMap[event.error], event.error);
        }
      };

      this.recognition.onend = () => {
        // Si sigue en modo 'listening' (el usuario solo se quedó callado un rato),
        // volvemos a arrancar el micrófono automáticamente sin mandar nada.
        if (this.state === 'listening') {
          if (this.restartTimer) clearTimeout(this.restartTimer);
          this.restartTimer = setTimeout(() => {
            if (this.state !== 'listening') return;
            try {
              launchCycle();
            } catch (_) {
              // Ignorar
            }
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

  /**
   * Pausa el micrófono temporalmente sin borrar lo que ya dictó.
   */
  pauseListening() {
    if (this.state !== 'listening') return;
    this.state = 'paused';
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
    this.callbacks.onInterim?.('');
    this.callbacks.onStateChange?.(this.state);
  }

  /**
   * Reanuda el micrófono después de una pausa.
   */
  resumeListening() {
    if (this.state === 'listening') return;
    this.startListening(this.callbacks);
  }

  /**
   * Detiene por completo el micrófono.
   */
  stopListening() {
    this.state = 'idle';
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
    this.callbacks.onInterim?.('');
    this.callbacks.onStateChange?.(this.state);
  }
}
