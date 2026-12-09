// api.js - 데이터베이스 및 전역 상태 관리
const SUPABASE_URL = 'https://xhulylksiexhtifyrokp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhodWx5bGtzaWV4aHRpZnlyb2twIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwODM0MTIsImV4cCI6MjEwMTY1OTQxMn0.gm2uMhOopFg1ZkAiFL-E_ZUB6jGi0Pwyj6fSvAuSmPg';
const { createClient } = supabase;
const _supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window._supabase = _supabase;
window.SUPABASE_TABLE = 'jtfag_league';

const ADMIN_PASSWORD = "1234";
let isFundUnlocked = false;
// 총무(공금 관리자) — 이 기기 주인이 이 사람이면 관리자 인증을 비밀번호 없이 통과한다(사용자 요청). 나머지는 비밀번호를 눌러야 한다.
// `jtfag_my_name`은 누구나 바꿀 수 있어 보안 경계가 아니라 실수 방지 장치다(SCORE_OWNER와 같은 생각).
const FUND_ADMIN = "김지명";
const isFundAdmin = () => localStorage.getItem('jtfag_my_name') === FUND_ADMIN;
// 타수 칸은 기본이 잠김이다. 홀 기록(stats.js)에서 자동으로 채워지므로 손댈 일이 없고,
// 홀 기록이 없는 차수만 관리자가 잠시 열어 직접 넣을 수 있다.
let isScoreUnlocked = false;
// 정산의 시작·남은 금액은 본인 칸만 열린다 (6차 금액이 남의 손에 지워진 적이 있다).
// 관리자가 잠시 전체를 열 수 있게 하는 열쇠 — 없으면 동반자 폰이 없을 때 아무도 못 고친다.
let isMoneyUnlocked = false;

const golfers = ["이관교", "김지명", "신성호", "박승수"];

// 등급 이미지는 승인된 독수리·매·학·참새 투명 일러스트를 공통으로 사용한다.
const RANK_CONFIG = {
    0: { name: "독수리", icon: `<img class="jtfag-rank" data-rank="0" src="assets/ranks/v1/eagle-trophy.webp" alt="" style="height: 1.1em; vertical-align: middle;">`, penalty: 0, class: "rank-eagle" },
    1: { name: "매", icon: `<img class="jtfag-rank" data-rank="1" src="assets/ranks/v1/falcon.webp" alt="" style="height: 1.1em; vertical-align: middle;">`, penalty: -40000, class: "rank-hawk" },
    2: { name: "학", icon: `<img class="jtfag-rank" data-rank="2" src="assets/ranks/v1/crane.webp" alt="" style="height: 1.1em; vertical-align: middle;">`, penalty: -60000, class: "rank-crane" },
    3: { name: "참새", icon: `<img class="jtfag-rank" data-rank="3" src="assets/ranks/v1/sparrow-folded.webp" alt="" style="height: 1.1em; vertical-align: middle;">`, penalty: -100000, class: "rank-sparrow" }
};

/* 계급벌금 — 11차부터 독수리 2만 · 매 3만 · 학 4만 · 참새 6만(합 15만)이다.
   이미 정산이 끝난 1~10차는 위 RANK_CONFIG의 예전 금액(0/4/6/10만)을 그대로 쓴다.
   금액을 읽는 곳은 `rankPenaltyAt()` 하나다 — RANK_CONFIG[i].penalty를 직접 읽으면 11차부터 어긋난다. */
const RANK_PENALTY_NEW_FROM_ROUND = 11;   // 1부터 시작하는 차수
const RANK_PENALTY_NEW = [-20000, -30000, -40000, -60000];
function rankPenaltyAt(roundIdx, rankIdx) {
    return roundIdx + 1 >= RANK_PENALTY_NEW_FROM_ROUND ? RANK_PENALTY_NEW[rankIdx] : RANK_CONFIG[rankIdx].penalty;
}

/* 라베(개인 최저타) 갱신 상금 — 11차부터, 종전 최저보다 줄인 타수 1타당 1만원을 동반자(나머지 셋)가 각자 준다(공금이 아니다). */
const RAVE_FROM_ROUND = 11;
const RAVE_PAY_PER_STROKE = 10000;

/* 독수리 연속 달성 축포에 쓸 **큰** 그림.
   비워 두면 앱이 직접 그린다(`eagleSvg()` in ui.js).
   주소를 넣으면 그걸 대신 띄운다 — GIF · APNG · WebP · PNG 아무거나 된다.

   투명 배경이 필요하면 GIF 말고 **APNG나 WebP**를 쓸 것. GIF는 투명도가
   켜짐/꺼짐 두 단계뿐이라 어두운 하늘 위에서 흰 테두리가 남는다.
   배경이 원래 어두운 GIF라면 그냥 써도 깔끔하다.

   너무 큰 파일은 피할 것. 화면을 꽉 채운 채 매 프레임 그려지므로,
   가로 600px 안쪽 · 1~2MB 안쪽이면 안드로이드에서도 무리가 없다. */
const EAGLE_HERO_URL = "assets/ranks/v1/eagle-trophy.webp";

// 전국 골프장 좌표는 courses.js(GOLF_COURSES)에 있다 — OSM에서 받아 워크플로가 만든다.
// 아래는 예전부터 쓰던 짧은 이름들이다. 옛 일정 문구("… 푸른솔")에도 날씨가 뜨도록 남겨 둔다.
const COURSE_GEO = {
    "함평엘리체": { lat: 35.109, lon: 126.545 },
    "어등산": { lat: 35.158, lon: 126.757 },
    "해피니스": { lat: 35.012, lon: 126.963 },
    "골드레이크": { lat: 35.025, lon: 126.772 },
    "푸른솔": { lat: 35.275, lon: 126.652 }
};

