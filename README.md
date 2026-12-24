# 🌐 아처 오브 갓 × RF — 실시간 온라인 1:1 (archer-rf-online)

v9(일러스트 스킨 12종 · 5단계 활 발사 모션 · `3→2→1→FIGHT!` 카운트다운 · +4/+5 발광 · 고각 포물선 · 뒤회피/점프/앞회피 · 자동 가로 회전 · 정제소/강화/상점/테스트 패널)를 기반으로 **진짜 실시간 동시 접속 1:1 온라인 멀티플레이**를 얹은 버전(v10)입니다. 기존의 광산전·일반 1:1·랭킹전(비동기 PvP)·광산·정제·강화·상점은 그대로 플레이할 수 있습니다.

- **라이브(정적 — WebRTC P2P 모드)**: https://remaster201906-netizen.github.io/archer-rf-online/
- **저장소**: https://github.com/remaster201906-netizen/archer-rf-online
- **전용 WebSocket 서버(선택)**: `server/` 폴더 — Render / Railway / Fly.io 3분 무료 배포 가이드 포함

## 🎮 온라인 1:1 사용법

1. 하단 탭 **🌐 온라인 1:1** (또는 로비 상단의 **실시간 온라인 1:1** 카드)로 이동
2. **🏠 방 만들기** → 6자리 방 코드(`AOG-742`) 발급 + 초대 링크 `…/?room=AOG-742` 복사
3. 친구는 **초대 링크를 열거나** 방 코드를 입력해 입장 → 상대 프로필(닉네임·종족·스킨·LP·티어)이 양쪽에 표시
4. 양쪽 **⚔️ READY** → **`3 → 2 → 1 → FIGHT!` 동시 카운트다운** → 실시간 대전
5. KO/시간 종료 → **승패 · LP(ELO) 변동 · 전적**이 양쪽에 동기화 (WS 서버 연결 시 서버 권한 리더보드에 영구 저장)

### 듀얼 트랜스포트 (`net.js`)

| 모드 | 조건 | 매칭 | 랭킹 |
|---|---|---|---|
| **WebRTC P2P 직결** (기본, GitHub Pages에서 바로 동작) | 서버 주소 없음 | 방 코드 / 초대 링크 (`PeerJS` 공용 시그널링 CDN + 내장 `RTCPeerConnection` DataChannel) | 로컬 저장(양쪽 LP 제로섬 ELO 동일 공식) |
| **WebSocket 서버** | `?ws=wss://…/ws` · 로비에서 서버 주소 저장 · 서버가 페이지를 직접 서빙하면 자동 감지 | 방 코드 + **⚡ 랜덤 퀵매치 FIFO 큐** | **서버 권한** 리더보드 (`GET /api/leaderboard`) |

### 동기화 구조 (호스트 권한 + 게스트 보간)

- **호스트(Host-Authoritative)**: 60fps 시뮬레이션, **20~30Hz 스냅샷**에 아군/상대의 `x, jumpH, vel, vx, facing, skin, race, hp/maxHp, windup(활 draw), shotFx(release 각도·타임스탬프), anim, buffs, cc, burn, skills cd, afterimages` + **화살/스킬 프로젝타일·전조(telegraph)·소환물**을 실어 전송
- **게스트**: 이동(`dir`)·점프·뒤/앞 회피·스킬 슬롯 입력을 즉시 전송 → 호스트가 동일 룰(`doJump/doDodge/castSkill`)로 시뮬레이션. 게스트 화면은 좌우 미러 좌표계(내 캐릭터가 왼쪽)로 스냅샷을 **보간(Interpolation)** 렌더, 피격/발사 순간 이펙트·사운드·콤보를 로컬 재생
- **시작 시각 정렬**: `clock/clockAck` 로 시계 오프셋을 추정해 `start.startAt` 에 맞춰 양쪽 카운트다운을 같은 벽시계 시각에 시작
- **종료**: 호스트가 KO/시간 종료를 확정 → `result{winner, hostDelta, guestDelta}` 전송 → 양쪽 LP·전적 반영 → (WS) `report` → 서버 ELO 확정 `rankUpdate` 방송
- **이탈**: 상대 연결 종료 → `peerLeft` → 진행 중이면 **몰수승** 처리

## ✅ 검증 결과 (요약)

| 검증 | 결과 |
|---|---|
| `node server/test_server.js` (Node 20 · Express+ws 로컬 기동) | **31/31 PASS** — `/api/health` 200, `/api/leaderboard` 200, 방 코드 매칭·ready/start/input/state 릴레이(40/40, 같은 프로세스 평균 0.48ms)·30Hz 스로틀(버스트 119 드롭)·ELO 제로섬·JSON 영속·이탈 peerLeft·퀵매치 FIFO |
| Playwright **2탭 동시 접속 (WS 서버 모드)** `tests/test_online_2tab.py` | **15/15 PASS** — 방 만들기 → 초대 링크 자동 입장 → READY → 동시 카운트다운(시작 편차 ~25ms) → 게스트 이동/점프/스킬/활 발사 모션이 호스트·게스트 양쪽 화면에 반영(입력→호스트 이동 ~45ms, 호스트→게스트 shotFx ~80ms) → KO → LP +12/−12 제로섬 & 서버 리더보드 반영 → 콘솔/JS 에러 0 |
| Playwright 2탭 (P2P 모드) `tests/test_online_p2p.py` | 시그널링(PeerJS 공개 클라우드) 성공·방 코드 0.6s 발급, 콘솔 에러 0 — **단 이 샌드박스는 UDP 이그레스가 차단되어 ICE 가 `checking` 에서 정체(DataChannel 미개통)**. 실제 기기에서는 검증 필요 (아래 한계 참고) |
| GitHub Pages 라이브 | HTTP 200 · 콘솔/JS 에러 0 (Playwright 실브라우저 로드 검증) |

스크린샷: `tests/online_01_lobby.png`, `tests/online_02_realtime_2p_upright.png`, `tests/online_02a_countdown_upright.png`, `tests/online_03_result_host_upright.png` 등
결과 JSON: `tests/online_2tab_result.json`, `tests/online_p2p_result.json`, `server/test_result.json`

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
npm test             # 자동 검증 31 항목
```

클라이언트에서 쓰는 법: 배포 후 `https://your-app.onrender.com/` 를 직접 열면 자동 감지(WS 모드), GitHub Pages 에서는 온라인 탭의 **WS 서버 주소** 칸에 `wss://your-app.onrender.com/ws` 를 저장하거나 `?ws=wss://your-app.onrender.com/ws` 로 엽니다. 자세한 배포 가이드는 [`server/README.md`](server/README.md).

## 📁 구조

```
index.html            게임 본체 (v9 베이스 + v10 온라인 1:1 레이어)
net.js                듀얼 트랜스포트 (WebRTC P2P via PeerJS CDN / WebSocket)
assets/skins/*.webp   일러스트 스킨 12종
server/               Node 20 Express+ws 전용 서버 (server.js · Dockerfile · render.yaml · fly.toml · test_server.js · README)
tests/                Playwright 2탭 E2E (WS / P2P) + 스크린샷 + 결과 JSON
```
