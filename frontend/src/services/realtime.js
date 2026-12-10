const CHANNEL_NAME = 'kpc_live_sync';

class RealtimeSyncBus {
  constructor() {
    this.listeners = new Set();
    this.statusListeners = new Set();
    this.ws = null;
    this.wsConnected = false;
    this.wsRetries = 0;
    this.lastVersion = null;
    this.localVersion = 1;
    this.pollActive = false;
    this.channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
    this.tabId = `tab-${Math.random().toString(36).slice(2, 9)}`;

    if (this.channel) {
      this.channel.onmessage = (evt) => {
        if (evt.data && evt.data.originTab !== this.tabId) {
          this.localVersion = Math.max(this.localVersion + 1, Number(evt.data.syncVersion || 0));
          this._notifyListeners(evt.data);
        }
      };
    }

    const isLocalDev =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (isLocalDev) {
      this._connectWebSocket();
    }
    this._startVersionPolling();
  }

  _connectWebSocket() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/updates`;
    try {
      this.ws = new WebSocket(wsUrl);
      this.ws.onopen = () => {
        this.wsConnected = true;
        this.wsRetries = 0;
        this._notifyStatus();
        this._heartbeat = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send('ping');
          }
        }, 25000);
      };
      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.event === 'PONG') return;
          this._notifyListeners({ ...data, source: 'websocket' });
        } catch {
          // ignore malformed ws message
        }
      };
      this.ws.onclose = () => {
        this.wsConnected = false;
        this._notifyStatus();
        if (this._heartbeat) clearInterval(this._heartbeat);
        if (this.wsRetries < 2) {
          this.wsRetries += 1;
          setTimeout(() => this._connectWebSocket(), 3500);
        }
      };
      this.ws.onerror = () => {
        this.wsConnected = false;
        this._notifyStatus();
      };
    } catch {
      this.wsConnected = false;
    }
  }

  _startVersionPolling() {
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await fetch('/api/sync/version', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        this.pollActive = true;
        this._notifyStatus();
        if (this.lastVersion === null) {
          this.lastVersion = data.version;
          return;
        }
        if (data.version !== this.lastVersion) {
          this.lastVersion = data.version;
          this._notifyListeners({
            event: data.last_event || 'SERVER_SYNC',
            payload: data,
            source: 'sync_poll',
            timestamp: data.updated_at || new Date().toISOString(),
          });
        }
      } catch {
        // retry on next tick
      }
    };
    poll();
    this._pollTimer = setInterval(poll, 15000);
  }

  publishLocal(event, payload = {}) {
    this.localVersion += 1;
    const msg = {
      event,
      payload: { ...(payload || {}), syncVersion: this.localVersion },
      originTab: this.tabId,
      source: 'broadcast_channel',
      syncVersion: this.localVersion,
      timestamp: new Date().toISOString(),
    };
    if (this.channel) {
      this.channel.postMessage(msg);
    }
    // Notify same-tab subscribers immediately (BroadcastChannel only delivers to other tabs)
    this._notifyListeners({ ...msg, source: 'local_tab' });
    return this.localVersion;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  subscribeStatus(fn) {
    this.statusListeners.add(fn);
    fn(this.wsConnected || this.pollActive);
    return () => this.statusListeners.delete(fn);
  }

  _notifyListeners(msg) {
    this.listeners.forEach((fn) => fn(msg));
  }

  _notifyStatus() {
    this.statusListeners.forEach((fn) => fn(this.wsConnected || this.pollActive));
  }
}

export const realtimeBus = new RealtimeSyncBus();