/* 골프장 안의 9홀 코스 이름.
   **`courses.js`에는 이게 없다** — OSM은 골프장 하나를 점 하나로만 갖고 있어
   코스 이름을 받아올 데가 없다. 그래서 우리가 가는 곳만 손으로 적어 둔 표다.
   여기 없는 골프장은 목록이 안 뜨고 직접 쳐 넣게 된다(쳐 넣은 이름은 다음부터 칩으로 뜬다).

   키는 `clubKey()`로 다듬은 이름이다 — 띄어쓰기와 끝의 `CC` · `컨트리클럽` 따위를 뗀 것.
   **딱 맞을 때만 쓴다.** `화순`과 `화순엘리체`는 다른 골프장이라 앞부분만 같다고 붙이면 틀린다.
   새 골프장을 넣을 땐 그 골프장 공식 코스 이름을 확인하고 적을 것 —
   **모르면 비워 두는 게 맞다.** 없으면 직접 쳐 넣으면 되지만, 틀린 이름이 목록에 뜨면
   그걸 눌러 저장하게 되어 기록이 잘못 남는다. */
const CLUB_COURSES = {
    "함평엘리체": ["임페리얼", "마제스티", "펠리스"],
    "어등산": ["어등", "송정", "하남"],
    "해피니스": ["휴먼", "해피", "하트", "힐링", "히든"],
    "무등산": ["천왕봉", "인왕봉", "지왕봉"],
    "골드레이크": ["골드", "레이크", "힐", "밸리"],
    "화순": ["스프링", "썸머", "어텀"],
    "광주": ["동악", "섬진", "설산"],
    "보성": ["마운틴", "레이크"],
    "다산베아채": ["다산", "베아채", "장보고"],
    "JNJ": ["정", "남", "진"],
    "파인비치": ["파인", "비치", "오시아노"]
};
// 같은 곳을 달리 적는 표기. 체인 이름이 앞에 붙으면 위 키와 안 맞아 따로 걸어 준다.
CLUB_COURSES["골프존카운티무등산"] = CLUB_COURSES["무등산"];
CLUB_COURSES["함평다이너스티"] = CLUB_COURSES["함평엘리체"];   // 옛 이름

// 골프장 이름을 표 키 모양으로 다듬는다. 띄어쓰기와 끝의 클럽 표기를 뗀다.
function clubKey(name) {
    return String(name || '').replace(/\s+/g, '')
        .replace(/(CC|GC|컨트리클럽|골프클럽|골프장|골프앤리조트|골프리조트|골프링크스|골프클럽스)$/i, '');
}

// 그 골프장의 9홀 코스 목록. 모르는 곳이면 빈 배열.
function clubCourses(name) {
    return CLUB_COURSES[clubKey(name)] || [];
}

// 전국 목록은 courses.js가 없어도 앱이 죽지 않게 방어해 둔다.
function allCourses() {
    return (typeof GOLF_COURSES !== 'undefined' && Array.isArray(GOLF_COURSES)) ? GOLF_COURSES : [];
}

// 이름으로 좌표를 찾는다. 띄어쓰기는 무시한다 (OSM 표기가 들쭉날쭉하다).
function courseGeo(name) {
    const key = String(name || '').replace(/\s+/g, '');
    if (!key) return null;
    const hit = allCourses().find(c => c.name.replace(/\s+/g, '') === key);
    return hit ? { lat: hit.lat, lon: hit.lon } : null;
}

// 일정 문구에서 날씨를 볼 곳을 찾는다.
// 문구 끝에 골프장 이름이 붙으므로 그것부터 보고, 안 되면 문구 안에 이름이 들어 있는 곳을
// 전부 뒤져 가장 긴 것을 고른다 ('화순'과 '화순CC'가 같이 걸릴 때 뒤엣것을 쓴다).
function courseFromText(text) {
    const str = String(text || '');
    if (!str) return null;

    const tail = str.match(/\d{1,2}:\d{2}\s+(.+)$/);
    if (tail) {
        const name = tail[1].trim();
        const geo = courseGeo(name);
        if (geo) return { name, geo };
    }

    let best = null;
    allCourses().forEach(c => {
        if (str.includes(c.name) && (!best || c.name.length > best.name.length)) {
            best = { name: c.name, geo: { lat: c.lat, lon: c.lon } };
        }
    });
    Object.keys(COURSE_GEO).forEach(name => {
        if (str.includes(name) && (!best || name.length > best.name.length)) {
            best = { name, geo: COURSE_GEO[name] };
        }
    });
    return best;
}

// ─── 푸시 알림 ───
// 발송은 GitHub Actions가 매일 한 번 돌면서 처리한다 (.github/workflows/round-reminder.yml).
// 여기서는 브라우저 구독 정보를 push_subscriptions 테이블에 등록/해지만 한다.
const VAPID_PUBLIC_KEY = 'BB74vxit3DwG4BhbEbDICkkUCa0WgYX23D2TShNh0aZcqD67n3zYFW4pVFQtyN4DYUW08wypS0upbDMIQ2MrAbA';
const PUSH_TABLE = 'push_subscriptions';

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = window.atob(base64);
    return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

