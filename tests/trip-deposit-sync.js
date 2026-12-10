// 실행: node tests/trip-deposit-sync.js
// 경비 상태 변경과 실제 입금 기록이 같은 장부 목표액·공유 요약에 반영되는지 검증한다.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const section = (name, start, end) => {
    const source = read(name), from = source.indexOf(start), to = source.indexOf(end, from);
    assert(from >= 0 && to > from, `${name}: ${start}`);
    return source.slice(from, to);
};
const clone = value => structuredClone(value);
const names = ['이관교', '김지명', '박승수', '김지수', '김지영', '신성호'];
const initial = {
    trips: [{ id: 'japan', paid: 232295, payer: '신성호' }],
    tripDeposits: { japan: { target: 732295, members: names.map((name, i) => ({
        id: String(i), name, entries: [{ id: `old${i}`, type: 'deposit', amount: i === 4 ? 1000000 : 732295, on: '2026-12-10' }]
    })) } }
};
let db = clone(initial), renders = 0;
const context = {
    structuredClone, console, Number, Object, Math, Symbol, crypto: require('crypto').webcrypto,
    appData: clone(initial), tripOpenId: 'japan', tripEditing: null, leagueReadReady: true, leagueReadVersion: 0,
    TRIP_DEPOSIT_DEFAULT: 500000, tripDepositSaving: false,
    document: { getElementById: () => null },
    costSummary: trip => ({ byStatus: { paid: { KRW: trip.paid } }, people: 6 }),
    tripBeingEdited: () => context.appData.trips[0],
    findTrip: id => context.appData.trips.find(trip => trip.id === id),
    tripDepositManager: () => true, kstToday: () => '2026-12-10',
    showToast() {}, saveState() {}, updateNewInfoIndicators() {}, calendarMaybeChanged() {},
    renderTripPage: () => { renders++; },
    updateLeaguePayload: async update => {
        const next = update(clone(db));
        if (!next) return null;
        db = clone(next);
        return clone(db);
    }
};
vm.createContext(context);
const run = code => vm.runInContext(code, context);
run(section('trip-travel.js', 'function tripTransferSummary(', 'function editTripCosts()'));
run(section('trip-deposits.js', 'function tripDepositLedger(', 'function tripDepositsHtml('));
run(section('trip-deposits.js', 'async function completeTripDeposit(', 'async function removeLastTripDeposit('));
run(read('trip-deposits.js').slice(read('trip-deposits.js').indexOf('async function writeTripDeposits(')));
run(section('trip.js', 'const TRIP_EDIT_CONFLICT', 'const dayFilled'));

(async () => {
    let share = context.tripDepositShareSnapshot(db.tripDeposits.japan, db.trips[0]);
    assert.equal(share.target, 732295);
    assert(share.members.every(m => m.due === 0));
    const staleShare = clone(share);

    const before = clone(context.appData.trips[0]), after = { ...before, paid: 532295 };
    assert.equal(await context.commitTripChange(before, after), true);
    assert.equal(db.tripDeposits.japan.target, 1032295);
    assert.equal(db.tripDepositShares.japan.members[0].due, 300000);
    assert.equal(db.tripDepositShares.japan.members[4].due, 32295);
    assert.equal(context.tripRefreshDepositShare(after, staleShare).members[4].due, 32295,
        '공유 링크의 이전 요약도 현재 경비로 재계산');
    let transfer = context.tripTransferSummary({ KRW: 532295 }, db.tripDepositShares.japan, 6, '신성호');
    assert.equal(transfer.remaining, 1232295);

    await context.completeTripDeposit('0');
    assert.equal(db.tripDeposits.japan.members[0].entries.at(-1).amount, 300000);
    assert.equal(db.tripDepositShares.japan.members[0].due, 0);
    assert.equal(context.tripTransferSummary({ KRW: 532295 }, db.tripDepositShares.japan, 6, '신성호').remaining, 932295);
    await context.completeTripDeposit('0');
    assert.equal(db.tripDeposits.japan.members[0].entries.length, 2, '완료를 반복해도 중복 입금 없음');

    for (let i = 1; i < names.length; i++) await context.completeTripDeposit(String(i));
    transfer = context.tripTransferSummary({ KRW: 532295 }, db.tripDepositShares.japan, 6, '신성호');
    assert.equal(transfer.remaining, 0);
    assert(db.tripDepositShares.japan.members.every(m => m.due === 0));
    assert(renders > 0);
    console.log('경비 → 입금 장부 → 공유 요약 → 완료 처리 동기화 통과');
})().catch(error => { console.error(error); process.exitCode = 1; });
