// 일본 투어 전용: 전·후반 9홀 사진 두 장을 독립적으로 두 번 판독하여 검산한다.
const { fetchImage, readHalf } = require('./read-scorecard');
const { SUPABASE_URL, SUPABASE_SERVICE_KEY, DRY_RUN } = process.env;
const headers = { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
    'Content-Type': 'application/json' };
const aliases = new Map([
    ['SHINSEONGHO', '신성호'], ['KIMJIYOUNGG', '김지영'], ['KIMJIYOUNG', '김지영'],
    ['LEEKWANKYO', '이관교'], ['KIMJIMYUNG', '김지명'], ['KIMJISU', '김지수'],
    ['PARKSEUNGSU', '박승수']
]);
const normalize = name => String(name || '').toUpperCase().replace(/[^A-Z가-힣]/g, '');
function validateHalf(read, roster) {
    if (![1, 10].includes(read.firstHole) || read.par?.length !== 9 ||
        read.par.some(n => !Number.isInteger(n) || n < 3 || n > 6)) throw new Error('홀 번호 또는 파 9개를 확인할 수 없습니다.');
    if (!Number.isInteger(read.playerCount) || read.playerCount < 1 || read.playerCount > 6 ||
        read.players?.length !== read.playerCount) throw new Error('점수 화면의 참가자 행을 확인할 수 없습니다.');
    const scores = {};
    for (const p of read.players) {
        const key = normalize(p.name);
        const name = aliases.get(key) || roster.find(n => n === key);
        if (!name || !roster.includes(name) || scores[name]) throw new Error(`이름을 식별할 수 없습니다: ${p.name}`);
        if (p.strokes?.length !== 9 || p.strokes.some(n => !Number.isInteger(n) || n < 1 || n > 15))
            throw new Error(`${name}의 9홀 실제 타수를 확인할 수 없습니다.`);
        scores[name] = p.strokes;
    }
    return { firstHole: read.firstHole, par: read.par, scores };
}
async function checked(image, roster) {
    const a = validateHalf(await readHalf(image), roster);
    const b = validateHalf(await readHalf(image), roster);
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('동일한 사진의 두 판독 결과가 다릅니다. 더 선명한 사진으로 재등록해 주세요.');
    return a;
}
async function rpc(name, body = {}) {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/travel_tour_${name}`, {
        method: 'POST', headers, body: JSON.stringify(body)
    });
    if (!r.ok) throw new Error(`${name}: ${r.status} ${await r.text()}`);
    return r.json();
}
async function run() {
    const jobs = await rpc('scan_jobs');
    for (const job of jobs) {
        try {
            const urls = [job.front, job.back, ...(job.front2 ? [job.front2, job.back2] : [])];
            const halves = await Promise.all(urls.map(async url => checked(await fetchImage(url), job.roster)));
            const grouped = { 1: [], 10: [] };
            halves.forEach(half => grouped[half.firstHole].push(half));
            if (grouped[1].length !== grouped[10].length) throw new Error('전반·후반 사진의 조 구성이 다릅니다.');
            function merge(list, label) {
                const par = list[0].par;
                const scores = {};
                for (const half of list) {
                    if (JSON.stringify(half.par) !== JSON.stringify(par)) throw new Error(`${label} 사진의 파가 서로 다릅니다.`);
                    for (const [name, strokes] of Object.entries(half.scores)) {
                        if (scores[name]) throw new Error(`${label}에 ${name}의 기록이 중복됩니다.`);
                        scores[name] = strokes;
                    }
                }
                const missing = job.roster.filter(name => !scores[name]);
                if (missing.length) throw new Error(`${label}에서 ${missing.join('·')}의 점수를 찾을 수 없습니다. 2조 사진을 추가해 주세요.`);
                return { par, scores };
            }
            const front = merge(grouped[1], '전반'), back = merge(grouped[10], '후반');
            const pars = [...front.par, ...back.par];
            const parSum = pars.reduce((sum, n) => sum + n, 0);
            if (parSum < 66 || parSum > 76) throw new Error(`파 합계 ${parSum}을 확인해 주세요.`);
            const scores = job.roster.map(name => {
                const holes = [...front.scores[name], ...back.scores[name]];
                const gross = holes.reduce((sum, n) => sum + n, 0);
                if (gross < 50 || gross > 160) throw new Error(`${name} ${gross}타를 확인해 주세요.`);
                return { holes, birdies: holes.filter((n, i) => n === pars[i] - 1).length };
            });
            const note = job.roster.map((name, i) => `${name} ${scores[i].holes.reduce((x, y) => x + y, 0)}타`).join(' · ');
            console.log(job.day + '일차: ' + note);
            if (!DRY_RUN) await rpc('scan_complete', { p_id: job.id, p_status: '완료', p_note: note,
                p_result: { pars, scores } });
        } catch (err) {
            console.error(job.day + '일차:', err.message);
            if (!DRY_RUN) await rpc('scan_complete', { p_id: job.id, p_status: '실패', p_note: err.message.slice(0, 500) });
        }
    }
}
if (require.main === module) run().catch(err => { console.error(err); process.exit(1); });
module.exports = { validateHalf };
