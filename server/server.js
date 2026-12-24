'use strict';
/* =====================================================================
   아크 리프트 (Arc Rift) — 실시간 온라인 1:1 WebSocket 서버
   · Node 20+ / Express + ws
   · 6자리 방 코드(ARC-742) 매칭 · 랜덤 퀵매치 FIFO 큐
   · 릴레이(state/input/start/ready/result/clock…) — state 는 초당 30Hz 상한 스로틀
   · 하트비트 ping/pong · 이탈 감지(상대에게 peerLeft → 클라이언트 몰수승 처리)
   · 서버 권한 랭킹(ELO·LP·티어·전적) — JSON 파일 영속 + GET /api/leaderboard
   · 같은 폴더 상위(정적 웹)도 함께 서빙: / , /net.js , /assets/skins/*.webp
   ===================================================================== */
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const VERSION = '1.0.0';
const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const LB_PATH = path.join(DATA_DIR, 'leaderboard.json');
const WEB_ROOT = process.env.WEB_ROOT || path.join(__dirname, '..');
const MAX_STATE_HZ = Number(process.env.MAX_STATE_HZ || 30);
const MAX_PAYLOAD = 32 * 1024;
const HEARTBEAT_MS = Number(process.env.HEARTBEAT_MS || 15000);

const RACES = ['angel', 'demon', 'armor'];
const BOWS = ['apprentice', 'feather', 'flame', 'twin', 'radiant', 'artemis', 'riftbow'];
const SKILLS = ['fireball', 'double', 'lightning', 'horizontal', 'jumpshot', 'fade', 'turret', 'stonewall', 'spears', 'freeze', 'shield', 'haste'];
const TIERS = [
  { min: 0, code: 'bronze', name: '브론즈' },
  { min: 1000, code: 'silver', name: '실버' },
  { min: 1200, code: 'gold', name: '골드' },
  { min: 1400, code: 'platinum', name: '플래티넘' },
  { min: 1600, code: 'diamond', name: '다이아' },
  { min: 1800, code: 'master', name: '마스터' },
  { min: 2000, code: 'grandmaster', name: '그랜드마스터' }
];
const DEFAULT_DECK = ['fireball', 'double', 'jumpshot', 'shield', 'haste'];

const SEED_PLAYERS = [
  { id: 'seed-1', nick: '천공의 솔라리스', race: 'angel', bow: 'radiant', talicSum: 20, deck: ['fireball', 'double', 'jumpshot', 'haste', 'shield'], lp: 2085, wins: 142, losses: 61, pvpWins: 60, pvpLosses: 24, seed: true },
  { id: 'seed-2', nick: '검붉은 녹투르나', race: 'demon', bow: 'artemis', talicSum: 18, deck: ['freeze', 'lightning', 'horizontal', 'shield', 'haste'], lp: 1860, wins: 118, losses: 74, pvpWins: 44, pvpLosses: 28, seed: true },
  { id: 'seed-3', nick: '강철의 아이언코어', race: 'armor', bow: 'radiant', talicSum: 15, deck: ['turret', 'double', 'stonewall', 'spears', 'shield'], lp: 1655, wins: 96, losses: 70, pvpWins: 30, pvpLosses: 30, seed: true },
  { id: 'seed-4', nick: '달빛 궁수 루나', race: 'angel', bow: 'twin', talicSum: 11, deck: ['fireball', 'lightning', 'jumpshot', 'freeze', 'haste'], lp: 1480, wins: 71, losses: 52, pvpWins: 18, pvpLosses: 31, seed: true }
];

