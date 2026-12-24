# -*- coding: utf-8 -*-
"""v11 GitHub Pages 라이브 점검 — 아크 리프트(Arc Rift) 리브랜딩 + Play 준비물 + 자동매칭(봇 폴백).
- HTTP 200: index.html · net.js · privacy.html · manifest.webmanifest · icon-192/512.png · skin webp(대기/드로우)
- Playwright 실브라우저: 타이틀/브랜드, *_draw.webp 4종 로드, 콘솔·JS 에러 0, 4xx 0
- 라이브에서 ⚡ 실시간 온라인 대전 클릭 → 10초 후 AI 봇 폴백 → 3→2→1→FIGHT! (GitHub Pages = P2P 모드)
- 스크린샷: arcrift_01_live.png / arcrift_02_icon.png / arcrift_03_live_bot_battle.png
"""
import json, os, sys, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('LIVE_URL', 'https://remaster201906-netizen.github.io/archer-rf-online/').rstrip('/') + '/'
OUT = os.path.join(HERE, 'live_pages_result.json')

INIT = r"""
try {
  localStorage.clear();
  localStorage.setItem('aog.race', 'armor'); localStorage.setItem('aog.raceLocked', 'true');
  localStorage.setItem('aog.nick', '라이브검수'); localStorage.setItem('aog.lp', '1280');
  localStorage.setItem('aog.pvpWins', '1'); localStorage.setItem('aog.pvpLosses', '0');
  localStorage.setItem('aog.gold', '5000'); localStorage.setItem('aog.diamond', '300');
  localStorage.setItem('aog.uid', 'uid-live-arcrift');
  localStorage.setItem('aog.deck', JSON.stringify(['fireball','double','jumpshot','shield','haste']));
  localStorage.setItem('aog.skinsEquipped', JSON.stringify({angel:'angel_solar', demon:'demon_blood', armor:'armor_titan'}));
  sessionStorage.setItem('aog_tab', 'battle');
} catch (e) {}
"""


