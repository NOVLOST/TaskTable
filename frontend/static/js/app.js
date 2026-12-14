/*
 * Вся клиентская логика «Доски задач».
 * Зависит от window.API (см. api.js).
 */
(function () {
  'use strict';

  // ---------- Константы ----------
  var TIMEZONE = 'Europe/Ulyanovsk';
  var DAY_NAMES = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  var HOURS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00',
               '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'];
  var START_HOUR = 8;
  var CELL_HEIGHT = 64; // px — совпадает с CSS (.board-day-cell { height: 4rem })

  // ---------- Состояние ----------
  var state = {
    user: null,
    week: 'current',          // 'current' | 'next'
    assigneeFilter: 'all',    // 'all' | '<id>'
    tasks: [],
    users: [],
  };

  // ---------- Утилиты ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function timeToMinutes(t) {
    var parts = String(t).split(':');
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
  }

  function dateToEpochDay(dateStr) {
    var parts = String(dateStr).split('-').map(Number);
    return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86400000);
  }

  function taskInterval(task) {
    var start = dateToEpochDay(task.date) * 1440 + timeToMinutes(task.start_time);
    var end = start + task.duration_hours * 60;
    return { start: start, end: end };
  }

  function tasksOverlap(a, b) {
    var ia = taskInterval(a);
    var ib = taskInterval(b);
    return ia.start < ib.end && ib.start < ia.end;
  }

  // ---------- Дата/время в Europe/Ulyanovsk ----------
  function getNowUlyanovsk() {
    var fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    });
    var parts = fmt.formatToParts(new Date());
    var o = {};
    parts.forEach(function (p) { o[p.type] = p.value; });
    return {
      year: parseInt(o.year, 10),
      month: parseInt(o.month, 10),
      day: parseInt(o.day, 10),
      hour: parseInt(o.hour, 10),
      minute: parseInt(o.minute, 10),
    };
  }

  function getMondayUlyanovsk() {
    var now = getNowUlyanovsk();
    var utc = new Date(Date.UTC(now.year, now.month - 1, now.day));
    var dow = utc.getUTCDay(); // 0 = Вс
    var offset = (dow + 6) % 7; // дней с понедельника
    utc.setUTCDate(utc.getUTCDate() - offset);
    return utc;
  }

  function addDaysUtc(date, days) {
    var d = new Date(date.getTime());
    d.setUTCDate(d.getUTCDate() + days);
    return d;
  }

  function formatDateYmd(date) {
    var y = date.getUTCFullYear();
    var m = String(date.getUTCMonth() + 1).padStart(2, '0');
    var d = String(date.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function formatDayLabel(dateStr) {
    var d = new Date(dateStr + 'T00:00:00Z');
    var day = String(d.getUTCDate()).padStart(2, '0');
    var month = String(d.getUTCMonth() + 1).padStart(2, '0');
    return day + '.' + month;
  }

  function formatDateHuman(dateStr) {
    var d = new Date(dateStr + 'T00:00:00Z');
    var day = String(d.getUTCDate()).padStart(2, '0');
    var month = String(d.getUTCMonth() + 1).padStart(2, '0');
    var year = d.getUTCFullYear();
    return day + '.' + month + '.' + year;
  }

  function computeWeekDates(week) {
    var monday = getMondayUlyanovsk();
    var shift = week === 'next' ? 7 : 0;
    var start = addDaysUtc(monday, shift);
    var days = [];
    for (var i = 0; i < 7; i++) {
      days.push(formatDateYmd(addDaysUtc(start, i)));
    }
    return days;
  }

  // ---------- Toast ----------
  function toast(message, type) {
    type = type || 'info';
    var root = document.getElementById('toast-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'toast-root';
      root.className = 'fixed top-4 right-4 z-50 flex flex-col gap-2';
      document.body.appendChild(root);
    }
    var el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(function () {
      el.classList.add('toast-hide');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 350);
    }, 3500);
  }

  // ---------- Модалки ----------
  function openModal(templateId, populate) {
    var tpl = document.getElementById(templateId);
    if (!tpl) { toast('Шаблон модалки не найден: ' + templateId, 'error'); return null; }
    var node = tpl.content.cloneNode(true);
    var overlay = node.querySelector('.modal-overlay');
    if (!overlay) { toast('Некорректный шаблон модалки', 'error'); return null; }

    overlay.addEventListener('mousedown', function (e) {
      if (e.target === overlay) closeModal(overlay);
    });
    $$('.modal-close', overlay).forEach(function (b) {
      b.addEventListener('click', function () { closeModal(overlay); });
    });

    var escHandler = function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') closeModal(overlay);
    };
    document.addEventListener('keydown', escHandler);
    overlay._escHandler = escHandler;

    var root = document.getElementById('modal-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'modal-root';
      document.body.appendChild(root);
    }
    root.appendChild(overlay);

    if (populate) populate(overlay);

    var firstInput = overlay.querySelector('input, select, textarea, button');
    if (firstInput) setTimeout(function () { try { firstInput.focus(); } catch (e) {} }, 10);

    return overlay;
  }

  function closeModal(overlay) {
    if (!overlay) return;
    if (overlay._escHandler) {
      document.removeEventListener('keydown', overlay._escHandler);
      overlay._escHandler = null;
    }
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
  }

  function confirmAction(opts) {
    return openModal('tpl-modal-confirm', function (overlay) {
      var titleEl = overlay.querySelector('[data-title]');
      var msgEl = overlay.querySelector('[data-message]');
      var confirmBtn = overlay.querySelector('[data-action="confirm"]');
      if (titleEl) titleEl.textContent = opts.title || 'Подтверждение';
      if (msgEl) msgEl.textContent = opts.message || '';
      if (confirmBtn) {
        confirmBtn.addEventListener('click', function () {
          Promise.resolve()
            .then(function () { return opts.onConfirm(); })
            .then(function () { closeModal(overlay); })
            .catch(function (err) {
              toast(err && err.message ? err.message : 'Ошибка', 'error');
            });
        });
      }
    });
  }

  // ---------- Смена пароля ----------
  function openChangePasswordModal() {
    openModal('tpl-modal-change-password', function (overlay) {
      var form = overlay.querySelector('form');
      var errorBox = overlay.querySelector('[data-error]');
      var saveBtn = overlay.querySelector('[data-action="save"]');
      var f = form.elements;

      function setError(msg) {
        if (!errorBox) return;
        errorBox.textContent = msg || '';
        errorBox.classList.toggle('hidden', !msg);
      }

      saveBtn.addEventListener('click', async function () {
        setError('');
        var currentPwd = f.current_password.value;
        var newPwd = f.new_password.value;
        if (!currentPwd || !newPwd) {
          setError('Заполните оба поля');
          return;
        }
        if (newPwd.length < 6) {
          setError('Новый пароль должен содержать минимум 6 символов');
          return;
        }
        try {
          saveBtn.disabled = true;
          await API.auth.changePassword(currentPwd, newPwd);
          toast('Пароль изменён', 'success');
          closeModal(overlay);
        } catch (err) {
          setError(err && err.message ? err.message : 'Не удалось сменить пароль');
        } finally {
          saveBtn.disabled = false;
        }
      });
    });
  }

  // ---------- Выход ----------
  async function handleLogout() {
    try { await API.auth.logout(); } catch (e) { /* ignore */ }
    window.location.href = '/login';
  }

  // ---------- Общий init шапки ----------
  function initHeader() {
    var logoutBtn = document.getElementById('btn-logout');
    if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);
    var changeBtn = document.getElementById('btn-change-password');
    if (changeBtn) changeBtn.addEventListener('click', openChangePasswordModal);
  }

  // ---------- Страница логина ----------
  function initLogin() {
    var form = document.getElementById('login-form');
    var errorBox = document.getElementById('login-error');
    if (!form) return;

    function setError(msg) {
      if (!errorBox) return;
      errorBox.textContent = msg || '';
      errorBox.classList.toggle('hidden', !msg);
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      setError('');
      var f = form.elements;
      var username = (f.username.value || '').trim();
      var password = f.password.value || '';
      var remember = !!(f.remember_me && f.remember_me.checked);
      if (!username || !password) {
        setError('Введите имя пользователя и пароль');
        return;
      }
      var submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await API.auth.login(username, password, remember);
        window.location.href = '/';
      } catch (err) {
        setError(err && err.message ? err.message : 'Неверные учётные данные');
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  // ---------- Доска ----------
  function assignLanes(dayTasks) {
    var sorted = dayTasks.slice().sort(function (a, b) {
      var sa = timeToMinutes(a.start_time);
      var sb = timeToMinutes(b.start_time);
      if (sa !== sb) return sa - sb;
      return (a.id || 0) - (b.id || 0);
    });

    var lanes = []; // lanes[i] — массив end-времён задач в этой дорожке
    var laneMap = {};
    for (var i = 0; i < sorted.length; i++) {
      var t = sorted[i];
      var s = timeToMinutes(t.start_time);
      var e = s + t.duration_hours * 60;
      var laneIdx = -1;
      for (var li = 0; li < lanes.length; li++) {
        var fits = lanes[li].every(function (endMin) { return endMin <= s; });
        if (fits) { laneIdx = li; break; }
      }
      if (laneIdx === -1) {
        laneIdx = lanes.length;
        lanes.push([]);
      }
      lanes[laneIdx].push(e);
      laneMap[t.id] = laneIdx;
    }
    return { laneMap: laneMap, totalLanes: lanes.length };
  }

  function createTaskBlock(task, lane, totalLanes) {
    var startH = timeToMinutes(task.start_time) / 60 - START_HOUR;
    var top = startH * CELL_HEIGHT;
    var height = task.duration_hours * CELL_HEIGHT - 4;

    var el = document.createElement('div');
    el.className = 'task-block';
    el.dataset.taskId = String(task.id);

    var laneWidthPct = 100 / Math.max(totalLanes, 1);
    var leftPct = lane * laneWidthPct;

    el.style.top = (top + 2) + 'px';
    el.style.height = height + 'px';
    el.style.left = 'calc(' + leftPct + '% + 2px)';
    el.style.width = 'calc(' + laneWidthPct + '% - 4px)';
    el.style.zIndex = String(10 - lane);

    var meta = task.start_time + ' · ' + task.duration_hours + ' ч';
    if (task.assignee_username) meta += ' · ' + task.assignee_username;

    el.innerHTML =
      '<div class="task-block-title">' + escapeHtml(task.address) + '</div>' +
      '<div class="task-block-meta">' + escapeHtml(meta) + '</div>';

    el.addEventListener('click', function (ev) {
      ev.stopPropagation();
      handleTaskClick(task);
    });

    return el;
  }

  function renderBoard() {
    var board = document.getElementById('board');
    if (!board) return;

    var days = computeWeekDates(state.week);
    var weekStart = days[0];
    var weekEnd = days[6];

    var visibleTasks = state.tasks.filter(function (t) {
      if (!t.date) return false;
      if (t.date < weekStart || t.date > weekEnd) return false;
      if (state.assigneeFilter !== 'all' &&
          String(t.assignee_id) !== String(state.assigneeFilter)) {
        return false;
      }
      return true;
    });

    board.innerHTML = '';

    // Заголовок (дни)
    var headerRow = document.createElement('div');
    headerRow.className = 'board-header-row';
    headerRow.innerHTML = '<div class="board-header-spacer"></div>';
    for (var i = 0; i < 7; i++) {
      var head = document.createElement('div');
      head.className = 'board-day-header';
      head.dataset.day = String(i);
      head.innerHTML =
        '<div class="day-name">' + DAY_NAMES[i] + '</div>' +
        '<div class="day-date">' + formatDayLabel(days[i]) + '</div>';
      headerRow.appendChild(head);
    }
    board.appendChild(headerRow);

    // Тело
    var body = document.createElement('div');
    body.className = 'board-body';

    // Часы
    var hoursCol = document.createElement('div');
    hoursCol.className = 'board-hours';
    HOURS.forEach(function (h) {
      var el = document.createElement('div');
      el.className = 'board-hour-label';
      el.textContent = h;
      hoursCol.appendChild(el);
    });
    body.appendChild(hoursCol);

    // Дни
    var daysWrap = document.createElement('div');
    daysWrap.className = 'board-days';

    for (var d = 0; d < 7; d++) {
      (function (dayIdx) {
        var dayCol = document.createElement('div');
        dayCol.className = 'board-day';
        dayCol.dataset.day = String(dayIdx);

        var cellsWrap = document.createElement('div');
        cellsWrap.className = 'board-day-cells';
        for (var h = 0; h < 12; h++) {
          (function (hourIdx) {
            var cell = document.createElement('div');
            cell.className = 'board-day-cell';
            cell.dataset.hour = String(hourIdx);
            if (state.user && state.user.role !== 'worker') {
              cell.addEventListener('click', function () {
                handleCellClick(dayIdx, hourIdx, days[dayIdx]);
              });
            }
            cellsWrap.appendChild(cell);
          })(h);
        }
        dayCol.appendChild(cellsWrap);

        var tasksWrap = document.createElement('div');
        tasksWrap.className = 'board-day-tasks';

        var dayTasks = visibleTasks.filter(function (t) { return t.date === days[dayIdx]; });
        var laneInfo = assignLanes(dayTasks);

        dayTasks.forEach(function (t) {
          var lane = laneInfo.laneMap[t.id] || 0;
          tasksWrap.appendChild(createTaskBlock(t, lane, laneInfo.totalLanes));
        });

        dayCol.appendChild(tasksWrap);
        daysWrap.appendChild(dayCol);
      })(d);
    }

    body.appendChild(daysWrap);
    board.appendChild(body);
  }

  function handleCellClick(dayIndex, hourIndex, dateStr) {
    if (!state.user || state.user.role === 'worker') return;
    openTaskForm({
      mode: 'create',
      date: dateStr,
      start_time: HOURS[hourIndex],
    });
  }

  function handleTaskClick(task) {
    if (!state.user) return;
    if (state.user.role === 'worker') {
      openTaskView(task);
    } else {
      openTaskForm({ mode: 'edit', task: task });
    }
  }

  // ---------- Просмотр задачи ----------
  function openTaskView(task) {
    openModal('tpl-modal-task-view', function (overlay) {
      var fields = overlay.querySelectorAll('[data-field]');
      var map = {
        address: task.address || '—',
        description: task.description || '—',
        date: formatDateHuman(task.date),
        time: task.start_time + ' (до ' +
              (timeToMinutes(task.start_time) + task.duration_hours * 60) / 60 +
              ':00)',
        duration: task.duration_hours + ' ч',
        assignee: task.assignee_username || '— не назначен —',
      };
      // время в человекочитаемом виде
      var endMin = timeToMinutes(task.start_time) + task.duration_hours * 60;
      var endH = Math.floor(endMin / 60);
      var endM = endMin % 60;
      map.time = task.start_time + ' — ' +
        String(endH).padStart(2, '0') + ':' + String(endM).padStart(2, '0');

      fields.forEach(function (el) {
        var key = el.getAttribute('data-field');
        if (key in map) el.textContent = map[key];
      });
    });
  }

  // ---------- Форма задачи ----------
  function populateAssigneeSelect(select) {
    select.innerHTML = '<option value="">— не назначен —</option>';
    (state.users || []).forEach(function (u) {
      var opt = document.createElement('option');
      opt.value = String(u.id);
      opt.textContent = u.username + ' (' + u.role + ')';
      select.appendChild(opt);
    });
  }

  function populateStartTimeSelect(select) {
    select.innerHTML = '';
    HOURS.forEach(function (h) {
      var opt = document.createElement('option');
      opt.value = h;
      opt.textContent = h;
      select.appendChild(opt);
    });
  }

  function validateTaskForm(data, excludeId) {
    if (!data.address || !data.address.trim()) return 'Укажите адрес';
    if (!data.description || !data.description.trim()) return 'Укажите описание';
    if (!data.date) return 'Укажите дату';
    if (!data.start_time) return 'Укажите время начала';
    if (HOURS.indexOf(data.start_time) === -1) return 'Недопустимое время начала';
    var dur = Number(data.duration_hours);
    if (!Number.isInteger(dur) || dur < 1 || dur > 12) {
      return 'Длительность должна быть целым числом от 1 до 12';
    }
    if (data.assignee_id) {
      var conflict = findConflict(data, excludeId);
      if (conflict) {
        return 'Конфликт: у сотрудника уже есть задача на это время ' +
          '(' + conflict.start_time + ', ' + conflict.duration_hours + ' ч)';
      }
    }
    return null;
  }

  function findConflict(newTask, excludeId) {
    var newId = excludeId;
    for (var i = 0; i < state.tasks.length; i++) {
      var t = state.tasks[i];
      if (newId !== undefined && newId !== null && t.id === newId) continue;
      if (String(t.assignee_id) !== String(newTask.assignee_id)) continue;
      if (tasksOverlap(newTask, t)) return t;
    }
    return null;
  }

  function openTaskForm(opts) {
    var mode = opts.mode; // 'create' | 'edit'
    var task = opts.task || null;

    openModal('tpl-modal-task-form', function (overlay) {
      var form = overlay.querySelector('form');
      var titleEl = overlay.querySelector('.modal-title');
      var errorBox = overlay.querySelector('[data-error]');
      var saveBtn = overlay.querySelector('[data-action="save"]');
      var deleteBtn = overlay.querySelector('[data-action="delete"]');
      var f = form.elements;

      titleEl.textContent = mode === 'create' ? 'Новая задача' : 'Редактирование задачи';

      populateStartTimeSelect(f.start_time);
      populateAssigneeSelect(f.assignee_id);

      f.address.value = task ? (task.address || '') : '';
      f.description.value = task ? (task.description || '') : '';
      f.date.value = task ? (task.date || '') : (opts.date || '');
      f.start_time.value = task ? (task.start_time || '08:00') : (opts.start_time || '08:00');
      f.duration_hours.value = task ? task.duration_hours : 1;
      f.assignee_id.value = task && task.assignee_id ? String(task.assignee_id) : '';

      function setError(msg) {
        if (!errorBox) return;
        errorBox.textContent = msg || '';
        errorBox.classList.toggle('hidden', !msg);
      }

      if (mode === 'edit' && task && deleteBtn) {
        deleteBtn.style.display = '';
        deleteBtn.addEventListener('click', function () {
          confirmAction({
            title: 'Удалить задачу?',
            message: 'Задача «' + (task.address || '') + '» будет удалена безвозвратно.',
            onConfirm: async function () {
              await API.tasks.remove(task.id);
              closeModal(overlay);
              toast('Задача удалена', 'success');
              await reloadTasks();
            },
          });
        });
      }

      saveBtn.addEventListener('click', async function () {
        setError('');
        var dur = parseInt(f.duration_hours.value, 10);
        var payload = {
          address: (f.address.value || '').trim(),
          description: (f.description.value || '').trim(),
          date: f.date.value,
          start_time: f.start_time.value,
          duration_hours: dur,
          assignee_id: f.assignee_id.value ? parseInt(f.assignee_id.value, 10) : null,
        };

        var errMsg = validateTaskForm(payload, mode === 'edit' && task ? task.id : undefined);
        if (errMsg) { setError(errMsg); return; }

        saveBtn.disabled = true;
        try {
          if (mode === 'create') {
            await API.tasks.create(payload);
            toast('Задача создана', 'success');
          } else {
            await API.tasks.update(task.id, payload);
            toast('Задача обновлена', 'success');
          }
          closeModal(overlay);
          await reloadTasks();
        } catch (err) {
          setError(err && err.message ? err.message : 'Не удалось сохранить задачу');
        } finally {
          saveBtn.disabled = false;
        }
      });
    });
  }

  // ---------- Загрузка задач ----------
  async function reloadTasks() {
    try {
      var tasks = await API.tasks.list(state.week, state.assigneeFilter);
      state.tasks = tasks || [];
      renderBoard();
    } catch (err) {
      toast(err && err.message ? err.message : 'Ошибка загрузки задач', 'error');
    }
  }

  // ---------- Загрузка пользователей (для фильтра/форм) ----------
  async function loadUsersForFilter() {
    try {
      var users = await API.users.list();
      state.users = users || [];
    } catch (err) {
      // manager/admin точно могут — если ошибка, значит бэкенд недоступен
      toast(err && err.message ? err.message : 'Ошибка загрузки сотрудников', 'error');
      state.users = [];
    }

    var select = document.getElementById('filter-assignee');
    if (select) {
      select.innerHTML = '<option value="all">Все</option>';
      state.users.forEach(function (u) {
        var opt = document.createElement('option');
        opt.value = String(u.id);
        opt.textContent = u.username + ' (' + u.role + ')';
        select.appendChild(opt);
      });
      select.value = state.assigneeFilter;
    }
  }

  // ---------- Board init ----------
  async function initBoard() {
    initHeader();

    try {
      state.user = await API.auth.me();
    } catch (err) {
      window.location.href = '/login';
      return;
    }

    // Фильтр доступен только manager/admin
    var filterWrap = document.getElementById('filter-wrap');
    if (state.user.role === 'worker') {
      state.assigneeFilter = String(state.user.id);
      if (filterWrap) filterWrap.style.display = 'none';
    } else {
      state.assigneeFilter = 'all';
      if (filterWrap) filterWrap.style.display = '';
      await loadUsersForFilter();
    }

    // Переключатель недель
    var btnCur = document.getElementById('btn-week-current');
    var btnNext = document.getElementById('btn-week-next');

    function updateWeekTabs() {
      if (btnCur) btnCur.classList.toggle('active', state.week === 'current');
      if (btnNext) btnNext.classList.toggle('active', state.week === 'next');
    }

    if (btnCur) btnCur.addEventListener('click', async function () {
      if (state.week === 'current') return;
      state.week = 'current';
      updateWeekTabs();
      await reloadTasks();
    });
    if (btnNext) btnNext.addEventListener('click', async function () {
      if (state.week === 'next') return;
      state.week = 'next';
      updateWeekTabs();
      await reloadTasks();
    });

    // Фильтр по сотруднику
    var filterSelect = document.getElementById('filter-assignee');
    if (filterSelect) {
      filterSelect.addEventListener('change', async function () {
        state.assigneeFilter = filterSelect.value;
        await reloadTasks();
      });
    }

    updateWeekTabs();

    // Первичная загрузка
    try {
      state.tasks = await API.tasks.list(state.week, state.assigneeFilter) || [];
    } catch (err) {
      toast(err && err.message ? err.message : 'Ошибка загрузки задач', 'error');
      state.tasks = [];
    }
    renderBoard();
  }

  // ---------- Админ-панель ----------
  function renderSqlResult(container, data) {
    if (!data || !data.columns || !data.rows || data.rows.length === 0) {
      var rc = data && typeof data.rowcount === 'number' ? data.rowcount : 0;
      container.innerHTML = '<p class="text-sm text-gray-500">Строк: ' + rc + '</p>';
      return;
    }
    var table = document.createElement('table');
    table.className = 'sql-result-table';

    var thead = document.createElement('thead');
    var headerRow = document.createElement('tr');
    data.columns.forEach(function (c) {
      var th = document.createElement('th');
      th.textContent = c;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    var tbody = document.createElement('tbody');
    data.rows.forEach(function (row) {
      var tr = document.createElement('tr');
      (row || []).forEach(function (cell) {
        var td = document.createElement('td');
        td.textContent = cell === null ? 'NULL' : String(cell);
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    container.innerHTML = '';
    container.appendChild(table);
    var info = document.createElement('p');
    info.className = 'text-xs text-gray-500 mt-2';
    info.textContent = 'Строк: ' + data.rowcount;
    container.appendChild(info);
  }

  async function loadUsersAdmin() {
    try {
      var users = await API.users.list();
      state.users = users || [];
    } catch (err) {
      toast(err && err.message ? err.message : 'Ошибка загрузки пользователей', 'error');
      state.users = [];
    }

    var container = document.getElementById('users-list');
    if (!container) return;
    container.innerHTML = '';

    (state.users || []).forEach(function (u) {
      var row = document.createElement('div');
      row.className = 'user-row';
      row.innerHTML =
        '<div class="user-info">' +
          '<span class="font-medium">' + escapeHtml(u.username) + '</span>' +
          '<span class="role-badge role-' + escapeHtml(u.role) + '">' + escapeHtml(u.role) + '</span>' +
        '</div>' +
        '<button type="button" class="btn btn-danger btn-sm" data-action="delete-user">Удалить</button>';

      var delBtn = row.querySelector('[data-action="delete-user"]');
      delBtn.addEventListener('click', function () {
        confirmAction({
          title: 'Удалить пользователя?',
          message: 'Пользователь «' + u.username + '» будет удалён.',
          onConfirm: async function () {
            await API.users.remove(u.id);
            toast('Пользователь удалён', 'success');
            await loadUsersAdmin();
          },
        });
      });

      container.appendChild(row);
    });
  }

  async function loadLogs() {
    var pre = document.getElementById('logs-output');
    if (!pre) return;
    pre.textContent = 'Загрузка...';
    try {
      var data = await API.admin.logs(200);
      var lines = (data && data.lines) || [];
      pre.textContent = lines.length ? lines.join('\n') : '(пусто)';
    } catch (err) {
      pre.textContent = 'Ошибка: ' + (err && err.message ? err.message : 'неизвестная');
    }
  }

  async function initAdmin() {
    initHeader();

    try {
      state.user = await API.auth.me();
    } catch (err) {
      window.location.href = '/login';
      return;
    }
    if (state.user.role !== 'admin') {
      window.location.href = '/';
      return;
    }

    // Табы
    $$('.tab-btn[data-admin-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-admin-tab');
        $$('.tab-btn[data-admin-tab]').forEach(function (b) {
          b.classList.toggle('active', b === btn);
        });
        $$('.admin-tab-content').forEach(function (el) {
          el.classList.toggle('hidden', el.id !== 'admin-tab-' + tab);
        });
        if (tab === 'logs') loadLogs();
        if (tab === 'users') loadUsersAdmin();
      });
    });

    // Создание пользователя
    var createForm = document.getElementById('user-create-form');
    if (createForm) {
      createForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var f = createForm.elements;
        var payload = {
          username: (f.username.value || '').trim(),
          password: f.password.value || '',
          role: f.role.value,
        };
        if (!payload.username || !payload.password) {
          toast('Заполните все поля', 'error');
          return;
        }
        try {
          await API.users.create(payload);
          toast('Пользователь создан', 'success');
          createForm.reset();
          await loadUsersAdmin();
        } catch (err) {
          toast(err && err.message ? err.message : 'Ошибка создания', 'error');
        }
      });
    }

    // SQL
    var sqlBtn = document.getElementById('btn-sql-run');
    if (sqlBtn) {
      sqlBtn.addEventListener('click', async function () {
        var queryEl = document.getElementById('sql-query');
        var resultEl = document.getElementById('sql-result');
        if (!queryEl || !resultEl) return;
        var query = queryEl.value.trim();
        if (!query) {
          toast('Введите SQL-запрос', 'error');
          return;
        }
        resultEl.innerHTML = '<p class="text-sm text-gray-500">Выполнение...</p>';
        sqlBtn.disabled = true;
        try {
          var data = await API.admin.sql(query);
          renderSqlResult(resultEl, data);
        } catch (err) {
          resultEl.innerHTML = '<div class="error-box">' +
            escapeHtml(err && err.message ? err.message : 'Ошибка выполнения') + '</div>';
        } finally {
          sqlBtn.disabled = false;
        }
      });
    }

    // Логи
    var refreshBtn = document.getElementById('btn-logs-refresh');
    if (refreshBtn) refreshBtn.addEventListener('click', loadLogs);

    await loadUsersAdmin();
  }

  // ---------- Точка входа ----------
  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('login-form')) {
      initLogin();
    } else if (document.getElementById('board')) {
      initBoard();
    } else if (document.getElementById('admin-tab-users')) {
      initAdmin();
    }
  });
})();