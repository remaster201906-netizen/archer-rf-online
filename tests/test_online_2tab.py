# -*- coding: utf-8 -*-
"""아크 리프트 (Arc Rift) — 실시간 온라인 1:1 (WebSocket 서버 모드) 2탭 E2E 검증.
- Node 서버(server/server.js)를 로컬 기동(정적 웹까지 같은 포트에서 서빙 → 같은 출처 자동 WS 감지)
- 브라우저 컨텍스트 2개(호스트 / 게스트, 각각 별도 localStorage)로
  방 만들기 → 초대 링크(?room=) 자동 입장 → READY → 3→2→1→FIGHT! 동시 시작 →
  이동/점프/회피/스킬/활 발사 모션·화살의 실시간 반영 → KO → 결과·LP(ELO) 동기화 → 서버 리더보드 반영
- 스크린샷: online_01_lobby.png / online_02_realtime_2p_upright.png (+ 보조 컷)
"""
import json, os, sys, time, socket, subprocess, tempfile, shutil, urllib.request

from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SERVER_DIR = os.path.join(ROOT, 'server')
NODE_BIN = os.environ.get('NODE_BIN', '/workspace/tmp/node20/bin/node')
SCREENS = HERE
OUT = os.path.join(HERE, 'online_2tab_result.json')

HOST_INIT = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'angel'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '호스트윤주성'); localStorage.setItem('aog.lp', '1280');
  localStorage.setItem('aog.pvpWins', '3'); localStorage.setItem('aog.pvpLosses', '2');
  localStorage.setItem('aog.gold', '5000'); localStorage.setItem('aog.diamond', '300');
  localStorage.setItem('aog.uid', 'uid-host-e2e');
  localStorage.setItem('aog.deck', JSON.stringify(['fireball','double','jumpshot','shield','haste']));
  localStorage.setItem('aog.skinsEquipped', JSON.stringify({angel:'angel_solar',demon:'demon_blood',armor:'armor_titan'}));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""
GUEST_INIT = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'demon'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '게스트김지현'); localStorage.setItem('aog.lp', '1190');
  localStorage.setItem('aog.pvpWins', '1'); localStorage.setItem('aog.pvpLosses', '1');
  localStorage.setItem('aog.gold', '4000'); localStorage.setItem('aog.diamond', '200');
  localStorage.setItem('aog.uid', 'uid-guest-e2e');
  localStorage.setItem('aog.deck', JSON.stringify(['freeze','lightning','double','shield','haste']));
  localStorage.setItem('aog.skinsEquipped', JSON.stringify({angel:'angel_light',demon:'demon_frost',armor:'armor_titan'}));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def http_json(url, timeout=4):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.status, json.loads(r.read().decode('utf-8'))


def wait_js(page, expr, timeout=10000, interval=0.02, desc=None):
    t0 = time.time(); last = None
    while time.time() - t0 < timeout:
        try:
            v = page.evaluate(expr)
            if v: return v, time.time() - t0
            last = v
        except Exception as e:
            last = str(e)
        time.sleep(interval)
    raise AssertionError('wait_js timeout: %s (last=%s)' % (desc or expr, last))


def info(page):
    return page.evaluate("window.__aog.online.info()")


