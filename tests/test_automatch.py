# -*- coding: utf-8 -*-
"""v11 검증: 아크 리프트 원탭 자동 매칭(⚡ 실시간 온라인 대전) + 10초 타임아웃 AI 봇 폴백 + LP 상승 배지.
A) WS 서버 모드 2탭 동시 클릭 → 실제 유저 자동 매칭 → 자동 READY → 3→2→1→FIGHT!
B) WS 서버 모드 1탭 단독 클릭 → (0/10초) 카운트다운 → 10초 후 AI 봇 매칭("상대 발견!") → FIGHT!
   → 봇전 승리 +10 LP (배지 + 서버 리더보드 반영) / 패배 -5 LP
C) P2P(서버 미연결) 모드 1탭 단독 → 고정 로비 슬롯 탐색 → 10초 후 AI 봇 폴백 → FIGHT!
"""
import json, os, sys, time, socket, subprocess, tempfile, threading, functools, http.server, socketserver, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SERVER_DIR = os.path.join(ROOT, 'server')
NODE_BIN = os.environ.get('NODE_BIN', '/workspace/tmp/node20/bin/node')
SCREENS = HERE
OUT = os.path.join(HERE, 'automatch_result.json')

INIT_A = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'angel'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '자동매칭윤'); localStorage.setItem('aog.lp', '1280');
  localStorage.setItem('aog.pvpWins', '2'); localStorage.setItem('aog.pvpLosses', '1');
  localStorage.setItem('aog.gold', '5000'); localStorage.setItem('aog.diamond', '300');
  localStorage.setItem('aog.uid', 'uid-auto-host'); localStorage.setItem('aog.uuidSet', '1');
  localStorage.setItem('aog.deck', JSON.stringify(['fireball','double','jumpshot','shield','haste']));
  localStorage.setItem('aog.skinsEquipped', JSON.stringify({angel:'angel_solar',demon:'demon_blood',armor:'armor_titan'}));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""
INIT_B = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'demon'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '자동매칭김'); localStorage.setItem('aog.lp', '1190');
  localStorage.setItem('aog.pvpWins', '1'); localStorage.setItem('aog.pvpLosses', '1');
  localStorage.setItem('aog.gold', '4000'); localStorage.setItem('aog.diamond', '200');
  localStorage.setItem('aog.uid', 'uid-auto-guest');
  localStorage.setItem('aog.deck', JSON.stringify(['freeze','lightning','double','shield','haste']));
  localStorage.setItem('aog.skinsEquipped', JSON.stringify({angel:'angel_light',demon:'demon_frost',armor:'armor_titan'}));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""
INIT_SOLO = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'armor'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '봇매칭테스터'); localStorage.setItem('aog.lp', '1280');
  localStorage.setItem('aog.pvpWins', '0'); localStorage.setItem('aog.pvpLosses', '0');
  localStorage.setItem('aog.gold', '5000'); localStorage.setItem('aog.diamond', '300');
  localStorage.setItem('aog.uid', 'uid-auto-solo');
  localStorage.setItem('aog.deck', JSON.stringify(['fireball','double','jumpshot','shield','haste']));
  localStorage.setItem('aog.skinsEquipped', JSON.stringify({angel:'angel_solar',demon:'demon_blood',armor:'armor_titan'}));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def http_json(url, timeout=4):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.status, json.loads(r.read().decode('utf-8'))


def wait_js(page, expr, timeout=12000, interval=0.05, desc=None):
    t0 = time.time(); last = None
    while time.time() - t0 < timeout:
        try:
            v = page.evaluate(expr)
            if v: return v, time.time() - t0
        except Exception as e:
            last = str(e)
        time.sleep(interval)
    raise AssertionError('wait_js timeout: %s (last=%s)' % (desc or expr, last))


def info(page):
    return page.evaluate("window.__aog.online.info()")


