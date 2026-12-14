// node tests/japan-tour-awards.js
const assert = require('node:assert/strict');
const { awards, announce } = require('../japan-tour-events');
const roster = ['김지수', '신성호', '이관교', '김지영', '박승수', '김지명'];
const content = { rounds: {}, handicaps: [0, 40, 10, 20, 30, 5] };
const board = { roster, content, predictions: { 1: 76, 2: 76, 3: 82, 4: 88, 5: 87, 6: 86 } };
function round(totals) {
    const scores = totals.map((total, index) => {
        const holes = Array(18).fill(4);
        // 2번 참가자만 매일 버디 1개. 수기 합계가 남아 있어도 홀 기록을 우선한다.
        if (index === 1) holes[17] = 3;
        for (let h = 0; h < total - 72 + (index === 1 ? 1 : 0); h++) holes[h % 17]++;
        return { holes, birdies: 0 };
    });
    return { scores, pars: Array(18).fill(4), published: true };
}
content.rounds[1] = round([75, 76, 79, 84, 85, 96]);
content.rounds[2] = round([83, 79, 95, 96, 92, 85]);
content.rounds[3] = round([76, 85, 90, 91, 96, 99]);
assert.equal(announce(board), null);
content.rounds[4] = round([90, 85, 81, 79, 95, 98]);
content.rounds[4].published = false;
assert.equal(announce(board), null);
content.rounds[4].published = true;
assert.equal(awards(board).announced, false);
assert.equal(announce({ ...board, scans: [{ day: 4, status: '대기' }] }), null);
const { prizes, eligible } = awards(board);
assert.deepEqual(prizes.champion, { members: [0], value: 324 });
assert.deepEqual(prizes.cheerful, { members: [5], value: 378 });
assert.deepEqual(prizes.birdies, { members: [1], value: 4 });
assert.deepEqual(prizes.defense, { members: [0], value: 37 });
assert.deepEqual(prizes.prophet, { members: [1], value: 0 });
assert.deepEqual(prizes.couple, { members: [1, 5], value: 164 });
assert.deepEqual(eligible, ['이관교', '김지영', '박승수']);
assert.deepEqual(prizes.luck.members, []);

content.awardAnnouncement = announce(board);
const announced = awards(board);
assert.equal(announced.announced, true);
const lucky = announced.prizes.luck.members[0];
assert.ok(eligible.includes(roster[lucky]));
assert.equal(announced.prizes.luck.members.length, 1);
assert.equal(announce(board), null);
assert.deepEqual(awards(JSON.parse(JSON.stringify(board))), announced);

// 정정 후에도 미수상자만 추첨 대상이다.
const corrected = structuredClone(board);
corrected.content.rounds[4].scores[lucky].holes.fill(10);
assert.deepEqual(awards(corrected).prizes.cheerful.members, [lucky]);
assert.equal(awards(corrected).prizes.luck.members.length, 1);
assert.ok(!awards(corrected).prizes.luck.members.includes(lucky));

// 홀별 파 없이 입력한 날도 검증하고, 실제 개수가 없으면 발표를 보류한다.
const manual = structuredClone(board);
delete manual.content.awardAnnouncement;
delete manual.content.rounds[4].pars;
assert.deepEqual(awards(manual).missing, ['4']);
assert.equal(announce(manual), null);
manual.content.rounds[4].scores.forEach((row, i) => {
    row.parCount = [1, 3, 9, 11, 1, 1][i];
    row.birdies = i === 1 ? 1 : 0;
});
assert.deepEqual(awards(manual).prizes, prizes);

// 전원 공동 수상 시 행운상 대상자는 없다. 예측 누락과 버디 0개도 구분한다.
const tie = structuredClone(board);
tie.predictions = {};
for (const r of Object.values(tie.content.rounds)) r.scores.forEach(s => s.holes.fill(4));
const all = awards(tie);
assert.equal(all.prizes.champion.members.length, 6);
assert.equal(all.prizes.couple.members.length, 6);
assert.equal(all.prizes.defense.value, 72);
assert.deepEqual(all.prizes.birdies.members, []);
assert.deepEqual(all.prizes.prophet.members, []);
assert.deepEqual(all.prizes.luck.members, []);
console.log('일본 투어 시상 검증 통과');
