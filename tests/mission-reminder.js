// node tests/mission-reminder.js
// node tests/mission-reminder.js --sql > /tmp/mission-reminder-check.sql
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { rulesFromApp } = require('../scripts/configure-mission-reminder');
const root = path.join(__dirname, '..');
const rules = rulesFromApp();
const ctx = vm.createContext({ golfers: rules.roster });
vm.runInContext(fs.readFileSync(path.join(root, 'mission.js'), 'utf8'), ctx);
const person = rules.roster[0], other = rules.roster[1], at = rules.resetAt + 1000;
const cases = [];
function receipt(label, rec, extra = {}) {
    const p = { missions: { 17: { [person]: rec } }, ...extra };
    ctx.appData = p;
    cases.push({ label, p, expected: !!vm.runInContext('missionEntry(17, golfers[0])', ctx) });
}
receipt('미수령', null);
receipt('이전 초기화 기록', { at: rules.resetAt - 1, id: 'par3' });
receipt('레거시 수령', { at, id: 'par3' });
receipt('두 미션 수령', { at, ms: [{ id: 'par3' }, { id: 'tPar6', who: other }] });
receipt('해당 차수 초기화', { at, id: 'par3' }, { missionResets: { 17: at + 1 } });
receipt('초기화 취소', { at, id: 'par3' }, { missionResets: { 17: at + 1 }, missionRestores: { 17: at + 1 } });
receipt('다른 차수 초기화', { at, id: 'par3' }, { missionResets: { 18: at + 1 } });
receipt('없는 미션', { at, ms: [{ id: 'unknown' }] });
receipt('멤버 미션 대상 없음', { at, id: 'tPar6', who: '외부참가자' });
receipt('본인이 멤버 미션 대상', { at, id: 'tPar6', who: person });
receipt('다시 뽑은 미션', { at, ms: [{ id: 'unknown' }], re: { id: 'par3', i: 0 } });
receipt('다시 뽑기 기본 칸', { at, ms: [{ id: 'unknown' }], re: { id: 'par3', i: '1' } });
receipt('빈 미션 목록', { at, ms: [] });
receipt('객체 아닌 슬롯 제외', { at, ms: [null, false, { id: 'unknown' }], re: { id: 'par3', i: 0 } });
const schedule = { nextRoundNo: 17, nextRoundISO: '2026-12-28', nextRoundDate: '12월 28일 오후 1:07 JNJ골프리조트' };
const times = [
    ['1시간 전 직전', schedule, '2026-12-28T12:06:59+09:00', false],
    ['정확히 1시간 전', schedule, '2026-12-28T12:07:00+09:00', true],
    ['한국 시간과 UTC 일치', schedule, '2026-12-28T03:07:00Z', true],
    ['재시도 가능 시간', schedule, '2026-12-28T13:06:59+09:00', true],
    ['티타임 이후', schedule, '2026-12-28T13:07:00+09:00', false],
    ['시각 미입력', { ...schedule, nextRoundDate: '12월 28일 JNJ골프리조트' }, '2026-12-28T12:07:00+09:00', false],
    ['정오', { ...schedule, nextRoundDate: '12월 28일 오후 12:00 골프장' }, '2026-12-28T11:00:00+09:00', true],
    ['자정은 전날', { ...schedule, nextRoundDate: '12월 28일 오전 12:30 골프장' }, '2026-12-27T23:30:00+09:00', true],
    ['잘못된 시각', { ...schedule, nextRoundDate: '12월 28일 오후 15:07 골프장' }, '2026-12-28T12:07:00+09:00', false],
    ['잘못된 날짜', { ...schedule, nextRoundISO: '2026-02-30' }, '2026-12-28T12:07:00+09:00', false]
].map(([label, p, time, expected]) => ({ label, p, time, expected }));
function sqlLiteral(value) { return "'" + JSON.stringify(value).replace(/'/g, "''") + "'::jsonb"; }
if (process.argv.includes('--sql')) {
    process.stdout.write(`do $check$\ndeclare c record; rules jsonb := ${sqlLiteral(rules)};\nbegin\n` +
        `for c in select * from jsonb_to_recordset(${sqlLiteral(cases)}) as x(label text,p jsonb,expected boolean) loop\n` +
        `if mission_reminder.received(c.p,rules,'17','${person}') is distinct from c.expected then raise exception '미션 수령 판정 불일치 %',c.label; end if;\nend loop;\n` +
        `for c in select * from jsonb_to_recordset(${sqlLiteral(times)}) as x(label text,p jsonb,time text,expected boolean) loop\n` +
        `if mission_reminder.due(c.p,c.time::timestamptz) is distinct from c.expected then raise exception '알림 시각 판정 불일치 %',c.label; end if;\nend loop;\nend;\n$check$;\n` +
        "select '미션 수령 14건 · 티타임 경계 10건 검증 통과' as result;\n");
} else {
    (async () => {
        const key = 'header.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.test';
        let handler, jobs = [], calls = [], pushes = [], failures = {}, vapidCalls = 0;
        const sandbox = { Request, Response, Date, JSON, atob, console: { error() {} },
            Deno: { env: { get: name => name === 'SUPABASE_URL' ? 'https://test.invalid' : key }, serve: fn => { handler = fn; } },
            webpush: { setVapidDetails() { vapidCalls++; }, async sendNotification(sub, body, options) {
                assert.ok(options.TTL > 0 && options.TTL <= 3600);
                if (failures[sub.endpoint]) throw { statusCode: failures[sub.endpoint] };
                pushes.push({ sub, body: JSON.parse(body) });
            } },
            async fetch(url, options) {
                assert.equal(options.headers.Authorization, 'Bearer ' + key);
                const name = url.split('/').at(-1), body = JSON.parse(options.body);
                calls.push({ name, body });
                return Response.json(name === 'mission_reminder_jobs'
                    ? { jobs, vapidPublic: 'test-public', vapidPrivate: 'test-private', subject: 'mailto:test@example.com' } : true);
            }
        };
        vm.runInNewContext(fs.readFileSync(path.join(root, 'supabase/functions/mission-reminder/index.ts'), 'utf8')
            .replace(/^import webpush[^\n]+\n/m, ''), sandbox);
        const invoke = (body = {}, auth = key, method = 'POST') => handler(new Request('https://test.invalid', {
            method, headers: { Authorization: 'Bearer ' + auth, 'Content-Type': 'application/json' },
            ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) }));
        assert.equal((await invoke({}, 'anon')).status, 401);
        assert.equal((await invoke({}, key, 'GET')).status, 405);
        assert.equal(calls.length, 0);
        jobs = rules.roster.map((name, i) => ({ name, endpoint: 'device-' + i, p256dh: 'p', auth: 'a', lease: 'lease-' + i,
            round: 17, tee: new Date(Date.now() + 1800000).toISOString(), schedule: schedule.nextRoundDate }));
        const dry = await invoke({ dryRun: true });
        assert.deepEqual(await dry.json(), { dryRun: true, eligibleDevices: 4 });
        assert.equal(pushes.length, 0);
        assert.equal(calls.length, 1);
        assert.equal(calls[0].body.p_dry_run, true);
        calls = [];
        failures = { 'device-2': 410, 'device-3': 503 };
        const sent = await invoke();
        assert.deepEqual(await sent.json(), { sent: 2, failed: 1 });
        assert.deepEqual(calls.filter(c => c.name === 'mission_reminder_finish').map(c => c.body.p_status), ['sent', 'sent', 'expired', 'retry']);
        assert.deepEqual(pushes.map(p => p.sub.endpoint), ['device-0', 'device-1']);
        assert.ok(pushes.every(p => p.body.title.includes('미션') && p.body.body.includes('17차') && p.body.tag === 'mission-17'));
        assert.equal(vapidCalls, 1);
        calls = []; jobs = [];
        assert.deepEqual(await (await invoke()).json(), { sent: 0, failed: 0 });
        assert.equal(calls.length, 1);
        assert.equal(vapidCalls, 1);
        console.log('미션 알림 인증 · 대상별 발송 · 확인 실행 · 실패 재시도 검증 통과');
    })().catch(err => { console.error(err); process.exitCode = 1; });
}
