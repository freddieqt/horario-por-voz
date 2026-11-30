import { DAYS_OF_WEEK, CATEGORIES, formatTime12h } from '../models/ScheduleItem.js';

export class ScheduleView {
  constructor() {
    this.dayTabsContainer = document.getElementById('day-tabs');
    this.scheduleContainer = document.getElementById('schedule-container');
    this.viewModeBtnDay = document.getElementById('btn-view-day');
    this.viewModeBtnWeek = document.getElementById('btn-view-week');
    this.currentDayTitle = document.getElementById('current-day-title');
    this.currentDayCount = document.getElementById('current-day-count');

    // Barra inferior y Bandeja de Detección Acumulativa
    this.quickInput = document.getElementById('quick-input');
    this.micBtn = document.getElementById('mic-btn');
    this.openManualModalBtn = document.getElementById('open-manual-btn');

    this.livePreviewBar = document.getElementById('live-preview-bar');
    this.voiceLiveBadge = document.getElementById('voice-live-badge');
    this.voiceStateText = document.getElementById('voice-state-text');
    this.btnPauseResumeVoice = document.getElementById('btn-pause-resume-voice');
    this.detectionCountTitle = document.getElementById('detection-count-title');
    this.interimSpeechBox = document.getElementById('interim-speech-box');
    this.detectedItemsList = document.getElementById('detected-items-list');
    this.dockCategoryChips = document.getElementById('dock-category-chips');
    this.btnConfirmSend = document.getElementById('btn-confirm-send');
    this.btnClearDraft = document.getElementById('btn-clear-draft');

    // Modal de formulario manual / edición
    this.formModal = document.getElementById('form-modal');
    this.formTitle = document.getElementById('form-modal-title');
    this.activityForm = document.getElementById('activity-form');
    this.inputId = document.getElementById('form-id');
    this.inputTitle = document.getElementById('form-title');
    this.inputStartTime = document.getElementById('form-start');
    this.inputEndTime = document.getElementById('form-end');
    this.inputNotes = document.getElementById('form-notes');
    this.dayCheckboxesContainer = document.getElementById('form-days-chips');
    this.categoryChipsContainer = document.getElementById('form-category-chips');
    this.deleteActivityBtn = document.getElementById('btn-delete-activity');

    // Modal de alerta de choque de horario
    this.conflictModal = document.getElementById('conflict-modal');
    this.conflictDetails = document.getElementById('conflict-details');
    this.btnConflictConfirm = document.getElementById('btn-conflict-confirm');
    this.btnConflictCancel = document.getElementById('btn-conflict-cancel');

    // Toast
    this.toastEl = document.getElementById('app-toast');
    this.toastTimer = null;
  }

  renderDockCategorySelector(selectedCategoryId) {
    this.dockCategoryChips.innerHTML = CATEGORIES.map(c => {
      const active = c.id === selectedCategoryId;
      return `
        <button
          type="button"
          class="dock-cat-chip ${active ? 'selected' : ''}"
          data-dock-cat="${c.id}"
          style="--chip-color: ${c.color};"
        >
          ${c.icon} ${c.label}
        </button>
      `;
    }).join('');
  }

  renderDayTabs(selectedDayId, weeklySchedule, todayDayId) {
    this.dayTabsContainer.innerHTML = DAYS_OF_WEEK.map(day => {
      const count = (weeklySchedule[day.id] || []).length;
      const isSelected = day.id === selectedDayId;
      const isToday = day.id === todayDayId;
      return `
        <button
          type="button"
          class="day-tab ${isSelected ? 'active' : ''} ${isToday ? 'is-today' : ''}"
          data-day="${day.id}"
          aria-label="${day.label}"
        >
          <span class="day-tab-short">${day.short}</span>
          <span class="day-tab-name">${day.label.slice(0, 3)}</span>
          <span class="day-tab-dot ${count > 0 ? 'has-items' : ''}">${count > 0 ? count : ''}</span>
        </button>
      `;
    }).join('');
  }

