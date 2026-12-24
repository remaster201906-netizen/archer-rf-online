# 🌐 아크 리프트 (Arc Rift) — 실시간 온라인 1:1 (archer-rf-online)

v9(일러스트 스킨 12종 · 5단계 활 발사 모션 · `3→2→1→FIGHT!` 카운트다운 · +4/+5 발광 · 고각 포물선 · 뒤회피/점프/앞회피 · 자동 가로 회전 · 정제소/강화/상점/테스트 패널)를 기반으로 **진짜 실시간 동시 접속 1:1 온라인 멀티플레이**를 얹은 버전(v11)입니다. **v11에서 오리지널 타이틀 `아크 리프트 (Arc Rift)`로 전면 리브랜딩**(구 IP 명칭 제거 · 종족명 → 빛의 천사족 `솔라리스` / 어둠의 악마족 `녹투르나` / 강철의 기갑족 `아이언코어` · 재료명 → `각인석` · 방 코드 `ARC-###` — 기존 `aog.*` localStorage 키는 그대로 보존)하고 **원탭 자동 매칭 + 10초 AI 봇 폴백 + LP 상승 배지**, **기갑족(아이언코어) 활 당기기 포즈(`*_draw.webp`)**, **Google Play 정식판 준비물**을 추가했습니다.

## 💎 v11 — `+4 오어` 0.001% 전용 레전드 세트 「원초의 균열」 + 10프레임 모션 업그레이드

- **전용 `레전드` 등급 5부위(상점 미판매 · 판매 불가)**: 무기(활) `원초의 균열 · 레퀴엠 보우` · 방어구 `원초의 균열 갑주` · 장갑 `원초의 균열 건틀릿` · 부츠 `원초의 균열 장화` · 방패 `원초의 균열 방패` — `shopExcluded: true` · `nonSellable: true`, `상점 판매 불가` 배지 표시, 상점 전 탭(전체/활/방어구/장갑/부츠/방패)에서 제외(상점 27종 유지), 구매·되팔기 차단.
- **`+4 오어` 정제 0.001% 드랍**: `LEGEND_DROP_P = 0.00001` (1/100,000) — `+4 오어` 정제에서만 별도 판정(1~3 오어 0%), 5부위 중 1종 랜덤. 기존 꽝 비율(78/72/66/62%)·성공 시 1~2개 하드 캡은 그대로. 정제소 확률표·카드·안내 문구에 `🌟 레전드 전용 장비 (5부위 랜덤): 0.001% · 상점 판매 불가 / 풀세트 효과`를 소수점 3자리 그대로 표시. 당첨 시 황금빛 풀스크린 축하 오버레이 + 인벤토리 자동 추가 + 업적(`원초의 전설 획득` · `레전드 5부위 풀세트`).
- **세트 효과 `원초의 균열 레전드 세트`**: 2세트 공격력 +18% · 명중 +8% / 4세트 최대 HP +25% · 회피 +10% · 방패블럭 +8% / **5세트 최종 피해 +25% · 치명타 +15% · 모든 스킬 쿨다운 -15% + 전용 황금 오라 「원초의 균열 각성 ✨」**. 1부위라도 해제하면 즉시 풀세트 효과가 꺼지며 성장 패널·로비 CP 스트립에 `레전드 N/5` 진행도와 활성 효과를 표시.
- **테스트 전용**: `🧪 테스트 전용` 카드에 `🌟 +4 오어 레전드 5부위 테스트 지급` 버튼 추가(본편 드랍률 0.001% 불변).
- **캐릭터 모션 업그레이드(릴스 모션 학습 노트 반영)**: `idle`/`walk`를 **10프레임 루프 커브(Catmull-Rom)** 로 보정(발 디딤 → 반동 → 상승 → 정점 호흡, 튀는 1프레임 제거) + 종족별 **2차 움직임(0.08~0.14초 위상차)** — 솔라리스 빛의 날개 잔상·깃털·헤어/리본 스트림, 녹투르나 망토/박쥐 날개 잔상·그림자 오라 파동, 아이언코어 부스터 불꽃 맥동·차징 링·반동 킥백 · 점프 스트레치/착지 스쿼시·탄성 복귀 곡선 보정.