function pushSupported() {
    return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return null;
    try {
        const reg = await navigator.serviceWorker.register('sw.js');
        // 설치 때 연결이 끊겼다면 빠진 등급 이미지만 채운다. 저장된 그림은 다시 다운로드하지 않는다.
        navigator.serviceWorker.ready.then(ready => {
            if (ready.active) ready.active.postMessage({ type: 'CACHE_RANK_ICONS' });
        }).catch(() => {});
        return reg;
    }
    catch (err) { console.error("서비스워커 등록 실패:", err); return null; }
}

async function getPushSubscription() {
    if (!pushSupported()) return null;
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
}

// 구독을 만들고 Supabase에 저장한다. endpoint가 기본키라 같은 기기는 덮어쓴다.
async function subscribeToPush(userName) {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
    const json = sub.toJSON();
    const { error } = await window._supabase.from(PUSH_TABLE).upsert({
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        name: userName || null
    }, { onConflict: 'endpoint' });

    // 서버에 못 남겼으면 브라우저 구독도 되돌린다. 안 그러면 버튼은 켜진 것처럼 보이는데
    // 발송 목록에는 없는 상태가 된다.
    if (error) {
        try { await sub.unsubscribe(); } catch (e) { /* 되돌리기 실패는 무시 */ }
        const detail = [error.message, error.details, error.hint, error.code].filter(Boolean).join(' / ');
        throw new Error(detail || '알 수 없는 오류');
    }
    return sub;
}

// 지금 알림을 받고 있는 기기 목록. 한 사람이 폰·PC를 따로 구독했을 수 있어
// 사람 수가 아니라 기기 수로 나온다.
async function listPushSubscriptions() {
    const { data, error } = await window._supabase.from(PUSH_TABLE).select('*');
    if (error) throw new Error(error.message || '구독 목록을 불러오지 못했습니다.');
    return data || [];
}

// 목록에서 기기 하나를 지운다. 이 기기를 지울 때는 unsubscribeFromPush를 쓴다 —
// 브라우저 구독까지 함께 끊어야 알림 버튼이 켜진 채로 남지 않는다.
async function deletePushSubscription(endpoint) {
    const { error } = await window._supabase.from(PUSH_TABLE).delete().eq('endpoint', endpoint);
    if (error) throw new Error(error.message || '삭제하지 못했습니다.');
}

// endpoint 주소로 어느 브라우저인지 짐작한다. 정확한 기기명은 알 수 없다.
function pushEndpointLabel(endpoint) {
    const url = String(endpoint || '');
    if (url.includes('push.apple.com')) return '아이폰 · 아이패드 (홈 화면 앱)';
    if (url.includes('fcm.googleapis.com') || url.includes('android')) return '크롬 · 안드로이드';
    if (url.includes('mozilla')) return '파이어폭스';
    if (url.includes('windows.com') || url.includes('notify.windows')) return '윈도우 · 엣지';
    return '기타 브라우저';
}

async function unsubscribeFromPush() {
    const sub = await getPushSubscription();
    if (!sub) return;
    const endpoint = sub.endpoint;
    await sub.unsubscribe();
    const { error } = await window._supabase.from(PUSH_TABLE).delete().eq('endpoint', endpoint);
    if (error) console.error("구독 해지 기록 실패:", error);
}

// 알림 문구·시점 기본값. 관리자 메뉴에서 바꾸면 payload.notifySettings에 저장되고,
// 발송 스크립트(scripts/send-reminder.js)가 같은 기본값으로 대체한다.
// daysBefore는 배열이다 — [3, 0]이면 3일 전과 당일, 두 번 간다. 0이 당일이다.
// 예전 payload에는 숫자 하나(2)로 들어 있어, normalizeDaysBefore가 양쪽을 다 받는다.
const DEFAULT_NOTIFY_SETTINGS = {
    daysBefore: [2],
    title: '⛳ {디데이} 라운드입니다',
    body: '{호칭} {일정} 라운딩입니다'
};

const NOTIFY_DAY_CHOICES = [0, 1, 2, 3, 5, 7];
const MAX_NOTIFY_DAYS = 4;

// 숫자 하나든 배열이든 받아서, 중복 없이 먼 날 → 가까운 날 순으로 돌려준다.
function normalizeDaysBefore(value) {
    const list = Array.isArray(value) ? value : [value];
    const out = [];
    list.forEach(function (x) {
        const n = parseInt(x, 10);
        if (Number.isFinite(n) && n >= 0 && n <= 30 && out.indexOf(n) === -1) out.push(n);
    });
    return out.sort(function (a, b) { return b - a; });
}

// {디데이} 자리표시자. 당일에 "0일 뒤"라고 나가는 걸 막으려고 둔 것이다.
function ddayLabel(days) {
    return days === 0 ? '오늘' : `${days}일 뒤`;
}

// 라운드 사진은 Storage 버킷에 올리고 payload에는 공개 URL만 저장한다.
// (예전에 등록된 사진은 payload 안에 base64로 들어 있어, 두 형태가 함께 존재할 수 있다)
const PHOTO_BUCKET = 'round-photos';
const MAX_PHOTOS_PER_ROUND = 50;

// 일정에서 '직접 입력'으로 친 골프장을 payload.customCourses에 몇 개까지 남길지.
const MAX_CUSTOM_COURSES = 20;