/* ---------- 유틸 ---------- */
function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function clampInt(v, a, b, def) { const n = Math.floor(Number(v)); return Number.isFinite(n) ? clamp(n, a, b) : def; }
function tierOf(lp) { let t = TIERS[0]; for (const x of TIERS) if (lp >= x.min) t = x; return t; }
function cleanNick(raw, uid) {
  let s = String(raw == null ? '' : raw).replace(/[<>&"'`]/g, '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 16);
  if (!s) s = '궁수#' + (String(uid || '0000').replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase() || '0000');
  return s;
}
function cleanDeck(v) {
  const out = [];
  if (Array.isArray(v)) for (const s of v) if (SKILLS.includes(s) && !out.includes(s)) out.push(s);
  for (const d of DEFAULT_DECK) if (!out.includes(d) && out.length < 5) out.push(d);
  return out.slice(0, 5);
}
function cleanProfile(raw, uid) {
  const p = (raw && typeof raw === 'object') ? raw : {};
  return {
    nick: cleanNick(p.nick, uid),
    race: RACES.includes(p.race) ? p.race : 'angel',
    bow: BOWS.includes(p.bow) ? p.bow : 'apprentice',
    talicSum: clampInt(p.talicSum, 0, 40, 0),
    deck: cleanDeck(p.deck),
    lp: clampInt(p.lp, 0, 4000, 1000),
    skin: typeof p.skin === 'string' ? p.skin.replace(/[^a-z0-9_]/gi, '').slice(0, 32) : ''
  };
}
/* ELO — 클라이언트 onlineEloDelta 와 동일 공식(승리 측 D = round(32*(1-Ea)) → 10..35, 패배 측 -D 제로섬) */
function eloDelta(myLp, oppLp) {
  const me = clamp(Number(myLp) || 1000, 0, 4000), op = clamp(Number(oppLp) || 1000, 0, 4000);
  const Ea = 1 / (1 + Math.pow(10, (op - me) / 400));
  return clamp(Math.round(32 * (1 - Ea)), 10, 35);
}
/* v11: AI 봇 연습 매치 LP — 승리 +8~+12(기본 +10, 상대가 강할수록 가산) / 패배 -5 (최소 0 LP 하한) */
function botWinDelta(myLp, botLp) {
  const diff = (Number(botLp) || 1000) - (Number(myLp) || 1000);
  return clamp(10 + Math.round(diff / 120), 8, 12);
}
function botLoseDelta(myLp) {
  return -Math.min(5, Math.max(0, Math.floor(Number(myLp) || 0)));
}

/* ---------- 영속 JSON 리더보드 ---------- */
let db = loadDb();
let saveTimer = 0;
function seedDb() {
  const players = {};
  for (const s of SEED_PLAYERS) players[s.id] = Object.assign({ skin: '', pvpWins: 0, pvpLosses: 0, lastSeen: 0 }, s);
  return { version: 1, season: 1, updatedAt: Date.now(), players };
}
function loadDb() {
  try {
    const j = JSON.parse(fs.readFileSync(LB_PATH, 'utf8'));
    if (j && typeof j === 'object' && j.players && typeof j.players === 'object') {
      for (const s of SEED_PLAYERS) if (!j.players[s.id]) j.players[s.id] = Object.assign({ skin: '' }, s);
      return j;
    }
  } catch (e) { /* 파일 없음 → 시드 DB */ }
  return seedDb();
}
function saveDbSync() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    db.updatedAt = Date.now();
    const tmp = LB_PATH + '.tmp.' + process.pid + '.' + (Date.now() % 100000);
    fs.writeFileSync(tmp, JSON.stringify(db, null, 0), 'utf8');
    fs.renameSync(tmp, LB_PATH);
  } catch (e) { console.error('[db] save failed:', e.message); }
}
function saveDbSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = 0; saveDbSync(); }, 400);
  if (saveTimer.unref) saveTimer.unref();
}

/* ---------- 플레이어 ---------- */
function getOrCreatePlayer(uid, prof) {
  if (!uid) return null;
  let pl = db.players[uid];
  if (!pl) {
    pl = db.players[uid] = {
      id: uid, nick: prof.nick, race: prof.race, bow: prof.bow, talicSum: prof.talicSum, deck: prof.deck,
      lp: prof.lp, wins: 0, losses: 0, pvpWins: 0, pvpLosses: 0, skin: prof.skin || '', seed: false,
      createdAt: Date.now(), lastSeen: Date.now()
    };
  } else {
    pl.nick = prof.nick || pl.nick;
    pl.race = prof.race; pl.bow = prof.bow; pl.talicSum = prof.talicSum; pl.deck = prof.deck;
    if (prof.skin) pl.skin = prof.skin;
    pl.lastSeen = Date.now();
  }
  return pl;
}
function sortedPlayers() {
  return Object.values(db.players).sort((a, b) => (b.lp - a.lp) || (b.wins - a.wins) || String(a.nick).localeCompare(String(b.nick)));
}
function rankOf(uid) {
  const list = sortedPlayers();
  for (let i = 0; i < list.length; i++) if (list[i].id === uid) return i + 1;
  return null;
}
function publicPlayer(pl, rank, online) {
  const lp = Number(pl.lp) | 0;
  return {
    id: pl.id, nick: pl.nick, race: pl.race, bow: pl.bow, talicSum: pl.talicSum | 0, deck: Array.isArray(pl.deck) ? pl.deck : [],
    lp, wins: pl.wins | 0, losses: pl.losses | 0, pvpWins: pl.pvpWins | 0, pvpLosses: pl.pvpLosses | 0,
    skin: pl.skin || '', seed: !!pl.seed, online: !!online, tier: tierOf(lp), rank: rank === undefined ? null : rank
  };
}

