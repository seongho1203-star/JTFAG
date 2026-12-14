// 일본 투어의 경기 결과는 공개된 18홀 기록에서 계산한다. 인덱스는 참가 명단 기준이며
// 예상 타수만 기존 API의 1번부터 시작하는 참가 번호를 사용한다.
const TourEvents = (() => {
    const sum = values => values.reduce((a, b) => a + b, 0);
    const gross = row => sum(row.holes);
    const validHoles = (values, low, high) => Array.isArray(values) && values.length === 18 &&
        values.every(n => Number.isInteger(n) && n >= low && n <= high);
    const validPrediction = n => Number.isInteger(n) && n >= 18 && n <= 300;

    function complete(round, count) {
        return round?.published === true && count === 6 && Array.isArray(round.scores) &&
            round.scores.length === count && round.scores.every(s => validHoles(s?.holes, 1, 30));
    }

    // 등록 순서가 바뀌어도 대회 참가자의 이름으로 팀을 정한다.
    function teams(roster) {
        const indices = names => names.map(name => roster.findIndex(r => r.trim() === name));
        const men = indices(['이관교', '박승수', '신성호']);
        const women = indices(['김지수', '김지명', '김지영']);
        return [...men, ...women].includes(-1) ? null : { men, women };
    }

    // 순위가 겹칠 수 없는 2일차 팀 편성에만 카운트백을 적용한다.
    function couples(first, groups) {
        const { scores } = first;
        const compare = (a, b) => {
            for (const n of [18, 9, 6, 3, 1]) {
                const diff = sum(scores[a].holes.slice(-n)) - sum(scores[b].holes.slice(-n));
                if (diff) return diff;
            }
            return a - b;
        };
        const men = [...groups.men].sort(compare);
        const women = [...groups.women].sort(compare);
        return men.map((man, i) => ({ members: [man, women[2 - i]], ranks: [i + 1, 3 - i] }));
    }

    // 전·후반 각각 9홀 중 3홀을 제외한 조합. 파3 1개, 파4 4개, 파5 1개를 우선한다.
    function halfOptions(pars, start) {
        const holes = Array.from({length: 9}, (_, i) => i + start);
        const options = [];
        for (let a = 0; a < 7; a++) {
            for (let b = a + 1; b < 8; b++) {
                for (let c = b + 1; c < 9; c++) {
                    const selected = holes.filter((_, i) => i !== a && i !== b && i !== c);
                    const values = selected.map(i => pars[i]);
                    const par = sum(values);
                    const standard = values.sort().join('') === '344445';
                    options.push({ selected, par, preference: standard ? 2 : par === 24 ? 1 : 0 });
                }
            }
        }
        return options;
    }

    // 한 번 저장한 추첨값을 전 기기와 정정 기록에 공통 적용한다. 타수는 추첨에 사용하지 않는다.
    function hiddenHoles(pars, seed) {
        if (!validHoles(pars, 3, 6)) return null;
        const front = halfOptions(pars, 0);
        const back = halfOptions(pars, 9);
        const choices = [];
        let best = -1;
        for (const a of front) {
            for (const b of back) {
                if (a.par + b.par !== 48) continue;
                const preference = a.preference + b.preference;
                if (preference < best) continue;
                if (preference > best) choices.length = 0;
                best = preference;
                choices.push([a, b]);
            }
        }
        if (!choices.length) return null;
        const [out, inn] = choices[seed % choices.length];
        return out.selected.concat(inn.selected);
    }

    function peoria(round, hidden) {
        const par = sum(round.pars);
        return round.scores.map((row, i) => {
            const total = gross(row);
            const counted = sum(hidden.map(h => Math.min(row.holes[h], round.pars[h] * 2)));
            // 0.1타 단위 정수로 계산해 같은 네트 타수의 부동 소수점 오차를 없앤다.
            const tenths = Math.min(360, Math.max(0, counted * 12 - par * 8));
            return { members: [i], total, counted, handicap: tenths / 10, value: (total * 10 - tenths) / 10 };
        });
    }

    function ranked(entries) {
        const rows = entries.slice().sort((a, b) => a.value - b.value);
        return { rows, winners: rows.filter(row => row.value === rows[0].value) };
    }

    function results({ roster, predictions = {}, content }) {
        const rounds = {};
        for (let day = 1; day <= 4; day++) {
            const r = content.rounds[day];
            if (complete(r, roster.length)) rounds[day] = r;
        }
        const games = {};
        const predictionsByPlayer = roster.map((_, i) => predictions[i + 1]);
        const missing = roster.filter((_, i) => !validPrediction(predictionsByPlayer[i]));
        if (rounds[1]) {
            const entries = rounds[1].scores.map((score, i) => {
                const total = gross(score), guess = predictionsByPlayer[i];
                return { members: [i], total, guess, value: Math.abs(total - guess) };
            });
            games[1] = ranked(entries.filter(row => validPrediction(row.guess)));
        }
        const groups = teams(roster);
        const pairs = groups && rounds[1] ? couples(rounds[1], groups) : [];
        const match = (day, teams) => {
            if (!rounds[day] || !teams.length) return;
            games[day] = ranked(teams.map(team => {
                const strokes = team.members.map(i => gross(rounds[day].scores[i]));
                return { ...team, strokes, value: sum(strokes) };
            }));
        };
        match(2, pairs);
        const sides = groups ? [{ name: '남자팀', members: groups.men }, { name: '여자팀', members: groups.women }] : [];
        match(4, sides);
        if (rounds[3]) {
            const hidden = hiddenHoles(rounds[3].pars, content.peoriaSeed ?? 0);
            if (hidden) games[3] = { ...ranked(peoria(rounds[3], hidden)), hidden };
        }
        return { rounds, games, missing, pairs, sides };
    }

    // 사진 판독은 해당 라운드 전체를 교체하므로 공통 추첨값은 라운드 밖에 둔다.
    function prepare(content, day) {
        if (day === 1) content.lockPrediction = true;
        if (day === 3 && content.peoriaSeed == null) {
            content.peoriaSeed = content.rounds[3]?.published ? 0 : crypto.getRandomValues(new Uint32Array(1))[0];
        }
    }

    // 사진 판독과 직접 입력 모두 홀별 파가 있으면 원본 타수로 다시 집계한다.
    function marks(score, pars) {
        if (!validHoles(pars, 3, 6)) return { birdies: score.birdies, parCount: score.parCount };
        return {
            birdies: score.holes.filter((n, i) => n === pars[i] - 1).length,
            parCount: score.holes.filter((n, i) => n === pars[i]).length
        };
    }

    function awards(board, state = results(board)) {
        const { roster, content, scans = [] } = board;
        const { rounds, games } = state;
        const days = Object.keys(rounds);
        const missing = days.filter(day => rounds[day].scores.some(score => {
            const { birdies, parCount } = marks(score, rounds[day].pars);
            return !Number.isInteger(birdies) || !Number.isInteger(parCount) ||
                birdies < 0 || parCount < 0 || birdies + parCount > 18;
        }));
        const pending = scans.some(s => s.status === '대기');
        const complete = days.length === 4 && !missing.length && !!games[2];
        const announcement = content.awardAnnouncement;
        const announced = complete && Array.isArray(announcement?.drawOrder);
        const status = { days: days.length, missing, pending, announced, ready: complete && !pending };
        if (!complete) return status;

        const totals = roster.map((_, index) => {
            let strokes = 0, birdies = 0, pars = 0;
            for (const round of Object.values(rounds)) {
                const score = round.scores[index];
                const counts = marks(score, round.pars);
                strokes += gross(score);
                birdies += counts.birdies;
                pars += counts.parCount;
            }
            return { index, strokes, birdies, pars };
        });
        function best(field, select) {
            const value = select(...totals.map(p => p[field]));
            // 버디나 파가 한 개도 없으면 전원을 수상자로 간주하지 않는다.
            const members = totals.filter(p => value > 0 && p[field] === value).map(p => p.index);
            return { members, value };
        }
        const daily = day => ({
            members: games[day].winners.flatMap(w => w.members),
            value: games[day].winners[0]?.value
        });
        const prizes = {
            champion: best('strokes', Math.min),
            birdies: best('birdies', Math.max),
            defense: best('pars', Math.max),
            prophet: daily(1),
            couple: daily(2),
            cheerful: best('strokes', Math.max)
        };
        const recipients = new Set(Object.values(prizes).flatMap(p => p.members));
        const eligible = roster.filter((_, i) => !recipients.has(i));
        const lucky = announced && announcement.drawOrder.find(name => eligible.includes(name));
        prizes.luck = { members: lucky ? [roster.indexOf(lucky)] : [] };
        return { ...status, prizes, eligible };
    }

    // 최초 발표 때만 무작위 순서를 저장한다. 정정 후에도 기존 당첨자가
    // 미수상자이면 유지하고, 다른 상을 받게 된 경우에만 다음 후보로 넘어간다.
    function announce(board) {
        const { ready, announced, eligible } = awards(board);
        if (announced || !ready) return null;
        const drawOrder = board.roster.slice();
        for (let i = drawOrder.length - 1; i > 0; i--) {
            const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
            [drawOrder[i], drawOrder[j]] = [drawOrder[j], drawOrder[i]];
        }
        const first = drawOrder.findIndex(name => eligible.includes(name));
        if (first > 0) drawOrder.unshift(...drawOrder.splice(first, 1));
        return { drawOrder };
    }

    return { results, prepare, hiddenHoles, validHoles, gross, marks, awards, announce };
})();

if (typeof module !== 'undefined') module.exports = TourEvents;
