# 아크 리프트 (Arc Rift) Android 프로젝트 — 빌드 & 서명된 `.aab` 생성 가이드

> **패키지 ID**: `com.dazi.arcrift` · **앱 이름**: `아크 리프트` · **webDir**: `www` (Capacitor 7)
> 이 저장소의 샌드박스에는 **Java/Android SDK 가 설치되어 있지 않아** 여기서는 실제 Gradle 빌드를 실행하지 못했습니다(아래 "0. 환경 확인" 참고). 대신 **이 폴더 그대로 `npx cap add android` → Android Studio 서명 빌드**가 바로 되는 설정과 **GitHub Actions 자동 빌드 워크플로**(`.github/workflows/android-build.yml`)를 포함했습니다.

---

## 0. 환경 확인 (필수 준비물)

| 도구 | 버전 | 확인 |
|---|---|---|
| Node.js | 20 LTS 이상 | `node -v` |
| JDK | **21** (Android Studio 내장 JBR 가능) | `java -version` |
| Android Studio | Ladybug 2024.2 이상 (SDK Platform 35, Build-Tools 35) | Android Studio → SDK Manager |
| 환경변수 | `ANDROID_HOME` (또는 `ANDROID_SDK_ROOT`) | `echo $ANDROID_HOME` |

> ⚠️ 이 작업 샌드박스에서는 `node`, `java`, Android SDK 가 없어 실제 빌드를 실행하지 못했습니다. 아래는 로컬 PC 또는 GitHub Actions 에서 그대로 실행할 수 있는 절차입니다.

---

## 1. 웹 자산 동기화 (www/)

웹 본체(저장소 루트의 `index.html`, `net.js`, `assets/skins/*`)가 바뀌면 다시 복사합니다.

```bash
cd android-app
bash ./sync-www.sh        # ../index.html 등 → android-app/www/
```
`www/`에는 게임에 필요한 파일만 들어 있습니다(개발 스크립트·테스트 제외, 약 1.6MB).

---

## 2. Capacitor Android 플랫폼 추가 및 동기화

```bash
cd android-app
npm install
npx cap add android       # android/ 폴더 최초 생성 (1회)
npx cap sync android      # www/ → android/app/src/main/assets/public 복사 + 플러그인 연결
```
- `npx cap add android` 가 `android/` (Gradle 프로젝트)를 만듭니다. 최초 1회만 실행하면 됩니다.
- 이후 웹만 바꿨을 때는 `bash ./sync-www.sh && npx cap sync android` 만 실행합니다.

---

## 3. Android Studio 에서 열기

```bash
npx cap open android
```
또는 Android Studio → **Open** → `android-app/android` 폴더 선택.

### 3-1. 앱 정보(버전/이름) 설정
`android/app/build.gradle`:
```gradle
android {
    namespace "com.dazi.arcrift"
    defaultConfig {
        applicationId "com.dazi.arcrift"
        versionCode 1            // 업로드할 때마다 +1
        versionName "1.0.0"
        minSdk 24                // Android 7.0
        targetSdk 35             // Play 최신 요구
    }
}
```
`android/app/src/main/res/values/strings.xml`:
```xml
<string name="app_name">아크 리프트</string>
<string name="title_activity_main">아크 리프트</string>
```

### 3-2. (선택) 적응형 런처 아이콘
`android/app/src/main/res/mipmap-*` 에 Play 스토어 아이콘을 넣으려면 Android Studio → **Resource Manager → Image Asset** 에서 `../icon-512.png` 를 Foreground 로 선택합니다. (Capacitor 기본 아이콘으로도 빌드·출시는 가능)

### 3-3. (선택) 전체 화면·세로/가로 설정
`android/app/src/main/AndroidManifest.xml` 의 `MainActivity`:
```xml
<activity android:name=".MainActivity" android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode" android:screenOrientation="fullSensor" ... >
```
게임 화면은 가로·세로 모두 자동 회전(`↻ 세로` 버튼 포함)이므로 `fullSensor` 를 권장합니다.

---

## 4. 서명 키(keystore) 만들기 — 최초 1회

Play 스토어에 올리는 **업로드 키**입니다. **분실하면 같은 앱을 업데이트할 수 없습니다** → 비밀번호 관리자·이중 백업에 보관하세요.

```bash
keytool -genkeypair -v \
  -keystore arc-rift-upload.jks \
  -alias arc-rift \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Dazi Construction, OU=Arc Rift, O=Dazi Construction, L=Hwaseong, C=KR"
```
질문에 답하면 `arc-rift-upload.jks` 생성. **이 파일과 비밀번호는 저장소에 커밋하지 않습니다.** (`android-app/.gitignore` 에 `*.jks` 포함)

---

## 5. 서명된 Android App Bundle (.aab) 생성

### 방법 A — Android Studio (권장, 클릭 몇 번)
1. **Build → Generate Signed Bundle / APK…**
2. **Android App Bundle** 선택 → **Next**
3. Key store path: 만든 `arc-rift-upload.jks` 선택 → **Key store password / Key alias(`arc-rift`) / Key password** 입력 → Next
4. Build Variants: **release** → **Create** (서명 V1/V2 자동 처리)
5. 완료 후 파일 경로:
   ```
   android-app/android/app/build/outputs/bundle/release/app-release.aab
   ```