// 스코어카드 판독 요청 (📋 스코어 등록)
// 이 이름으로 접속한 기기에서만 버튼이 보인다. 로그인이 없어 보안 경계는 아니고,
// 다른 사람이 실수로 누르는 걸 막는 장치다 (관리자 비밀번호도 함께 물어본다).
const SCORE_OWNER = "신성호";
// payload에 남겨 두는 요청 개수. 오래된 것부터 지운다.
const MAX_SCORE_REQUESTS = 10;
// 판독용 사진은 갤러리 사진(800px/0.6)보다 크고 선명해야 숫자가 읽힌다.
const SCORECARD_MAX_PX = 1600;
const SCORECARD_QUALITY = 0.85;

function storagePathFromUrl(src) {
    const marker = '/object/public/' + PHOTO_BUCKET + '/';
    const idx = String(src).indexOf(marker);
    return idx === -1 ? null : decodeURIComponent(String(src).slice(idx + marker.length));
}

/* 파일 종류를 blob에서 읽어 확장자와 contentType을 맞춘다.
   예전엔 무조건 `.jpg` · `image/jpeg`로 올렸다 — 올리기 전에 캔버스로 다시 그려서
   늘 JPEG였기 때문이다. **라운드 사진을 원본 그대로 올리게 되면서** PNG·HEIC도
   들어올 수 있어, 그대로 두면 PNG를 `.jpg`로 올려 놓고 JPEG라고 말하는 꼴이 된다.
   모르는 종류는 예전처럼 jpeg로 본다. */
const PHOTO_EXT = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    'image/heic': 'heic', 'image/heif': 'heif', 'image/gif': 'gif'
};

