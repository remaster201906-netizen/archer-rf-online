# 아크 리프트 (Arc Rift) — 전용 WebSocket 서버 (`server/`)

Node **20+** · Express 4 + ws 8. 방 코드 매칭 · 랜덤 퀵매치 FIFO 큐 · 20~30Hz 릴레이 · 하트비트 · 이탈 처리 · **서버 권한 LP(ELO) 랭킹(JSON 영속)**.

## 1. 로컬 실행 · 검증

```bash
cd server
npm install
npm start          # http://localhost:8787  ·  ws://localhost:8787/ws
npm test           # test_server.js — 31개 항목 자동 검증 (test_result.json 저장)
```

- `http://localhost:8787/` 로 열면 같은 서버가 정적 웹(상위 폴더 `index.html`·`net.js`·`assets/`)까지 서빙 → 클라이언트가 같은 출처 `/api/health` 를 자동 감지해 **WS 모드**로 동작합니다.
- GitHub Pages 에서는 온라인 탭의 **WS 서버 주소** 칸에 `wss://<배포주소>/ws` 저장 또는 `?ws=wss://<배포주소>/ws`.

## 2. 3분 무료 배포

### Render (Blueprint — `render.yaml` 포함)

1. https://dashboard.render.com → **New → Blueprint** → 이 저장소 선택 (`render.yaml` 자동 인식: `rootDir: server`, `build: npm install --omit=dev`, `start: node server.js`, health `/api/health`)
2. 배포 완료 후 `https://archer-rf-online.onrender.com/` 접속(게임이 바로 열리고 WS 자동 감지) — Pages 에서는 `wss://archer-rf-online.onrender.com/ws` 입력
3. 무료 플랜은 15분 미사용 시 슬립(첫 연결 ~30초 콜드스타트)이고 파일시스템이 휘발성입니다. 랭킹 영구 보관: 유료 인스턴스 + `render.yaml` 의 `disk` 주석 해제(`DATA_DIR=/var/data`).

### Railway

1. https://railway.app → **New Project → Deploy from GitHub repo** → 이 저장소
2. 서비스 **Settings → Root Directory** = `server` (Nixpacks 가 `npm install` → `npm start` 자동)
3. **Variables**: `PORT`(자동 주입됨) · `DATA_DIR=/data`
4. **Volumes** → Add Volume → Mount path `/data` (랭킹 JSON 영구 보관)
5. Settings → Networking → **Generate Domain** → `https://<name>.up.railway.app/` (WS: `wss://<name>.up.railway.app/ws`)

### Fly.io (`fly.toml` + `Dockerfile` 포함)

```bash
cd server
fly launch --no-deploy --copy-config            # app 이름/지역 선택 (fly.toml 사용)
fly volumes create aog_data -s 1 --region nrt   # /data 영구 볼륨
fly deploy
fly status                                       # https://archer-rf-online.fly.dev/  ·  wss://archer-rf-online.fly.dev/ws
```

### Docker 어디든 (Cloud Run · VPS 등)

```bash
docker build -t aog-online ./server
docker run -d -p 8080:8080 -v aogdata:/data -e PORT=8080 aog-online
```

## 3. 환경 변수

| 변수 | 기본 | 설명 |
|---|---|---|
| `PORT` | `8787` (Docker `8080`) | HTTP + WebSocket 포트 |
| `DATA_DIR` | `./data` | `leaderboard.json` 저장 디렉터리 |
| `MAX_STATE_HZ` | `30` | 클라이언트 `state` 릴레이 초당 상한(스로틀) |
| `HEARTBEAT_MS` | `15000` | WebSocket ping/pong 하트비트 주기(무응답 연결 정리) |
| `WEB_ROOT` | `..` (저장소 루트) | 정적 웹 서빙 경로 |

## 4. HTTP API

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/health` | `{ok:true, service:'arc-rift-online', rooms, queued, online, stats}` — 클라이언트 자동 감지·헬스체크 |
| GET | `/api/leaderboard` | `{season, total, online, players:[{id,nick,race,bow,deck,lp,wins,losses,pvpWins,pvpLosses,skin,tier,rank,online}], updatedAt}` |
| GET | `/api/players/:id` | 단일 플레이어 |
| POST | `/api/profile` | 프로필 등록/갱신 (`X-User: <uid>` 또는 body `id`) → `{me}` |
| GET | `/api/rooms` | 열린 방 요약 |

## 5. WebSocket 프로토콜 (`ws://host/ws`, JSON)

**클라이언트 → 서버 제어**
- `{type:'hello', uid, nick, profile}` → `hello_ok{player}` (프로필 등록/동기화, LP 는 서버 유지)
- `{type:'ping', t, te}` → `pong{t, te, ht}` (RTT)
- `{type:'create', uid, nick, profile}` → `room{room:'ARC-742', role:'host'}`
- `{type:'join', room, uid, nick, profile}` → `room{room, role:'guest', peer:{호스트 프로필}}`, 호스트에 `peerJoined{peer}` (없는 방 `error code:'no_room'`, 같은 uid 는 슬롯 재부착)
- `{type:'quick', uid, nick, profile}` → 큐 대기 `queue{in:true, pos}` / 2명이면 양쪽에 `matched{room, role, peer}` (FIFO)
- `{type:'cancel'}` → `queue{in:false}` · `{type:'leave'}` → 상대에게 `peerLeft`
- `{type:'report', winner:'host'|'guest', reason}` → ELO(LP) 계산·저장 후 양쪽에 `rankUpdate{result:{winner, hostDelta, guestDelta}, host:{lp..rank..}, guest:{..}}` (중복 report 멱등, 제로섬 `hostDelta = -guestDelta`)

**릴레이(상대에게 `from:'host'|'guest'` 첨부)** — `join, welcome, ready, start, input, state, result, surrender, clock, clockAck` 등
- `state` 는 `MAX_STATE_HZ`(30Hz) 상한 스로틀로 초과분 드롭, 메시지 최대 32KB

**ELO 공식** (클라이언트 `onlineEloDelta` 와 동일): `Ea = 1/(1+10^((상대LP-내LP)/400))`, 승리 측 `D = clamp(round(32*(1-Ea)), 10, 35)`, 패배 측 `-D`.

## 6. 자동 검증 (`npm test` → `test_server.js`)

31개 항목: `/api/health`·`/api/leaderboard`·정적 서빙 200 → `hello` → `create/join` 방 코드 매칭 → `peerJoined/room` 프로필 → `ready`/`start`/`input`/`state` 릴레이 → 25Hz 지연 실측 → 30Hz 버스트 드롭 → `report` ELO 제로섬·중복 멱등 → 리더보드·JSON 파일 반영 → 게스트 이탈 `peerLeft`·재입장 → 랜덤 퀵매치 FIFO.