/* ---------- Express ---------- */
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-User');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '16kb' }));

const stats = {
  startedAt: Date.now(), connections: 0, roomsCreated: 0, matches: 0,
  relayed: 0, relayedBytes: 0, stateMsgs: 0, stateDropped: 0, reports: 0, botReports: 0
};
let connSeq = 0;
const clients = new Set();
const rooms = new Map();
const queue = [];

function onlineIds() {
  const ids = new Set();
  for (const c of clients) if (c.uid && c.ws && c.ws.readyState === 1) ids.add(c.uid);
  return ids;
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true, service: 'arc-rift-online', version: VERSION, serverTime: Date.now(),
    rooms: rooms.size, queued: queue.length, online: clients.size,
    uptimeSec: Math.floor((Date.now() - stats.startedAt) / 1000),
    stats: Object.assign({}, stats)
  });
});
app.get('/api/leaderboard', (req, res) => {
  const online = onlineIds();
  const players = sortedPlayers().map((p, i) => publicPlayer(p, i + 1, online.has(p.id)));
  res.json({ season: db.season || 1, total: players.length, online: online.size, updatedAt: db.updatedAt || 0, players });
});
app.get('/api/players/:id', (req, res) => {
  const pl = db.players[String(req.params.id || '')];
  if (!pl) return res.status(404).json({ error: 'not_found' });
  res.json({ player: publicPlayer(pl, rankOf(pl.id), onlineIds().has(pl.id)) });
});
app.post('/api/profile', (req, res) => {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const uid = String(req.headers['x-user'] || body.id || body.uid || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
  if (!uid) return res.status(400).json({ error: 'no_user' });
  const pl = getOrCreatePlayer(uid, cleanProfile(body, uid));
  saveDbSoon();
  res.json({ me: publicPlayer(pl, rankOf(pl.id), onlineIds().has(pl.id)) });
});
app.get('/api/rooms', (req, res) => {
  res.json({
    rooms: [...rooms.values()].map(r => ({
      room: r.code, state: r.state, host: r.host ? r.host.nick : null, guest: r.guest ? r.guest.nick : null,
      createdAt: r.createdAt
    }))
  });
});

/* 정적 웹 서빙 (저장소 루트: index.html · net.js · assets/) */
if (fs.existsSync(WEB_ROOT)) app.use(express.static(WEB_ROOT, { extensions: ['html'], maxAge: 0 }));
app.use((req, res) => res.status(404).json({ error: 'not_found' }));

/* ---------- WebSocket ---------- */
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: MAX_PAYLOAD });