def start_static():
    class Q(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True
    class H(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = Q(('127.0.0.1', 0), functools.partial(H, directory=ROOT))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


def main():
    data_dir = tempfile.mkdtemp(prefix='arc-auto-data-')
    port = free_port()
    env = dict(os.environ)
    env['PORT'] = str(port); env['DATA_DIR'] = data_dir; env['NODE_PATH'] = os.path.join(SERVER_DIR, 'node_modules')
    srv = subprocess.Popen([NODE_BIN, os.path.join(SERVER_DIR, 'server.js')], cwd=SERVER_DIR, env=env,
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    static_srv, static_port = start_static()
    result = {'ok': False, 'steps': [], 'metrics': {}, 'consoleErrors': [], 'pageErrors': [], 'badResponses': []}

    def step(name, ok, detail=None):
        result['steps'].append({'name': name, 'ok': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else ' — ' + json.dumps(detail, ensure_ascii=False)), flush=True)
        if not ok: result['ok'] = False

    try:
        base = 'http://127.0.0.1:%d' % port
        t0 = time.time(); health = None
        while time.time() - t0 < 15:
            try:
                st, health = http_json(base + '/api/health'); break
            except Exception:
                time.sleep(0.15)
        assert health and health.get('ok'), 'server not up: %s' % health

        with sync_playwright() as p:
            browser = p.chromium.launch()
            def new_ctx(init):
                c = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
                c.add_init_script(init)
                return c
            def wire(pg, who):
                pg.on('console', lambda m, w=who: result['consoleErrors'].append('[%s] %s' % (w, m.text)) if m.type == 'error' else None)
                pg.on('pageerror', lambda e, w=who: result['pageErrors'].append('[%s] %s' % (w, str(e))))
                pg.on('response', lambda r, w=who: result['badResponses'].append((w, r.status, r.url)) if r.status >= 400 and '/api/' not in r.url and 'favicon' not in r.url else None)

            # ================= A) WS 서버 모드 — 2탭 동시 클릭 =================
            cA = new_ctx(INIT_A); cB = new_ctx(INIT_B)
            pgA = cA.new_page(); pgB = cB.new_page()
            wire(pgA, 'A'); wire(pgB, 'B')
            for pg in (pgA, pgB):
                pg.goto(base + '/index.html')
            wait_js(pgA, "(window.__aog && window.__aog.online.info().serverOnline) ? true : false", 10000, desc='A serverOnline')
            wait_js(pgB, "(window.__aog && window.__aog.online.info().serverOnline) ? true : false", 10000, desc='B serverOnline')
            # 랭킹 등록(hello) 겸 온라인 탭 열기
            for pg in (pgA, pgB):
                pg.click('.tab-btn[data-tab="online"]')
                pg.wait_for_selector('#onlineRoot [data-act="onlineAuto"]', timeout=6000)
            result['metrics']['onlineTabButton'] = pgA.inner_text('#onlineRoot [data-act="onlineAuto"]').strip()
            step('A/B 온라인 탭 최상단 ⚡ 실시간 온라인 대전 원탭 버튼 렌더', '실시간 온라인 대전' in result['metrics']['onlineTabButton'], result['metrics']['onlineTabButton'])

            # 로비(광산전 탭) 상단에도 같은 원탭 버튼
            pgA.click('.tab-btn[data-tab="battle"]'); pgA.wait_for_timeout(200)
            lobby_btn = pgA.evaluate("(() => { const b = document.querySelector('#lobby .online-cta [data-act=\"onlineAuto\"]'); return b ? b.textContent.trim() : ''; })()")
            step('A 로비 상단에도 원탭 자동 매칭 버튼', '자동 매칭' in lobby_btn, lobby_btn)
            pgA.click('.tab-btn[data-tab="online"]')
            pgA.click('.tab-btn[data-tab="battle"]')
            pgA.click('.tab-btn[data-tab="online"]')
            pgA.wait_for_selector('#onlineRoot [data-act="onlineAuto"]', timeout=4000)

            # 동시 클릭
            pgA.click('#onlineRoot [data-act="onlineAuto"]')
            pgB.click('#onlineRoot [data-act="onlineAuto"]')
            t_click = time.time()
            pgA.wait_for_selector('#autoMatchOverlay:not(.hidden)', timeout=3000)
            ov = pgA.inner_text('#autoMatchOverlay')
            pgA.screenshot(path=os.path.join(SCREENS, 'arcrift_automatch_human_found.png'))
            step('A 클릭 즉시 자동 매칭 오버레이 표시 (검색/상대 발견)', ('실시간 상대 찾는 중' in ov or '상대 발견' in ov), ov.replace('\n', ' | ')[:120])

            # 실제 유저 매칭 → 자동 READY → FIGHT
            def both_matched():
                ia, ib = info(pgA), info(pgB)
                ga = ia.get('g') or {}; gb = ib.get('g') or {}
                return ia.get('phase') in ('battle', 'over') and ib.get('phase') in ('battle', 'over') and ga.get('mode') == 'online' and gb.get('mode') == 'online'
            t0 = time.time()
            while time.time() - t0 < 8000:
                try:
                    if both_matched(): break
                except Exception: pass
                time.sleep(0.1)
            ia, ib = info(pgA), info(pgB)
            matched_ms = int((time.time() - t_click) * 1000)
            okA = both_matched() and not (ia['g']['online'] or {}).get('bot') and not (ib['g']['online'] or {}).get('bot')
            same_room = (ia.get('room') == ib.get('room'))
            step('A 2탭 동시 클릭 → 실제 유저 자동 매칭(봇 아님) + 같은 방 + 자동 READY → 전투 시작 (%dms)' % matched_ms,
                 okA and same_room, {'roomA': ia.get('room'), 'roomB': ib.get('room'), 'roleA': ia.get('g', {}).get('online', {}).get('role'), 'roleB': ib.get('g', {}).get('online', {}).get('role')})
            # 자동 READY (수동 클릭 없이 양쪽 meReady / 카운트다운 진행)
            def fight_started():
                a, b = info(pgA), info(pgB)
                return (a.get('g') or {}).get('phase') == 'fight' and (b.get('g') or {}).get('phase') == 'fight' and (a.get('g') or {}).get('cdT') is not None and (b.get('g') or {}).get('cdT') is not None
            step('A 양쪽 자동 READY 완료(수동 조작 0) · 카운트다운 시작', fight_started(), {'A': info(pgA).get('meReady'), 'B': info(pgB).get('meReady')})
            wait_js(pgA, "(() => { const g = window.__aog.online.info().g; return g && g.phase === 'fight' && g.cdT != null ? true : false; })()", 6000, desc='A fight')
            # FIGHT! 이후 스냅샷/입력 교환 확인
            pgA.wait_for_timeout(3200)
            ia, ib = info(pgA), info(pgB)
            pgB.screenshot(path=os.path.join(SCREENS, 'arcrift_automatch_human_battle.png'))
            step('A 3→2→1→FIGHT! 후 실시간 동기화(호스트 스냅샷 송신 · 게스트 수신)', ia['stats']['stateSent'] > 0 and ib['stats']['stateRecv'] > 0,
                 {'stateSentA': ia['stats']['stateSent'], 'stateRecvB': ib['stats']['stateRecv'], 'cdT_A': ia['g']['cdT'], 'cdT_B': ib['g']['cdT']})
            result['metrics']['humanMatch'] = {'ms': matched_ms, 'room': ia.get('room'), 'stateSentA': ia['stats']['stateSent'], 'stateRecvB': ib['stats']['stateRecv']}

            # A/B 종료 (로비로)
            try:
                pgA.evaluate("() => { const a = window.__aog.online; a.leave(true); }")
                pgB.evaluate("() => { const a = window.__aog.online; a.leave(true); }")
            except Exception: pass
            cA.close(); cB.close()

            # ================= B) WS 서버 모드 — 1탭 단독 → 10초 후 AI 봇 =================
            cC = new_ctx(INIT_SOLO); pgC = cC.new_page(); wire(pgC, 'C')
            pgC.goto(base + '/index.html')
            wait_js(pgC, "(window.__aog && window.__aog.online.info().serverOnline) ? true : false", 10000, desc='C serverOnline')
            pgC.click('.tab-btn[data-tab="online"]')
            pgC.wait_for_selector('#onlineRoot [data-act="onlineAuto"]', timeout=6000)
            pgC.click('#onlineRoot [data-act="onlineAuto"]')
            t_click = time.time()
            pgC.wait_for_selector('#autoMatchOverlay:not(.hidden)', timeout=3000)
            ov1 = pgC.inner_text('#autoMatchOverlay')
            pgC.screenshot(path=os.path.join(SCREENS, 'arcrift_automatch_search.png'))
            step('B(단독) 클릭 즉시 "실시간 상대 찾는 중… (0/10초)" 오버레이 + 매칭 취소 버튼', ('실시간 상대 찾는 중' in ov1 and '/10초' in ov1 and '매칭 취소' in ov1), ov1.replace('\n', ' | ')[:140])
            clk0 = pgC.inner_text('#autoMatchOverlay [data-auto-clock]')
            btn_cancel = pgC.evaluate("(() => { const b = document.querySelector('#autoMatchOverlay [data-act=\"onlineAutoCancel\"]'); return b ? b.textContent.trim() : ''; })()")
            step('B 오버레이 취소 버튼 존재', '취소' in btn_cancel, btn_cancel)
            clk_hist = [clk0]
            bot_found = None
            while time.time() - t_click < 14:
                try:
                    i = info(pgC)
                    if i.get('auto') and i['auto'].get('bot'):
                        bot_found = i['auto']; break
                except Exception: pass
                try:
                    c = pgC.inner_text('#autoMatchOverlay [data-auto-clock]')
                    if c and c != clk_hist[-1]: clk_hist.append(c)
                except Exception: pass
                time.sleep(0.2)
            waited = time.time() - t_click
            ov_found = ''
            try: ov_found = pgC.inner_text('#autoMatchOverlay')
            except Exception: pass
            step('B 1탭 단독 클릭 → (0/10초)부터 10초 카운트다운 후 AI 봇 매칭 ("상대 발견!" + 🤖 AI 봇 표시)',
                 bool(bot_found) and 9.3 <= waited <= 12.5 and '상대 발견' in ov_found and 'AI 봇' in ov_found,
                 {'waited': round(waited, 2), 'clock': clk_hist, 'overlay': ov_found.replace('\n', ' | ')[:160]})
            pgC.screenshot(path=os.path.join(SCREENS, 'arcrift_automatch_bot_found.png'))
            result['metrics']['botFoundSeconds'] = round(waited, 2)
            step('B 오버레이 카운트다운 (0/10초 → … → 9/10초)', len(clk_hist) >= 5 and any('0/10' in c for c in clk_hist), clk_hist[:12])
            # 봇 매치 전투 시작 (3→2→1→FIGHT)
            wait_js(pgC, "(() => { const i = window.__aog.online.info(); return i.g && i.g.mode === 'online' && i.g.phase === 'fight' && i.g.online ? true : false; })()", 6000, desc='C bot battle')
            pgC.wait_for_timeout(400)
            iC = info(pgC)
            step('B 봇 매치 전투 시작 + HUD/배너에 AI 봇 · 연습 매치 정직 표시',
                 bool(iC['g']['online']) and iC['botMatch'] is True,
                 {'botMatch': iC['botMatch'], 'opp': iC['g']['online'].get('opp'), 'banner': pgC.evaluate("() => document.getElementById('hudEnemyBadges').innerText")})
            hud_txt = pgC.evaluate("() => document.getElementById('hudPlayerBadges').innerText + ' / ' + document.getElementById('hudEnemyBadges').innerText + ' / ' + document.getElementById('hudDay').innerText")
            step('B HUD 배지에 "AI 봇"·"연습 매치" 표기', ('AI 봇' in hud_txt and '연습' in hud_txt), hud_txt.replace('\n', ' '))
            # 카운트다운 후 FIGHT
            pgC.wait_for_function("() => { const i = window.__aog.online.info(); return i.g && i.g.cdT != null && i.g.cdT >= 2.25; }", timeout=8000)
            pgC.wait_for_timeout(200)

            # 봇 LP 델타 결정론 검증 (봇 LP = 내 LP 로 고정 → +10)
            lp_before = pgC.evaluate("() => window.__aog.online.info().lp")
            pgC.evaluate("""() => { const g = window.__aog.G(); const o = g.online; o.opp.lp = window.__aog.state.lp; o.stakes = { myWin: 10, myLose: -5, oppWin: 0, oppLose: 0 }; }""")
            pgC.evaluate("() => window.__aog.forceEndBattle(true, '연습 매치 승리')")
            pgC.wait_for_timeout(250)
            res_win = pgC.evaluate("""() => { const b = document.querySelector('[data-lp-badge]'); const g = document.querySelector('[data-lp-gauge]');
                return { badge: b ? b.textContent.trim() : '', gauge: g ? g.innerText.replace(/\\n/g,' | ') : '', lp: window.__aog.online.info().lp, title: (document.querySelector('#battleOverlay h2')||{}).textContent || '', overlayText: (document.getElementById('battleOverlay')||{}).innerText || '' }; }""")
            step('B 봇전 승리 → 결과 모달 큰 "+10 LP ↑" 배지 + LP/티어 게이지 표시 (LP %d → %d)' % (lp_before, lp_before + 10),
                 res_win['badge'] == '+10 LP ↑' and res_win['lp'] == lp_before + 10 and ('LP' in res_win['gauge']) and '연습 매치 승리' in res_win['title'],
                 res_win)
            # 서버 랭킹 반영 대기
            t0 = time.time(); confirmed = False; srv_lp = None
            while time.time() - t0 < 4000:
                st, lb = http_json(base + '/api/leaderboard')
                me = next((pl for pl in lb['players'] if pl['id'] == 'uid-auto-solo'), None)
                if me and me.get('lp') == lp_before + 10:
                    srv_lp = me; confirmed = True; break
                time.sleep(0.15)
            step('B 봇전 승리 LP 가 서버 리더보드(GET /api/leaderboard)에도 반영', confirmed, {'serverPlayer': srv_lp and {'lp': srv_lp['lp'], 'wins': srv_lp['wins'], 'rank': srv_lp['rank']}})
            pgC.wait_for_timeout(200)
            pgC.evaluate("() => { const w = document.getElementById('toastWrap'); if (w) w.innerHTML = ''; }")  # 토스트 정리 후 캡처
            pgC.wait_for_timeout(150)
            pgC.screenshot(path=os.path.join(SCREENS, 'arcrift_automatch_result_lp.png'))

            # 봇전 패배 → -5 LP
            pgC.evaluate("() => window.__aog.online.auto()")     # 결과 모달의 다시 자동 매칭과 동일
            t2 = time.time()
            while time.time() - t2 < 14:
                try:
                    i = info(pgC)
                    if i.get('g') and i['g'].get('mode') == 'online' and (i['g'].get('online') or {}).get('bot'):
                        break
                except Exception: pass
                time.sleep(0.2)
            pgC.wait_for_function("() => { const i = window.__aog.online.info(); return i.g && i.g.cdT != null && i.g.cdT >= 2.25; }", timeout=9000)
            lp_b2 = pgC.evaluate("() => window.__aog.online.info().lp")
            pgC.evaluate("() => window.__aog.forceEndBattle(false, '연습 매치 패배')")
            pgC.wait_for_timeout(300)
            res_lose = pgC.evaluate("""() => { const b = document.querySelector('[data-lp-badge]'); return { badge: b ? b.textContent.trim() : '', lp: window.__aog.online.info().lp, title: (document.querySelector('#battleOverlay h2')||{}).textContent || '' }; }""")
            step('B 봇전 패배 → "-5 LP ↓" 배지 · LP %d → %d' % (lp_b2, lp_b2 - 5),
                 res_lose['badge'] == '-5 LP ↓' and res_lose['lp'] == lp_b2 - 5, res_lose)
            cC.close()

            # ================= C) P2P(서버 미연결) 1탭 → 10초 후 AI 봇 =================
            cD = new_ctx(INIT_SOLO + "\nwindow.__p2p_static = true;\n"); pgD = cD.new_page(); wire(pgD, 'D')
            urlD = 'http://127.0.0.1:%d/index.html' % static_port
            # 정적 호스팅(P2P) 시나리오: /api 없음 → probeHealth 응답을 200 {ok:false} 로 흉내내 콘솔 404 노이즈 제거
            pgD.route('**/api/health', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":false}'))
            pgD.route('**/api/leaderboard', lambda r: r.fulfill(status=200, content_type='application/json', body='{"season":1,"total":0,"players":[]}'))
            pgD.route('**/api/profile', lambda r: r.fulfill(status=200, content_type='application/json', body='{"me":{"id":"uid-auto-solo","nick":"봇매칭테스터","race":"armor","lp":1280,"pvpWins":0,"pvpLosses":0,"rank":1}}'))
            pgD.goto(urlD)
            pgD.wait_for_timeout(800)
            pgD.click('.tab-btn[data-tab="online"]')
            pgD.wait_for_selector('#onlineRoot [data-act="onlineAuto"]', timeout=6000)
            iD0 = info(pgD)
            pgD.click('#onlineRoot [data-act="onlineAuto"]')
            t_click = time.time()
            pgD.wait_for_selector('#autoMatchOverlay:not(.hidden)', timeout=3000)
            auto_mode = pgD.evaluate("() => { const i = window.__aog.online.info(); return i.auto ? i.auto.mode : null; }")
            ovD = pgD.inner_text('#autoMatchOverlay')
            step('C P2P(서버 미연결) 모드: 원탭 클릭 → 검색 오버레이(P2P 고정 로비 슬롯) 표시', auto_mode == 'p2p' and '실시간 상대 찾는 중' in ovD, {'mode': auto_mode, 'serverOnline': iD0.get('serverOnline'), 'overlay': ovD.replace('\n', ' | ')[:120]})
            foundD = None
            while time.time() - t_click < 15:
                try:
                    i = info(pgD)
                    if i.get('auto') and i['auto'].get('bot'):
                        foundD = i['auto']; break
                except Exception: pass
                time.sleep(0.2)
            waitedD = time.time() - t_click
            step('C 10초 내 실제 유저 없음 → AI 봇 자동 매칭 폴백 (%.1fs)' % waitedD, bool(foundD) and 9.3 <= waitedD <= 13.5, {'waited': round(waitedD, 2), 'bot': foundD and foundD.get('found')})
            wait_js(pgD, "(() => { const i = window.__aog.online.info(); return i.g && i.g.mode === 'online' && i.g.phase === 'fight' && i.g.online ? true : false; })()", 6000, desc='D bot battle')
            pgD.wait_for_timeout(300)
            iD = info(pgD)
            step('C P2P 모드 봇 폴백 → 3→2→1→FIGHT! 전투 시작 (AI 봇 연습 매치)', bool(iD['g']['online'].get('bot')) and iD['botMatch'] is True, {'opp': iD['g']['online'].get('opp'), 'cdT': iD['g'].get('cdT'), 'transport': iD.get('transport')})
            pgD.screenshot(path=os.path.join(SCREENS, 'arcrift_automatch_p2p_bot_battle.png'))
            cD.close()
            browser.close()

        # 공통: 콘솔/페이지 에러 0
        step('전체 콘솔 에러 0 · JS 페이지 에러 0', len(result['consoleErrors']) == 0 and len(result['pageErrors']) == 0,
             {'consoleErrors': result['consoleErrors'][:5], 'pageErrors': result['pageErrors'][:5], 'badResponses': result['badResponses'][:5]})

    except Exception as e:
        import traceback
        result['crash'] = traceback.format_exc()
        print('CRASH', traceback.format_exc())
    finally:
        try: srv.terminate()
        except Exception: pass
        try: static_srv.shutdown()
        except Exception: pass

    passed = sum(1 for s in result['steps'] if s['ok'])
    result['ok'] = all(s['ok'] for s in result['steps']) and len(result['steps']) > 0
    json.dump(result, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('\nAUTOMATCH RESULT: %s (%d/%d steps)' % ('ALL PASS' if result['ok'] else 'FAILURES', passed, len(result['steps'])))
    sys.exit(0 if result['ok'] else 1)


if __name__ == '__main__':
    main()