def main():
    data_dir = tempfile.mkdtemp(prefix='aog-e2e-data-')
    port = free_port()
    env = dict(os.environ)
    env['PORT'] = str(port); env['DATA_DIR'] = data_dir; env['NODE_PATH'] = os.path.join(SERVER_DIR, 'node_modules')
    srv = subprocess.Popen([NODE_BIN, os.path.join(SERVER_DIR, 'server.js')], cwd=SERVER_DIR, env=env,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    result = {'ok': False, 'steps': [], 'metrics': {}, 'consoleErrors': [], 'pageErrors': [], 'badResponses': []}

    def step(name, ok, detail=None):
        result['steps'].append({'name': name, 'ok': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else ' — ' + json.dumps(detail, ensure_ascii=False)))
        if not ok: result['ok'] = False

    try:
        # 서버 기동 대기
        base = 'http://127.0.0.1:%d' % port
        t0 = time.time(); health = None
        while time.time() - t0 < 15:
            try:
                st, health = http_json(base + '/api/health'); break
            except Exception:
                time.sleep(0.15)
        assert health and health.get('ok'), 'server not up: %s' % health
        result['metrics']['server'] = {'url': base, 'health': health}

        with sync_playwright() as p:
            browser = p.chromium.launch()
            c_host = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            c_guest = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            c_host.add_init_script(HOST_INIT)
            c_guest.add_init_script(GUEST_INIT)
            host = c_host.new_page(); guest = c_guest.new_page()
            for pg, who in ((host, 'host'), (guest, 'guest')):
                pg.on('console', lambda m, w=who: result['consoleErrors'].append('[%s] %s' % (w, m.text)) if m.type == 'error' else None)
                pg.on('pageerror', lambda e, w=who: result['pageErrors'].append('[%s] %s' % (w, str(e))))
                pg.on('response', lambda r, w=who: result['badResponses'].append((w, r.status, r.url)) if r.status >= 400 and '/api/' not in r.url and 'favicon' not in r.url else None)

            # ── 1) 호스트 페이지: WS 서버 자동 감지 ──
            host.goto(base + '/index.html')
            wait_js(host, "(window.__aog && window.__aog.online.info().serverOnline) ? true : false", 10000, desc='host serverOnline')
            host.click('.tab-btn[data-tab="online"]')
            wait_js(host, "document.querySelector('[data-act=\"onlineCreate\"]') ? true : false", 5000, desc='onlineCreate btn')
            step('호스트 페이지: WS 서버 자동 감지 + 온라인 탭 렌더', True)
            host.screenshot(path=os.path.join(SCREENS, 'online_00_lobby_before.png'))

            # ── 2) 방 만들기 → 6자리 코드 ──
            host.click('[data-act="onlineCreate"]')
            code_el, _ = wait_js(host, "(() => { const e = document.querySelector('.online-code'); return e && /^ARC-\\d{3}$/.test(e.textContent.trim()) ? e.textContent.trim() : ''; })()", 12000, desc='room code')
            code = code_el
            inv_link = host.evaluate("document.querySelector('[data-online-link]').textContent")
            inf_h = info(host)
            step('방 만들기 → 6자리 방 코드 발급 ' + code, bool(code) and ('room=' + code) in inv_link and inf_h['role'] == 'host',
                 {'code': code, 'inviteLink': inv_link, 'transport': inf_h['transport'], 'status': inf_h['status']})

            # ── 3) 게스트: 초대 링크(?room=ARC-###)로 자동 입장 ──
            guest.goto(inv_link)
            wait_js(guest, "window.__aog && window.__aog.online.info().phase === 'room' ? true : false", 12000, desc='guest in room')
            wait_js(host, "window.__aog.online.info().phase === 'room' && window.__aog.online.info().peer ? true : false", 12000, desc='host sees peer')
            inf_h = info(host); inf_g = info(guest)
            step('초대 링크(?room=) 자동 입장 → 양쪽 방 상태(role/peer) 동기화',
                 inf_h['peer']['nick'] == '게스트김지현' and inf_g['peer']['nick'] == '호스트윤주성' and inf_h['peer']['skin'] == 'demon_frost' and inf_g['peer']['skin'] == 'angel_solar',
                 {'hostPeer': inf_h['peer'], 'guestPeer': inf_g['peer'], 'transport': inf_h['transport'], 'guestTransport': inf_g['transport'], 'rttHost': inf_h['rtt'], 'rttGuest': inf_g['rtt']})
            wait_js(host, "document.querySelector('[data-act=\"onlineCopyLink\"]') ? true : false", 5000)
            host.screenshot(path=os.path.join(SCREENS, 'online_01_lobby.png'))
            guest.screenshot(path=os.path.join(SCREENS, 'online_01b_lobby_guest.png'))

            # ── 4) READY → 동시 카운트다운 → FIGHT! ──
            host.click('[data-act="onlineReady"]')
            wait_js(guest, "window.__aog.online.info().peerReady ? true : false", 5000, desc='guest sees host ready')
            guest.click('[data-act="onlineReady"]')
            wait_js(host, "window.__aog.online.info().phase === 'battle' && window.__aog.G() ? true : false", 8000, desc='host battle start')
            wait_js(guest, "window.__aog.online.info().phase === 'battle' && window.__aog.G() ? true : false", 8000, desc='guest battle start')

            # 카운트다운 관찰: 양쪽 모두 cdT<0(대기) → 0..2.25(3·2·1) → >=2.25(FIGHT)
            cd_samples = {'host': [], 'guest': []}
            seen_predict = {'host': False, 'guest': False}
            t_fight = {'host': None, 'guest': None}
            t_start = time.time()
            shot_cd = False
            while time.time() - t_start < 8 and (t_fight['host'] is None or t_fight['guest'] is None):
                for who, pg in (('host', host), ('guest', guest)):
                    gi = info(pg)['g']
                    if not gi: continue
                    cdt = gi['cdT']
                    if cdt is None: continue
                    cd_samples[who].append(round(cdt, 3))
                    if cdt < -0.05: seen_predict[who] = True
                    if not shot_cd and 0.15 < cdt < 2.1 and who == 'host':
                        pg.screenshot(path=os.path.join(SCREENS, 'online_02a_countdown_upright.png')); shot_cd = True
                    if cdt >= 2.25 and t_fight[who] is None:
                        t_fight[who] = time.time()
                time.sleep(0.02)
            skew_ms = None
            if t_fight['host'] and t_fight['guest']:
                skew_ms = round((t_fight['guest'] - t_fight['host']) * 1000, 1)
            step('양쪽 READY → 3→2→1→FIGHT! 동시 카운트다운 (양쪽 모두 사전 대기 cdT<0 관찰, 시작 시각차)',
                 bool(t_fight['host'] and t_fight['guest']) and seen_predict['host'] and seen_predict['guest'] and abs(skew_ms) < 200,
                 {'cdT_first': {'host': cd_samples['host'][:3], 'guest': cd_samples['guest'][:3]}, 'preDelaySeen': seen_predict, 'fightStartSkewMs': skew_ms,
                  'cdMinMax': {'host': [min(cd_samples['host']), max(cd_samples['host'])], 'guest': [min(cd_samples['guest']), max(cd_samples['guest'])]}})
            time.sleep(0.35)  # FIGHT! 직후 안정화

            # ── 5) 게스트 이동(→) → 호스트 화면의 상대(enemy) 이동 실시간 반영 ──
            h0 = info(host)['g']; g0 = info(guest)['g']
            # 인페이지 rAF 프로브: 게스트 keydown 시각(guest Date.now) → 호스트 G.enemy 이동 감지 시각(host Date.now)
            host.evaluate("""() => { window.__probe = { x0: window.__aog.G().enemy.x, seenAt: 0 }; (function loop(){ const G = window.__aog.G(); if (G && window.__probe && !window.__probe.seenAt && Math.abs(G.enemy.x - window.__probe.x0) >= 2) window.__probe.seenAt = Date.now(); requestAnimationFrame(loop); })(); }""")
            guest.evaluate("""() => { window.__keyAt = 0; window.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' && !window.__keyAt) window.__keyAt = Date.now(); }, { capture: true }); }""")
            guest.keyboard.down('ArrowRight')
            time.sleep(0.55)
            guest.keyboard.up('ArrowRight')
            time.sleep(0.4)
            h1 = info(host)['g']; g1 = info(guest)['g']
            key_at = guest.evaluate("window.__keyAt || 0"); seen_at = host.evaluate("(window.__probe && window.__probe.seenAt) || 0")
            input_lat = (seen_at - key_at) if (key_at and seen_at and seen_at >= key_at) else None
            step('게스트 이동(→) → 호스트 시뮬레이션의 상대 위치·속도 실시간 반영',
                 h1['e']['x'] < h0['e']['x'] - 15 and g1['p']['x'] > g0['p']['x'] + 15,
                 {'hostEnemyX': [h0['e']['x'], h1['e']['x']], 'guestPlayerX_mirrored': [g0['p']['x'], g1['p']['x']], 'guestKeydownToHostMoveMs': input_lat})

            # ── 6) 호스트 이동(←) → 게스트 화면 반영 ──
            host.keyboard.down('ArrowLeft'); time.sleep(0.45); host.keyboard.up('ArrowLeft'); time.sleep(0.35)
            h2 = info(host)['g']; g2 = info(guest)['g']
            step('호스트 이동(←) → 게스트 화면의 상대(enemy) 위치 반영',
                 h2['p']['x'] < h1['p']['x'] - 15 and g2['e']['x'] > g1['e']['x'] + 15,
                 {'hostPlayerX': [h1['p']['x'], h2['p']['x']], 'guestEnemyX_mirrored': [g1['e']['x'], g2['e']['x']]})

            # ── 7) 게스트 점프(W) → 양쪽 화면 jumpH ──
            guest.keyboard.press('w')
            max_host = 0; max_guest = 0; t0 = time.time()
            while time.time() - t0 < 1.0:
                hi = info(host)['g']; gi = info(guest)['g']
                max_host = max(max_host, hi['e']['jumpH']); max_guest = max(max_guest, gi['p']['jumpH'])
                if max_host > 30 and max_guest > 30: break
                time.sleep(0.015)
            step('게스트 점프(W) → 호스트 sim·게스트 화면 모두 jumpH 상승', max_host > 30 and max_guest > 30, {'hostEnemyMaxJumpH': max_host, 'guestPlayerMaxJumpH': max_guest})

            # ── 8) 게스트 스킬(1=fireball) → 호스트가 시전, 화살/이펙트가 양쪽에 표시 ──
            g_before = info(guest)['g']
            guest.keyboard.press('1')
            skill_ok = False; detail = {}
            t0 = time.time()
            while time.time() - t0 < 1.5:
                hi = info(host)['g']; gi = info(guest)['g']
                e_cd = host.evaluate("window.__aog.G().enemy.skills[0].cd")
                kinds_host = host.evaluate("window.__aog.G().projectiles.map(p=>p.kind+':'+p.owner)")
                kinds_guest = guest.evaluate("window.__aog.G().projectiles.map(p=>p.kind+':'+p.owner)")
                if e_cd > 0.05 and len(kinds_guest) > 0:
                    skill_ok = True
                    detail = {'hostEnemySkill0Cd': round(e_cd, 2), 'hostProjectiles': kinds_host, 'guestProjectiles': kinds_guest, 'hostPrjCount': hi['prj'], 'guestPrjCount': gi['prj']}
                    break
                time.sleep(0.015)
            step('게스트 스킬(1) → 호스트 권한 시전(쿨다운)·화살이 양쪽 화면에 실시간 반영', skill_ok, detail)

            # ── 9) 활 발사 모션(draw→release) + 화살 릴레이: 게스트가 정지 → 자동 사격 ──
            # 게스트의 shotFx(발사 스냅)가 호스트에서 먼저 관찰되고, 게스트 화면에도 같은 모션이 도착하는지 시각차 측정
            # 인페이지 rAF 프로브: 호스트가 게스트의 release 스냅(shotFx)을 감지한 시각 → 게스트 화면에 같은 모션이 도착한 시각
            host.evaluate("""() => { window.__fxProbe = { at: 0 }; (function loop(){ const G = window.__aog.G(); if (G && G.enemy && G.enemy.shotFx && G.enemy.shotFx.t < 0.3 && !window.__fxProbe.at) window.__fxProbe.at = Date.now(); requestAnimationFrame(loop); })(); }""")
            guest.evaluate("""() => { window.__fxProbe = { at: 0, arm: false }; (function loop(){ const G = window.__aog.G(); if (G && G.player && G.player.shotFx && G.player.shotFx.t < 0.3 && !window.__fxProbe.at && window.__fxProbe.arm) window.__fxProbe.at = Date.now(); requestAnimationFrame(loop); })(); }""")
            seen_proj_host = set(); seen_proj_guest = set()
            t0 = time.time()
            while time.time() - t0 < 4.0:
                at_h = host.evaluate("(window.__fxProbe && window.__fxProbe.at) || 0")
                if at_h and not seen_proj_host:
                    for k in host.evaluate("window.__aog.G().projectiles.map(p=>p.kind+':'+p.owner)"): seen_proj_host.add(k)
                    guest.evaluate("window.__fxProbe.arm = true")
                at_g = guest.evaluate("(window.__fxProbe && window.__fxProbe.at) || 0")
                if at_g and not seen_proj_guest:
                    for k in guest.evaluate("window.__aog.G().projectiles.map(p=>p.kind+':'+p.owner)"): seen_proj_guest.add(k)
                if at_h and at_g and seen_proj_guest: break
                time.sleep(0.02)
            at_h = host.evaluate("(window.__fxProbe && window.__fxProbe.at) || 0")
            at_g = guest.evaluate("(window.__fxProbe && window.__fxProbe.at) || 0")
            fx_latency = (at_g - at_h) if (at_h and at_g and at_g >= at_h) else None
            step('게스트 활 발사 모션(draw→release shotFx) + 화살이 호스트·게스트 화면에 반영',
                 bool(at_h and at_g and len(seen_proj_guest) > 0),
                 {'hostSawGuestShotFxAt': bool(at_h), 'guestSawOwnShotFxAt': bool(at_g), 'hostToGuestShotFxMs_inPage': fx_latency,
                  'projectilesHost(host-frame)': sorted(seen_proj_host), 'projectilesGuest(guest-frame)': sorted(seen_proj_guest)})

            # ── 10) 실시간 2P 스크린샷 (활 발사·화살이 날아가는 순간, 세로 폰 화면) ──
            got_shot = False
            t0 = time.time()
            while time.time() - t0 < 6.0:
                n = host.evaluate("window.__aog.G().projectiles.filter(p=>p.t > 0.15 && p.t < 0.75).length")
                n2 = guest.evaluate("window.__aog.G().projectiles.filter(p=>p.t > 0.12 && p.t < 0.75).length")
                if n >= 1 and n2 >= 1:
                    host.screenshot(path=os.path.join(SCREENS, 'online_02_realtime_2p_upright.png'))
                    guest.screenshot(path=os.path.join(SCREENS, 'online_02b_realtime_2p_guest_upright.png'))
                    got_shot = True
                    break
                time.sleep(0.02)
            step('실시간 2P 전투 스크린샷 캡처 (화살 비행 중, 세로 화면)', got_shot)

            # ── 11) KO → 결과·LP(ELO) 변동 양쪽 동기화 ──
            pre = {'host': info(host), 'guest': info(guest)}
            host_lp0 = pre['host']['lp']; guest_lp0 = pre['guest']['lp']
            # 호스트 시뮬레이션의 실제 피해 파이프라인(_hit = resolveFighterHit(player→enemy))으로 KO 유도
            t0 = time.time()
            while time.time() - t0 < 8:
                ph = host.evaluate("window.__aog.G() ? window.__aog.G().phase : 'none'")
                if ph == 'over': break
                try: host.evaluate("window.__aog._hit(420)")
                except Exception: pass
                time.sleep(0.35)
            wait_js(host, "window.__aog.G().phase === 'over' && window.__aog.G().result ? true : false", 6000, desc='host over')
            wait_js(guest, "window.__aog.G() && window.__aog.G().phase === 'over' && window.__aog.G().result ? true : false", 6000, desc='guest over')
            time.sleep(1.0)  # rankUpdate(서버 확정) 도착 대기
            hf = info(host); gf = info(guest)
            st, lb = http_json(base + '/api/leaderboard')
            p_h = next((x for x in lb['players'] if x['id'] == 'uid-host-e2e'), None)
            p_g = next((x for x in lb['players'] if x['id'] == 'uid-guest-e2e'), None)
            d_host = hf['lp'] - host_lp0; d_guest = gf['lp'] - guest_lp0
            step('KO → 승패 확정: 호스트 G.result.win=true / 게스트 G.result.win=false',
                 hf['g']['result']['win'] is True and gf['g']['result']['win'] is False,
                 {'hostResult': hf['g']['result'], 'guestResult': gf['g']['result']})
            step('랭킹(LP) 변동 동기화: 호스트 +%d / 게스트 %d (제로섬) · 서버 리더보드 반영' % (d_host, d_guest),
                 d_host > 0 and d_guest < 0 and d_host == -d_guest and p_h and p_g and p_h['lp'] == hf['lp'] and p_g['lp'] == gf['lp'],
                 {'hostLp': [host_lp0, hf['lp']], 'guestLp': [guest_lp0, gf['lp']], 'serverHostLp': p_h and p_h['lp'], 'serverGuestLp': p_g and p_g['lp'],
                  'serverHostTier': p_h and p_h['tier'], 'serverRank': [p_h and p_h['rank'], p_g and p_g['rank']],
                  'hostPvp': [hf['pvpWins'], hf['pvpLosses']], 'guestPvp': [gf['pvpWins'], gf['pvpLosses']]})
            ov_h = host.evaluate("document.querySelector('#battleOverlay .ov-card h2') ? document.querySelector('#battleOverlay .ov-card h2').textContent : ''")
            ov_g = guest.evaluate("document.querySelector('#battleOverlay .ov-card h2') ? document.querySelector('#battleOverlay .ov-card h2').textContent : ''")
            step('결과 오버레이 표시 (호스트/게스트 서로 다른 승패 문구)',
                 ('승리' in ov_h) and ('패배' in ov_g), {'hostOverlayTitle': ov_h, 'guestOverlayTitle': ov_g})
            host.screenshot(path=os.path.join(SCREENS, 'online_03_result_host_upright.png'))
            guest.screenshot(path=os.path.join(SCREENS, 'online_03b_result_guest_upright.png'))

            # ── 12) 지연/패킷 실측 요약 ──
            hs = hf['stats']; gs = gf['stats']
            metrics = {
                'transport': hf['transport'], 'serverUrl': base,
                'rttHost_ms': hf['rtt'], 'rttGuest_ms': gf['rtt'],
                'stateMsgsHostSent': hs['stateSent'], 'stateMsgsGuestRecv': gs['stateRecv'],
                'snapAvgBytesHost': round(hs['snapBytes'] / hs['stateSent'], 1) if hs['stateSent'] else None,
                'inputMsgsGuestSent': gs['inSent'], 'inputMsgsHostRecv': hs['inRecv'],
                'fightWallSec': round(hf['stats']['endAt'] - hf['stats']['startAt'], 2) if hf['stats']['endAt'] else None,
                'fightDurationInGameSec': round(75 - hf['g']['timeLeft'], 2),
                'stateHzHost': round(hs['stateSent'] / max(0.1, ((hf['stats']['endAt'] or time.time()*1000) - hf['stats']['startAt']) / 1000), 1) if hf['stats']['startAt'] else None,
                'guestInputToHostMs': input_lat, 'hostToGuestShotFxMs': fx_latency, 'fightStartSkewMs': skew_ms,
            }
            result['metrics']['realtime'] = metrics
            step('실시간 동기화 실측값 기록', True, metrics)

            # 콘솔/에러 확인
            errs = [e for e in result['consoleErrors'] if 'favicon' not in e]
            step('콘솔 에러 0건 / JS 예외 0건', len(errs) == 0 and len(result['pageErrors']) == 0,
                 {'consoleErrors': errs[:5], 'pageErrors': result['pageErrors'][:5], 'badResponses': result['badResponses'][:5]})

            # 서버 통계
            try:
                st, hl = http_json(base + '/api/health')
                result['metrics']['serverStatsAfter'] = hl
            except Exception as e:
                result['metrics']['serverStatsAfter'] = str(e)

            browser.close()
        result['ok'] = all(s['ok'] for s in result['steps'])
    except Exception as e:
        import traceback; traceback.print_exc()
        result['error'] = str(e)
        result['ok'] = False
    finally:
        try:
            srv.terminate(); srv.wait(timeout=5)
        except Exception:
            try: srv.kill()
            except Exception: pass
        try:
            shutil.rmtree(data_dir, ignore_errors=True)
        except Exception: pass
        with open(OUT, 'w', encoding='utf-8') as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        print('\n==== OK=%s ==== saved %s' % (result['ok'], OUT))
    sys.exit(0 if result['ok'] else 1)


if __name__ == '__main__':
    main()
