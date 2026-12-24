/* =====================================================================
   아크 리프트 (Arc Rift) 실시간 온라인 — 듀얼 트랜스포트 네트워킹 (net.js)
   · WebRTC P2P 모드 (기본): PeerJS 공용 시그널링(CDN) + 내장 WebRTC DataChannel
       - 호스트: 6자리 방 코드(ARC-742) → 고정 Peer ID 'aogrfv1742' 로 대기
       - 게스트: ?room=ARC-742 초대 링크 → 같은 Peer ID 로 직결
     (PeerJS CDN 이 막힌 환경에서는 자동으로 다른 CDN 을 시도합니다)
   · WebSocket 서버 모드: ?ws=wss://... · 로비의 서버 주소 저장 · 같은 출처 서버 자동 감지
       - 서버가 방 코드 매칭 · 랜덤 퀵매치 FIFO 큐 · 릴레이 · 서버 권한 랭킹을 담당
   · 공통: ping/pong 왕복 지연(RTT) · clock/clockAck 시계 오프셋(호스트 시각 동기화)
   ===================================================================== */
(function () {
  'use strict';

  var CDNS = [
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.4/peerjs.min.js'
  ];
  var PREFIX = 'aogrfv1';
  var LS_WS = 'aog.wsUrl';
  var ICE = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };

  var NET = {
    state: { transport: null, role: null, room: null, status: 'idle', rtt: 0, offset: 0, peerRtt: 0, connected: false, error: '', serverOnline: false },
    onMessage: function () {},
    onStatus: function () {},
    _wsUrl: '',
    stats: { sent: 0, recv: 0, bytesOut: 0, bytesIn: 0 }
  };

  /* ---------- 유틸 ---------- */
  function emit() { try { NET.onStatus(Object.assign({}, NET.state)); } catch (e) {} }

  function normCode(raw) {
    var s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    s = s.replace(/^(?:ARC|AOG)/, '');
    var m = s.match(/\d{3,4}/);
    if (!m) return '';
    return 'ARC-' + m[0].slice(-3);
  }
  function genCode() { return 'ARC-' + (100 + Math.floor(Math.random() * 900)); }
  function peerIdOf(code) { return PREFIX + String(code || '').replace(/\D/g, '').slice(-3); }

  function normWsUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (s.indexOf('/') === 0) {
      var sch = (location.protocol === 'https:') ? 'wss:' : 'ws:';
      s = sch + '//' + location.host + s;
    } else if (!/^wss?:\/\//i.test(s)) {
      if (/^https?:\/\//i.test(s)) s = s.replace(/^http/i, 'ws');
      else s = ((location.protocol === 'https:') ? 'wss://' : 'ws://') + s;
    }
    // 끝이 / 이거나 경로가 없으면 /ws 를 붙이지 않고 그대로 사용(서버가 / 와 /ws 모두 허용)
    return s.replace(/\/+$/, '') || s;
  }
  function wsToHttpBase(wsUrl) {
    var s = String(wsUrl || '').replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
    s = s.replace(/\/+$/, '');
    return s.replace(/\/ws$/i, '');
  }
  function probeHealth(base) {
    if (!base) return Promise.resolve(false);
    var ctrl = null, to = null;
    try { ctrl = new AbortController(); to = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 3500); } catch (e) {}
    return fetch(base.replace(/\/+$/, '') + '/api/health', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return !!(j && ((j.service === 'aog-online' || j.service === 'arc-rift-online' || j.ok === true))); })
      .catch(function () { return false; })
      .then(function (v) { if (to) clearTimeout(to); return v; });
  }

  /* ---------- 전송 ---------- */
  NET.normCode = normCode;
  NET.genCode = genCode;
  NET.peerIdOf = peerIdOf;
  NET.normWsUrl = normWsUrl;

  NET.setWsUrl = function (url) {
    NET._wsUrl = normWsUrl(url);
    try { if (NET._wsUrl) localStorage.setItem(LS_WS, NET._wsUrl); else localStorage.removeItem(LS_WS); } catch (e) {}
    return NET._wsUrl;
  };
  NET.getWsUrl = function () { return NET._wsUrl; };
  NET.useWs = function () { return !!NET._wsUrl; };
  NET.probeWs = function (url) {
    var u = normWsUrl(url) || NET._wsUrl;
    if (!u) return Promise.resolve(false);
    return probeHealth(wsToHttpBase(u)).then(function (ok) { NET.state.serverOnline = ok; emit(); return ok; });
  };

  NET.init = function (opts) {
    opts = opts || {};
    try { var saved = localStorage.getItem(LS_WS); if (saved) NET._wsUrl = normWsUrl(saved); } catch (e) {}
    if (!(location.protocol === 'http:' || location.protocol === 'https:')) return;
    // GitHub Pages 등 정적 호스팅: 같은 출처 /api 가 없으므로 404 프로브를 생략한다(콘솔 에러 0건 유지)
    var STATIC_HOST = /(^|\.)github\.io$/i.test(location.hostname);
    if (STATIC_HOST && !NET._wsUrl) {
      NET.state.serverOnline = false;
      if (opts.onServerDetected) opts.onServerDetected('', false, true);
      emit();
      return;
    }
    // 1) 같은 출처(서버로 직접 서빙 중인 경우) 자동 감지
    probeHealth(location.origin).then(function (ok) {
      if (ok) {
        NET.state.serverOnline = true;
        var wsUrl = ((location.protocol === 'https:') ? 'wss://' : 'ws://') + location.host + '/ws';
        NET._wsUrl = wsUrl;
        if (opts.onServerDetected) opts.onServerDetected(wsUrl, true, true);
        emit();
      } else if (NET._wsUrl) {
        // 2) 저장된 / ?ws= 로 지정한 서버 상태 확인 (CORS 허용)
        probeHealth(wsToHttpBase(NET._wsUrl)).then(function (ok2) {
          NET.state.serverOnline = !!ok2;
          if (opts.onServerDetected) opts.onServerDetected(NET._wsUrl, !!ok2, true);
          emit();
        }, function () { if (opts.onServerDetected) opts.onServerDetected(NET._wsUrl, false, true); });
      } else {
        NET.state.serverOnline = false;
        if (opts.onServerDetected) opts.onServerDetected('', false, true);
        emit();
      }
    });
  };

  NET.send = function (msg) {
    if (!msg) return false;
    var t = NET.state.transport;
    if (t === 'ws') {
      if (ws && ws.readyState === 1) {
        var s = JSON.stringify(msg);
        try { ws.send(s); NET.stats.sent++; NET.stats.bytesOut += s.length; return true; } catch (e) { return false; }
      }
      return false;
    }
    if (t === 'p2p') {
      if (conn && conn.open) {
        try { conn.send(msg); NET.stats.sent++; try { NET.stats.bytesOut += JSON.stringify(msg).length; } catch (e) {} return true; } catch (e) { return false; }
      }
      return false;
    }
    return false;
  };
  NET.sendControl = NET.send;
  NET.setRoom = function (room, role) { NET.state.room = room || null; if (role) NET.state.role = role; emit(); };
  NET.clearRoom = function () { NET.state.room = null; NET.state.role = null; NET.state.connected = false; NET.state.status = 'idle'; emit(); };

  /* ---------- 수신 공통 ---------- */
  function handleIncoming(m) {
    if (!m || typeof m !== 'object' || !m.type) return;
    NET.stats.recv++;
    if (m.type === 'ping') { NET.send({ type: 'pong', t: m.t, te: m.te, ht: Date.now() }); return; }
    if (m.type === 'pong') {
      var r = Math.max(0, performance.now() - (Number(m.t) || 0));
      NET.state.rtt = Math.round(r);
      emit();
      return;
    }
    if (m.type === 'clock') { NET.send({ type: 'clockAck', t: m.t, te: m.te, ht: Date.now() }); return; }
    if (m.type === 'clockAck') {
      if (m.te != null && m.ht != null) {
        var pr = Math.max(0, performance.now() - (Number(m.t) || 0));
        NET.state.peerRtt = Math.round(pr);
        // peer(수신자 입장에서 상대) 시각 - 내 시각
        NET.state.offset = Number(m.ht) - (Number(m.te) + pr / 2);
        if (NET.state.transport === 'p2p') NET.state.rtt = Math.round(pr);
        emit();
      }
      return;
    }
    try { NET.onMessage(m); } catch (e) { if (window.console) console.warn('[net] onMessage error', e); }
  }

  /* ---------- WebSocket 트랜스포트 ---------- */
  var ws = null, wsQueue = [], wsTries = 0, wsReconnectTimer = 0, wsPingTimer = 0, clockTimer = 0;

  function wsSendRaw(obj) {
    if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); return true; } catch (e) {} }
    wsQueue.push(obj);
    return false;
  }
  function wsConnect() {
    var url = NET._wsUrl;
    if (ws && ws.readyState === 1) return Promise.resolve();
    if (!url) return Promise.reject(new Error('no_ws_url'));
    return new Promise(function (resolve, reject) {
      var sock;
      try { sock = new WebSocket(url); } catch (e) { reject(e); return; }
      ws = sock;
      var settled = false;
      sock.onopen = function () {
        settled = true; wsTries = 0;
        NET.state.transport = 'ws'; NET.state.connected = true; NET.state.status = 'connected'; NET.state.error = '';
        startLoops();
        var q = wsQueue.splice(0);
        for (var i = 0; i < q.length; i++) { try { sock.send(JSON.stringify(q[i])); } catch (e) {} }
        emit(); resolve();
      };
      sock.onmessage = function (ev) {
        var d = null;
        try { d = JSON.parse(ev.data); } catch (e) { return; }
        if (d && d.type === 'pong') { NET.stats.recv++; NET.state.rtt = Math.round(Math.max(0, performance.now() - (Number(d.t) || 0))); emit(); return; }
        handleIncoming(d);
      };
      sock.onerror = function () { if (!settled) { settled = true; reject(new Error('ws_error')); } };
      sock.onclose = function () {
        stopLoops();
        if (!settled) { settled = true; reject(new Error('ws_closed')); return; }
        var was = NET.state.connected;
        NET.state.connected = false;
        var inRoom = !!NET.state.room;
        if (inRoom && (NET.state.status === 'connected' || NET.state.status === 'waiting' || NET.state.status === 'searching')) {
          NET.state.status = 'reconnecting'; emit();
          wsTries++;
          if (wsTries <= 6) {
            var delay = Math.min(5000, 700 * wsTries);
            wsReconnectTimer = setTimeout(function () {
              wsConnect().then(function () {
                // 같은 uid 로 재입장 시도 (서버가 같은 방 슬롯에 재부착)
                NET.send({ type: 'hello', uid: NET._uid || '', nick: NET._nick || '', profile: NET._profile || {} });
                if (NET.state.room) NET.send({ type: 'join', room: NET.state.room, uid: NET._uid || '', nick: NET._nick || '', profile: NET._profile || {}, rejoin: true });
              }).catch(function () {});
            }, delay);
          } else { NET.state.status = 'closed'; emit(); }
        } else if (was) { NET.state.status = 'closed'; emit(); }
      };
    });
  }
  function stopWs() {
    stopLoops();
    wsQueue = [];
    try { if (ws) { ws.onclose = null; ws.onerror = null; ws.close(); } } catch (e) {}
    ws = null;
  }

  /* ---------- WebRTC P2P 트랜스포트 (PeerJS CDN + 내장 DataChannel) ---------- */
  var PeerCtor = null, peer = null, conn = null, p2pTries = 0, peerLoading = null;

  function loadPeerJs() {
    if (window.Peer) { PeerCtor = window.Peer; return Promise.resolve(PeerCtor); }
    if (peerLoading) return peerLoading;
    peerLoading = new Promise(function (resolve, reject) {
      var i = 0;
      function tryNext() {
        if (i >= CDNS.length) { peerLoading = null; reject(new Error('peerjs_cdn_failed')); return; }
        var url = CDNS[i++];
        var s = document.createElement('script');
        s.src = url; s.async = true; s.crossOrigin = 'anonymous';
        var to = setTimeout(function () { try { s.remove(); } catch (e) {} tryNext(); }, 7000);
        s.onload = function () {
          clearTimeout(to);
          if (window.Peer) { PeerCtor = window.Peer; peerLoading = null; resolve(window.Peer); }
          else { try { s.remove(); } catch (e) {} tryNext(); }
        };
        s.onerror = function () { clearTimeout(to); try { s.remove(); } catch (e) {} tryNext(); };
        document.head.appendChild(s);
      }
      tryNext();
    });
    return peerLoading;
  }
  function peerOpen(p) {
    return new Promise(function (resolve, reject) {
      var done = false;
      p.on('open', function () { if (!done) { done = true; resolve(p); } });
      p.on('error', function (err) { if (!done) { done = true; reject(err); } });
    });
  }
  function handlePeerErr(err) {
    var t = err && err.type;
    if (t === 'peer-unavailable') { NET.state.error = 'no_room'; NET.state.status = 'error'; emit(); }
    else if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed' || t === 'disconnected') {
      NET.state.error = 'signal_failed';
      if (NET.state.connected || NET.state.status === 'waiting' || NET.state.status === 'connecting') { NET.state.status = 'reconnecting'; emit(); }
      if (peer && peer.disconnected && !peer.destroyed) { try { peer.reconnect(); } catch (e) {} }
    } else if (t === 'browser-incompatible' || t === 'webrtc') { NET.state.error = 'webrtc_unsupported'; NET.state.status = 'error'; emit(); }
    else { NET.state.error = t || 'p2p_error'; }
  }
  function bindPeer(p) {
    p.on('connection', function (c) {
      if (conn && conn.open) { try { c.close(); } catch (e) {} return; }
      bindConn(c);
      if (c.open) onP2PConnected();
    });
    p.on('disconnected', function () { if (peer && !peer.destroyed) { try { peer.reconnect(); } catch (e) {} } });
    p.on('error', handlePeerErr);
    p.on('close', function () { if (NET.state.connected) { NET.state.connected = false; NET.state.status = 'closed'; emit(); } });
  }
  var rebound = false;
  function bindConn(c) {
    conn = c; rebound = false;
    c.on('open', function () { if (!NET.state.connected) onP2PConnected(); });
    c.on('data', function (d) {
      var m = d;
      if (typeof d === 'string') { try { m = JSON.parse(d); } catch (e) { return; } }
      handleIncoming(m);
    });
    c.on('close', function () {
      if (conn !== c) return;
      if (NET.state.connected) {
        NET.state.connected = false; NET.state.status = 'reconnecting'; emit();
        scheduleP2PReconnect();
      }
    });
    c.on('error', function () {});
  }
  function onP2PConnected() {
    NET.state.transport = 'p2p';
    NET.state.connected = true; NET.state.status = 'connected'; NET.state.error = '';
    p2pTries = 0;
    startLoops(); emit();
    if (rebound) { rebound = false; try { NET.onMessage({ type: '__reconnected' }); } catch (e) {} }
  }
  function scheduleP2PReconnect() {
    if (NET.state.role !== 'guest' || !peer || peer.destroyed) return;
    if (p2pTries >= 6) { NET.state.status = 'closed'; emit(); return; }
    p2pTries++;
    var target = NET.state.peerId;
    setTimeout(function () {
      if (NET.state.connected) return;
      try {
        var c = peer.connect(target, { reliable: true, serialization: 'json', metadata: { v: 1, retry: p2pTries } });
        if (!c) return;
        rebound = true;
        var to = setTimeout(function () { if (!NET.state.connected) { try { c.close(); } catch (e) {} scheduleP2PReconnect(); } }, 5000);
        c.on('open', function () { clearTimeout(to); bindConn(c); onP2PConnected(); });
        c.on('error', function () { clearTimeout(to); scheduleP2PReconnect(); });
      } catch (e) { scheduleP2PReconnect(); }
    }, 1200 * p2pTries);
  }
  function openConnTo(peerId, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var c;
      try { c = peer.connect(peerId, { reliable: true, serialization: 'json', metadata: { v: 1 } }); } catch (e) { reject(e); return; }
      if (!c) { reject(new Error('connect_failed')); return; }
      conn = c;
      var settled = false;
      var to = setTimeout(function () { if (!settled) { settled = true; try { c.close(); } catch (e) {} reject(new Error('timeout')); } }, timeoutMs || 16000);
      c.on('open', function () {
        if (settled) return; settled = true; clearTimeout(to);
        bindConn(c);
        c._opened = true;
        onP2PConnected();
        resolve(c);
      });
      c.on('error', function (err) { if (!settled) { settled = true; clearTimeout(to); reject(err || new Error('conn_error')); } });
    });
  }
  function destroyP2P() {
    try { if (conn) { conn.on('close', function () {}); conn.close(); } } catch (e) {}
    try { if (peer) { peer.removeAllListeners && peer.removeAllListeners(); peer.destroy(); } } catch (e) {}
    conn = null; peer = null;
  }

  /* ---------- RTT / 시계 동기화 ---------- */
  function startLoops() {
    stopLoops();
    NET.pingOnce();
    NET.clockOnce();
    wsPingTimer = setInterval(function () { NET.pingOnce(); }, 1000);
    clockTimer = setInterval(function () { NET.clockOnce(); }, 1500);
  }
  function stopLoops() {
    if (wsPingTimer) clearInterval(wsPingTimer); wsPingTimer = 0;
    if (clockTimer) clearInterval(clockTimer); clockTimer = 0;
    if (wsReconnectTimer) { clearTimeout(wsReconnectTimer); wsReconnectTimer = 0; }
  }
  NET.pingOnce = function () { NET.send({ type: 'ping', t: performance.now(), te: Date.now() }); };
  NET.clockOnce = function () { NET.send({ type: 'clock', t: performance.now(), te: Date.now() }); };

  /* ---------- 공개 API ---------- */
  NET.createRoom = function () {
    NET.leave(false);
    NET.state.error = ''; NET.state.status = 'connecting'; emit();
    if (NET.useWs()) {
      NET.state.transport = 'ws'; NET.state.role = 'host';
      return wsConnect().then(function () { NET.state.status = 'waiting'; emit(); return null; });
    }
    NET.state.transport = 'p2p'; NET.state.role = 'host';
    return loadPeerJs().then(function (Peer) {
      var tries = 0;
      function attempt() {
        tries++;
        var code = genCode();
        var id = peerIdOf(code);
        var p = new Peer(id, { debug: 0, config: ICE });
        return peerOpen(p).then(function () {
          peer = p; NET.state.room = code; NET.state.role = 'host'; NET.state.peerId = id;
          bindPeer(p); NET.state.status = 'waiting'; emit();
          return code;
        }).catch(function (err) {
          try { p.destroy(); } catch (e) {}
          if (err && err.type === 'unavailable-id' && tries < 8) return attempt();
          throw err;
        });
      }
      return attempt();
    }).catch(function (e) {
      NET.state.error = (e && (e.type || e.message)) || 'p2p_error';
      NET.state.status = 'error'; emit();
      throw e;
    });
  };

  NET.joinRoom = function (code) {
    code = normCode(code);
    NET.leave(false);
    NET.state.error = ''; NET.state.status = 'connecting'; emit();
    if (NET.useWs()) {
      NET.state.transport = 'ws'; NET.state.role = 'guest'; NET.state.room = code;
      return wsConnect().then(function () { NET.state.role = 'guest'; NET.state.room = code; emit(); return code; });
    }
    NET.state.transport = 'p2p'; NET.state.role = 'guest'; NET.state.room = code;
    var id = peerIdOf(code);
    NET.state.peerId = id;
    return loadPeerJs().then(function (Peer) {
      var p = new Peer(null, { debug: 0, config: ICE });
      return peerOpen(p).then(function () {
        peer = p; bindPeer(p);
        return openConnTo(id);
      }).catch(function (err) {
        try { p.destroy(); } catch (e) {}
        throw err;
      });
    }).then(function () { return code; }).catch(function (e) {
      var t = (e && (e.type || e.message)) || 'p2p_error';
      NET.state.error = t === 'peer-unavailable' ? 'no_room' : t;
      NET.state.status = 'error'; emit();
      throw e;
    });
  };

  NET.quickMatch = function () {
    if (!NET.useWs()) return Promise.reject(new Error('no_ws_url'));
    NET.leave(false);
    NET.state.error = ''; NET.state.transport = 'ws'; NET.state.role = 'guest'; NET.state.status = 'connecting'; emit();
    return wsConnect().then(function () { NET.state.status = 'searching'; emit(); });
  };

  NET.leave = function (notify) {
    qmCancelled = true;
    if (notify !== false) {
      if (NET.state.transport === 'ws' && ws && ws.readyState === 1) { try { ws.send(JSON.stringify({ type: 'leave' })); } catch (e) {} }
      else if (NET.state.transport === 'p2p' && conn && conn.open) { try { conn.send({ type: 'leave' }); } catch (e) {} }
    }
    stopLoops();
    if (NET.state.transport === 'ws' || ws) stopWs();
    destroyP2P();
    wsTries = 0; p2pTries = 0;
    NET.state.connected = false; NET.state.room = null; NET.state.role = null; NET.state.status = 'idle'; NET.state.error = '';
    emit();
  };

  /* 컨트롤러가 hello 프로필을 캐시 (WS 재연결 재입장용) */
  NET.setIdentity = function (uid, nick, profile) { NET._uid = uid || ''; NET._nick = nick || ''; NET._profile = profile || {}; };

  /* ---------- v11: 원탭 자동 매칭 — P2P 고정 로비 큐 슬롯 ----------
     같은 시간에 버튼을 누른 사람끼리 6자리 코드 없이 만난다.
     고정 로비 슬롯(ARC-901 / ARC-902 / ARC-903)의 Peer ID 를 먼저 선점하면 호스트로 대기하고,
     이미 선점자가 있으면(unavailable-id) 그 호스트에게 게스트로 직결을 시도한다. */
  var QM_SLOT_CODES = ['ARC-901', 'ARC-902', 'ARC-903'];
  var qmCancelled = false;

  function qmTryClaimSlot(Peer, slotIdx) {
    return new Promise(function (resolve) {
      if (slotIdx >= QM_SLOT_CODES.length) { resolve({ ok: false }); return; }
      var code = QM_SLOT_CODES[slotIdx], id = peerIdOf(code);
      var p;
      try { p = new Peer(id, { debug: 0, config: ICE }); } catch (e) { resolve({ ok: false, next: true }); return; }
      var done = false;
      var to = setTimeout(function () { if (!done) { done = true; try { p.destroy(); } catch (e) {} resolve({ ok: false, next: true, slotIdx: slotIdx }); } }, 4500);
      p.on('open', function () {
        if (done) return; done = true; clearTimeout(to);
        if (qmCancelled) { try { p.destroy(); } catch (e) {} resolve({ ok: false, cancelled: true }); return; }
        peer = p; NET.state.transport = 'p2p'; NET.state.role = 'host'; NET.state.room = code; NET.state.peerId = id;
        NET.state.status = 'searching'; NET.state.error = ''; emit();
        bindPeer(p);
        resolve({ ok: true, role: 'host', code: code, slotIdx: slotIdx });
      });
      p.on('error', function (err) {
        if (done) return; done = true; clearTimeout(to);
        try { p.destroy(); } catch (e) {}
        var t = err && err.type;
        if (t === 'unavailable-id') resolve({ ok: false, taken: true, slotIdx: slotIdx });
        else resolve({ ok: false, next: true, slotIdx: slotIdx });
      });
    });
  }
  function qmTryGuestSlot(Peer, slotIdx) {
    return new Promise(function (resolve) {
      var code = QM_SLOT_CODES[slotIdx], id = peerIdOf(code);
      var trial = new Peer(null, { debug: 0, config: ICE });
      peerOpen(trial).then(function () {
        if (qmCancelled) { try { trial.destroy(); } catch (e) {} resolve({ ok: false, cancelled: true }); return; }
        peer = trial; bindPeer(trial);
        return openConnTo(id, 2800).then(function () {
          return new Promise(function (res2) {
            setTimeout(function () {
              if (qmCancelled) { res2(false); return; }
              res2(!!(conn && conn.open));
            }, 350);
          });
        }).then(function (stillOpen) {
          if (!stillOpen) {
            try { if (conn) { conn.on('close', function () {}); conn.close(); } } catch (e) {}
            try { trial.destroy(); } catch (e) {}
            conn = null; if (peer === trial) peer = null;
            resolve({ ok: false, next: true, slotIdx: slotIdx }); return;
          }
          NET.state.transport = 'p2p'; NET.state.role = 'guest'; NET.state.room = code; NET.state.peerId = id;
          resolve({ ok: true, role: 'guest', code: code });
        });
      }).catch(function () {
        try { trial.destroy(); } catch (e) {}
        if (peer === trial) peer = null;
        resolve({ ok: false, next: true, slotIdx: slotIdx });
      });
    });
  }
  NET.quickAutoP2P = function () {
    NET.leave(false);
    qmCancelled = false;
    NET.state.error = ''; NET.state.transport = 'p2p'; NET.state.role = null; NET.state.room = null; NET.state.status = 'searching'; emit();
    return loadPeerJs().then(function (Peer) {
      return new Promise(function (resolve, reject) {
        function step(i) {
          if (qmCancelled) { reject(new Error('cancelled')); return; }
          if (i >= QM_SLOT_CODES.length) { reject(new Error('no_open_slot')); return; }
          qmTryClaimSlot(Peer, i).then(function (r) {
            if (qmCancelled) { reject(new Error('cancelled')); return; }
            if (r.ok) { resolve({ role: r.role, room: r.code }); return; }
            if (r.taken) {
              qmTryGuestSlot(Peer, i).then(function (g) {
                if (qmCancelled) { reject(new Error('cancelled')); return; }
                if (g.ok) resolve({ role: g.role, room: g.code });
                else step(i + 1);
              });
            } else step(i + 1);
          });
        }
        step(0);
      });
    }).catch(function (e) {
      if (!qmCancelled) { NET.state.status = 'error'; NET.state.error = (e && (e.type || e.message)) || 'p2p_error'; emit(); }
      throw e;
    });
  };
  NET.autoMatchCancel = function () { qmCancelled = true; NET.leave(false); };
  NET.QM_SLOT_CODES = QM_SLOT_CODES.slice();

  window.AOGNet = NET;
})();
