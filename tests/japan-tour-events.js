// node tests/japan-tour-events.js
const assert = require('node:assert/strict');
const { results, prepare } = require('../japan-tour-events');
const roster = ['김지수', '신성호', '이관교', '김지영', '박승수', '김지명'];
function round(totals) {
    return { published: true, scores: totals.map(total => ({
        holes: Array.from({ length: 18 }, (_, i) => Math.floor(total / 18) + (i < total % 18 ? 1 : 0))
    })) };
}
const content = { rounds: {}, handicaps: [0, 32, 11, 5, 3, 6], lockPrediction: false };
const board = { roster, content, predictions: {1: 94, 2: 85, 3: 96, 4: 86, 5: 93} };
const report = () => results(board);
const names = row => row.members.map(i => roster[i]);
const winners = day => report().games[day].winners.map(names);

content.rounds[2] = round([92, 82, 89, 90, 84, 99]);
assert.equal(report().games[2], undefined);
content.rounds[1] = round([95, 84, 92, 90, 87, 98]);
content.rounds[1].published = false;
assert.deepEqual(report().pairs, []);
content.rounds[1].published = true;
prepare(content, 1);
assert.equal(content.lockPrediction, true);
assert.deepEqual(report().missing, ['김지명']);
assert.deepEqual(winners(1), [['김지수'], ['신성호']]); // ±1타
board.predictions[6] = 98;
assert.deepEqual(winners(1), [['김지명']]);
assert.deepEqual(report().pairs.map(names), [['신성호','김지명'], ['박승수','김지수'], ['이관교','김지영']]);
assert.deepEqual(report().games[2].rows.map(row => row.value), [176, 179, 181]);
assert.deepEqual(winners(2), [['박승수','김지수']]);
content.rounds[1].scores[2].holes[17] -= 2; // 87타 동점, 이관교의 후반이 더 낮음
content.rounds[1].scores[2].holes[16] -= 3;
assert.deepEqual(report().pairs.map(names), [['신성호','김지명'], ['이관교','김지수'], ['박승수','김지영']]);
assert.deepEqual(winners(2), [['박승수','김지영']]);

// 4일차는 다른 날의 스코어나 개인 핸디에 독립적이다.
const fourth = round([89, 93, 91, 88, 89, 93]);
const fourthOnly = () => results({roster, content: {rounds: {4: fourth}}}).games[4];
assert.deepEqual(fourthOnly().rows.map(r => [r.name, r.value]), [['여자팀', 270], ['남자팀', 273]]);
fourth.scores[0].holes[0] += 3;
assert.equal(fourthOnly().winners.length, 2);
fourth.scores[0].holes.pop();
assert.equal(fourthOnly(), undefined);

const par9 = [4,5,4,3,4,4,5,3,4];
prepare(content, 3);
const third = content.rounds[3] = round([96, 90, 126, 83, 90, 90]);
assert.equal(report().games[3], undefined);
third.pars = par9.concat(par9);
const { hidden } = report().games[3];
assert.equal(new Set(hidden).size, 12);
for (const start of [0, 9]) {
    const half = hidden.filter(i => i >= start && i < start + 9);
    assert.deepEqual(half.map(i => third.pars[i]).sort(), [3,4,4,4,4,5]);
}
third.scores[0].holes = third.pars.map((par, i) => par + (hidden.includes(i) ? (hidden.indexOf(i) < 8 ? 2 : 1) : 0));
for (const i of third.pars.keys()) {
    if (!hidden.includes(i) && third.scores[0].holes.reduce((a, b) => a + b, 0) < 96) third.scores[0].holes[i]++;
}
third.scores[1].holes = third.pars.map(p => p + 1);
third.scores[2].holes = third.pars.map(p => p + 3);
third.scores[3].holes = third.pars.slice();
third.scores[3].holes[hidden.find(i => third.pars[i] === 4)] = 15;
prepare(content, 3);
const scored = results(JSON.parse(JSON.stringify(board))).games[3];
assert.deepEqual(scored.hidden, hidden);
const player = i => scored.rows.find(row => row.members[0] === i);
assert.deepEqual([player(0).counted, player(0).handicap, player(0).value], [68, 24, 72]);
assert.equal(player(1).value, 75.6);
assert.equal(player(2).handicap, 36);
assert.deepEqual([player(3).total, player(3).counted, player(3).value], [83, 52, 78.2]);
assert.deepEqual(winners(3), [['김지수']]);
console.log('일본 투어 4일 경기 검증 통과');