## ⚔️ v10 — 전 부위 장비·탈부착·육성 개편 (+ 정제소 하향 · 스킨 버프 · 종족 승패 모니터링)

- **전 부위 장비 상점**: 전체 / 무기(활) / 방어구 / 장갑 / 부츠 / 방패 탭 · 부위별 5티어(일반→희귀→영웅→전설→신화) 27종 · 구매 시 인벤토리에 개별 아이템 인스턴스(`uid · itemId · slot · tier · enh · talic`) 추가(신화 등급은 다이아).
- **자유 탈부착 + 개별 아이템 강화**: 인벤토리에서 `[장착]` / `[해제]`(해제 시 그 부위 스탯·+4/+5 발광 즉시 제거, 활 해제 시 기본 나무 활로 정상 발사) · `[강화]`로 선택한 개별 아이템을 강화 탭에 연결 · 기존 하드코어 확률(`+1 100% / +2 45%(65%) / +3 20%(35%) / +4 1.00%(3.00%) / +5 0.01%(0.05%)`)·보석·보호권·하드코어 파괴 유지.
- **키우는 맛(육성)**: 캐릭터 Lv·EXP(전투 승/패·채굴·강화·정제 · 결과 모달 EXP 게이지 + LEVEL UP 배너) · 레벨업 시 자유 스탯 포인트 `+3 pt` + 자동 능력치 + 골드/다이아 보상 · 자유 스탯(+1/+5/초기화) · 세트 효과 2/4/5피스(수호자·질풍·성광·천상·균열의 지배자) · 종합 전투력 **CP** 배지 + `CP 1,240 → 1,415 (+175 ▲)` 팝업 · 육성 업적 12종 원탭 보상.
- **정제소 대폭 하향**: 꽝(광재) `+1 78% / +2 72% / +3 66% / +4 62%` · 성공 시 보석+각인석 포함 **1개(75%) / 2개(25%) 하드 캡**(3개 이상 불가) · 1회 1개 가공(일괄 없음) · +4 오어 T4 토파즈 0.37% · 각인석 +4 1.25% · 확률표 UI에 소수점 2자리로 표시.
- **스킨 장착 버프**: 12종 스킨에 `회피 +%`(솔라리스 중심) / `명중 +%`(아이언코어 중심) / 균형(녹투르나) 버프 — 기본 +1%, 프리미엄 +2.5%, 레전드 +4.5%, 신화 +7% · 스킨 카드·로비 배지·스탯 패널·전투 HUD에 표시되고 CP·전투 판정에 즉시 반영.
- **종족 승패율 모니터링 · 일일 정산**: 광산전·온라인/봇전 결과를 종족별 승/패·승률로 집계(3종족 막대 게이지 · 1위 우세 배지 · 전일 우승 · 다음 정산까지 카운트다운 · 최근 7일 우승 히스토리) · 매일 00:00(KST) 1회 자동 정산으로 당일 승률 1위(동률 시 승리 수) 종족을 금일 우승 종족으로 확정 → **우승 종족만 광산 채굴에서 +4 오어 해금**(비우승 종족은 +1~+3만) · 연승 핸디캡(-12/-24/-36%)·언더독 보정(+12/+25%)과 정산 시점에 함께 갱신 · 테스트 패널에 `일일 종족 정산 즉시 실행` 버튼.
- **기존 세이브 호환**: `aog.*` localStorage의 활·부위 강화·파괴 상태는 인벤토리·개별 아이템으로 자동 마이그레이션(신규 필드 없으면 기본값).

- **라이브(정적 — WebRTC P2P 모드)**: https://remaster201906-netizen.github.io/archer-rf-online/
- **개인정보처리방침**: https://remaster201906-netizen.github.io/archer-rf-online/privacy.html
- **저장소**: https://github.com/remaster201906-netizen/archer-rf-online
- **전용 WebSocket 서버(선택)**: `server/` 폴더 — Render / Railway / Fly.io 3분 무료 배포 가이드 포함
- **Google Play 정식판 패키지**: `playstore/` (스토어 문구·등급·테스터 체크리스트·아이콘·그래픽) · `android-app/` (Capacitor 7 · `com.dazi.arcrift`) · `.github/workflows/android-build.yml`

