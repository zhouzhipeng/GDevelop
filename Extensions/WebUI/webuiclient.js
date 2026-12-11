// Loaded as a classic script by an authored Web UI page.
(() => {
  'use strict';

  if (window === window.parent || window.GDevelopWebUI) return;
  const protocol = 'gdevelop-web-ui:1';
  const token = new URLSearchParams(location.hash.slice(1)).get('gd-web-ui');
  if (!token) return;
  const maxMessageLength = 256 * 1024;
  const maxPending = 128;
  const pending = new Map();
  const listeners = new Set();
  const inputListeners = new Set();
  const inputs = Object.create(null);
  let port;
  let id = 0;

  const connection = new Promise((resolve, reject) => {
    const receive = (event) => {
      if (
        event.source !== window.parent ||
        event.data?.protocol !== protocol ||
        event.data?.type !== 'connected' ||
        event.data?.token !== token ||
        event.ports.length !== 1
      )
        return;

      clearTimeout(timer);
      window.removeEventListener('message', receive);
      Object.assign(inputs, event.data.inputs);
      port = event.ports[0];
      port.onmessage = ({ data }) => {
        if (data?.type === 'reply') {
          const request = pending.get(data.id);
          if (!request) return;
          pending.delete(data.id);
          clearTimeout(request.timer);
          if (data.error) request.reject(new Error(data.error));
          else request.resolve(JSON.parse(data.payload));
        } else if (data?.type === 'stylesheets') {
          reloadStylesheets(data.paths, data.revision);
        } else if (data?.type === 'input') {
          const value = JSON.parse(data.payload);
          inputs[data.name] = value;
          notify(inputListeners, data.name, value);
        } else if (data?.type === 'message') {
          const payload = JSON.parse(data.payload);
          notify(listeners, data.name, payload);
        }
      };
      resolve();
    };

    const timer = setTimeout(() => {
      window.removeEventListener('message', receive);
      reject(new Error('Web UI connection timed out'));
    }, 2500);
    window.addEventListener('message', receive);
    window.parent.postMessage({ protocol, type: 'connect', token }, '*');
  });
  connection.catch(() => {});

  function notify(listeners, name, payload) {
    for (const listener of listeners) {
      try {
        listener(name, payload);
      } catch (error) {
        console.error(error);
      }
    }
  }

  function reloadStylesheets(paths, revision) {
    for (const link of document.querySelectorAll(
      'link[rel="stylesheet"][href]'
    )) {
      if (link.hasAttribute('data-gd-web-ui-reloading')) continue;
      const url = new URL(link.href);
      if (!paths.includes(url.pathname)) continue;
      const replacement = link.cloneNode();
      url.searchParams.set('gdWebUIRevision', revision);
      replacement.href = url.href;
      replacement.setAttribute('data-gd-web-ui-reloading', '');
      replacement.addEventListener(
        'load',
        () => {
          replacement.removeAttribute('data-gd-web-ui-reloading');
          link.remove();
        },
        { once: true }
      );
      replacement.addEventListener('error', () => replacement.remove(), {
        once: true,
      });
      link.after(replacement);
    }
  }

  function serialize(name, value) {
    if (typeof name !== 'string' || !name || name.length > 128) {
      throw new TypeError('Invalid Web UI message name');
    }
    const payload = JSON.stringify(value);
    if (typeof payload !== 'string' || payload.length > maxMessageLength) {
      throw new TypeError('Invalid Web UI payload');
    }
    return payload;
  }

  window.addEventListener(
    'pagehide',
    () => {
      port?.close();
      for (const request of pending.values()) {
        clearTimeout(request.timer);
        request.reject(
          new Error('Web UI connection closed before the request completed')
        );
      }
      pending.clear();
    },
    { once: true }
  );

  async function request(type, name, value) {
    const payload = serialize(name, value);
    await connection;
    if (pending.size >= maxPending)
      throw new Error('Too many pending Web UI requests');
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        const error = new Error(
          'Web UI request timed out before the result was confirmed'
        );
        error.uncertain = true;
        reject(error);
      }, 32000);
      pending.set(requestId, { resolve, reject, timer });
      port.postMessage({ type, id: requestId, name, payload });
    });
  }

  window.GDevelopWebUI = Object.freeze({
    connect: () => connection,
    getInput(name) {
      return structuredClone(inputs[name]);
    },
    onInput(listener) {
      inputListeners.add(listener);
      return () => inputListeners.delete(listener);
    },
    async send(name, value = null) {
      const payload = serialize(name, value);
      await connection;
      port.postMessage({ type: 'message', name, payload });
    },
    onMessage(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    request: (name, value = null) => request('request', name, value),
    desktopService: Object.freeze({
      invoke: (method, params = {}) =>
        request('desktop-service', method, params),
    }),
  });
})();