function send(conn, obj) {
  if (!conn || !conn.ws || conn.ws.readyState !== 1) return false;
  try { conn.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
}
function normCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(?:ARC|AOG)/, '');
  const m = s.match(/\d{3,4}/);
  return m ? ('ARC-' + m[0].slice(-3)) : '';
}
function peerInfo(conn) {
  const pl = conn.uid ? db.players[conn.uid] : null;
  const prof = conn.profile || {};
  return {
    uid: conn.uid, nick: pl ? pl.nick : prof.nick, race: prof.race, bow: prof.bow, talicSum: prof.talicSum,
    deck: prof.deck, lp: pl ? pl.lp : prof.lp, skin: prof.skin || (pl && pl.skin) || '',
    pvpWins: pl ? pl.pvpWins : 0, pvpLosses: pl ? pl.pvpLosses : 0
  };
}
function ensureHello(conn, msg) {
  if (!conn.uid && msg) handleHello(conn, msg);
  return !!conn.uid;
}
function handleHello(conn, msg) {
  const uid = String(msg.uid || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
  if (!uid) { send(conn, { type: 'error', code: 'no_user' }); return; }
  conn.uid = uid;
  conn.profile = cleanProfile(msg.profile || msg, uid);
  const pl = getOrCreatePlayer(uid, conn.profile);
  conn.nick = pl.nick;
  send(conn, { type: 'hello_ok', player: publicPlayer(pl, rankOf(pl.id), true), serverTime: Date.now() });
  saveDbSoon();
}
function makeRoom(host) {
  let code = '';
  for (let i = 0; i < 300; i++) {
    code = 'ARC-' + (100 + Math.floor(Math.random() * 900));
    if (!rooms.has(code)) break;
  }
  const room = { code, host, guest: null, createdAt: Date.now(), state: 'waiting', reported: false, stateMsgs: 0 };
  rooms.set(code, room);
  host.room = code; host.role = 'host';
  stats.roomsCreated++;
  return room;
}
function handleCreate(conn, msg) {
  if (!ensureHello(conn, msg)) return;
  if (conn.room) handleLeave(conn, false);
  const room = makeRoom(conn);
  send(conn, { type: 'room', room: room.code, role: 'host', roomState: room.state });
}
function handleJoin(conn, msg) {
  if (!ensureHello(conn, msg)) return;
  const code = normCode(msg.room || msg.code || '');
  const room = rooms.get(code);
  if (!room) { send(conn, { type: 'error', code: 'no_room' }); return; }
  /* 같은 uid 재접속 = 슬롯 재부착 */
  if (conn.uid && room.host && room.host.uid === conn.uid && room.host !== conn) {
    const old = room.host;
    room.host = conn; conn.room = code; conn.role = 'host';
    old.room = null; old.role = null; try { old.ws.close(); } catch (e) {}
    send(conn, { type: 'room', room: code, role: 'host', peer: room.guest ? peerInfo(room.guest) : null, rejoin: true });
    if (room.guest) send(room.guest, { type: 'peerJoined', peer: peerInfo(conn), rejoin: true });
    return;
  }
  if (conn.uid && room.guest && room.guest.uid === conn.uid && room.guest !== conn) {
    const old = room.guest;
    room.guest = conn; conn.room = code; conn.role = 'guest';
    old.room = null; old.role = null; try { old.ws.close(); } catch (e) {}
    send(conn, { type: 'room', room: code, role: 'guest', peer: peerInfo(room.host), rejoin: true });
    send(room.host, { type: 'peerJoined', peer: peerInfo(conn), rejoin: true });
    return;
  }
  if (room.guest && room.guest !== conn) { send(conn, { type: 'error', code: 'room_full' }); return; }
  if (conn.room) handleLeave(conn, false);
  room.guest = conn; conn.room = code; conn.role = 'guest';
  room.state = 'matched'; room.reported = false; room.stateMsgs = 0;
  send(room.host, { type: 'peerJoined', peer: peerInfo(conn), room: code });
  send(conn, { type: 'room', room: code, role: 'guest', peer: peerInfo(room.host) });
  stats.matches++;
}
function removeFromQueue(conn) {
  const i = queue.indexOf(conn);
  if (i >= 0) queue.splice(i, 1);
}
function handleQuick(conn, msg) {
  if (!ensureHello(conn, msg)) return;
  if (conn.room) handleLeave(conn, false);
  if (queue.includes(conn)) return;
  // 죽은 큐 정리
  for (let i = queue.length - 1; i >= 0; i--) if (!queue[i].ws || queue[i].ws.readyState !== 1) queue.splice(i, 1);
  if (queue.length) {
    const hostConn = queue.shift();
    if (hostConn === conn) { queue.push(conn); send(conn, { type: 'queue', in: true, pos: queue.length }); return; }
    const room = makeRoom(hostConn);
    room.guest = conn; conn.room = room.code; conn.role = 'guest';
    room.state = 'matched'; room.reported = false; room.stateMsgs = 0;
    stats.matches++;
    send(hostConn, { type: 'matched', room: room.code, role: 'host', peer: peerInfo(conn) });
    send(conn, { type: 'matched', room: room.code, role: 'guest', peer: peerInfo(hostConn) });
    return;
  }
  queue.push(conn);
  send(conn, { type: 'queue', in: true, pos: queue.length });
}
function handleCancel(conn) {
  removeFromQueue(conn);
  send(conn, { type: 'queue', in: false, pos: 0 });
}
function handleLeave(conn, notify) {
  removeFromQueue(conn);
  if (!conn.room) return;
  const room = rooms.get(conn.room);
  conn.room = null; conn.role = null;
  if (!room) return;
  if (room.host === conn) {
    if (notify && room.guest) send(room.guest, { type: 'peerLeft', reason: 'host_left' });
    if (room.guest) { room.guest.room = null; room.guest.role = null; }
    rooms.delete(room.code);
  } else if (room.guest === conn) {
    if (notify && room.host) send(room.host, { type: 'peerLeft', reason: 'guest_left' });
    room.guest = null; room.state = 'waiting'; room.reported = false; room.stateMsgs = 0;
  }
}
function relayToPeer(conn, msg) {
  const room = conn.room ? rooms.get(conn.room) : null;
  if (!room) return;
  const peer = conn.role === 'host' ? room.guest : room.host;
  if (msg.type === 'state') {
    const now = Date.now();
    const minGap = Math.floor(1000 / MAX_STATE_HZ) - 2;
    if (now - conn.lastStateAt < minGap) { stats.stateDropped++; return; }
    conn.lastStateAt = now; stats.stateMsgs++;
  }
  if (!peer || !peer.ws || peer.ws.readyState !== 1) return;
  const s = JSON.stringify(Object.assign({}, msg, { from: conn.role }));
  try { peer.ws.send(s); stats.relayed++; stats.relayedBytes += s.length; } catch (e) {}
  if (msg.type === 'state') room.stateMsgs = (room.stateMsgs || 0) + 1;
  if (msg.type === 'ready' && msg.ready) room.state = 'ready';
}
function handleReport(conn, msg) {
  const room = conn.room ? rooms.get(conn.room) : null;
  if (!room || !room.host || !room.guest) return;
  if (room.reported) {
    // 이미 처리됨 — 요청자에게 현재 순위만 다시 보내 준다(멱등)
    const hostP = room.host.uid ? db.players[room.host.uid] : null;
    const guestP = room.guest.uid ? db.players[room.guest.uid] : null;
    if (hostP && guestP) send(conn, { type: 'rankUpdate', room: room.code, result: { winner: msg.winner === 'guest' ? 'guest' : 'host', hostDelta: 0, guestDelta: 0, duplicate: true }, host: publicPlayer(hostP, rankOf(hostP.id), true), guest: publicPlayer(guestP, rankOf(guestP.id), true), serverTime: Date.now() });
    return;
  }
  const hostP = room.host.uid ? db.players[room.host.uid] : null;
  const guestP = room.guest.uid ? db.players[room.guest.uid] : null;
  if (!hostP || !guestP) { send(conn, { type: 'error', code: 'not_registered' }); return; }
  const winnerRole = msg.winner === 'guest' ? 'guest' : 'host';
  let hostDelta, guestDelta;
  if (winnerRole === 'host') { const D = eloDelta(hostP.lp, guestP.lp); hostDelta = D; guestDelta = -D; }
  else { const D = eloDelta(guestP.lp, hostP.lp); guestDelta = D; hostDelta = -D; }
  hostP.lp = clamp((hostP.lp | 0) + hostDelta, 0, 4000);
  guestP.lp = clamp((guestP.lp | 0) + guestDelta, 0, 4000);
  if (winnerRole === 'host') { hostP.wins = (hostP.wins | 0) + 1; hostP.pvpWins = (hostP.pvpWins | 0) + 1; guestP.losses = (guestP.losses | 0) + 1; guestP.pvpLosses = (guestP.pvpLosses | 0) + 1; }
  else { guestP.wins = (guestP.wins | 0) + 1; guestP.pvpWins = (guestP.pvpWins | 0) + 1; hostP.losses = (hostP.losses | 0) + 1; hostP.pvpLosses = (hostP.pvpLosses | 0) + 1; }
  hostP.lastSeen = Date.now(); guestP.lastSeen = Date.now();
  room.reported = true; room.state = 'ended';
  stats.reports++;
  saveDbSync();
  const payload = {
    type: 'rankUpdate', room: room.code,
    result: { winner: winnerRole, hostDelta, guestDelta, reason: msg.reason || '' },
    host: publicPlayer(hostP, rankOf(hostP.id), true), guest: publicPlayer(guestP, rankOf(guestP.id), true),
    serverTime: Date.now()
  };
  send(room.host, payload);
  send(room.guest, payload);
}

/* v11: AI 봇 연습 매치 결과 — 서버 랭킹(LP)에 반영하고 갱신된 플레이어를 돌려준다 */
function handleBotResult(conn, msg) {
  if (!ensureHello(conn, msg)) return;
  const pl = conn.uid ? db.players[conn.uid] : null;
  if (!pl) { send(conn, { type: 'error', code: 'not_registered' }); return; }
  const before = pl.lp | 0;
  const win = !!msg.win;
  const delta = win ? botWinDelta(before, msg.botLp) : botLoseDelta(before);
  pl.lp = clamp(before + delta, 0, 4000);
  if (win) { pl.wins = (pl.wins | 0) + 1; pl.botWins = (pl.botWins | 0) + 1; }
  else { pl.losses = (pl.losses | 0) + 1; pl.botLosses = (pl.botLosses | 0) + 1; }
  pl.lastSeen = Date.now();
  stats.botReports++;
  saveDbSoon();
  send(conn, {
    type: 'botRankUpdate', delta, before, actualDelta: (pl.lp | 0) - before, win,
    me: publicPlayer(pl, rankOf(pl.id), true), serverTime: Date.now()
  });
}

wss.on('connection', (ws) => {
  const conn = { id: ++connSeq, ws, uid: '', nick: '', profile: null, room: null, role: null, alive: true, lastStateAt: 0, joinedAt: Date.now() };
  clients.add(conn); stats.connections++;
  ws.on('pong', () => { conn.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => { clients.delete(conn); handleLeave(conn, true); });
  ws.on('message', (raw) => {
    let msg = null;
    try { msg = JSON.parse(raw.toString('utf8')); } catch (e) { return; }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    conn.alive = true;
    switch (msg.type) {
      case 'ping': send(conn, { type: 'pong', t: msg.t, te: msg.te, ht: Date.now() }); return;
      case 'hello': handleHello(conn, msg); return;
      case 'create': handleCreate(conn, msg); return;
      case 'join': handleJoin(conn, msg); return;
      case 'quick': handleQuick(conn, msg); return;
      case 'cancel': handleCancel(conn); return;
      case 'leave': handleLeave(conn, true); return;
      case 'report': handleReport(conn, msg); return;
      case 'botResult': handleBotResult(conn, msg); return;
      case 'list': send(conn, { type: 'rooms', rooms: [...rooms.values()].map(r => ({ room: r.code, state: r.state, host: r.host ? r.host.nick : null, guest: r.guest ? r.guest.nick : null })) }); return;
      default: relayToPeer(conn, msg); return;
    }
  });
  send(conn, { type: 'server_hello', v: VERSION, serverTime: Date.now(), heartbeatMs: HEARTBEAT_MS, maxStateHz: MAX_STATE_HZ });
});

/* 하트비트 ping/pong — 응답 없는 연결 정리 */
const hb = setInterval(() => {
  for (const conn of clients) {
    if (!conn.alive) { try { conn.ws.terminate(); } catch (e) {} continue; }
    conn.alive = false;
    try { conn.ws.ping(); } catch (e) {}
  }
}, HEARTBEAT_MS);
if (hb.unref) hb.unref();

/* 잔여 방 정리 (2시간 지난 빈 방) */
const gc = setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) {
    if (!r.guest && now - r.createdAt > 2 * 3600 * 1000) rooms.delete(code);
  }
}, 10 * 60 * 1000);
if (gc.unref) gc.unref();

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`[arc-rift] listening on :${PORT} — ws://<host>:${PORT}/ws · GET /api/leaderboard · health /api/health · data=${LB_PATH}`);
  });
}

module.exports = { app, server, wss, rooms, queue, stats, dbPath: LB_PATH, saveDbSync, leaderboard: () => sortedPlayers().map((p, i) => publicPlayer(p, i + 1, false)) };
