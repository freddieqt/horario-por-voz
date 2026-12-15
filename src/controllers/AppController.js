import { DAYS_OF_WEEK, timeToMinutes } from '../models/ScheduleItem.js';

/**
 * Controlador Principal:
 * - NUNCA envía actividades automáticamente al quedarse callado.
 * - Soporta Pausar (⏸️) y Reanudar (▶️) el micrófono cuantas veces quiera el usuario.
 * - Acumula todas las actividades dictadas en `this.stagedActivities` y solo las guarda
 *   en el horario cuando el usuario presiona explícitamente el botón "✅ Enviar al Horario".
 */
export class AppController {
  constructor({ scheduleService, parserService, voiceService, notificationService, view }) {
    this.scheduleService = scheduleService;
    this.parserService = parserService;
    this.voiceService = voiceService;
    this.notificationService = notificationService;
    this.view = view;

    this.todayDayId = this.detectTodayDayId();
    this.selectedDayId = this.todayDayId;
    this.viewMode = 'day';
    this.needsExactAlarmPrompt = false;

    this.stagedActivities = [];
    this.currentInterimSpeech = '';
  }

  init() {
    this.bindEvents();
    this.refreshUI();
    this.initNotifications();
  }

  async initNotifications() {
    if (!this.notificationService) return;
    const enabled = this.notificationService.isEnabled();
    this.view.setNotificationsUI(enabled, false);

    if (enabled) {
      const perm = await this.notificationService.requestPermission();
      if (perm.granted) {
        this.needsExactAlarmPrompt = Boolean(perm.needsExactAlarmPrompt);
        this.view.setNotificationsUI(true, this.needsExactAlarmPrompt);
        await this.syncNotifications();
      } else {
        this.notificationService.setEnabled(false);
        this.view.setNotificationsUI(false, false);
      }
    }
  }

  async syncNotifications() {
    if (!this.notificationService) return;
    await this.notificationService.syncSchedule(this.scheduleService.getAllSorted());
  }

  detectTodayDayId() {
    const jsDay = new Date().getDay();
    const map = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
    return map[jsDay] || 'lunes';
  }

