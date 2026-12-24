'use strict';
/* =====================================================================
   server/server.js 자동 검증 (Node 20, 로컬 기동)
   1) GET /api/health · GET /api/leaderboard 200 OK
   2) WebSocket 클라이언트 2개: hello → create(ARC-xxx) → join → peerJoined/room
   3) ready 릴레이 · start(호스트→게스트) 릴레이
   4) input(게스트→호스트) 릴레이 · state(호스트→게스트) 25Hz 릴레이 + 30Hz 상한 스로틀
   5) report → rankUpdate(ELO LP 변동, 제로섬) · GET /api/leaderboard 반영 확인
   6) 게스트 이탈 → 호스트 peerLeft
   7) 랜덤 퀵매치 FIFO 큐: C·D quick → 둘 다 matched(host/guest) + 릴레이 동작
   ===================================================================== */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'aog-srv-test-'));
process.env.DATA_DIR = TMP;
process.env.HEARTBEAT_MS = '60000';

const { server, wss, stats, rooms } = require('./server.js');
const WebSocket = require('ws');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = { tests: [], ok: true };
function check(name, cond, detail) {
  results.tests.push({ name, ok: !!cond, detail: detail === undefined ? null : detail });
  if (!cond) results.ok = false;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''));
}

function httpGetJson(port, p) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p }, (res) => {
      let body = '';
      res.on('data', d => body += d);
      res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(body) }); } catch (e) { resolve({ status: res.statusCode, json: null, raw: body }); } });
    }).on('error', reject);
  });
}

function makeClient(port, name) {
  const c = { name, ws: new WebSocket('ws://127.0.0.1:' + port + '/ws'), inbox: [], waiters: [], all: [] };
  c.ws.on('message', (raw) => {
    let m = null; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
    m._recvAt = Date.now();
    c.all.push(m);
    const w = c.waiters.findIndex(w => w.pred(m));
    if (w >= 0) { const ww = c.waiters.splice(w, 1)[0]; ww.resolve(m); }
    else c.inbox.push(m);
  });
  c.open = new Promise((resolve, reject) => { c.ws.on('open', resolve); c.ws.on('error', reject); });
  c.next = (pred, timeout = 4000) => {
    if (typeof pred === 'string') { const t = pred; pred = (m) => m.type === t; }
    const i = c.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(c.inbox.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const entry = { pred, resolve: (m) => { clearTimeout(to); resolve(m); } };
      const to = setTimeout(() => { const k = c.waiters.indexOf(entry); if (k >= 0) c.waiters.splice(k, 1); reject(new Error(name + ' timeout waiting for message')); }, timeout);
      c.waiters.push(entry);
    });
  };
  c.send = (o) => c.ws.send(JSON.stringify(o));
  c.close = () => { try { c.ws.close(); } catch (e) {} };
  return c;
}