## ⚡ 원탭 실시간 온라인 대전 (v11 자동 매칭)

1. 로비 상단 카드의 **⚡ 자동 매칭** 또는 **온라인 1:1 탭 최상단의 `⚡ 실시간 온라인 대전 — 원탭 자동 매칭`** 버튼을 누릅니다.
2. 누르는 즉시 **"실시간 상대 찾는 중… (0/10초)"** 오버레이와 **매칭 취소** 버튼이 표시됩니다.
   - **WS 서버 연결 시**: 즉시 `quick` 큐 전송 → 같은 타이밍에 누른 실제 유저와 FIFO 퀵매치 → 양쪽 **자동 READY** → `3→2→1→FIGHT!`
   - **P2P 모드(서버 미연결)**: 고정 로비 큐 슬롯 **`ARC-901`/`ARC-902`/`ARC-903`** 의 Peer ID 를 먼저 선점하면 호스트 대기, 이미 선점자가 있으면 그 호스트에게 게스트로 직결을 시도합니다.
3. **10초** 안에 실제 사람이 매칭되지 않으면 내 LP 와 비슷한(±70) **상대 종족·스킨·닉네임**을 가진 **AI 봇**과의 연습 매치로 전환됩니다. **"상대 발견!"**(0.6초) → `3→2→1→FIGHT!`. 상대가 봇임은 **전투 HUD 배지(`🤖 AI 봇 연습 매치`)·결과 모달·배너**에 정직하게 표시됩니다.
4. 봇 연습 매치 보상: **승리 +8~+12 LP(기본 +10, 상대가 강할수록 가산) · 패배 -5 LP(0 LP 하한)** + 골드/다이아. 결과 모달에 **큰 `+10 LP ↑` 배지와 티어/LP 게이지 변화**가 표시되고, WS 서버 연결 시 `botResult` 로 **서버 리더보드에도 반영**됩니다. 봇 연습은 온라인 전적(pvpWins/pvpLosses)에 포함되지 않습니다.

## 🎮 온라인 1:1 사용법 (방 코드·초대 링크)

1. 하단 탭 **🌐 온라인 1:1** (또는 로비 상단의 **실시간 온라인 1:1** 카드)로 이동
2. **🏠 방 만들기** → 6자리 방 코드(`ARC-742`, 기존 `AOG-###` 호환 파싱 유지) 발급 + 초대 링크 `…/?room=ARC-742` 복사
3. 친구는 **초대 링크를 열거나** 방 코드를 입력해 입장 → 상대 프로필(닉네임·종족·스킨·LP·티어)이 양쪽에 표시
4. 양쪽 **⚔️ READY** → **`3 → 2 → 1 → FIGHT!` 동시 카운트다운** → 실시간 대전
5. KO/시간 종료 → **승패 · LP(ELO) 변동 · 전적**이 양쪽에 동기화 (WS 서버 연결 시 서버 권한 리더보드에 영구 저장)

### 듀얼 트랜스포트 (`net.js`)

| 모드 | 조건 | 매칭 | 랭킹 |
|---|---|---|---|
| **WebRTC P2P 직결** (기본, GitHub Pages에서 바로 동작) | 서버 주소 없음 | **원탭 자동 매칭(고정 슬롯 ARC-901~903)** / 방 코드 / 초대 링크 (`PeerJS` 공용 시그널링 CDN + 내장 `RTCPeerConnection` DataChannel) | 로컬 저장(양쪽 LP 제로섬 ELO 동일 공식 · 봇 +8~+12/−5) |
| **WebSocket 서버** | `?ws=wss://…/ws` · 로비에서 서버 주소 저장 · 서버가 페이지를 직접 서빙하면 자동 감지 | **원탭 자동 매칭(`quick` FIFO 큐)** + 방 코드 | **서버 권한** 리더보드 (`GET /api/leaderboard`, `botResult` 봇 LP 포함) |

