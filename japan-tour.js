const SUPABASE_URL = 'https://xhulylksiexhtifyrokp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhodWx5bGtzaWV4aHRpZnlyb2twIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwODM0MTIsImV4cCI6MjEwMTY1OTQxMn0.gm2uMhOopFg1ZkAiFL-E_ZUB6jGi0Pwyj6fSvAuSmPg';

const $ = id => document.getElementById(id);
const url = new URL(location.href);
const fragment = new URLSearchParams(url.hash.slice(1));
let joinKey = fragment.get('join') || '';
if (url.searchParams.has('mode') || fragment.has('owner')) {
    url.searchParams.delete('mode');
    url.hash = new URLSearchParams({ join: joinKey }).toString();
    history.replaceState(null, '', url);
}
let ownerKey, operatorOpen = false;
const playerStorage = 'japan-tour-player:' + joinKey;
let player = Number(localStorage.getItem(playerStorage));
let board, admin, view = 'schedule';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
const won = value => Number(value).toLocaleString('ko-KR') + '원';
const number = value => value.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
const title = value => '<h2>' + escape(value) + '</h2>';
const card = inner => '<section class="card">' + inner + '</section>';
const line = (value, cls = 'muted') => value ? '<p class="' + cls + '">' + escape(value) + '</p>' : '';
const detailRow = (name, value) => value ? '<div class="detail-row"><dt>' + name + '</dt><dd class="pre">' +
    escape(value) + '</dd></div>' : '';
const label = (value, input) => '<label>' + value + input + '</label>';
const input = (name, value, attrs = '') =>
    '<input name="' + name + '" value="' + escape(value) + '" ' + attrs + '>';
const textarea = (name, value, rows = 3) =>
    '<textarea name="' + name + '" rows="' + rows + '" maxlength="1500">' + escape(value) + '</textarea>';