// 보낸 바이트를 알려 주며 올린다. fetch에는 올리는 진행률이 없어 XHR을 쓴다(사진이 3~5MB라 몇 장이면 오래 걸린다).
// 쓸 수 없거나 네트워크 오류가 나면 아래 supabase-js 길로 한 번 더 시도한다.
function xhrUploadToStorage(path, blob, type, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${path}`);
        xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
        xhr.setRequestHeader('Authorization', `Bearer ${SUPABASE_ANON_KEY}`);
        xhr.setRequestHeader('x-upsert', 'false');
        xhr.setRequestHeader('cache-control', 'max-age=3600');
        xhr.setRequestHeader('Content-Type', type);
        xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded, e.total); };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(Object.assign(new Error(`업로드 거절(${xhr.status})`), { http: xhr.status }));
        xhr.onerror = () => reject(new Error('네트워크 오류'));
        xhr.ontimeout = () => reject(new Error('시간 초과'));
        xhr.send(blob);
    });
}
async function uploadPhotoBlob(blob, roundIdx, onProgress) {
    const type = (blob && blob.type) || 'image/jpeg';
    const ext = PHOTO_EXT[type] || 'jpg';
    const rand = Math.random().toString(36).slice(2, 8);
    const path = `round${roundIdx + 1}/${Date.now()}_${rand}.${ext}`;
    let sent = false;
    if (typeof onProgress === 'function' && typeof XMLHttpRequest !== 'undefined') {
        try { await xhrUploadToStorage(path, blob, type, onProgress); sent = true; }
        catch (e) {
            // 서버가 거절한 것(4xx)은 다시 해도 같다 — 연결 문제일 때만 예전 길로 물러난다.
            if (e && e.http) throw e;
            console.warn('진행률 업로드 실패, 예전 방식으로 재시도:', e);
        }
    }
    if (!sent) {
        const { error } = await window._supabase.storage.from(PHOTO_BUCKET)
            .upload(path, blob, { contentType: type, upsert: false });
        if (error) throw error;
    }
    return window._supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/* ── 썸네일 ──────────────────────────────────────────────────────
   라운드 사진은 원본 그대로 올리므로(3~5MB) 갤러리 격자가 원본을 받으면 너무 늦게 뜬다(사용자 제보).
   그래서 올릴 때 **작은 판(긴 변 640px)을 같은 통의 `thumbs/` 아래에 하나 더 올리고**, 격자는 그것을 보여 준다.
   payload에는 원본 주소만 남긴다 — 썸네일 주소는 원본 경로에서 늘 같은 규칙으로 낸다(`photoThumbUrl`).
   썸네일이 없는 예전 사진은 격자가 원본으로 물러나고, 이 기기 주인(SCORE_OWNER)이 갤러리를 열면 뒤에서 하나씩 만든다. */
const THUMB_DIR = 'thumbs/';
const THUMB_MAX_PX = 640;
const THUMB_QUALITY = 0.72;

function thumbPathFromPath(path) {
    return THUMB_DIR + String(path).replace(/\.[^./]+$/, '') + '.jpg';
}
// 썸네일 주소. 예전 base64 사진이거나 우리 통의 파일이 아니면 원본 주소를 그대로 돌려준다.
function photoThumbUrl(src) {
    if (typeof src !== 'string' || src.startsWith('data:')) return src;
    const path = storagePathFromUrl(src);
    if (!path || path.startsWith(THUMB_DIR)) return src;
    return window._supabase.storage.from(PHOTO_BUCKET).getPublicUrl(thumbPathFromPath(path)).data.publicUrl;
}
// 원본 주소(src)에 맞는 썸네일을 만들어 올린다. 이미 있으면(upsert 안 함) 오류가 나도 그냥 넘어간다.
async function uploadPhotoThumb(src, blob) {
    const path = storagePathFromUrl(src);
    if (!path) return false;
    const thumb = await compressImageToBlob(blob, THUMB_MAX_PX, THUMB_QUALITY);
    const { error } = await window._supabase.storage.from(PHOTO_BUCKET)
        .upload(thumbPathFromPath(path), thumb, { contentType: 'image/jpeg', upsert: false });
    return !error;
}

// 사진을 지울 때 Storage 파일도 함께 정리한다(썸네일 포함). 실패해도 앱 동작은 막지 않는다.
async function deletePhotoFromStorage(src) {
    const path = storagePathFromUrl(src);
    if (!path) return;
    const { error } = await window._supabase.storage.from(PHOTO_BUCKET).remove([path, thumbPathFromPath(path)]);
    if (error) console.error("Storage 삭제 실패:", error);
}

/* ── 판독 워크플로 깨우기 ─────────────────────────────────────────
   사진을 올린 뒤 이걸 부르면 GitHub이 바로 판독을 시작한다.

   예약 실행(cron)에 기대면 안 된다 — 5분마다로 적어도 GitHub은 지키지 않는다.
   실제로 재 보니 33시간에 396회 중 28회(7%)만 돌았고 중앙값 59분, 최대 210분이었다.
   사진 올리고 한 시간 넘게 기다린 적이 있어 이 길을 냈다.

   토큰은 여기 없다. 저장소가 공개라 클라이언트에 GitHub 토큰을 두면 그대로 새어 나간다.
   토큰은 Supabase 함수 쪽에만 있고, 앱은 그 함수를 부르기만 한다.

   실패해도 조용히 넘어간다. 예약 실행이 그물로 남아 있어 언젠가는 처리되고,
   등록 자체는 이미 끝났기 때문이다 — 여기서 오류창을 띄우면 겁만 준다. */
async function kickScorecardWorkflow() {
    try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/kick-scorecard`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${SUPABASE_ANON_KEY}`
            },
            body: '{}'
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { console.warn("판독 깨우기 실패:", res.status, data); return false; }
        if (!data.kicked) console.info("판독 깨우기 건너뜀:", data.reason);
        return !!data.kicked;
    } catch (err) {
        console.warn("판독 깨우기 실패:", err);
        return false;
    }
}

// ── 구글 캘린더 동기화 (다음 라운드 · 여행 일정) ──
// 일정이 바뀐 저장이 성공하면 Supabase 함수 `calendar-sync`를 부른다. 함수가 DB에서 일정을 직접 읽어
// 캘린더를 맞추므로 여기서는 '바뀌었다'는 신호만 보낸다(내용은 안 싣는다).
// 설정 전이든 함수가 죽었든 앱은 그대로 돌아간다 — 오류창을 띄우지 않는다(docs/구글캘린더.md).
let _calSig = null;       // 마지막으로 맞춘(또는 불러온) 일정의 서명. null이면 아직 기준이 없다.
let _calTimer = 0;
let _calOff = false;      // 함수가 없거나 설정 전이면 이 접속 동안은 더 부르지 않는다.
function calendarSignature(data) {
    // 캘린더에 실리는 값만 본다 — 경비·준비물을 고칠 때마다 부르지 않으려는 것이다.
    // 내 로컬 상태끼리만 견주므로 JSON.stringify로 충분하다(DB가 돌려준 값과는 견주지 않는다).
    const trips = Array.isArray(data && data.trips) ? data.trips.map(t => ({
        id: t && t.id, title: t && t.title, memo: t && t.memo,
        days: (t && Array.isArray(t.days) ? t.days : []).map(d => d && ({ date: d.date, course: d.course, tee: d.tee, golf: d.golf, area: d.area, stay: d.stay, memo: d.memo }))
    })) : [];
    return JSON.stringify({ d: data && data.nextRoundDate, i: data && data.nextRoundISO, n: data && data.nextRoundNo, t: trips });
}
function calendarMaybeChanged(data) {
    if (_calOff) return;
    const sig = calendarSignature(data);
    if (_calSig === null) { _calSig = sig; return; }       // 기준이 없으면 이번 것을 기준으로 삼는다
    if (sig === _calSig) return;
    _calSig = sig;
    clearTimeout(_calTimer);
    _calTimer = setTimeout(syncGoogleCalendar, 2000);       // 연달아 고치는 동안은 모아서 한 번만
}
async function syncGoogleCalendar() {
    if (_calOff) return false;
    try {
        const res = await fetch(`${SUPABASE_URL}/functions/v1/calendar-sync`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
            body: '{}'
        });
        if (res.status === 404 || res.status === 503) { _calOff = true; return false; }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { console.warn("캘린더 동기화 실패:", res.status, data); return false; }
        return !!data.synced;
    } catch (err) {
        console.warn("캘린더 동기화 실패:", err);
        return false;
    }
}

function getDefaultData() {
    return {
        nextRoundDate: "", clubFund: 0, noticeMemo: "", totalRounds: 4,
        notifySettings: { ...DEFAULT_NOTIFY_SETTINGS },
        courses: ["함평엘리체", "함평엘리체", "어등산", "해피니스"],
        scores: { "이관교": [90, 83, 97, 92], "김지명": [87, 87, 86, 86], "신성호": [88, 85, 85, 93], "박승수": [96, 96, 88, 90] },
        roundMoney: [
            { "이관교": { start: 0, end: 0 }, "김지명": { start: 0, end: 0 }, "신성호": { start: 0, end: 0 }, "박승수": { start: 0, end: 0 } },
            { "이관교": { start: 0, end: 0 }, "김지명": { start: 0, end: 0 }, "신성호": { start: 0, end: 0 }, "박승수": { start: 0, end: 0 } },
            { "이관교": { start: 0, end: 0 }, "김지명": { start: 0, end: 0 }, "신성호": { start: 0, end: 0 }, "박승수": { start: 0, end: 0 } },
            { "이관교": { start: 530000, end: 450000 }, "김지명": { start: 100000, end: 135000 }, "신성호": { start: 230000, end: 92000 }, "박승수": { start: 356000, end: 340000 } }
        ],
        roundPhotos: [[], [], [], []],
        scoreRequests: [],
        // 차수별 골프장 기억. 표의 courses[]와 달리 차수를 지워도 남는다 —
        // 6차를 지웠다 다시 만들어도 골프장 이름이 그대로 돌아온다.
        roundCourses: {},
        // 그 라운드에 돈 9홀 코스(`마제스티-펠리스`). 클럽 이름과 섞으면
        // 날씨 좌표와 골프장별 승률 묶음이 깨져서 따로 둔다.
        roundSubCourses: {},
        // 차수별 차액 사유(캐디 팁·니어·기타) — {"11": {tip, near, typo}} (원). 정산 일치 검산에만 쓴다.
        diffReasons: {}
    };
}

let appData = getDefaultData();
let historyStack = [];
let selectedMoneyRoundIdx = -1;
let cachedRoundRankProfit = {}; 
let golferRankHistory = {}; 
let roundNetInfo = {};   // 11차부터 보정타수 순위의 근거 — roundNetInfo[차수][이름] = {score, target, net}
let raveAwards = [];     // 라베 갱신 기록 [{round, name, score, prev, pay}] — calc.js가 기록에서 매번 셈한다
let rankedRoundsList = [];   // 계급이 매겨진 차수(0부터). golferRankHistory[이름][i]가 rankedRoundsList[i]차다 — 뱃지 컬렉션이 '몇 차 획득'을 낸다
let golferBadgesMap = {}; 
let golferPhoenixWins = {}; 
let golferReboundDiff = {};  // 극적 반전 — 이번 차수에 직전 차수보다 줄인 타수(이름 → 타수)
let golferUpsetWins = {};   // 불사조 판정에 쓴 하극상 승수(이름 → 횟수)
let golferReboundMap = {};  
let golferSingleMap = {};   
let golferDonorMap = {};       
let golferUptrendMap = {};     
let golferDowntrendMap = {};   
let golferFluctuationMap = {}; 
let golferRivalMap = {}; 
let golferRivalInfo = {};   // {이름: [{opp, w, l, t}]} — 영원의 라이벌 짝의 올해 전적(그 사람 기준)
const RIVAL_MIN_GAMES = 4;  // 영원의 라이벌: 올해 승부가 난 경기가 이만큼은 있어야 한다
let golferMaxBirdie = [];
let golferMaxPar = [];
let golferMaxDoublePar = [];
// 파 종류별 강자. { 3: ["이관교"], 4: [...], 5: [...] } — 동률이면 함께 들어간다.
let golferParSpecialists = { 3: [], 4: [], 5: [] };
// 표본이 이보다 적은 파 종류는 우연에 휘둘려 판정하지 않는다 (차수 2개쯤이면 넘는다).
const MIN_PAR_TYPE_HOLES = 6;
let golferFinalNetProfitMap = {}; 
let isLoaded = false;
let leagueReadReady = false;  // 서버 자료를 한 번 확인하기 전에는 초기 상태를 저장하지 않는다.
let golferAvgScores = {};
let golferMinScores = {};

function saveState(snapshot = appData) {
    if (historyStack.length >= 10) historyStack.shift();
    historyStack.push(JSON.stringify(snapshot));
}

let leagueReadVersion = 0;

async function fetchFromSupabase() {
    const version = ++leagueReadVersion;
    let prevData = null;
    try {
        const { data, error } = await window._supabase.from(window.SUPABASE_TABLE).select('*').eq('id', 1).single();
        if (error) throw error;
        const payload = data && data.payload;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)
            || !Number.isInteger(payload.totalRounds) || payload.totalRounds < 1
            || !payload.scores || typeof payload.scores !== 'object' || Array.isArray(payload.scores)) {
            throw new Error('서버 리그 자료가 없거나 유효하지 않습니다.');
        }
        // 조회 실패·빈 응답을 새 리그로 판단해 초기값을 upsert하지 않는다.
        if (version !== leagueReadVersion) return false;
        prevData = appData;
        appData = payload;
        leagueReadReady = true;
        _calSig = calendarSignature(appData);   // 접속 때의 일정을 기준으로 — 이후 바뀐 저장만 캘린더로 보낸다
        if (!appData.roundMoney) appData.roundMoney = getDefaultData().roundMoney;
        if (!appData.roundPhotos) appData.roundPhotos = Array.from({length: appData.totalRounds}, () => []);
        const pickMoneyRound = selectedMoneyRoundIdx < 0 || selectedMoneyRoundIdx >= appData.totalRounds;
        if (pickMoneyRound) selectedMoneyRoundIdx = appData.totalRounds - 1;
        // 접속할 때만 도는 게 아니라 앱이 앞으로 나올 때도 돈다(ui.js의 visibilitychange).
        // **금액은 따로 둔 테이블(money.js)이 진짜다.** 읽어서 payload의 낡은 금액 위에 얹는다.
        // 테이블이 없으면(SQL을 아직 안 돌렸으면) 예전 보호막으로 돈다.
        if (typeof loadMoneyTable === 'function' && await loadMoneyTable()) {
            await migrateMoneyFromPayload();
            overlayMoney();
        } else if (typeof reapplyMyMoney === 'function' && reapplyMyMoney()) {
            syncToSupabase(appData);
        }
        applyHoleScores();   // 홀 기록이 있는 차수의 타수를 채워 넣는다
        if (pickMoneyRound && typeof defaultMoneyRound === 'function') selectedMoneyRoundIdx = defaultMoneyRound();   // 앞 차수 금액이 덜 적혔으면 그 차수에 머문다
        // 미션·멀리건은 더하기만 하는 값 — 낡은 폰이 덮어써 빠진 것을 앞 상태와 이 기기 기록에서 되살린다(mission.js)
        const predictionsRestored = typeof mergePredictionData === 'function' && mergePredictionData(prevData);
        const missionsRestored = typeof mergeMissionData === 'function' && mergeMissionData(prevData);
        const seasonRestored = typeof mergeSeasonData === 'function' && mergeSeasonData(prevData);
        if (predictionsRestored || missionsRestored || seasonRestored) syncToSupabase(appData);
        isLoaded = true;
        renderNoticeArea();
        renderAll();
        // 금액 분리 저장이 켜졌는지 눈으로 확인할 수 있게 적어 둔다(docs/금액분리.md의 확인 단계).
        showSaveStatus(typeof moneyMode !== 'undefined' && moneyMode === 'table'
            ? "⚡ 서버 연결 및 동기화 완료" : "⚡ Supabase 연결 완료");
        return true;
    } catch (err) {
        console.error("Load Error:", err);
        showSaveStatus("⚠️ DB 연결 확인 필요");
        return false;
    }
}

/* ── 저장은 한 줄로 세운다 ────────────────────────────────────────
   예전엔 저장을 보내 놓고 기다리지 않았다(fire-and-forget). 시작 금액 저장(A)과 남은 금액
   저장(B)을 잇따라 보내면 **둘이 동시에 날아가 DB에 닿는 순서가 뒤바뀔 수 있었다** —
   A가 나중에 닿으면 남은 금액이 DB에서 사라진다. 실시간 이벤트도 뒤집힌 순서로 돌아와
   화면의 금액이 0으로 되돌아갔다.
   이제 **한 번에 하나만 보내고, 보내는 동안 생긴 변경은 마지막 것 하나로 합친다.**
   보낼 때마다 `appData`를 그대로 집어 보내므로 중간 상태를 건너뛰어도 결과는 같다.

   **보내는 payload에 누가·몇 번째로 썼는지 도장을 찍는다**(`_rev`).
   실시간으로 되돌아온 게 내 도장이면 ui.js가 통째로 무시한다 — 내 화면이 이미 더 최신이라
   다시 그릴 이유가 없고, 그리는 순간 적고 있던 칸이 되돌아간다. 이게 충돌의 가장 큰 뿌리였다.
   `_rev`는 보낼 때 찍으므로 payload에 늘 하나만 들어간다(용량 영향 없음). */
const CLIENT_ID = 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
let _revSeq = 0;
let _saveBusy = false;
let _saveNext = null;
let _saveWaiters = [];

function syncToSupabase(dataToSave, tripOverride) {
    if (!leagueReadReady) {
        showSaveStatus("⚠️ 서버 자료 확인 후 다시 시도해 주세요.");
        return Promise.resolve(false);
    }
    _saveNext = { snap: dataToSave || appData, tripOverride: tripOverride || _saveNext?.tripOverride };
    const saved = new Promise(resolve => _saveWaiters.push(resolve));
    if (!_saveBusy) flushSupabaseSaves();
    return saved;                           // 이미 보내는 중이어도 내 요청이 포함된 저장의 응답까지 기다린다.
}

async function flushSupabaseSaves() {
    _saveBusy = true;
    try {
        while (_saveNext) {
            const { snap, tripOverride } = _saveNext; _saveNext = null;
            const waiters = _saveWaiters; _saveWaiters = [];
            let saved = false;
            try {
                const written = await updateLeaguePayload(latest => {
                    const next = { ...snap };
                    if (tripOverride) {
                        if (Array.isArray(tripOverride.trips)) next.trips = tripOverride.trips;
                        else delete next.trips;
                    }
                    else if (Array.isArray(latest.trips)) next.trips = latest.trips;
                    else if (typeof TRIP_SEED !== 'undefined') next.trips = [TRIP_SEED];
                    else delete next.trips;
                    // 입금 장부와 공유 요약은 전용 저장에서 함께 갱신한다.
                    for (const key of ['tripDeposits', 'tripDepositShares']) {
                        if (latest[key]) next[key] = latest[key];
                        else delete next[key];
                    }
                    return next;
                });
                saved = true;
                showSaveStatus("⚡ 동기화 완료");
                calendarMaybeChanged(written);
            } catch (err) { console.error("Sync Exception:", err); showSaveStatus("⚠️ 저장 실패"); }
            finally { waiters.forEach(resolve => resolve(saved)); }
        }
    } finally { _saveBusy = false; }
}

// 조회 뒤 다른 기기가 먼저 쓰면 0행이 갱신된다. 최신 행을 다시 읽고 변경분을 재적용한다.
async function updateLeaguePayload(build) {
    const table = () => window._supabase.from(window.SUPABASE_TABLE);
    for (let attempt = 0; attempt < 4; attempt++) {
        const { data, error } = await table().select('payload').eq('id', 1).single();
        if (error || !data?.payload || !Number.isInteger(data.payload.totalRounds) || data.payload.totalRounds < 1
            || !data.payload.scores || typeof data.payload.scores !== 'object' || Array.isArray(data.payload.scores)) {
            throw error || new Error('리그 자료를 읽지 못했습니다.');
        }
        const next = build(data.payload);
        if (!next) return null;
        next._rev = { by: CLIENT_ID, n: ++_revSeq };
        let query = table().update({ payload: next }).eq('id', 1);
        for (const field of ['by', 'n']) {
            const value = data.payload._rev?.[field];
            const column = 'payload->_rev->>' + field;
            query = value == null ? query.is(column, null) : query.eq(column, String(value));
        }
        const result = await query.select('id');
        if (result.error) throw result.error;
        if (result.data?.length) return next;
    }
    throw new Error('동시 저장으로 리그 자료가 계속 변경됩니다.');
}

// 실시간으로 돌아온 payload가 내가 보낸 것인가. 내 것이면 다시 그릴 필요가 없다.
function isMyEcho(payload) {
    return !!(payload && payload._rev && payload._rev.by === CLIENT_ID);
}

function weatherIcon(code) {
    if (code >= 1 && code <= 3) return { i: "⛅", d: "구름조금" };
    if (code >= 45 && code <= 48) return { i: "🌫️", d: "안개" };
    if (code >= 51 && code <= 67) return { i: "🌧️", d: "비" };
    if (code >= 71 && code <= 77) return { i: "❄️", d: "눈" };
    if (code >= 95) return { i: "⛈️", d: "뇌우" };
    return { i: "☀️", d: "맑음" };
}

// 같은 곳·같은 날 날씨는 10분간 재사용한다.
// renderNoticeArea()는 남이 값을 고칠 때마다 도는데, 그때마다 부르면 요청이 금방 쌓인다.
// (실제로 저장이 무한 반복되던 동안 Open-Meteo 한도를 넘겨 날씨가 아예 안 떴다.)
const WEATHER_TTL = 10 * 60 * 1000;
const WEATHER_COOLDOWN = 60 * 1000;   // 한도 초과(429)를 만나면 이만큼 쉬었다 다시 시도
let weatherCache = { key: '', html: '' , at: 0 };
let weatherBlockedUntil = 0;

async function checkWeather(text) {
    const widget = document.getElementById('weatherWidget');
    const weatherText = document.getElementById('weatherText');
    const found = courseFromText(text);
    const targetCourse = found && found.name;

    if (!targetCourse) { widget.style.display = 'none'; return; }
    widget.style.display = 'flex';

    const geo = found.geo;
    const dateMatch = text.match(/(\d{1,2})[월/]\s*(\d{1,2})[일]?/);
    let targetDateStr = null;
    if (dateMatch) {
        const year = new Date().getFullYear();
        targetDateStr = `${year}-${dateMatch[1].padStart(2, '0')}-${dateMatch[2].padStart(2, '0')}`;
    }

    const key = `${geo.lat},${geo.lon}|${targetDateStr || 'now'}|${targetCourse}`;
    const now = Date.now();
    if (weatherCache.key === key && now - weatherCache.at < WEATHER_TTL) {
        weatherText.innerHTML = weatherCache.html;
        return;
    }
    if (now < weatherBlockedUntil) {
        weatherText.textContent = "날씨 요청이 많아 잠시 후 다시 시도합니다.";
        return;
    }

    weatherText.textContent = `${targetCourse} 날씨 조회 중...`;
    try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current_weather=true&daily=weathercode,temperature_2m_max,temperature_2m_min&timezone=Asia/Seoul&forecast_days=16`;
        const res = await fetch(url);
        // 한도를 넘기면 429가 오는데, 본문이 JSON이라 그냥 두면 조용히 '확인중'에 멈춰 있었다.
        if (!res.ok) {
            if (res.status === 429) weatherBlockedUntil = Date.now() + WEATHER_COOLDOWN;
            weatherText.textContent = res.status === 429
                ? "날씨 요청이 많아 잠시 후 다시 시도합니다."
                : `날씨 정보를 불러오지 못했습니다. (${res.status})`;
            return;
        }
        const data = await res.json();

        let html = "";
        if (targetDateStr && data.daily && data.daily.time.includes(targetDateStr)) {
            const idx = data.daily.time.indexOf(targetDateStr);
            const info = weatherIcon(data.daily.weathercode[idx]);
            html = `<b>${targetCourse} (${dateMatch[1]}/${dateMatch[2]})</b> 일일예보: ${info.i} ${info.d}, ${data.daily.temperature_2m_min[idx]}°~${data.daily.temperature_2m_max[idx]}°`;
        } else if (data.current_weather) {
            const info = weatherIcon(data.current_weather.weathercode);
            html = `<b>${targetCourse}</b> 실시간: ${info.i} ${info.d}, ${data.current_weather.temperature}°C`;
        }

        if (!html) { weatherText.textContent = "날씨 정보를 불러오지 못했습니다."; return; }
        weatherCache = { key, html, at: Date.now() };
        weatherText.innerHTML = html;
    } catch (e) {
        weatherText.textContent = "날씨 정보를 불러오지 못했습니다.";
    }
}