### 동기화 구조 (호스트 권한 + 게스트 보간)

- **호스트(Host-Authoritative)**: 60fps 시뮬레이션, **20~30Hz 스냅샷**에 아군/상대의 `x, jumpH, vel, vx, facing, skin, race, hp/maxHp, windup(활 draw), shotFx(release 각도·타임스탬프), anim, buffs, cc, burn, skills cd, afterimages` + **화살/스킬 프로젝타일·전조(telegraph)·소환물**을 실어 전송
- **게스트**: 이동(`dir`)·점프·뒤/앞 회피·스킬 슬롯 입력을 즉시 전송 → 호스트가 동일 룰(`doJump/doDodge/castSkill`)로 시뮬레이션. 게스트 화면은 좌우 미러 좌표계(내 캐릭터가 왼쪽)로 스냅샷을 **보간(Interpolation)** 렌더, 피격/발사 순간 이펙트·사운드·콤보를 로컬 재생
- **시작 시각 정렬**: `clock/clockAck` 로 시계 오프셋을 추정해 `start.startAt` 에 맞춰 양쪽 카운트다운을 같은 벽시계 시각에 시작
- **종료**: 호스트가 KO/시간 종료를 확정 → `result{winner, hostDelta, guestDelta}` 전송 → 양쪽 LP·전적 반영 → (WS) `report` → 서버 ELO 확정 `rankUpdate` 방송
- **이탈**: 상대 연결 종료 → `peerLeft` → 진행 중이면 **몰수승** 처리

## ✅ 검증 결과 (요약)

| 검증 | 결과 |
|---|---|
| `node server/test_server.js` (Node 20 · Express+ws 로컬 기동) | **36/36 PASS** — `/api/health` 200(`service=arc-rift-online`), 방 코드 `ARC-###` 발급·매칭·ready/start/input/state 릴레이·30Hz 스로틀·ELO 제로섬·JSON 영속·이탈 peerLeft·퀵매치 FIFO + **v11 봇 `botResult` LP (+10/+12/-5/0 하한, botReports 누적)** |
| Playwright **원탭 자동 매칭 E2E** `tests/test_automatch.py` | **19/19 PASS** — ① WS 2탭 동시 클릭 → 실제 유저 자동 매칭(769ms, 같은 방 `ARC-###`, 자동 READY, 스냅샷 75개 동기화) ② 1탭 단독 → (0/10초)~(9/10초) 카운트다운 → **10.1s AI 봇 폴백**(“상대 발견!”) → HUD `AI 봇` 표시 → 승리 **`+10 LP ↑` 배지·게이지·서버 리더보드 1290 LP 반영** → 패배 `-5 LP ↓` ③ 정적 P2P 모드에서도 10s 후 봇 폴백 → FIGHT! · 콘솔/JS 에러 0 |
| Playwright **2탭 동시 접속 (WS 서버 모드)** `tests/test_online_2tab.py` | **15/15 PASS** — 방 만들기(`ARC-###`) → 초대 링크 자동 입장 → READY → 동시 카운트다운(시작 편차 ~24ms) → 실시간 전투 → KO → LP +12/−12 제로섬 & 서버 리더보드 반영 → 콘솔/JS 에러 0 |
| Playwright 2탭 (P2P 모드) `tests/test_online_p2p.py` | 시그널링(PeerJS 공개 클라우드) 성공·방 코드 0.6s 발급, 콘솔 에러 0 — **단 이 샌드박스는 UDP 이그레스가 차단되어 ICE 가 `checking` 에서 정체(DataChannel 미개통)**. 실제 기기에서는 검증 필요 (아래 한계 참고) |
| GitHub Pages 라이브 | HTTP 200 · 콘솔/JS 에러 0 · 개인정보처리방침/매니페스트/아이콘 200 (Playwright 실브라우저 로드 검증) |
| 미니앱(v11) `2026-12-24-archer-rf-miniapp-tests/test_v11_arcrift.py` | **PASS** — 타이틀 `아크 리프트 (Arc Rift)` · 기존 명칭 0 · `*_draw.webp` 4종 로드 · idle→draw→release→recover 자세 전환(픽셀 diff) · v9 회귀 0 |

