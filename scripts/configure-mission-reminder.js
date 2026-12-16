// 기존 푸시 키를 암호화된 서버 설정으로 연결한다. 비밀값은 출력하지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
function rulesFromApp() {
    const api = fs.readFileSync(path.join(root, 'api.js'), 'utf8');
    const roster = JSON.parse(api.match(/const golfers = (\[[^;]+\]);/)[1]);
    const ctx = vm.createContext({ golfers: roster });
    vm.runInContext(fs.readFileSync(path.join(root, 'mission.js'), 'utf8'), ctx);
    return JSON.parse(vm.runInContext('JSON.stringify({resetAt:MISSION_RESET_AT,roster:golfers,' +
        'definitions:Object.fromEntries(MISSION_DEFS.map(d=>[d.id,{who:!!d.who}]))})', ctx));
}
async function configure() {
    const { SUPABASE_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY } = process.env;
    const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    if (![SUPABASE_URL, SUPABASE_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY].every(Boolean))
        throw new Error('미션 알림 환경변수가 없습니다.');
    const configuredPublic = fs.readFileSync(path.join(root, 'api.js'), 'utf8').match(/const VAPID_PUBLIC_KEY = ['"]([^'"]+)/)[1];
    if (configuredPublic !== VAPID_PUBLIC_KEY) throw new Error('기존 푸시 공개키와 일치하지 않습니다.');
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/mission_reminder_configure', {
        method: 'POST', headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_KEY,
            'Content-Type': 'application/json' },
        body: JSON.stringify({ p_config: { supabaseUrl: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_KEY,
            vapidPublic: VAPID_PUBLIC_KEY, vapidPrivate: VAPID_PRIVATE_KEY, subject: 'mailto:seongho1203@gmail.com',
            rules: rulesFromApp() } })
    });
    if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        let detail = String(error.code || '') + ' ' + String(error.message || '');
        for (const secret of [SUPABASE_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY])
            detail = detail.split(secret).join('[비공개]');
        throw new Error('미션 알림 서버 설정 실패 (' + res.status + ') ' + detail.slice(0, 300));
    }
    if (await res.json() !== true) throw new Error('미션 알림 서버 설정 응답을 확인해 주세요.');
    const check = await fetch(SUPABASE_URL + '/functions/v1/mission-reminder', {
        method: 'POST', headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + SUPABASE_SERVICE_KEY,
            'Content-Type': 'application/json' }, body: JSON.stringify({ dryRun: true })
    });
    if (!check.ok) throw new Error('미션 알림 서버 확인 실패 (' + check.status + ')');
    console.log('미션 알림 설정 완료 · 실제 푸시 없이 확인', await check.json());
}
module.exports = { rulesFromApp };
if (require.main === module) configure().catch(err => { console.error(err.message); process.exitCode = 1; });