  renderSingleDayView(dayId, items, allConflictsIds = new Set()) {
    const dayObj = DAYS_OF_WEEK.find(d => d.id === dayId) || DAYS_OF_WEEK[0];
    this.currentDayTitle.textContent = dayObj.label;
    this.currentDayCount.textContent = items.length === 0
      ? 'Día libre'
      : `${items.length} ${items.length === 1 ? 'actividad' : 'actividades'}`;

    if (items.length === 0) {
      this.scheduleContainer.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🎙️</div>
          <h3>Sin actividades el ${dayObj.label}</h3>
          <p>Toca 🎙️ para hablar con pausas. Usa <strong>⏸️ Pausar</strong> cuando quieras y pulsa <strong>✅ Enviar al Horario</strong> al terminar:</p>
          <div class="example-chips">
            <button type="button" class="example-chip" data-example="Jueves de 8 a 9 universidad">
              + "Jueves de 8 a 9 universidad"
            </button>
            <button type="button" class="example-chip" data-example="Jueves de 9:20 a 10 universidad">
              + "Jueves de 9:20 a 10 universidad"
            </button>
            <button type="button" class="example-chip" data-example="De lunes a viernes de 7 a 8 am gimnasio">
              + "De lunes a viernes de 7 a 8 am gimnasio"
            </button>
          </div>
        </div>
      `;
      return;
    }

    this.scheduleContainer.innerHTML = `
      <div class="timeline-list">
        ${items.map(item => this.renderActivityCard(item, allConflictsIds.has(item.id))).join('')}
      </div>
    `;
  }

  renderFullWeekView(weeklySchedule, selectedDayId, allConflictsIds = new Set()) {
    this.currentDayTitle.textContent = 'Semana Completa';
    const total = Object.values(weeklySchedule).reduce((acc, arr) => acc + arr.length, 0);
    this.currentDayCount.textContent = `${total} en toda la semana`;

    this.scheduleContainer.innerHTML = `
      <div class="week-overview-list">
        ${DAYS_OF_WEEK.map(day => {
          const items = weeklySchedule[day.id] || [];
          return `
            <section class="week-day-group ${day.id === selectedDayId ? 'selected-group' : ''}" data-day-section="${day.id}">
              <header class="week-day-header" data-jump-day="${day.id}">
                <div class="week-day-title-wrap">
                  <span class="week-day-badge">${day.short}</span>
                  <h4>${day.label}</h4>
                </div>
                <span class="week-day-meta">${items.length === 0 ? 'Libre' : `${items.length} act.`}</span>
              </header>
              ${items.length === 0
                ? `<div class="week-day-empty">Sin actividades registradas</div>`
                : `<div class="week-day-items">
                    ${items.map(item => this.renderActivityCard(item, allConflictsIds.has(item.id), true)).join('')}
                   </div>`
              }
            </section>
          `;
        }).join('')}
      </div>
    `;
  }

  renderActivityCard(item, hasConflict = false, compact = false) {
    const cat = item.categoryInfo;
    return `
      <article
        class="activity-card ${compact ? 'compact' : ''} ${hasConflict ? 'has-conflict' : ''}"
        data-item-id="${item.id}"
        style="--cat-color: ${cat.color}; --cat-bg: ${cat.bg};"
      >
        <div class="activity-time-col">
          <span class="time-start">${formatTime12h(item.startTime)}</span>
          <span class="time-end">${formatTime12h(item.endTime)}</span>
        </div>
        <div class="activity-accent-bar"></div>
        <div class="activity-main-col">
          <div class="activity-top-row">
            <span class="activity-cat-tag">${cat.icon} ${cat.label}</span>
            ${hasConflict ? `<span class="conflict-badge" title="Se cruza con otra actividad">⚠️ Choque</span>` : ''}
          </div>
          <h4 class="activity-title">${this.escapeHtml(item.title)}</h4>
          ${item.notes ? `<p class="activity-notes">${this.escapeHtml(item.notes)}</p>` : ''}
        </div>
        <button type="button" class="activity-edit-btn" data-edit-id="${item.id}" aria-label="Editar">
          ✏️
        </button>
      </article>
    `;
  }

  /**
   * Renderiza la bandeja con TODAS las actividades acumuladas y el botón de Pausa/Continuar.
   */
  renderDetectionTray({
    stagedItems = [],
    typingPreviewItems = [],
    interimSpeech = '',
    voiceState = 'idle', // 'idle' | 'listening' | 'paused'
    selectedManualCategory = 'work'
  }) {
    const allPreviewItems = [...stagedItems, ...typingPreviewItems];
    const isVoiceActiveOrPaused = voiceState === 'listening' || voiceState === 'paused';
    const shouldShow = isVoiceActiveOrPaused || allPreviewItems.length > 0 || Boolean(interimSpeech);

    if (!shouldShow) {
      this.livePreviewBar.classList.add('hidden');
      return;
    }

    this.livePreviewBar.classList.remove('hidden');
    this.updateVoiceControlsUI(voiceState);

    this.detectionCountTitle.textContent = allPreviewItems.length > 0
      ? `${allPreviewItems.length} ${allPreviewItems.length === 1 ? 'actividad lista para enviar' : 'actividades listas para enviar'}`
      : 'Di tus actividades...';

    if (interimSpeech) {
      this.interimSpeechBox.classList.remove('hidden');
      this.interimSpeechBox.textContent = `🗣️ Escuchando: "${interimSpeech}..."`;
    } else {
      this.interimSpeechBox.classList.add('hidden');
      this.interimSpeechBox.textContent = '';
    }

    if (allPreviewItems.length === 0) {
      this.detectedItemsList.innerHTML = '';
    } else {
      this.detectedItemsList.innerHTML = allPreviewItems.map((item, idx) => {
        const dayLabels = item.days
          .map(id => DAYS_OF_WEEK.find(d => d.id === id)?.label || id)
          .join(', ');
        const isStaged = idx < stagedItems.length;

        return `
          <div class="detected-item-card ${isStaged ? 'staged' : 'live-typing'}">
            <div class="detected-item-main">
              <div class="detected-row-top">
                <span class="detected-badge-num">#${idx + 1}</span>
                <span class="detected-act-name">📌 ${this.escapeHtml(item.title)}</span>
              </div>
              <div class="detected-row-meta">
                <span>📅 ${dayLabels}</span>
                <span>⏰ ${formatTime12h(item.startTime)} - ${formatTime12h(item.endTime)}</span>
              </div>
            </div>
            ${isStaged ? `
              <button
                type="button"
                class="remove-staged-btn"
                data-remove-staged="${idx}"
                title="Quitar esta actividad"
              >✕</button>
            ` : ''}
          </div>
        `;
      }).join('');
    }

    this.renderDockCategorySelector(selectedManualCategory);

    this.btnConfirmSend.textContent = allPreviewItems.length > 1
      ? `✅ Enviar las ${allPreviewItems.length} actividades al Horario`
      : `✅ Enviar al Horario`;
  }

  /**
   * Actualiza los botones de Micrófono y Pausa según el estado ('idle' | 'listening' | 'paused').
   */
  updateVoiceControlsUI(voiceState) {
    const isListening = voiceState === 'listening';
    const isPaused = voiceState === 'paused';

    this.micBtn.classList.toggle('listening', isListening);
    this.micBtn.classList.toggle('paused', isPaused);
    this.micBtn.textContent = isListening ? '⏸️' : '🎙️';

    if (isListening) {
      this.voiceLiveBadge.classList.remove('hidden', 'paused-badge');
      this.voiceStateText.textContent = 'Micrófono abierto (puedes hacer pausas)';
      this.btnPauseResumeVoice.classList.remove('hidden');
      this.btnPauseResumeVoice.textContent = '⏸️ Pausar';
    } else if (isPaused) {
      this.voiceLiveBadge.classList.remove('hidden');
      this.voiceLiveBadge.classList.add('paused-badge');
      this.voiceStateText.textContent = 'Micrófono en pausa';
      this.btnPauseResumeVoice.classList.remove('hidden');
      this.btnPauseResumeVoice.textContent = '▶️ Seguir hablando';
    } else {
      this.voiceLiveBadge.classList.add('hidden');
      this.btnPauseResumeVoice.classList.add('hidden');
    }
  }

  setViewModeUI(mode) {
    const isDay = mode === 'day';
    this.viewModeBtnDay.classList.toggle('active', isDay);
    this.viewModeBtnWeek.classList.toggle('active', !isDay);
    this.dayTabsContainer.classList.toggle('compact-tabs', !isDay);
  }

  openFormModal({ mode = 'create', item = null, defaultDay = 'lunes' }) {
    const isEdit = mode === 'edit' && item;
    this.formTitle.textContent = isEdit ? 'Editar Actividad' : 'Nueva Actividad';
    this.inputId.value = isEdit ? item.id : '';
    this.inputTitle.value = isEdit ? item.title : '';
    this.inputStartTime.value = isEdit ? item.startTime : '08:00';
    this.inputEndTime.value = isEdit ? item.endTime : '09:00';
    this.inputNotes.value = isEdit ? (item.notes || '') : '';

    const selectedDays = isEdit ? [item.day] : [defaultDay];
    const selectedCategory = isEdit ? item.category : 'work';

    this.dayCheckboxesContainer.innerHTML = DAYS_OF_WEEK.map(d => {
      const active = selectedDays.includes(d.id);
      return `
        <button
          type="button"
          class="day-chip ${active ? 'selected' : ''}"
          data-form-day="${d.id}"
          data-single-select="${isEdit ? 'true' : 'false'}"
        >
          ${d.short} <span>${d.label.slice(0, 3)}</span>
        </button>
      `;
    }).join('');

    this.categoryChipsContainer.innerHTML = CATEGORIES.map(c => {
      const active = c.id === selectedCategory;
      return `
        <button
          type="button"
          class="cat-chip ${active ? 'selected' : ''}"
          data-form-cat="${c.id}"
          style="--chip-color: ${c.color};"
        >
          ${c.icon} ${c.label}
        </button>
      `;
    }).join('');

    this.deleteActivityBtn.classList.toggle('hidden', !isEdit);
    this.formModal.classList.remove('hidden');
    setTimeout(() => this.inputTitle.focus(), 80);
  }

  closeFormModal() {
    this.formModal.classList.add('hidden');
  }

  showConflictModal(conflicts, candidateInfo, onConfirm, onCancel) {
    const conflictListHtml = conflicts.map(c => {
      const dayLabel = DAYS_OF_WEEK.find(d => d.id === c.day)?.label || c.day;
      return `
        <li class="conflict-item">
          <strong>${dayLabel}: ${this.escapeHtml(c.title)}</strong>
          <span>${formatTime12h(c.startTime)} - ${formatTime12h(c.endTime)}</span>
        </li>
      `;
    }).join('');

    this.conflictDetails.innerHTML = `
      <p>Hay un cruce de horario con:</p>
      <ul class="conflict-list">${conflictListHtml}</ul>
      <p class="conflict-question">¿Deseas guardar de todas formas?</p>
    `;

    this.conflictModal.classList.remove('hidden');

    this.btnConflictConfirm.onclick = () => {
      this.conflictModal.classList.add('hidden');
      onConfirm?.();
    };

    this.btnConflictCancel.onclick = () => {
      this.conflictModal.classList.add('hidden');
      onCancel?.();
    };
  }

  showToast(message, type = 'success') {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastEl.textContent = message;
    this.toastEl.className = `app-toast show ${type}`;
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('show');
    }, 3400);
  }

  escapeHtml(str = '') {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