스크린샷: `tests/arcrift_automatch_search.png`, `tests/arcrift_automatch_result_lp_upright.png`, `tests/arcrift_automatch_human_battle_upright.png`, `tests/online_01_lobby.png` 등
결과 JSON: `tests/automatch_result.json`, `tests/online_2tab_result.json`, `tests/online_p2p_result.json`, `tests/live_pages_result.json`, `server/test_result.json`

## ⚠️ 알려진 한계 (솔직하게)

- **PeerJS 공용 시그널링 서버(`0.peerjs.com`)** 는 무료·무보장 공용 인프라입니다. 속도 제한/장애/정책 변경 가능성이 있고, 회사·학교 방화벽에서 차단될 수 있습니다(이 경우 수동 WebSocket 서버 주소 입력 또는 서버 배포로 해결).
- **TURN 미설정**: P2P는 Google STUN만 사용합니다. 대부분의 가정용 네트워크에서는 직결되지만, **대칭 NAT / CGNAT / 엄격한 방화벽**에서는 ICE 가 실패할 수 있습니다. 실패 시 UI 가 안내하고, 전용 WS 서버 모드를 쓰면 100% 릴레이됩니다.
- **샌드박스 UDP 차단**: 자동 검증 환경에서 WebRTC DataChannel 실통신은 확인하지 못했습니다(시그널링 단계까지는 확인). 실기기 2대로 P2P 1회 확인을 권장합니다.
- WS 서버 모드의 **재연결**: 같은 uid 재접속 시 방 슬롯 재부착을 지원하지만, 진행 중이던 매치는 이어지지 않습니다(이탈 시 몰수승).
- Render 무료 플랜은 파일시스템이 휘발성이라 재시작 시 랭킹 JSON 이 초기화될 수 있습니다(유료 디스크 또는 Fly volume 사용 시 영구).

## ⚙️ 전용 WebSocket 서버 (선택)

```bash
cd server
npm install
npm start            # PORT=8787 (기본) · GET /api/leaderboard · ws://localhost:8787/ws
npm test             # 자동 검증 36 항목 (v11 봇 LP 포함)
```

클라이언트에서 쓰는 법: 배포 후 `https://your-app.onrender.com/` 를 직접 열면 자동 감지(WS 모드), GitHub Pages 에서는 온라인 탭의 **WS 서버 주소** 칸에 `wss://your-app.onrender.com/ws` 를 저장하거나 `?ws=wss://your-app.onrender.com/ws` 로 엽니다. 자세한 배포 가이드는 [`server/README.md`](server/README.md).

## 📁 구조

```
index.html            게임 본체 (v9 베이스 + v10 온라인 1:1 + v11 자동매칭/봇폴백/LP배지/기갑 활 당기기 포즈)
net.js                듀얼 트랜스포트 (WebRTC P2P via PeerJS CDN / WebSocket) + P2P 고정 로비 슬롯 자동 매칭
assets/skins/*.webp   일러스트 스킨 12종 (+ 기갑족 4종 활 당기기 포즈 *_draw.webp)
privacy.html          Google Play 개인정보처리방침 (GitHub Pages 공개 URL)
manifest.webmanifest  PWA 매니페스트 · icon-192.png / icon-512.png
server/               Node 20 Express+ws 전용 서버 (server.js · Dockerfile · render.yaml · fly.toml · test_server.js · README)
tests/                Playwright E2E (자동매칭/WS/P2P/라이브) + 스크린샷 + 결과 JSON
playstore/            Google Play 등록 패키지 (STORE_LISTING.md · privacy.html · 아이콘 · 피처 그래픽)
android-app/          Capacitor 7 Android 프로젝트 (package.json · capacitor.config.json · BUILD_GUIDE.md · www/)
.github/workflows/    android-build.yml — 서명된 .aab / debug APK 자동 빌드
```
