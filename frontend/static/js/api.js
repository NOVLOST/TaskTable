/*
 * Тонкий слой API-клиента.
 * Подключается ДО app.js (см. base.html / login.html).
 * Все мутации отправляют X-CSRF-Token (из <meta name="csrf-token"> или cookie csrftoken).
 */
(function (global) {
  'use strict';

  function getCsrfToken() {
    var meta = document.querySelector('meta[name="csrf-token"]');
    if (meta && meta.getAttribute('content')) {
      return meta.getAttribute('content');
    }
    var m = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function extractErrorMessage(data, status) {
    if (!data) return 'Ошибка ' + status;
    if (typeof data === 'string') return data;
    if (typeof data.detail === 'string') return data.detail;
    if (typeof data.error === 'string') return data.error;
    if (typeof data.message === 'string') return data.message;
    if (Array.isArray(data.detail) && data.detail.length) {
      return data.detail.map(function (d) {
        return d.msg || JSON.stringify(d);
      }).join('; ');
    }
    try { return JSON.stringify(data); } catch (e) { return 'Ошибка ' + status; }
  }

  async function request(method, url, body, options) {
    options = options || {};
    var headers = Object.assign({ 'Accept': 'application/json' }, options.headers || {});
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].indexOf(method.toUpperCase()) !== -1) {
      headers['X-CSRF-Token'] = getCsrfToken();
    }

    var resp;
    try {
      resp = await fetch(url, {
        method: method,
        headers: headers,
        credentials: 'same-origin',
        body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
      });
    } catch (netErr) {
      var e = new Error('Сетевая ошибка: ' + (netErr.message || netErr));
      e.status = 0;
      throw e;
    }

    if (resp.status === 204) return null;

    var data = null;
    var ct = resp.headers.get('content-type') || '';
    if (ct.indexOf('application/json') !== -1) {
      try { data = await resp.json(); } catch (e) { data = null; }
    } else {
      try { data = await resp.text(); } catch (e) { data = null; }
    }

    if (!resp.ok) {
      var err = new Error(extractErrorMessage(data, resp.status));
      err.status = resp.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  global.API = {
    auth: {
      login: function (username, password, remember_me) {
        return request('POST', '/api/auth/login', {
          username: username,
          password: password,
          remember_me: !!remember_me,
        });
      },
      logout: function () { return request('POST', '/api/auth/logout'); },
      me: function () { return request('GET', '/api/auth/me'); },
      changePassword: function (current_password, new_password) {
        return request('POST', '/api/auth/change-password', {
          current_password: current_password,
          new_password: new_password,
        });
      },
    },

    users: {
      list: function () { return request('GET', '/api/users'); },
      create: function (payload) { return request('POST', '/api/users', payload); },
      remove: function (id) { return request('DELETE', '/api/users/' + encodeURIComponent(id)); },
    },

    tasks: {
      list: function (week, assignee_id) {
        var params = new URLSearchParams();
        params.set('week', week || 'current');
        if (assignee_id === undefined || assignee_id === null || assignee_id === 'all') {
          params.set('assignee_id', 'all');
        } else {
          params.set('assignee_id', String(assignee_id));
        }
        return request('GET', '/api/tasks?' + params.toString());
      },
      create: function (payload) { return request('POST', '/api/tasks', payload); },
      update: function (id, payload) { return request('PUT', '/api/tasks/' + encodeURIComponent(id), payload); },
      remove: function (id) { return request('DELETE', '/api/tasks/' + encodeURIComponent(id)); },
    },

    admin: {
      sql: function (query) { return request('POST', '/api/admin/sql', { query: query }); },
      logs: function (lines) {
        lines = lines || 200;
        return request('GET', '/api/admin/logs?lines=' + encodeURIComponent(lines));
      },
    },

    _request: request,
  };
})(window);