def http_get(u):
    req = urllib.request.Request(u, headers={'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status, r.read()


def main():
    res = {'ok': False, 'url': URL, 'checks': [], 'consoleErrors': [], 'pageErrors': [], 'badResponses': [], 'failedRequests': []}

    def chk(name, ok, detail=None):
        res['checks'].append({'name': name, 'ok': bool(ok), 'detail': detail})
        print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else ' — ' + json.dumps(detail, ensure_ascii=False)), flush=True)

    try:
        files = ['index.html', 'net.js', 'privacy.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
                 'assets/skins/armor_titan.webp', 'assets/skins/armor_titan_draw.webp', 'assets/skins/armor_valkyrie_draw.webp']
        http = {}
        for f in files:
            st, body = http_get(URL + f)
            http[f] = [st, len(body)]
        chk('HTTP 200: index.html · net.js · privacy.html · manifest.webmanifest · icon-192/512 · 스킨(대기·드로우)',
            all(v[0] == 200 and v[1] > 500 for v in http.values()), http)

        # privacy.html 필수 항목
        _, pbody = http_get(URL + 'privacy.html')
        ptext = pbody.decode('utf-8', 'ignore')
        need = ['hisambong205@gmail.com', '2026-12-24', 'localStorage' in ptext or '로컬 저장', '제3자 제공', '아동']
        chk('privacy.html 필수 항목(문의 이메일 hisambong205@gmail.com · 시행일 2026-12-24 · 로컬 저장·제3자 제공 없음·아동 보호)',
            all(n is True or (isinstance(n, str) and n in ptext) for n in ['hisambong205@gmail.com', '2026-12-24', '제3자 제공', '아동 보호', '로컬 저장']),
            {'hasEmail': 'hisambong205@gmail.com' in ptext, 'hasDate': '2026-12-24' in ptext})

        # manifest
        _, mbody = http_get(URL + 'manifest.webmanifest')
        mj = json.loads(mbody.decode('utf-8'))
        chk('manifest.webmanifest: name/short_name/아이콘 192·512/standalone',
            mj.get('name', '').startswith('아크 리프트') and mj.get('short_name') == '아크 리프트' and len(mj.get('icons', [])) >= 2 and mj.get('display') == 'standalone',
            {'name': mj.get('name'), 'icons': [i.get('sizes') for i in mj.get('icons', [])]})

        # 라이브 아이콘 저장(=검수용 arcrift_02_icon.png)
        with open(os.path.join(HERE, 'arcrift_02_icon.png'), 'wb') as f:
            f.write(http_get(URL + 'icon-512.png')[1])
        chk('라이브 icon-512.png → arcrift_02_icon.png 저장', os.path.getsize(os.path.join(HERE, 'arcrift_02_icon.png')) > 10000)

        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True)
            ctx.add_init_script(INIT)
            pg = ctx.new_page()
            pg.on('console', lambda m: res['consoleErrors'].append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: res['pageErrors'].append(str(e)))
            pg.on('response', lambda r: res['badResponses'].append((r.status, r.url)) if r.status >= 400 else None)
            pg.on('requestfailed', lambda r: res['failedRequests'].append((r.url, r.failure)))
            resp = pg.goto(URL, wait_until='load', timeout=45000)
            chk('브라우저 로드 HTTP %s · 타이틀 "%s"' % (resp.status if resp else None, pg.title()), resp is not None and resp.status == 200 and pg.title() == '아크 리프트 (Arc Rift)')
            pg.wait_for_function("() => window.__aog && window.__aog.online && window.__aog.online.info()", timeout=15000)
            pg.wait_for_timeout(1200)
            boot = pg.evaluate("""() => {
              const a = window.__aog;
              const idle = Object.keys(a.SKIN_SPRITES).map(k => a.skinSprite(k)).filter(i => i && i.complete && i.naturalWidth > 0).length;
              const draw = a.SKIN_DRAW_IDS.map(k => a.skinDrawSprite(k)).filter(Boolean).map(i => [i.naturalWidth, i.naturalHeight]);
              return { title: document.title, brand: (document.querySelector('.brand-name') || {}).textContent || '',
                idle, draw, legacy: /\\uC544\\uCC98\\s*\\uC624\\uBE0C\\s*\\uAC13|Archer\\s*of\\s*God|RF\\s*\\uC628\\uB77C\\uC778|\\uBCA8\\uB77C\\uD1A0|\\uCF54\\uB77C|\\uC544\\uD06C\\uB808\\uC2DC\\uC544|\\uD0C8\\uB9AD/.test(document.body.innerText + ' ' + document.title),
                serverOnline: window.__aog.online.info().serverOnline };
            }""")
            res['boot'] = boot
            chk('리브랜딩: 타이틀·브랜드 "아크 리프트 (Arc Rift)" · 화면 기존 명칭 0', boot['title'] == '아크 리프트 (Arc Rift)' and '아크 리프트' in boot['brand'] and not boot['legacy'], boot['brand'])
            chk('일러스트 스킨 12종 + 기갑족 활 당기기 포즈 *_draw.webp 4종 라이브 로드', boot['idle'] == 12 and len(boot['draw']) == 4, {'idle': boot['idle'], 'draw': boot['draw']})
            pg.screenshot(path=os.path.join(HERE, 'arcrift_01_live.png'))

            # 온라인 탭 → 원탭 자동 매칭 버튼 → 10초 후 AI 봇 폴백(라이브 = P2P 모드)
            pg.click('.tab-btn[data-tab="online"]')
            pg.wait_for_selector('#onlineRoot [data-act="onlineAuto"]', timeout=8000)
            btn = pg.inner_text('#onlineRoot [data-act="onlineAuto"]').strip()
            chk('라이브 온라인 탭 최상단 ⚡ 실시간 온라인 대전 원탭 버튼', '실시간 온라인 대전' in btn, btn)
            pg.click('#onlineRoot [data-act="onlineAuto"]')
            t0 = time.time()
            pg.wait_for_selector('#autoMatchOverlay:not(.hidden)', timeout=4000)
            ov = pg.inner_text('#autoMatchOverlay')
            chk('라이브 자동 매칭 검색 오버레이 표시 ("실시간 상대 찾는 중…" + 카운트다운 + 취소)', '실시간 상대 찾는 중' in ov and '/10초' in ov, ov.replace('\n', ' | ')[:140])
            bot_ok = False
            while time.time() - t0 < 16:
                try:
                    i = pg.evaluate("window.__aog.online.info()")
                    if i.get('g') and i['g'].get('mode') == 'online' and (i['g'].get('online') or {}).get('bot'):
                        bot_ok = True; break
                except Exception:
                    pass
                time.sleep(0.25)
            waited = time.time() - t0
            chk('라이브(GitHub Pages P2P) 10초 후 AI 봇 폴백 → 전투 시작 (%.1fs)' % waited, bot_ok, {'waited': round(waited, 2)})
            pg.wait_for_timeout(3200)
            inf = pg.evaluate("window.__aog.online.info()")
            chk('라이브 봇 매치 3→2→1→FIGHT! 진행 + HUD AI 봇 표시',
                bool(inf.get('g')) and inf['g'].get('phase') in ('fight', 'over') and 'AI 봇' in pg.evaluate("() => document.getElementById('hudPlayerBadges').innerText + document.getElementById('hudEnemyBadges').innerText"),
                {'cdT': inf['g'].get('cdT') if inf.get('g') else None, 'opp': (inf['g'].get('online') or {}).get('opp') if inf.get('g') else None})
            pg.screenshot(path=os.path.join(HERE, 'arcrift_03_live_bot_battle.png'))
            time.sleep(0.5)
            errs = [e for e in res['consoleErrors'] if 'favicon' not in e]
            chk('라이브 콘솔 에러 0건 / JS 예외 0건 / 4xx 실패 0건', len(errs) == 0 and len(res['pageErrors']) == 0 and len(res['badResponses']) == 0,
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
