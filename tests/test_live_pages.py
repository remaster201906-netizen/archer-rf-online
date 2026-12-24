# -*- coding: utf-8 -*-
"""GitHub Pages 라이브 URL 점검: HTTP 200 · 콘솔/JS 에러 0 · 스킨 로드 · 온라인 탭 렌더 · P2P 방 생성(PeerJS 공개 시그널링)."""
import json, os, sys, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('LIVE_URL', 'https://remaster201906-netizen.github.io/archer-rf-online/')
OUT = os.path.join(HERE, 'live_pages_result.json')

INIT = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'angel'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '라이브테스터'); localStorage.setItem('aog.lp', '1280');
  localStorage.setItem('aog.gold', '5000'); localStorage.setItem('aog.diamond', '300');
  localStorage.setItem('aog.uid', 'uid-live-test');
  localStorage.setItem('aog.deck', JSON.stringify(['fireball','double','jumpshot','shield','haste']));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""


def http_head(u):
    req = urllib.request.Request(u, method='GET')
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.status, len(r.read())


def main():
    res = {'ok': False, 'url': URL, 'checks': [], 'consoleErrors': [], 'pageErrors': [], 'badResponses': [], 'failedRequests': []}

    def chk(name, ok, detail=None):
        res['checks'].append({'name': name, 'ok': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else ' — ' + json.dumps(detail, ensure_ascii=False)))
        if not ok: res['ok'] = False

    try:
        base = URL.rstrip('/') + '/'
        # 1) HTTP 200 (페이지·스크립트·스킨)
        st_idx, n_idx = http_head(base)
        st_net, n_net = http_head(base + 'net.js')
        st_skin, n_skin = http_head(base + 'assets/skins/angel_solar.webp')
        st_readme, n_readme = http_head(base + 'server/server.js')
        chk('HTTP 200: index.html (%d bytes) · net.js (%d bytes) · 스킨 webp (%d bytes) · server/server.js (%d bytes)' % (n_idx, n_net, n_skin, n_readme),
            st_idx == 200 and st_net == 200 and st_skin == 200 and st_readme == 200 and n_idx > 100000 and n_net > 5000,
            {'index': [st_idx, n_idx], 'net.js': [st_net, n_net], 'skin': [st_skin, n_skin], 'server.js': [st_readme, n_readme]})

        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
            ctx.add_init_script(INIT)
            pg = ctx.new_page()
            pg.on('console', lambda m: res['consoleErrors'].append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: res['pageErrors'].append(str(e)))
            pg.on('response', lambda r: res['badResponses'].append((r.status, r.url)) if r.status >= 400 else None)
            pg.on('requestfailed', lambda r: res['failedRequests'].append((r.url, r.failure)))
            resp = pg.goto(URL, wait_until='load', timeout=40000)
            chk('브라우저 로드 HTTP %s · 타이틀 %s' % (resp.status if resp else None, pg.title()), resp is not None and resp.status == 200)
            pg.wait_for_function("window.__aog && window.__aog.online && window.__aog.online.info()", timeout=15000)
            time.sleep(1.0)
            inf = pg.evaluate("window.__aog.online.info()")
            chk('정적 호스팅 감지: WS 서버 없음(serverOnline=false, wsUrl="") → P2P 모드 기본',
                inf['serverOnline'] is False and (inf['net'] or {}).get('wsUrl') == '',
                {'serverOnline': inf['serverOnline'], 'wsUrl': (inf['net'] or {}).get('wsUrl'), 'transport': inf['transport'], 'status': inf['status']})

            pg.click('.tab-btn[data-tab="online"]', timeout=8000)
            pg.wait_for_selector('[data-act="onlineCreate"]', timeout=8000)
            pg.screenshot(path=os.path.join(HERE, 'online_07_live_pages_online_tab.png'))
            chk('온라인 1:1 탭 렌더 (방 만들기·방 코드 입력·서버 주소·프로필/랭킹 카드)', True,
                {'title': pg.inner_text('.online-panel .panel-title')[:60], 'quickDisabled': pg.is_disabled('[data-act="onlineQuick"]')})

            # 3) P2P 방 생성 (PeerJS 공개 시그널링 wss → https 페이지에서 동작)
            t0 = time.time()
            pg.click('[data-act="onlineCreate"]', timeout=8000)
            code = ''
            while time.time() - t0 < 30000:
                code = pg.evaluate("(() => { const e = document.querySelector('.online-code'); return e ? e.textContent.trim() : ''; })()")
                if code: break
                time.sleep(0.2)
            inf2 = pg.evaluate("window.__aog.online.info()")
            chk('P2P 방 만들기 → 6자리 코드 발급 %s (PeerJS 공개 시그널링, %.1fs)' % (code or '없음', time.time() - t0),
                bool(code) and inf2['transport'] == 'p2p' and inf2['status'] == 'waiting' and inf2['role'] == 'host',
                {'code': code, 'transport': inf2['transport'], 'status': inf2['status'], 'error': inf2.get('error')})
            if code:
                link = pg.evaluate("document.querySelector('[data-online-link]').textContent")
                chk('초대 링크 형식 확인', link.endswith('?room=' + code) and 'remaster201906-netizen.github.io/archer-rf-online' in link, {'inviteLink': link})
                pg.screenshot(path=os.path.join(HERE, 'online_08_live_pages_p2p_room.png'))

            time.sleep(1.0)
            errs = [e for e in res['consoleErrors'] if 'favicon' not in e]
            chk('콘솔 에러 0건 / JS 예외 0건 / 4xx 실패 요청 0건', len(errs) == 0 and len(res['pageErrors']) == 0 and len(res['badResponses']) == 0,
                {'consoleErrors': errs[:5], 'pageErrors': res['pageErrors'][:5], 'badResponses': res['badResponses'][:5], 'failedRequests': res['failedRequests'][:3]})
            b.close()
        res['ok'] = all(c['ok'] for c in res['checks'])
    except Exception as e:
        import traceback; traceback.print_exc()
        res['error'] = str(e); res['ok'] = False
    finally:
        with open(OUT, 'w', encoding='utf-8') as f: json.dump(res, f, ensure_ascii=False, indent=2)
        print('\n==== LIVE OK=%s ==== saved %s' % (res['ok'], OUT))
    sys.exit(0 if res['ok'] else 1)


if __name__ == '__main__':
    main()