  computeAllConflictIds() {
    const conflictIds = new Set();
    const weekly = this.scheduleService.getWeeklySchedule();

    for (const dayId of Object.keys(weekly)) {
      const items = weekly[dayId];
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (items[i].startMinutes < items[j].endMinutes && items[i].endMinutes > items[j].startMinutes) {
            conflictIds.add(items[i].id);
            conflictIds.add(items[j].id);
          }
        }
      }
    }
    return conflictIds;
  }

  refreshUI() {
    const weekly = this.scheduleService.getWeeklySchedule();
    const conflictIds = this.computeAllConflictIds();

    this.view.setViewModeUI(this.viewMode);
    this.view.renderDayTabs(this.selectedDayId, weekly, this.todayDayId);

    if (this.viewMode === 'day') {
      const dayItems = weekly[this.selectedDayId] || [];
      this.view.renderSingleDayView(this.selectedDayId, dayItems, conflictIds);
    } else {
      this.view.renderFullWeekView(weekly, this.selectedDayId, conflictIds);
    }
  }

  bindEvents() {
    // 1. Pestañas L-M-X-J-V-S-D
    this.view.dayTabsContainer.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-day]');
      if (!tab) return;
      this.selectedDayId = tab.dataset.day;
      if (this.viewMode !== 'day') {
        this.viewMode = 'day';
      }
      this.refreshUI();
      this.refreshDetectionTray();
    });

    // 2. Modo Día / Semana
    this.view.viewModeBtnDay.addEventListener('click', () => {
      this.viewMode = 'day';
      this.refreshUI();
    });

    this.view.viewModeBtnWeek.addEventListener('click', () => {
      this.viewMode = 'week';
      this.refreshUI();
    });

    // 2b. Botón campanita de notificaciones silenciosas + banner de alarmas exactas
    this.view.notifToggleBtn?.addEventListener('click', () => {
      this.handleToggleNotifications();
    });

    this.view.btnEnableExactAlarm?.addEventListener('click', async () => {
      await this.notificationService?.openExactAlarmSettings();
    });

    // Al volver a abrir la app desde Ajustes de Android, re-verificamos permiso de alarmas exactas
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.notificationService?.isEnabled()) {
        this.initNotifications();
      }
    });

    // 3. Tarjetas o ejemplos
    this.view.scheduleContainer.addEventListener('click', (e) => {
      const exampleChip = e.target.closest('[data-example]');
      if (exampleChip) {
        this.addPhraseToStagedQueue(exampleChip.dataset.example);
        return;
      }

      const jumpHeader = e.target.closest('[data-jump-day]');
      if (jumpHeader) {
        this.selectedDayId = jumpHeader.dataset.jumpDay;
        this.viewMode = 'day';
        this.refreshUI();
        return;
      }

      const card = e.target.closest('[data-item-id]');
      if (card) {
        const item = this.scheduleService.getById(card.dataset.itemId);
        if (item) {
          this.view.openFormModal({
            mode: 'edit',
            item,
            defaultDay: this.selectedDayId
          });
        }
      }
    });

    // 4. Entrada de texto en la barra inferior
    this.view.quickInput.addEventListener('input', () => {
      this.refreshDetectionTray();
    });

    this.view.quickInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (this.view.quickInput.value.trim()) {
          this.addPhraseToStagedQueue(this.view.quickInput.value.trim());
          this.view.quickInput.value = '';
          this.refreshDetectionTray();
        }
      }
    });

    // 5. Quitar una actividad individual de la lista detectada
    this.view.detectedItemsList.addEventListener('click', (e) => {
      const removeBtn = e.target.closest('[data-remove-staged]');
      if (!removeBtn) return;
      const idx = parseInt(removeBtn.dataset.removeStaged, 10);
      if (!isNaN(idx)) {
        this.stagedActivities.splice(idx, 1);
        this.refreshDetectionTray();
      }
    });

    // 6. Botón "✅ Enviar al Horario" (ÚNICO LUGAR QUE GUARDA LAS ACTIVIDADES)
    this.view.btnConfirmSend.addEventListener('click', () => {
      this.handleConfirmSend();
    });

    // 8. Botón "⏸️ Pausar / ▶️ Seguir hablando" dentro del panel
    this.view.btnPauseResumeVoice.addEventListener('click', () => {
      if (this.voiceService.isListening) {
        // Si había una frase a medio pronunciar al pausar, la guardamos en la bandeja
        if (this.currentInterimSpeech.trim()) {
          this.addPhraseToStagedQueue(this.currentInterimSpeech.trim());
          this.currentInterimSpeech = '';
        }
        this.voiceService.pauseListening();
      } else {
        this.startOrResumeVoice();
      }
    });

    // 9. Botón "Borrar ✕"
    this.view.btnClearDraft.addEventListener('click', () => {
      this.voiceService.stopListening();
      this.stagedActivities = [];
      this.currentInterimSpeech = '';
      this.view.quickInput.value = '';
      this.refreshDetectionTray();
    });

    // 10. Botón principal de Micrófono (Si está apagado o en pausa -> escucha; si está escuchando -> pausa)
    this.view.micBtn.addEventListener('click', () => {
      if (this.voiceService.isListening) {
        if (this.currentInterimSpeech.trim()) {
          this.addPhraseToStagedQueue(this.currentInterimSpeech.trim());
          this.currentInterimSpeech = '';
        }
        this.voiceService.pauseListening();
      } else {
        this.startOrResumeVoice();
      }
    });

    // 11. Modal manual
    this.view.openManualModalBtn.addEventListener('click', () => {
      this.view.openFormModal({
        mode: 'create',
        defaultDay: this.selectedDayId
      });
    });

    document.getElementById('close-form-modal').addEventListener('click', () => {
      this.view.closeFormModal();
    });

    this.view.formModal.addEventListener('click', (e) => {
      if (e.target === this.view.formModal) {
        this.view.closeFormModal();
      }
    });

    this.view.dayCheckboxesContainer.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-form-day]');
      if (!chip) return;
      const isSingle = chip.dataset.singleSelect === 'true';

      if (isSingle) {
        this.view.dayCheckboxesContainer
          .querySelectorAll('.day-chip')
          .forEach(c => c.classList.remove('selected'));
        chip.classList.add('selected');
      } else {
        chip.classList.toggle('selected');
      }
    });

    this.view.categoryChipsContainer.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-form-cat]');
      if (!chip) return;
      this.view.categoryChipsContainer
        .querySelectorAll('.cat-chip')
        .forEach(c => c.classList.remove('selected'));
      chip.classList.add('selected');
    });

    this.view.activityForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this.handleManualFormSubmit();
    });

    this.view.deleteActivityBtn.addEventListener('click', () => {
      const id = this.view.inputId.value;
      if (!id) return;
      this.scheduleService.deleteItem(id);
      this.view.closeFormModal();
      this.refreshUI();
      this.syncNotifications();
      this.view.showToast('Actividad eliminada', 'info');
    });
  }

  addPhraseToStagedQueue(phraseText) {
    const parsedList = this.parserService.parseMultipleInputs(phraseText, this.selectedDayId);
    for (const item of parsedList) {
      if (item && item.isValid) {
        this.stagedActivities.push(item);
      }
    }
    this.refreshDetectionTray();
  }

  refreshDetectionTray() {
    const rawTyping = this.view.quickInput.value.trim();
    const typingPreviewItems = rawTyping
      ? this.parserService.parseMultipleInputs(rawTyping, this.selectedDayId)
      : [];

    this.view.renderDetectionTray({
      stagedItems: this.stagedActivities,
      typingPreviewItems,
      interimSpeech: this.currentInterimSpeech,
      voiceState: this.voiceService.state
    });
  }

  /**
   * Inicia o reanuda la grabación sin borrar lo anterior.
   */
  startOrResumeVoice() {
    this.voiceService.startListening({
      onStateChange: () => {
        this.refreshDetectionTray();
      },
      onInterim: (interimText) => {
        this.currentInterimSpeech = interimText;
        this.refreshDetectionTray();
      },
      onSegmentFinal: (finalPhrase) => {
        // Solo agrega la frase a la lista en pantalla, JAMÁS la envía al horario sola
        this.currentInterimSpeech = '';
        this.addPhraseToStagedQueue(finalPhrase);
      },
      onError: (errMsg, errCode) => {
        this.currentInterimSpeech = '';
        this.refreshDetectionTray();
        this.view.showToast(errMsg, 'warn');
        if (errCode === 'network' || errCode === 'unsupported') {
          this.view.quickInput.focus();
        }
      }
    });
  }

  /**
   * Guarda las actividades en el horario ÚNICAMENTE cuando el usuario toca "✅ Enviar al Horario".
   */
  handleConfirmSend() {
    const remainingInterim = this.currentInterimSpeech.trim();
    this.voiceService.stopListening();
    this.currentInterimSpeech = '';

    const remainingText = this.view.quickInput.value.trim() || remainingInterim;
    if (remainingText) {
      const extra = this.parserService.parseMultipleInputs(remainingText, this.selectedDayId);
      this.stagedActivities.push(...extra);
    }

    if (this.stagedActivities.length === 0) {
      this.view.showToast('Di o escribe al menos una actividad antes de enviar', 'warn');
      return;
    }

    const itemsToSave = [...this.stagedActivities];

    const executeBatchSave = () => {
      for (const act of itemsToSave) {
        this.scheduleService.addItemsForDays({
          title: act.title,
          days: act.days,
          startTime: act.startTime,
          endTime: act.endTime
        });
      }

      if (itemsToSave[0]?.days?.length > 0) {
        this.selectedDayId = itemsToSave[0].days[0];
      }

      this.stagedActivities = [];
      this.currentInterimSpeech = '';
      this.view.quickInput.value = '';
      this.refreshDetectionTray();
      this.refreshUI();
      this.syncNotifications();

      this.view.showToast(
        itemsToSave.length === 1
          ? `Actividad enviada al horario`
          : `${itemsToSave.length} actividades enviadas y ordenadas`,
        'success'
      );
    };

    const allConflicts = [];
    for (const act of itemsToSave) {
      const c = this.scheduleService.findConflictsForMultipleDays({
        days: act.days,
        startTime: act.startTime,
        endTime: act.endTime
      });
      allConflicts.push(...c);
    }

    if (allConflicts.length > 0) {
      this.view.showConflictModal(
        allConflicts,
        itemsToSave[0],
        () => executeBatchSave(),
        () => {
          this.refreshDetectionTray();
        }
      );
    } else {
      executeBatchSave();
    }
  }

  handleManualFormSubmit() {
    const id = this.view.inputId.value;
    const title = this.view.inputTitle.value.trim();
    const startTime = this.view.inputStartTime.value;
    const endTime = this.view.inputEndTime.value;
    const notes = this.view.inputNotes.value.trim();

    const selectedDays = Array.from(
      this.view.dayCheckboxesContainer.querySelectorAll('.day-chip.selected')
    ).map(el => el.dataset.formDay);

    const selectedCatEl = this.view.categoryChipsContainer.querySelector('.cat-chip.selected');
    const category = selectedCatEl ? selectedCatEl.dataset.formCat : 'other';

    if (!title) {
      this.view.showToast('Ingresa el nombre de la actividad', 'warn');
      return;
    }

    if (selectedDays.length === 0) {
      this.view.showToast('Selecciona al menos un día', 'warn');
      return;
    }

    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      this.view.showToast('La hora de fin debe ser mayor a la de inicio', 'warn');
      return;
    }

    const performPersist = () => {
      if (id) {
        this.scheduleService.updateItem(id, {
          title,
          day: selectedDays[0],
          startTime,
          endTime,
          category,
          notes
        });
        this.selectedDayId = selectedDays[0];
        this.view.showToast('Actividad actualizada', 'success');
      } else {
        this.scheduleService.addItemsForDays({
          title,
          days: selectedDays,
          startTime,
          endTime,
          category,
          notes
        });
        this.selectedDayId = selectedDays[0];
        this.view.showToast('Actividad agregada al horario', 'success');
      }

      this.view.closeFormModal();
      this.refreshUI();
      this.syncNotifications();
    };

    const conflicts = this.scheduleService.findConflictsForMultipleDays(
      { days: selectedDays, startTime, endTime },
      id || null
    );

    if (conflicts.length > 0) {
      this.view.showConflictModal(
        conflicts,
        { title, startTime, endTime },
        () => performPersist(),
        () => {}
      );
    } else {
      performPersist();
    }
  }

  async handleToggleNotifications() {
    if (!this.notificationService) return;

    if (this.notificationService.isEnabled()) {
      this.notificationService.setEnabled(false);
      await this.notificationService.cancelAll();
      this.needsExactAlarmPrompt = false;
      this.view.setNotificationsUI(false, false);
      this.view.showToast('Notificaciones desactivadas', 'info');
      return;
    }

    const perm = await this.notificationService.requestPermission();
    if (!perm.granted) {
      this.notificationService.setEnabled(false);
      this.view.setNotificationsUI(false, false);
      this.view.showToast(perm.message || 'No se concedió permiso de notificaciones', 'warn');
      return;
    }

    this.notificationService.setEnabled(true);
    this.needsExactAlarmPrompt = Boolean(perm.needsExactAlarmPrompt);
    this.view.setNotificationsUI(true, this.needsExactAlarmPrompt);
    const { scheduledCount } = await this.notificationService.syncSchedule(
      this.scheduleService.getAllSorted()
    );

    this.view.showToast(
      scheduledCount > 0
        ? `Avisos silenciosos activados (${scheduledCount} programados)`
        : 'Avisos silenciosos activados',
      'success'
    );
  }
}