const table = (headers, rows) => '<div class="table-scroll"><table><thead><tr>' +
    headers.map(h => '<th scope="col">' + escape(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map(row => '<tr>' + row.map((v, i) => i ? '<td>' + escape(v) + '</td>' :
        '<th scope="row">' + escape(v) + '</th>').join('') + '</tr>').join('') + '</tbody></table></div>';

async function rpc(action, args = {}) {
    const res = await fetch(SUPABASE_URL + '/rest/v1/rpc/travel_tour_' + action, {
        method: 'POST', cache: 'no-store',
        headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_join: joinKey, ...args })
    });
    if (!res.ok) throw new Error('요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    return res.json();
}

function status(text = '', error = false) {
    $('status').textContent = text;
    $('status').classList.toggle('error', error);
}

function render() {
    const trip = board?.trip;
    const shared = trip ? tripSharePayload(trip, tripRefreshDepositShare(trip, board?.deposits)) : null;
    const days = shared?.days || [];
    if (days.length) {
        const first = days[0].date, last = days[days.length - 1].date;
        $('headline').textContent = shared.title;
        $('departure').dateTime = first;
        $('return-date').dateTime = last;
        $('departure').textContent = isoLabel(first);
        $('return-date').textContent = isoLabel(last);
    }
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
    const daysLeft = (Date.parse($('departure').dateTime) - Date.parse(today)) / 86400000;
    $('countdown').textContent = daysLeft > 0 ? 'D-' + daysLeft : today <= $('return-date').dateTime ? '여행 중' : '여행 종료';
    $('countdown').setAttribute('aria-label', daysLeft > 0 ? '출발까지 ' + daysLeft + '일' : $('countdown').textContent);
    $('tour-meta').hidden = !board;
    if (board) $('tour-meta').textContent = days.length + '일 일정 · ' + board.roster.length + '명 참가';
    const entered = player > 0 && player <= board.roster.length;
    $('join').hidden = entered;
    $('tabs').hidden = !entered;
    $('profile').hidden = !entered;
    $('gear').hidden = !entered;
    $('profile').textContent = entered ? board.roster[player - 1] + ' 변경' : '';
    $('operator').hidden = !entered || !operatorOpen;
    $('pin-form').hidden = !!admin;
    $('operator-content').hidden = !admin;
    if (admin && operatorOpen) $('operator-content').innerHTML = manage();
    if (!entered) {
        const selected = $('player').querySelector(':checked')?.value;
        $('player').innerHTML = board.roster.map((name, i) =>
            '<label><input type="radio" name="player" value="' + (i + 1) + '" required' +
            (String(i + 1) === selected ? ' checked' : '') + '><span>' + escape(name) + '</span></label>'
        ).join('');
        $('view').innerHTML = '';
        return;
    }
    $('tabs').querySelectorAll('[data-view]').forEach(button =>
        button.setAttribute('aria-pressed', String(button.dataset.view === view)));
    const panel = $('view');
    const scheduleState = Array.from(panel.querySelectorAll('.day-item'), el => el.open);
    const eventState = Array.from(panel.querySelectorAll('.event-card'), el => el.open);
    const holeState = Array.from(panel.querySelectorAll('.hole-scores'), el => el.open);
    panel.innerHTML = view === 'competition' ? competition() : schedule(shared);
    if (scheduleState.length) {
        panel.querySelectorAll('.day-item').forEach((el, i) => { el.open = scheduleState[i]; });
    }
    if (eventState.length) {
        panel.querySelectorAll('.event-card').forEach((el, i) => { el.open = eventState[i]; });
        panel.querySelectorAll('.hole-scores').forEach((el, i) => { el.open = holeState[i]; });
    }
}

function schedule(shared) {
    if (!shared) return card(title('여행 정보를 찾을 수 없습니다') + line('JTFAG에서 이 여행을 확인해 주세요.'));
    const sourceDays = new Map(tripDays(board.trip).map(day => [day.date, day]));
    const ratingRows = [];
    const days = shared.days.map((d, i) => {
        const source = sourceDays.get(d.date) || d;
        const rating = d.golf && d.course ? tripGoraRating(source) : 0;
        if (d.golf && d.course) ratingRows.push({ source, index: i });
        const course = d.golf ? d.course || '골프장 미정' : '라운드 없음';
        const body = (d.golf ? detailRow('티오프', d.tee || '미정') + detailRow('그린피 · 1인', d.greenFee) +
            detailRow('페어웨이', d.fairway === 'yes' ? '이용' : d.fairway === 'no' ? '미이용' : '') +
            detailRow('점심', d.lunch === 'yes' ? '포함' : d.lunch === 'no' ? '불포함' : '') +
            detailRow('조편성', d.groups) : '') +
            detailRow('지역', d.area) + detailRow('숙소', d.stay) +
            detailRow('조식', d.bf === 'yes' ? '포함' : d.bf === 'no' ? '불포함' : '') +
            detailRow('메모', d.memo);
        const map = d.golf && d.course ? '<a class="map-link" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&amp;query=' +
            encodeURIComponent(d.course) + '">골프장 위치 보기</a>' : '';
        return '<li class="timeline-item"><span class="day-number" aria-hidden="true">' + (i + 1) + '</span>' +
            '<details class="day-item"' + (i === 0 ? ' open' : '') + '>' +
            '<summary><span class="day-heading"><span class="day-date">' + escape(isoLabel(d.date)) +
            (d.area ? ' · ' + escape(d.area) : '') + '</span>' +
            '<strong>' + escape(course) + '</strong>' +
            (d.golf && d.course ? '<span class="gora-rating" data-rating-day="' + i + '"' + (rating ? '' : ' hidden') +
                '>' + (rating ? 'GORA ★ ' + rating.toFixed(1) : '') + '</span>' : '') +
            '<span class="day-tee">' + escape(d.golf ? d.tee ? '티오프 ' + d.tee : '티오프 미정' : '라운드 없음') +
            '</span></span></summary>' +
            '<dl class="day-detail">' + (body || detailRow('일정', '세부 일정 미정')) + '</dl>' + map + '</details></li>';
    }).join('');
    const t = shared.travel || {};
    const transport = [
        detailRow('출발편', [t.flightOut, t.flightOutTime].filter(Boolean).join(' · ')),
        detailRow('항공 예약번호', t.flightRef),
        detailRow('복귀편', [t.flightBack, t.flightBackTime].filter(Boolean).join(' · ')),
        detailRow('수하물', t.bag),
        detailRow('렌터카', t.car === 'yes' ? [t.carCo, t.carModel].filter(Boolean).join(' · ') || '사용' : t.car === 'no' ? '미사용' : ''),
        detailRow('인수 장소', t.carPick), detailRow('반납 장소', t.carDrop),
        detailRow('보험', t.carIns === 'yes' ? '가입' : t.carIns === 'no' ? '미가입' : ''),
        detailRow('렌터카 예약번호', t.carRef)
    ].join('');
    const transfer = shared.budget?.transfer;
    const pay = transfer ? transfer.remaining
        ? detailRow('동반자 미입금 합계', won(transfer.remaining)) +
            transfer.members.filter(m => m.name !== shared.payer && m.due).map(m => detailRow(m.name, won(m.due))).join('') +
            detailRow('총무', shared.payer) + detailRow('입금 계좌', shared.account)
        : detailRow('송금 상태', '동반자 전원 입금 완료')
        : detailRow('1인 송금 기준', shared.budget?.toSend) + detailRow('총무', shared.payer) + detailRow('입금 계좌', shared.account);
    const pack = shared.pack?.length ? card(title('준비물') + '<div class="tags">' +
        shared.pack.map(item => '<span>' + escape(item) + '</span>').join('') + '</div>') : '';
    requestAnimationFrame(() => {
        const paint = () => ratingRows.forEach(({ source, index }) => {
            const badge = $('view').querySelector('[data-rating-day="' + index + '"]');
            const value = tripGoraRating(source);
            if (badge && value) {
                badge.textContent = 'GORA ★ ' + value.toFixed(1);
                badge.setAttribute('aria-label', '라쿠텐 GORA 평점 5점 만점에 ' + value.toFixed(1) + '점');
                badge.hidden = false;
            }
        });
        loadTripGoraRatings(ratingRows.map(row => row.source), paint);
    });
    return card('<div class="card-heading">' + title('날짜별 일정') + '<span>날짜를 누르면 펼쳐집니다</span></div>' +
        '<ol class="timeline">' + days + '</ol>') +
        (transport ? card(title('이동 · 렌터카') + '<dl class="budget-stats">' + transport + '</dl>') : '') +
        tripBudgetCards(shared.budget) + depositCard(tripRefreshDepositShare(board.trip, board.deposits)) +
        (pay ? card(title('송금 안내') + '<dl class="budget-stats">' + pay + '</dl>' +
            (shared.account && (!transfer || transfer.remaining) ? '<button type="button" data-action="copy-account">계좌 복사</button>' : '')) : '') +
        pack + (shared.memo ? card(title('공통 메모') + line(shared.memo, 'pre muted')) : '');
}

function tripBudgetCards(budget) {
    if (!budget) return '';
    const items = (budget.items || []).map(item => {
        const receipts = tripReceiptPaths(item.receipts, TRIP_RECEIPT_LIMIT * 2);
        const links = receipts.map((path, i) => '<a target="_blank" rel="noopener noreferrer" href="' +
            tripReceiptUrl(path) + '">영수증' + (receipts.length > 1 ? ' ' + (i + 1) : '') + ' 보기</a>').join(' ');
        return '<li><div><strong>' + escape(item.name) + '</strong><small>' + escape(item.status) +
            '</small>' + links + '</div><b>' + escape(item.amount) + '</b></li>';
    }).join('');
    const summary = card(title('여행 경비') + '<div class="amount-summary"><span>1인 예상 총액</span><strong>' +
        escape(budget.perPerson) + '</strong></div>' + line(budget.people + '명 기준'));
    const x = budget.exchange;
    const exchange = x ? card(title('환전 금액') + '<div class="amount-summary"><span>추가 환전 · 일행 전체</span><strong>' +
        escape(x.remaining || '추가 환전 없음') + '</strong></div><dl class="budget-stats">' +
        detailRow('추가 환전 · 1인 원화', x.perPersonWon) +
        (x.remaining && !x.perPersonWon ? line('환율 입력 시 1인당 원화 표시') : '') +
        detailRow('예상 전체', x.total + (x.perPerson ? ' · 1인 ' + x.perPerson : '')) +
        detailRow('사전 환전', x.exchanged) + '</dl>') : '';
    return summary + exchange + (items ? card(title('경비 내역 · 1인 기준') +
        '<ul class="budget-items">' + items + '</ul>') : '');
}

function depositCard(deposits) {
    if (!Array.isArray(deposits?.members) || !deposits.members.length) return '';
    const members = deposits.members;
    const completed = members.filter(m => !m.due).length;
    const rows = members.map(m => {
        const state = completed === members.length ? '' : m.due ? m.received ? '일부 입금' : '미입금' : '납부 완료';
        const adjustment = [m.used && '경비 차감 ' + won(m.used), m.refunded && '환급 ' + won(m.refunded)].filter(Boolean);
        return '<tr><th scope="row">' + escape(m.name) + (state ? '<small class="deposit-state">' + state + '</small>' : '') +
            '</th><td>' + won(m.received) + '</td><td>' + won(m.due) + '</td><td>' + won(m.extra) + '</td></tr>' +
            (adjustment.length ? '<tr class="deposit-adjustment"><td colspan="4">' + escape(m.name + ' · ' + adjustment.join(' · ')) + '</td></tr>' : '');
    }).join('');
    const sum = key => members.reduce((total, m) => total + Number(m[key] || 0), 0);
    const total = '<tr class="deposit-total"><th scope="row">합계</th><td>' + won(sum('received')) +
        '</td><td>' + won(sum('due')) + '</td><td>' + won(sum('extra')) + '</td></tr>';
    return card(title('여행 입금 현황') + line('1인 필요액 ' + won(deposits.target) +
        ' · ' + members.length + '명 중 ' + completed + '명 납부 완료') +
        '<div class="table-scroll"><table class="deposit-table"><thead><tr><th scope="col">동반자</th>' +
        '<th scope="col">누적 입금</th><th scope="col">미입금</th><th scope="col">선입금 잔액</th></tr></thead><tbody>' +
        rows + '</tbody><tfoot>' + total + '</tfoot></table></div>');
}

const eventNames = ['골프 예언가', '행운의 3홀', '랜덤 커플 대항전', '최후의 챔피언'];
const eventRules = [
    '1일차 실제 타수와 예상 타수의 차이가 가장 작은 사람이 우승합니다.',
    '추첨한 3개 홀의 합산 타수에 개인 핸디의 3/18을 반영합니다.',
    '추첨으로 정한 두 사람의 핸디 적용 타수를 합산합니다.',
    '4일차 타수에서 본인의 1~3일차 평균 타수를 뺀 값이 가장 낮은 사람이 우승합니다.'
];
const scoreSum = row => row.holes.reduce((sum, strokes) => sum + strokes, 0);
const playerName = index => board.roster[index];
const minimum = (scores, renderEntry) => {
    if (!scores.length) return '';
    const best = Math.min(...scores.map(s => s[1]));
    return scores.filter(s => Math.abs(s[1] - best) < 1e-8).map(s => renderEntry(s[0])).join(' · ');
};

function eventWinner(day, rounds, handicaps, predictions) {
    const round = rounds[day + 1];
    if (!round) return '';
    const golfers = round.scores.map((_, i) => i);
    const totals = round.scores.map(scoreSum);
    if (day === 0) return minimum(golfers.filter(i => predictions[i + 1] != null).map(i =>
        [i, Math.abs(totals[i] - predictions[i + 1])]), playerName);
    if (day === 1 && round.draw.length === 3 && handicaps.every(v => v != null)) {
        return minimum(golfers.map(i => [i, round.draw.reduce(
            (sum, hole) => sum + round.scores[i].holes[hole - 1], 0) - handicaps[i] / 6]), playerName);
    }
    if (day === 2 && round.pairs.length === 3 && handicaps.every(v => v != null)) {
        return minimum(round.pairs.map(pair => [pair, pair.reduce(
            (sum, i) => sum + totals[i] - handicaps[i], 0)]), pair => pair.map(playerName).join(' · '));
    }
    if (day === 3 && [1, 2, 3].every(i => rounds[i])) {
        return minimum(golfers.map(i => [i, Math.round((totals[i] * 3 -
            [1, 2, 3].reduce((sum, d) => sum + scoreSum(rounds[d].scores[i]), 0)))]), playerName);
    }
    return '';
}

function standings(rounds, handicaps) {
    const players = handicaps.map((_, i) => ({ i, points: 0, birdies: 0 }));
    for (const round of Object.values(rounds)) {
        const nets = round.scores.map((row, i) => scoreSum(row) - handicaps[i]);
        players.forEach(({ i }) => {
            const better = nets.filter(n => n < nets[i]).length;
            const tied = nets.filter(n => n === nets[i]).length;
            players[i].points += players.length - better - (tied - 1) / 2;
            players[i].birdies += round.scores[i].birdies;
        });
    }
    return players.sort((a, b) => b.points - a.points);
}

function roundScorecard(round) {
    const headers = ['홀', ...board.roster];
    const rows = [];
    for (let i = 0; i < 18; i++) {
        if (i === 9) rows.push(['전반 합계', ...round.scores.map(s => s.holes.slice(0, 9).reduce((a, b) => a + b, 0) + '타')]);
        rows.push([(i + 1) + '홀' + (round.pars?.[i] ? ' · 파' + round.pars[i] : ''),
            ...round.scores.map(s => s.holes[i] + '타')]);
    }
    rows.push(['후반 합계', ...round.scores.map(s => s.holes.slice(9).reduce((a, b) => a + b, 0) + '타')]);
    rows.push(['총타수', ...round.scores.map(s => scoreSum(s) + '타')]);
    return '<details class="hole-scores"><summary>홀별 스코어 · 전반 / 후반</summary>' +
        table(headers, rows) + '</details>';
}

function roundResults(round, handicaps) {
    const ranked = round.scores.map((score, i) => ({ i, score, gross: scoreSum(score),
        net: scoreSum(score) - (handicaps[i] ?? 0) }))
        .sort((a, b) => a.net - b.net || a.gross - b.gross || a.i - b.i);
    let rank = 0;
    const rows = ranked.map((entry, index) => {
        if (!index || entry.net !== ranked[index - 1].net) rank = index + 1;
        const pars = Array.isArray(round.pars) ? entry.score.holes.filter((n, h) => n === round.pars[h]).length : null;
        return '<div class="tour-score-row' + (entry.i + 1 === player ? ' mine' : '') + '">' +
            '<span class="tour-score-rank">' + rank + '</span>' +
            '<strong class="tour-score-name">' + escape(playerName(entry.i)) + '</strong>' +
            '<b class="tour-score-total">' + entry.gross + '<small>타</small></b>' +
            '<span class="tour-score-marks">버디 ' + entry.score.birdies +
            (pars == null ? '' : ' · 파 ' + pars) + '</span></div>';
    }).join('');
    return '<div class="tour-score-card"><div class="tour-score-heading"><b>라운드 결과</b><span>' +
        (handicaps.every(v => v != null) ? '핸디 적용 순위 · 타수는 실제 타수' : '실제 타수 순위') +
        '</span></div>' + rows + '</div>' + roundScorecard(round);
}

function competition() {
    const { rounds, handicaps, awards } = board.content;
    const firstGuess = board.predictions[player];
    const prediction = board.prediction_open
        ? '<form id="predict-form">' + label('1일차 내 예상 타수', input('strokes', firstGuess,
            'type="number" required min="18" max="300" inputmode="numeric"')) +
            '<button class="primary">예상 타수 저장</button></form>'
        : line(firstGuess == null ? '예상 타수 제출이 마감됐습니다.' : '제출한 예상 타수 ' + firstGuess + '타');
    const ready = handicaps.every(v => v != null);
    const rankings = ready ? standings(rounds, handicaps) : [];
    let rank = 0;
    const rankingsHtml = rankings.map((p, i) => {
        if (i === 0 || rankings[i - 1].points !== p.points) rank = i + 1;
        return [rank + '위 · ' + playerName(p.i), number(p.points) + '점', p.birdies + '개'];
    });
    const leaderboard = !ready ? line('개인 핸디를 등록하면 종합 순위를 계산합니다.') : !Object.keys(rounds).length
        ? line('확정된 라운드 결과가 없습니다.')
        : table(['종합 순위','누적 점수','버디'], rankingsHtml);
    const winners = eventNames.map((name, i) => {
        const round = rounds[i + 1];
        const winner = eventWinner(i, rounds, handicaps, board.predictions);
        return '<details class="event-card"><summary><span class="event-day">' +
            (i + 1) + '일차</span><span class="event-title">' + name + '</span><span class="event-state">' +
            (round ? '스코어 보기' : '결과 대기') + '</span></summary>' + line(eventRules[i]) +
            (round ? roundResults(round, handicaps) : line('스코어 등록 전입니다.')) +
            (winner ? line('우승 · ' + winner, 'day') : '') + '</details>';
    }).join('');
    return card(title('투어 종합 순위') + line('핸디 적용 순위별 6~1점 · 동점은 해당 순위의 점수 평균') +
        leaderboard) + (!rounds[1] ? card(title('1일차 타수 예측') + prediction) : '') +
        winners + card(title('종합 및 특별시상') +
        line(awards || '투어 챔피언 · 버디왕 · 예언가상 · 발전왕 · 베스트 커플상 · 명랑골퍼상 · 오뚝이상 · 행운상', 'pre') +
        line('이벤트 회비(안) 1인 50,000원 · 총 300,000원')) +
        '';
}

function manage() {
    const { days, rounds, drafts, handicaps, awards, lockPrediction } = admin.content;
    const num = (name, value, high) => input(name, value, 'type="number" min="0" max="' + high + '" inputmode="numeric"');
    const scanRows = (board.scans || []).map(s => '<p class="scan-status">' + escape(s.day + '일차 · ' + s.status + (s.note ? ' · ' + s.note : '')) + '</p>').join('');
    return '<div class="row stack"><button class="primary" type="button" data-action="copy-link">참가 링크 복사</button>' +
        '<button type="button" data-action="logout">운영 로그아웃</button></div>' +
        '<details open><summary>스코어 사진 등록</summary>' + line('전반(OUT)·후반(IN) 사진을 선택하면 6명의 실제 홀별 타수를 판독합니다. 판독에 실패하면 아래에서 직접 수정할 수 있습니다.') +
        '<form data-form="scan"><label>라운드<select name="day">' + days.map((_, i) =>
            '<option value="' + (i + 1) + '">' + (i + 1) + '일차</option>').join('') + '</select></label>' +
        label('전반(OUT) 사진', '<input type="file" name="front" accept="image/*" capture="environment" required>') +
        label('후반(IN) 사진', '<input type="file" name="back" accept="image/*" capture="environment" required>') +
        line('한 화면에 6명이 모두 보이지 않으면 2조 사진도 함께 등록하세요.') +
        label('2조 전반(OUT) 사진', '<input type="file" name="front2" accept="image/*" capture="environment">') +
        label('2조 후반(IN) 사진', '<input type="file" name="back2" accept="image/*" capture="environment">') +
        '<button class="primary">사진 업로드 · 자동 판독</button></form>' + scanRows + '</details>' +
        '<details><summary>핸디 · 시상 · 예상 타수 마감</summary><form data-form="settings">' +
        '<div class="row">' + board.roster.map((name, i) => label(escape(name) + ' 핸디',
            input('handicap' + i, handicaps[i], 'type="number" min="-10" max="54" step="1"'))).join('') +
        '</div>' + label('1일차 예상 타수 접수', '<select name="lock"><option value="open">접수</option>' +
            '<option value="closed"' + (lockPrediction ? ' selected' : '') + '>마감</option></select>') +
        label('시상 결과', textarea('awards', awards, 5)) +
        '<button class="primary">대회 설정 저장</button></form></details>' +
        days.map((_, i) => {
            const round = drafts[i + 1] || rounds[i + 1];
            return '<details><summary>' + (i + 1) + '일차 스코어' + (rounds[i + 1]?.published ? ' · 결과 확정' : '') +
                (drafts[i + 1] ? ' · 임시 저장' : '') +
                '</summary><form data-form="round" data-day="' + (i + 1) + '">' +
                line('1~18번 홀 타수를 쉼표 또는 공백으로 입력하세요. 버디 수는 실제 기록을 입력합니다.') +
                board.roster.map((name, index) =>
                    '<h3>' + escape(name) + '</h3><div class="row">' +
                    label('홀별 실제 타수', input('holes' + index, round?.scores[index].holes.join(' '), 'maxlength="95" required')) +
                    label('버디 수', num('birdies' + index, round?.scores[index].birdies, 18)) + '</div>').join('') +
                label('홀별 파(선택)', input('pars', round?.pars?.join(' ') || '', 'maxlength="95"')) +
                (i === 1 ? label('추첨 홀 번호 3개', input('draw', round?.draw.join(' '), 'maxlength="12"')) +
                    '<button type="button" data-action="draw-holes">3홀 추첨</button>' : '') +
                (i === 2 ? label('추첨 팀 세 조', textarea('pairs',
                    round?.pairs.map(pair => pair.map(playerName).join(' ')).join('\n'), 3)) +
                    '<button type="button" data-action="draw-pairs">3팀 추첨</button>' : '') +
                '<button name="mode" value="draft">임시 저장</button><button class="primary" name="mode" value="publish">결과 확정</button>' +
                '</form></details>';
        }).join('');
}

function updateContent(form, publish) {
    const values = new FormData(form);
    const next = structuredClone(admin.content);
    const get = key => values.get(key).trim();
    const optionalNumber = key => get(key) === '' ? null : Number(get(key));
    switch (form.dataset.form) {
    case 'settings':
        next.handicaps = board.roster.map((_, i) => optionalNumber('handicap' + i));
        next.awards = get('awards');
        next.lockPrediction = get('lock') === 'closed';
        break;
    case 'round': {
        const day = Number(form.dataset.day);
        const list = value => value ? value.split(/[\s,]+/).map(Number) : [];
        const scores = board.roster.map((_, i) => ({
            holes: list(get('holes' + i)),
            birdies: optionalNumber('birdies' + i)
        }));
        if (scores.some(r => r.holes.length !== 18 || r.holes.some(n => !Number.isInteger(n) || n < 1 || n > 30)
            || r.birdies == null)) throw new Error('참가자 전원의 홀별 타수 18개(각 1~30타)와 버디 수를 입력해 주세요.');
        const draw = day === 2 ? list(get('draw')) : [];
        if ((draw.length || day === 2 && publish) && (new Set(draw).size !== 3 || draw.length !== 3
            || draw.some(n => !Number.isInteger(n) || n < 1 || n > 18))) {
            throw new Error('추첨 홀 번호는 중복 없이 1~18번 중 세 개를 입력해 주세요.');
        }
        const pairText = day === 3 ? get('pairs') : '';
        const pairs = pairText ? pairText.split(/\n+/).map(entry => entry.trim().split(/[\s,]+/)
            .map(name => board.roster.indexOf(name))) : [];
        if ((pairs.length || day === 3 && publish) && (pairs.length !== 3 || pairs.some(pair => pair.length !== 2)
            || pairs.flat().includes(-1) || new Set(pairs.flat()).size !== 6)) {
            throw new Error('추첨 팀을 한 줄에 두 명씩, 참가자 6명을 한 번씩 입력해 주세요.');
        }
        if (publish && day !== 1 && !next.handicaps.every(v => v != null)) {
            throw new Error('대회 설정에서 참가자 6명의 핸디를 먼저 저장해 주세요.');
        }
        if (publish && day === 4 && ![1, 2, 3].every(d => next.rounds[d]?.published)) {
            throw new Error('1~3일차 결과를 먼저 확정해 주세요.');
        }
        const pars = list(get('pars'));
        if (pars.length && (pars.length !== 18 || pars.some(n => !Number.isInteger(n) || n < 3 || n > 6)))
            throw new Error('홀별 파는 18개를 입력하거나 비워 주세요.');
        const result = { scores, draw, pairs, published: publish, ...(pars.length ? { pars } : {}) };
        if (publish) {
            next.rounds[day] = result;
            delete next.drafts[day];
            if (day === 1) next.lockPrediction = true;
        } else {
            next.drafts[day] = result;
        }
        break;
    }
    }
    return next;
}

async function refresh() {
    const updated = await rpc('read');
    if (!updated) throw new Error('유효한 일본 골프투어 참가 링크를 열어 주세요.');
    const before = JSON.stringify(board);
    board = updated;
    if (before !== JSON.stringify(board) &&
        !document.activeElement?.closest('#predict-form, [data-form]')) render();
}

async function uploadScanImage(file, day, half) {
    if (!file?.type.startsWith('image/')) throw new Error('이미지 파일을 선택해 주세요.');
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 2200 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
    if (!blob) throw new Error('사진을 변환하지 못했습니다.');
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    const path = 'tour/' + day + '/' + id + '-' + half + '.jpg';
    const res = await fetch(SUPABASE_URL + '/storage/v1/object/round-photos/' + path, {
        method: 'POST', headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
            'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: blob
    });
    if (!res.ok) throw new Error('사진 업로드에 실패했습니다 (' + res.status + ').');
    return SUPABASE_URL + '/storage/v1/object/public/round-photos/' + path;
}

$('join-form').addEventListener('submit', e => {
    e.preventDefault();
    player = Number(new FormData(e.currentTarget).get('player'));
    localStorage.setItem(playerStorage, String(player));
    status();
    render();
});
$('profile').addEventListener('click', () => {
    localStorage.removeItem(playerStorage);
    player = 0;
    view = 'schedule';
    operatorOpen = false;
    render();
    $('player').querySelector('input')?.focus();
});
$('gear').addEventListener('click', () => {
    operatorOpen = !operatorOpen;
    render();
    if (operatorOpen) {
        $('operator').scrollIntoView({ block: 'start' });
        if (!admin) $('pin-form').elements.pin.focus();
    }
});
$('pin-form').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    const pin = form.elements.pin.value;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
        const result = await rpc('manage', { p_owner: pin });
        if (!result) throw new Error('운영 비밀번호가 일치하지 않습니다.');
        ownerKey = pin;
        admin = result;
        form.reset();
        render();
        status('운영 설정을 열었습니다.');
    } catch (err) { status(err.message, true); }
    finally { button.disabled = false; }
});
$('tabs').addEventListener('click', e => {
    const tab = e.target.closest('[data-view]');
    if (!tab) return;
    view = tab.dataset.view;
    status();
    render();
    refresh().catch(err => status(err.message, true));
});
$('view').addEventListener('click', handleAction);
$('operator-content').addEventListener('click', handleAction);
async function handleAction(e) {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'copy-link') {
        const shared = new URL(location.pathname, location.origin);
        shared.hash = new URLSearchParams({ join: joinKey }).toString();
        try {
            await navigator.clipboard.writeText(shared.href);
            status('참가 링크를 복사했습니다.');
        } catch {
            status('링크 복사 권한을 확인한 후 다시 눌러 주세요.', true);
        }
    }
    if (action === 'logout') {
        admin = ownerKey = null;
        status('운영 세션을 종료했습니다.');
        render();
    }
    if (action === 'copy-account' && board?.trip) {
        try {
            await navigator.clipboard.writeText(tripSharePayload(board.trip).account);
            status('계좌를 복사했습니다.');
        } catch { status('계좌를 길게 눌러 복사해 주세요.', true); }
    }
    if (action === 'draw-holes' || action === 'draw-pairs') {
        const form = e.target.closest('form');
        const shuffle = list => {
            for (let i = list.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [list[i], list[j]] = [list[j], list[i]];
            }
            return list;
        };
        if (action === 'draw-holes') {
            form.elements.draw.value = shuffle(Array.from({ length: 18 }, (_, i) => i + 1))
                .slice(0, 3).sort((a, b) => a - b).join(' ');
        } else {
            // The roster is ordered as men at indices 0, 2, 5, then their partners from 1, 3, 4.
            const partners = shuffle([1, 3, 4]);
            form.elements.pairs.value = [0, 2, 5].map((index, i) =>
                playerName(index) + ' ' + playerName(partners[i])).join('\n');
        }
    }
}
$('view').addEventListener('submit', handleSubmit);
$('operator-content').addEventListener('submit', handleSubmit);
async function handleSubmit(e) {
    e.preventDefault();
    const form = e.target;
    const submitMode = e.submitter?.value;
    const buttons = [...form.querySelectorAll('button')];
    buttons.forEach(button => { button.disabled = true; });
    try {
        if (form.id === 'predict-form') {
            const strokes = Number(new FormData(form).get('strokes'));
            if (!await rpc('predict', { p_player: player, p_strokes: strokes })) {
                await refresh();
                render();
                throw new Error('예상 타수 접수가 마감됐거나 제출할 수 없습니다.');
            }
            await refresh();
            render();
            status('예상 타수를 저장했습니다.');
            return;
        }
        if (!admin) return;
        if (form.dataset.form === 'scan') {
            const day = Number(form.elements.day.value);
            const secondFront = form.elements.front2.files[0], secondBack = form.elements.back2.files[0];
            if (Boolean(secondFront) !== Boolean(secondBack)) throw new Error('2조 전반·후반 사진을 모두 선택해 주세요.');
            status('전·후반 사진을 업로드하고 있습니다…');
            const front = await uploadScanImage(form.elements.front.files[0], day, 'out');
            const back = await uploadScanImage(form.elements.back.files[0], day, 'in');
            const front2 = secondFront ? await uploadScanImage(secondFront, day, 'out2') : null;
            const back2 = secondBack ? await uploadScanImage(secondBack, day, 'in2') : null;
            if (!await rpc('scan_submit', { p_owner: ownerKey, p_day: day, p_front: front, p_back: back,
                p_front2: front2, p_back2: back2 }))
                throw new Error('사진 판독 요청을 저장하지 못했습니다.');
            await refresh();
            render();
            status('사진 판독을 요청했습니다. 완료 후 대회 화면에 반영됩니다.');
            fetch(SUPABASE_URL + '/functions/v1/kick-scorecard', { method: 'POST',
                headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY } }).catch(() => {});
            return;
        }
        const content = updateContent(form, submitMode === 'publish');
        const result = await rpc('manage', {
            p_owner: ownerKey, p_revision: admin.revision, p_content: content
        });
        if (!result) throw new Error('운영 인증이 만료됐습니다. 비밀번호로 다시 인증해 주세요.');
        if (result.conflict) {
            admin = await rpc('manage', { p_owner: ownerKey });
            throw new Error('다른 기기에서 먼저 수정했습니다. 입력 내용을 확인한 후 다시 저장해 주세요.');
        }
        admin = result;
        await refresh();
        render();
        status(submitMode === 'publish' ? '결과를 확정했습니다.' : '저장했습니다.');
    } catch (err) {
        status(err.message, true);
        $('status').scrollIntoView({ block: 'nearest' });
    } finally {
        buttons.forEach(button => { button.disabled = false; });
    }
}

async function start() {
    if (!/^[a-f0-9]{48}$/.test(joinKey)) {
        status('단톡방에 공유된 일본 골프투어 참가 링크를 열어 주세요.', true);
        return;
    }
    await refresh();
    status();
    render();
    const refreshVisible = () => {
        if (board && document.visibilityState === 'visible') refresh().catch(() => {});
    };
    document.addEventListener('visibilitychange', refreshVisible);
    setInterval(refreshVisible, 30000);
}
start().catch(err => {
    status(err.message, true);
});