6. Play Console → 프로덕션/테스트 트랙 → **앱 번들 업로드** → 이 `.aab` 선택

### 방법 B — 명령줄 (CI/자동화)

1) 서명 설정 파일 `android-app/android/keystore.properties` (커밋 금지):
```properties
storeFile=../../arc-rift-upload.jks
storePassword=********
keyAlias=arc-rift
keyPassword=********
```
2) `android/app/build.gradle` 의 `android { }` 위에 추가:
```gradle
def keystorePropsFile = rootProject.file("keystore.properties")
def keystoreProps = new Properties()
if (keystorePropsFile.exists()) keystoreProps.load(new FileInputStream(keystorePropsFile))

android {
    signingConfigs {
        release {
            if (keystorePropsFile.exists()) {
                storeFile file(keystoreProps['storeFile'])
                storePassword keystoreProps['storePassword']
                keyAlias keystoreProps['keyAlias']
                keyPassword keystoreProps['keyPassword']
            }
        }
    }
    buildTypes {
        release {
            signingConfig keystorePropsFile.exists() ? signingConfigs.release : signingConfigs.debug
            minifyEnabled false
        }
    }
}
```
3) 빌드:
```bash
cd android-app/android
./gradlew bundleRelease          # → app/build/outputs/bundle/release/app-release.aab
./gradlew assembleDebug          # 서명 없이 테스트용 debug APK
```

---

## 6. GitHub Actions 자동 빌드 (로컬에 SDK 없어도 가능)

저장소 루트의 **`.github/workflows/android-build.yml`** 워크플로를 사용합니다.

> ⚠️ **워크플로 파일 업로드 참고**: GitHub App 연결에 `workflows` 쓰기 권한이 없으면 `.github/workflows/` 파일 푸시가 거부됩니다(이번 자동 배포에서 실제로 403 `refusing to allow a GitHub App to create or update workflow` 발생). 같은 내용의 사본을 저장소 **`playstore/android-build.workflow.yml`** 에 커밋해 두었으니, (1) GitHub 웹 → **Add file → Create new file** 로 `.github/workflows/android-build.yml` 경로에 붙여넣거나, (2) GitHub 연결 권한에서 **Workflows** 를 허용한 뒤 로컬 `.github/workflows/android-build.yml` 을 커밋하면 Actions 탭에 나타납니다. 로컬 워크스페이스에는 `.github/workflows/android-build.yml` 파일이 그대로 있습니다.

- GitHub → **Settings → Secrets and variables → Actions** 에 아래 시크릿 등록:
  | 시크릿 | 값 |
  |---|---|
  | `ANDROID_KEYSTORE_BASE64` | `base64 -w0 arc-rift-upload.jks` 결과 |
  | `ANDROID_KEYSTORE_PASSWORD` | 키스토어 비밀번호 |
  | `ANDROID_KEY_ALIAS` | `arc-rift` |
  | `ANDROID_KEY_PASSWORD` | 키 비밀번호 |
- **Actions → Android AAB Build (Arc Rift) → Run workflow** 실행
- 시크릿이 있으면 **서명된 release `.aab`**, 없으면 **debug `.apk`** 가 아티팩트로 올라옵니다.
- Actions 탭 → 최근 실행 → **Artifacts** → `arc-rift-aab` 다운로드 → Play Console 업로드

---

## 7. 빌드 산출물 & 검증 체크리스트

- [ ] `app-release.aab` 생성 & 크기 확인 (수 MB)
- [ ] `bundletool` 로 기기 설치 테스트: `java -jar bundletool.jar build-apks --bundle=app-release.aab --output=arc.apks --ks=arc-rift-upload.jks ...` → `bundletool install-apks`
- [ ] 실기기에서 확인: 첫 화면 타이틀 **아크 리프트**, 종족 선택, 자동 매칭(⚡) → AI 봇 폴백 → `3→2→1→FIGHT!`, 활 당기기 포즈 전환, **뒤로가기** 버튼 동작(WebView history), 오프라인 시 P2P/봇 동작
- [ ] `versionCode` 1 · `versionName` 1.0.0 · `targetSdk 35`
- [ ] 개인정보처리방침 URL 라이브: https://remaster201906-netizen.github.io/archer-rf-online/privacy.html
- [ ] Play Console **비공개 테스트 12명 × 14일** 체크리스트 → `playstore/STORE_LISTING.md` 5번

---

## 8. 참고 — 온라인 대전과 네트워크

- Capacitor WebView 는 `https://localhost`(androidScheme https)에서 실행되며, `assets/skins/*.webp` 는 번들 내부에서 로드됩니다.
- 실시간 온라인 대전은 (1) WebRTC P2P(PeerJS 공용 시그널링 CDN + Google STUN) 또는 (2) 선택한 WebSocket 서버(`?ws=` 또는 앱 내 서버 주소)로 동작합니다.
- `AndroidManifest.xml` 에 `INTERNET` 권한이 포함되어야 합니다(Capacitor 기본 포함). 그 외 권한은 추가하지 않습니다.