const profile = (nick, race, lp, deck, skin) => ({ nick, race, bow: 'apprentice', talicSum: 3, deck, lp, skin });

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  console.log('[test] server on', port, 'DATA_DIR=' + TMP);

  /* 1) HTTP API */
  const health = await httpGetJson(port, '/api/health');
  check('GET /api/health 200 + service=arc-rift-online', health.status === 200 && health.json && health.json.service === 'arc-rift-online' && health.json.ok === true, { status: health.status, service: health.json && health.json.service });
  const lb0 = await httpGetJson(port, '/api/leaderboard');
  check('GET /api/leaderboard 200 (초기 시드)', lb0.status === 200 && lb0.json && Array.isArray(lb0.json.players) && lb0.json.players.length >= 4, { status: lb0.status, total: lb0.json && lb0.json.total });
  const idx = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/index.html' }, (res) => { let n = 0; res.on('data', d => n += d.length); res.on('end', () => resolve({ status: res.statusCode, bytes: n })); }));
  check('GET /index.html 정적 서빙 200 (게임 페이지)', idx.status === 200 && idx.bytes > 100000, idx);
  const netjs = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/net.js' }, (res) => { let n = 0; res.on('data', d => n += d.length); res.on('end', () => resolve({ status: res.statusCode, bytes: n })); }));
  check('GET /net.js 정적 서빙 200', netjs.status === 200 && netjs.bytes > 5000, netjs);

  /* 2) 방 코드 매칭 */
  const A = makeClient(port, 'A(host)');
  const B = makeClient(port, 'B(guest)');
  await Promise.all([A.open, B.open]);
  const helloA = await A.next('server_hello');
  check('server_hello 수신', !!helloA && helloA.service === undefined && helloA.v === '1.0.0', { v: helloA.v });

  A.send({ type: 'hello', uid: 'test-host-a', nick: '호스트윤', profile: profile('호스트윤', 'angel', 1200, ['fireball', 'double', 'jumpshot', 'shield', 'haste'], 'angel_solar') });
  const hA = await A.next('hello_ok');
  check('A hello_ok · 신규 등록 LP=1200', !!hA.player && hA.player.lp === 1200 && hA.player.nick === '호스트윤', { lp: hA.player.lp, rank: hA.player.rank });
  A.send({ type: 'create', uid: 'test-host-a', nick: '호스트윤', profile: profile('호스트윤', 'angel', 1200, ['fireball', 'double', 'jumpshot', 'shield', 'haste'], 'angel_solar') });
  const roomMsg = await A.next('room');
  check('A create → 6자리 방 코드 발급 (ARC-###)', /^ARC-\d{3}$/.test(roomMsg.room) && roomMsg.role === 'host', roomMsg.room);
  const code = roomMsg.room;

  B.send({ type: 'hello', uid: 'test-guest-b', nick: '게스트녹투르나', profile: profile('게스트녹투르나', 'demon', 1100, ['freeze', 'lightning', 'double', 'shield', 'haste'], 'demon_blood') });
  const hB = await B.next('hello_ok');
  check('B hello_ok · 신규 등록 LP=1100', !!hB.player && hB.player.lp === 1100, { lp: hB.player.lp });
  B.send({ type: 'join', room: code, uid: 'test-guest-b', nick: '게스트녹투르나', profile: profile('게스트녹투르나', 'demon', 1100, ['freeze', 'lightning', 'double', 'shield', 'haste'], 'demon_blood') });
  const [pj, roomB] = await Promise.all([A.next('peerJoined'), B.next('room')]);
  check('A가 peerJoined 수신 (게스트 프로필)', pj.peer && pj.peer.nick === '게스트녹투르나' && pj.peer.race === 'demon' && pj.peer.skin === 'demon_blood', pj.peer);
  check('B가 room(role=guest) + 호스트 프로필 수신', roomB.role === 'guest' && roomB.room === code && roomB.peer && roomB.peer.nick === '호스트윤' && roomB.peer.race === 'angel', roomB.peer);

  /* 없는 방 코드 */
  const X = makeClient(port, 'X');
  await X.open;
  await X.next('server_hello');
  X.send({ type: 'join', room: 'ARC-000', uid: 'test-x', nick: '엑스', profile: profile('엑스', 'armor', 1000, undefined, 'armor_titan') });
  const errX = await X.next('error');
  check('없는 방 코드 → error no_room', errX.code === 'no_room', errX.code);
  X.close();

  /* 3) ready/start 릴레이 */
  A.send({ type: 'ready', ready: true, profile: profile('호스트윤', 'angel', 1200, undefined, 'angel_solar') });
  const rdyB = await B.next('ready');
  check('A ready → B에게 릴레이 (from=host)', rdyB.ready === true && rdyB.from === 'host', { from: rdyB.from });
  B.send({ type: 'ready', ready: true });
  const rdyA = await A.next('ready');
  check('B ready → A에게 릴레이 (from=guest)', rdyA.ready === true && rdyA.from === 'guest', { from: rdyA.from });

  /* ping/pong */
  const t0 = Date.now();
  A.send({ type: 'ping', t: performance.now(), te: t0 });
  const pong = await A.next('pong');
  check('서버 ping → pong (RTT 측정)', !!pong && Math.abs(pong.t) > 0 && typeof pong.ht === 'number', { rttMs: Date.now() - t0 });

  const startAt = Date.now() + 750;
  A.send({ type: 'start', startAt, cdDur: 2250 });
  const startB = await B.next('start');
  check('호스트 start → 게스트 릴레이 (startAt/cdDur)', startB.startAt === startAt && startB.cdDur === 2250 && startB.from === 'host', { startAt: startB.startAt, from: startB.from });

  /* 4) 입력 릴레이 (게스트→호스트) */
  B.send({ type: 'input', dir: 1, seq: 1, ev: [{ k: 'jump' }] });
  const inA1 = await A.next('input');
  B.send({ type: 'input', dir: 1, seq: 2, ev: [{ k: 'skill', slot: 0 }] });
  const inA2 = await A.next('input');
  B.send({ type: 'input', dir: 0, seq: 3 });
  const inA3 = await A.next('input');
  check('게스트 input 3건 → 호스트 릴레이 (dir/jump/skill)', inA1.dir === 1 && inA1.ev[0].k === 'jump' && inA2.ev[0].k === 'skill' && inA2.ev[0].slot === 0 && inA3.dir === 0 && inA1.from === 'guest', { a1: inA1, a2: inA2, a3: inA3 });

  /* state 25Hz 릴레이 + 지연 측정 */
  const N = 40, gap = 40;
  const lat = []; const stateSizes = [];
  let got = 0;
  const collect = (async () => {
    const deadline = Date.now() + N * gap + 2500;
    while (got < N && Date.now() < deadline) {
      let m;
      try { m = await B.next((x) => x.type === 'state', 1500); } catch (e) { break; }
      got++;
      lat.push(Date.now() - m._sentAt);
      stateSizes.push(JSON.stringify(m).length);
    }
  })();
  for (let i = 0; i < N; i++) {
    const snt = Date.now();
    A.send({ type: 'state', _sentAt: snt, s: { v: 1, t: i * 0.04, tl: 75 - i * 0.04, ph: 'fight', cd: [2.3 + i * 0.04, 2.25], me: { x: 112, jh: 0, hp: 980, mhp: 980, race: 'angel', skin: 'angel_solar', wind: 0.1, an: [0, 0, 0, 0, 0, 0, 0, 0, 0], bf: [0, 0], cc: [0, 0, 0], burn: [0, 0], sk: [], ai: [] }, foe: { x: 524, jh: 0, hp: 980, mhp: 980, race: 'demon', skin: 'demon_blood', wind: 0, an: [0, 0, 0, 0, 0, 0, 0, 0, 0], bf: [0, 0], cc: [0, 0, 0], burn: [0, 0], sk: [], ai: [] }, prj: [], tgs: [], smn: [] } });
    await sleep(gap);
  }
  await collect;
  const avgLat = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length * 100) / 100 : null;
  const avgSize = stateSizes.length ? Math.round(stateSizes.reduce((a, b) => a + b, 0) / stateSizes.length) : null;
  check(`state 25Hz 릴레이 (${got}/${N} 수신) · 평균 지연 ${avgLat}ms · 평균 ${avgSize}B`, got >= N - 2 && avgLat < 50, { received: got, sent: N, avgLatencyMs: avgLat, avgBytes: avgSize, rttNote: 'same-process loopback' });

  /* 30Hz 상한 스로틀: 한 클라이언트가 연속 120개를 0ms 간격으로 보내면 서버가 대부분 드롭 */
  const before = stats.stateDropped;
  for (let i = 0; i < 120; i++) A.send({ type: 'state', s: { v: 1, burst: i } });
  await sleep(150);
  check('서버 state 스로틀(30Hz) 동작 — 버스트 드롭', stats.stateDropped - before >= 100, { dropped: stats.stateDropped - before, maxStateHz: 30 });

  /* 5) 결과 보고 → 서버 권한 LP(ELO) 갱신 */
  A.send({ type: 'report', winner: 'host', reason: '' });
  const [ruA, ruB] = await Promise.all([A.next('rankUpdate'), B.next('rankUpdate')]);
  check('report → 양쪽 rankUpdate 수신', !!ruA && !!ruB && ruA.result.winner === 'host', { hostDelta: ruA.result.hostDelta, guestDelta: ruA.result.guestDelta });
  const D = ruA.result.hostDelta;
  check('ELO 제로섬: hostDelta = -guestDelta', ruA.result.hostDelta === -ruA.result.guestDelta && D > 0, { hostDelta: ruA.result.hostDelta, guestDelta: ruA.result.guestDelta });
  check('LP 반영: host 1200→' + ruA.host.lp + ', guest 1100→' + ruA.guest.lp, ruA.host.lp === 1200 + D && ruA.guest.lp === 1100 - D, { hostLp: ruA.host.lp, guestLp: ruA.guest.lp });
  check('전적 반영: host pvpWins+1 / guest pvpLosses+1', ruA.host.pvpWins === 1 && ruA.guest.pvpLosses === 1 && ruA.host.tier && ruA.guest.tier, { hostTier: ruA.host.tier, guestTier: ruA.guest.tier });
  /* 중복 report 멱등 */
  A.send({ type: 'report', winner: 'guest' });
  const dup = await A.next('rankUpdate');
  check('중복 report 멱등(추가 변동 없음)', dup.result.duplicate === true && dup.host.lp === ruA.host.lp, { duplicate: dup.result.duplicate, lp: dup.host.lp });

  const lb1 = await httpGetJson(port, '/api/leaderboard');
  const meHost = lb1.json.players.find(p => p.id === 'test-host-a');
  const meGuest = lb1.json.players.find(p => p.id === 'test-guest-b');
  check('GET /api/leaderboard 에 실제 플레이어 LP·순위 반영', !!meHost && !!meGuest && meHost.lp === ruA.host.lp && meGuest.lp === ruA.guest.lp && meHost.rank >= 1 && meGuest.online === true, { host: meHost && { lp: meHost.lp, rank: meHost.rank }, guest: meGuest && { lp: meGuest.lp, rank: meGuest.rank }, total: lb1.json.total });
  const lbFile = JSON.parse(fs.readFileSync(path.join(TMP, 'leaderboard.json'), 'utf8'));
  check('JSON 파일 영속 저장 확인 (leaderboard.json)', !!lbFile.players['test-host-a'] && lbFile.players['test-host-a'].lp === ruA.host.lp, { file: path.join(TMP, 'leaderboard.json') });

  /* 6) 게스트 이탈 → 호스트 peerLeft */
  B.close();
  const pl = await A.next('peerLeft');
  check('게스트 연결 종료 → 호스트 peerLeft', pl.reason === 'guest_left', pl.reason);
  /* 같은 방으로 새 게스트 재입장 가능 */
  const B2 = makeClient(port, 'B2(guest)');
  await B2.open; await B2.next('server_hello');
  B2.send({ type: 'join', room: code, uid: 'test-guest-c', nick: '게스트세컨', profile: profile('게스트세컨', 'armor', 1000, undefined, 'armor_titan') });
  const [pj2, rm2] = await Promise.all([A.next('peerJoined'), B2.next('room')]);
  check('같은 방 코드로 새 게스트 입장 (호스트 재알림)', pj2.peer.nick === '게스트세컨' && pj2.peer.race === 'armor' && rm2.role === 'guest', { peer: pj2.peer.nick });

  /* 7) 랜덤 퀵매치 FIFO */
  const C = makeClient(port, 'C'); const Dc = makeClient(port, 'D');
  await Promise.all([C.open, Dc.open]);
  await Promise.all([C.next('server_hello'), Dc.next('server_hello')]);
  C.send({ type: 'quick', uid: 'test-quick-c', nick: '퀵C', profile: profile('퀵C', 'angel', 1000, undefined, 'angel_light') });
  const qC = await C.next('queue');
  check('C quick → FIFO 큐 대기(queue in=true, pos=1)', qC.in === true && qC.pos === 1, qC);
  Dc.send({ type: 'quick', uid: 'test-quick-d', nick: '퀵D', profile: profile('퀵D', 'demon', 1000, undefined, 'demon_frost') });
  const [mC, mD] = await Promise.all([C.next('matched'), Dc.next('matched')]);
  check('D quick → FIFO 매칭 성사 (C=host, D=guest, 같은 방 코드)', mC.role === 'host' && mD.role === 'guest' && mC.room === mD.room && /^ARC-\d{3}$/.test(mC.room), { room: mC.room, cRole: mC.role, dRole: mD.role });
  check('매칭된 상대 프로필 교환', mC.peer.nick === '퀵D' && mD.peer.nick === '퀵C' && mC.peer.race === 'demon' && mD.peer.race === 'angel', { cPear: mC.peer.nick, dPeer: mD.peer.nick });
  C.send({ type: 'state', s: { v: 1, quickTest: 1 } });
  const qs = await Dc.next('state');
  check('퀵매치 방 state 릴레이 (C→D)', qs.s && qs.s.quickTest === 1 && qs.from === 'host', { from: qs.from });


  /* 8) v11: AI 봇 연습 매치 결과 — 승리 +8~+12 / 패배 -5 (최소 0 LP 하한) 서버 랭킹 반영 */
  const E = makeClient(port, 'E(bot)');
  await E.open; await E.next('server_hello');
  E.send({ type: 'hello', uid: 'test-bot-e', nick: '봇테스터', profile: profile('봇테스터', 'armor', 1500, undefined, 'armor_titan') });
  const helloE = await E.next('hello_ok');
  const lp0 = helloE.player.lp;
  E.send({ type: 'botResult', win: true, botLp: lp0 - 40, uid: 'test-bot-e' });
  const br1 = await E.next('botRankUpdate');
  check('봇 승리 → +10 LP 서버 반영 (기본)', br1.win === true && br1.delta === 10 && br1.actualDelta === 10 && br1.me.lp === lp0 + 10, { delta: br1.delta, before: br1.before, after: br1.me.lp });
  E.send({ type: 'botResult', win: true, botLp: lp0 + 300, uid: 'test-bot-e' });
  const br2 = await E.next('botRankUpdate');
  check('봇 승리(강한 상대) → +12 LP 상한 보정', br2.delta === 12 && br2.actualDelta === 12 && br2.me.lp === br1.me.lp + 12, { delta: br2.delta, after: br2.me.lp });
  E.send({ type: 'botResult', win: false, uid: 'test-bot-e' });
  const br3 = await E.next('botRankUpdate');
  check('봇 패배 → -5 LP', br3.delta === -5 && br3.actualDelta === -5 && br3.me.lp === br2.me.lp - 5, { delta: br3.delta, after: br3.me.lp });
  const F = makeClient(port, 'F(floor)');
  await F.open; await F.next('server_hello');
  F.send({ type: 'hello', uid: 'test-bot-f', nick: '바닥테스터', profile: profile('바닥테스터', 'angel', 3, undefined, 'angel_light') });
  const helloF = await F.next('hello_ok');
  F.send({ type: 'botResult', win: false, uid: 'test-bot-f' });
  const brF = await F.next('botRankUpdate');
  check('봇 패배 → 0 LP 하한 (3 → 0, 실제 변동 -3)', helloF.player.lp === 3 && brF.actualDelta === -3 && brF.me.lp === 0, { before: brF.before, after: brF.me.lp, actualDelta: brF.actualDelta });
  check('health.stats.botReports 누적', stats.botReports === 4, stats.botReports);

  /* 결과 요약 */
  results.summary = {
    http: { health: health.status, leaderboard: lb1.status, players: lb1.json.total },
    roomCodeMatch: { code, peerJoined: true, readyRelay: true, startRelay: true },
    inputRelay: { sent: 3, received: 3 },
    stateRelay: { sent: N, received: got, avgLatencyMs: avgLat, avgBytes: avgSize, throttleDropped: stats.stateDropped - before },
    ranking: { hostLp: ruA.host.lp, guestLp: ruA.guest.lp, hostDelta: D, zeroSum: ruA.result.hostDelta === -ruA.result.guestDelta, file: path.join(TMP, 'leaderboard.json') },
    quickMatch: { matched: true, room: mC.room, cRole: mC.role, dRole: mD.role },
    peerLeft: pl.reason,
    botLp: { win: br1.delta, winStrong: br2.delta, lose: br3.delta, floor: brF.actualDelta },
    stats: Object.assign({}, stats)
  };
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify(results.summary, null, 2));

  const outPath = process.env.TEST_OUT || path.join(__dirname, 'test_result.json');
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log('\n결과 저장:', outPath, '—', results.ok ? 'ALL PASS' : 'FAILURES');

  A.close(); B2.close(); C.close(); Dc.close(); E.close(); F.close();
  await sleep(150);
  server.close();
  wss.close && wss.close();
  for (const [c] of rooms) rooms.delete(c);
  process.exit(results.ok ? 0 : 1);
})().catch((e) => { console.error('TEST CRASH', e); process.exit(2); });
