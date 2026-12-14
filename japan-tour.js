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
let readVersion = 0, announcing = false;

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
const table = (headers, rows, winnerCount = 0) => '<div class="table-scroll"><table><thead><tr>' +
    headers.map(h => '<th scope="col">' + escape(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((row, n) => (n < winnerCount ? '<tr class="winner-row">' : '<tr>') + row.map((v, i) => i ? '<td>' + escape(v) + '</td>' :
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
    const holeState = Array.from(panel.querySelectorAll('.event-card'), el => !!el.querySelector('.hole-scores')?.open);
    panel.innerHTML = view === 'competition' ? competition() : schedule(shared);
    if (scheduleState.length) {
        panel.querySelectorAll('.day-item').forEach((el, i) => { el.open = scheduleState[i]; });
    }
    if (eventState.length) {
        panel.querySelectorAll('.event-card').forEach((el, i) => {
            el.open = eventState[i];
            const holes = el.querySelector('.hole-scores');
            if (holes) holes.open = holeState[i];
        });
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

const eventNames = ['골프 예언가', '커플 대항전', '신페리오', '남녀 대항전'];
const eventRules = [
    '예상 타수와 실제 타수의 차이가 가장 작은 사람이 우승합니다. 미제출자는 제외합니다.',
    '1일차 실제 타수로 남자 1위와 여자 3위, 2위와 2위, 3위와 1위를 짝짓습니다. 2일차 합산 타수가 가장 낮은 팀이 우승합니다.',
    '전·후반 6홀씩 총 12홀(파 합계 48)을 추첨합니다. 실제 타수에서 신페리오 핸디를 뺀 네트 타수가 가장 낮은 사람이 우승합니다.',
    '남자 3명과 여자 3명이 한 팀씩 구성합니다. 4일차 실제 타수 합계가 가장 낮은 팀이 우승합니다.'
];
const scoreSum = TourEvents.gross;
const playerName = index => board.roster[index];
const teamNames = team => team.members.map(playerName).join(' · ');

function standings(rounds, handicaps) {
    const players = handicaps.map((_, i) => ({ i, points: 0, birdies: 0 }));
    for (const round of Object.values(rounds)) {
        const nets = round.scores.map((row, i) => scoreSum(row) - handicaps[i]);
        players.forEach(({ i }) => {
            const better = nets.filter(n => n < nets[i]).length;
            const tied = nets.filter(n => n === nets[i]).length;
            players[i].points += players.length - better - (tied - 1) / 2;
            players[i].birdies += TourEvents.marks(round.scores[i], round.pars).birdies;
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
        const { birdies, parCount } = TourEvents.marks(entry.score, round.pars);
        return '<div class="tour-score-row' + (entry.i + 1 === player ? ' mine' : '') + '">' +
            '<span class="tour-score-rank">' + rank + '</span>' +
            '<strong class="tour-score-name">' + escape(playerName(entry.i)) + '</strong>' +
            '<b class="tour-score-total">' + entry.gross + '<small>타</small></b>' +
            '<span class="tour-score-marks">버디 ' + birdies +
            (parCount == null ? '' : ' · 파 ' + parCount) + '</span></div>';
    }).join('');
    return '<div class="tour-score-card"><div class="tour-score-heading"><b>라운드 결과</b><span>' +
        (handicaps.length ? '개인 핸디 순위 · 실제 타수' : '실제 타수 순위') +
        '</span></div>' + rows + '</div>' + roundScorecard(round);
}

function predictionCard(missing) {
    const firstGuess = board.predictions[player];
    const form = board.prediction_open
        ? '<form id="predict-form">' + label(escape(playerName(player - 1)) + '님의 예상 타수', input('strokes', firstGuess,
            'type="number" required min="18" max="300" inputmode="numeric" placeholder="예상 총타수"')) +
            '<button class="primary">' + (firstGuess == null ? '예상 타수 저장' : '예상 타수 수정') + '</button></form>'
        : line(firstGuess == null ? '예상 타수 접수가 마감됐습니다.' : '내 예상 타수 ' + firstGuess + '타 · 접수 마감');
    return card('<div class="game-heading">' + title('1일차 타수 예측') +
        '<span>' + (board.roster.length - missing.length) + ' / ' + board.roster.length + '명 제출</span></div>' +
        form + line(missing.length ? '미제출 · ' + missing.join(', ') : '전원 제출 완료', 'game-note'));
}

function winnerSummary(day, game) {
    if (!game?.winners.length) return '';
    const names = game.winners.map(w => w.name || teamNames(w)).join(' / ');
    const best = game.winners[0].value;
    const mark = day === 1 ? (best === 0 ? '적중' : '오차 ' + best + '타') :
        day === 3 ? '네트 ' + best.toFixed(1) + '타' : '합계 ' + best + '타';
    return '<span class="game-winner"><b>' + (game.winners.length > 1 ? '공동 우승' : '우승') +
        '</b><strong>' + escape(names) + '</strong><span>' + mark + '</span></span>';
}

function teamList(day, teams, rounds) {
    return '<div class="game-teams">' + teams.map(team => {
        const heading = day === 2 ? '남 ' + team.ranks[0] + '위 · 여 ' + team.ranks[1] + '위' : team.name;
        const details = team.members.map((i, n) => '<span>' + escape(playerName(i)) +
            (team.strokes ? ' <b>' + team.strokes[n] + '</b>' : day === 2 ? ' <b>' + scoreSum(rounds[1].scores[i]) + '</b>' : '') +
            '</span>').join('');
        return '<div class="game-team' + (team.members.includes(player - 1) ? ' mine' : '') + '">' +
            '<span class="team-label">' + heading + '</span><div class="team-members">' + details + '</div>' +
            (team.value != null ? '<strong>' + team.value + '타</strong>' : '') + '</div>';
    }).join('') + '</div>';
}

function eventDetail(day, state) {
    const { games, rounds, missing, pairs, sides } = state;
    const game = games[day];
    const note = text => line(text, 'game-note');
    if (day === 1) {
        if (!rounds[1]) return note('라운드 전에 본인의 예상 타수를 제출해 주세요.');
        return (game.rows.length ? table(['이름', '예상', '실제', '오차'], game.rows.map(r =>
            [teamNames(r), r.guess + '타', r.total + '타', r.value ? r.value + '타' : '적중']), game.winners.length) : '') +
            (missing.length ? note('미제출 · ' + missing.join(', ')) : '');
    }
    if (day === 2 || day === 4) {
        if (!sides.length) return note('남녀 참가자 명단을 확인해 주세요.');
        if (day === 4) return teamList(day, game?.rows || sides, rounds);
        return (pairs.length ? note(game ? '1일차 순위 · 2일차 개인별 타수 및 합계' : '커플 편성 · 1일차 순위와 실제 타수') +
            teamList(day, game?.rows || pairs, rounds) : note('1일차 스코어가 확정되면 세 팀이 자동 편성됩니다.')) +
            note('1일차 동점 시 후반 9홀, 마지막 6홀, 마지막 3홀, 18번 홀의 타수를 차례로 비교합니다. 모두 같으면 참가 명단 순으로 정합니다.');
    }
    const peoriaRule = note('핸디 = (숨김 홀 타수 합계 × 1.5 − 코스 파) × 0.8') +
        note('숨김 홀은 더블파까지 계산하며 핸디는 0~36타입니다.');
    if (!game) return peoriaRule + (rounds[3] ? note('3일차 홀별 파를 확인해 주세요. 숨김 홀을 선정할 수 없습니다.') : '');
    const half = start => game.hidden.slice(start, start + 6).map(i => i + 1).join(' · ');
    return table(['이름', '실제', '숨김 12홀', '핸디', '네트'], game.rows.map(r =>
        [teamNames(r), r.total, r.counted, r.handicap.toFixed(1), r.value.toFixed(1)]), game.winners.length) +
        '<dl class="day-detail">' + detailRow('전반', half(0)) + detailRow('후반', half(6)) + '</dl>' +
        peoriaRule + note('코스 파 ' + rounds[3].pars.reduce((sum, p) => sum + p, 0) + ' · 점수 정정 시 동일한 숨김 홀 적용');
}

const awardList = [
    ['champion', '투어 챔피언', '4일 합산 최저타'],
    ['birdies', '버디왕', '4일간 최다 버디'],
    ['defense', '철벽방어', '4일간 최다 파'],
    ['prophet', '예언가', '1일차 골프 예언가 우승'],
    ['couple', '베스트 커플', '2일차 커플 대항전 우승'],
    ['cheerful', '명랑골퍼', '4일 합산 최다 타수'],
    ['luck', '행운상', '미수상자 중 1명 추첨']
];

function awardProgress(report) {
    if (report.announced) return '발표 완료';
    if (report.pending) return '사진 판독 중';
    if (report.days < 4) return report.days + ' / 4일 확정';
    if (report.missing.length) return '파 기록 확인';
    return report.ready ? '발표 대기' : '참가 명단 확인';
}

function awardControls(report) {
    if (report.announced) return '';
    const note = report.missing.length ? report.missing.join('·') + '일차 홀별 파 또는 개인별 파 수를 입력해 주세요.' :
        !report.ready ? '6명 모두 4일치 스코어 확정 후 발표 가능합니다.' :
        admin ? '발표하면 모든 참가자에게 수상자가 공개됩니다.' : '운영자가 발표하면 수상자가 표시됩니다.';
    return line(note, 'game-note') + (admin ?
        '<button type="button" class="primary award-button" data-action="announce-awards"' +
            (report.ready && !announcing ? '' : ' disabled') + '>' +
            (announcing ? '발표 중…' : '수상자 발표') + '</button>' : '');
}

function awardResult(key, prize) {
    if (!prize.members.length) return line(key === 'luck' ? '미수상자 없음' :
        key === 'prophet' ? '예측 참가자 없음' : '해당 기록 없음', 'award-rule');
    const names = prize.members.map(playerName);
    const winners = key === 'couple'
        ? Array.from({ length: names.length / 2 }, (_, i) => names.slice(i * 2, i * 2 + 2).join(' · '))
        : names;
    const mark = key === 'luck' ? '추첨' :
        key === 'prophet' ? (prize.value === 0 ? '적중' : '오차 ' + prize.value + '타') :
        key === 'birdies' || key === 'defense' ? prize.value + '개' : prize.value + '타';
    return '<div class="award-result"><strong>' + winners.map(escape).join(key === 'couple' ? '<br>' : ' · ') +
        '</strong><span>' + mark + '</span></div>';
}

function awardsCard(state) {
    const report = TourEvents.awards(board, state);
    const rows = awardList.map(([key, name, rule]) => '<div><dt>' + name + '</dt><dd>' +
        (report.announced ? awardResult(key, report.prizes[key]) : line(rule, 'award-rule')) + '</dd></div>').join('');
    return '<section class="card awards" id="tour-awards" aria-live="polite"><div class="game-heading">' +
        title('종합 및 특별시상') + '<span>' + awardProgress(report) + '</span></div>' +
        '<dl class="award-list">' + rows + '</dl>' + line('동점 시 공동 수상 · 부문 간 중복 수상 가능', 'game-note') +
        awardControls(report) + '</section>';
}

function competition() {
    const { handicaps } = board.content;
    const state = TourEvents.results(board);
    const { rounds, games, missing } = state;
    const ready = handicaps.length === board.roster.length && handicaps.every(Number.isFinite);
    const rankings = ready ? standings(rounds, handicaps) : [];
    let rank = 0;
    const rankingsHtml = rankings.map((p, i) => {
        if (i === 0 || rankings[i - 1].points !== p.points) rank = i + 1;
        return [rank + '위 · ' + playerName(p.i), number(p.points) + '점', p.birdies + '개'];
    });
    const leaderboard = !ready ? line('종합 포인트는 개인 핸디 등록 후 집계됩니다.', 'game-note') : !Object.keys(rounds).length
        ? line('확정된 라운드 결과가 없습니다.', 'game-note')
        : table(['종합 순위','누적 점수','버디'], rankingsHtml);
    const events = eventNames.map((name, i) => {
        const day = i + 1;
        const round = rounds[day];
        const result = winnerSummary(day, games[day]);
        const scan = board.scans?.find(s => s.day === day);
        const status = scan?.status === '대기' ? '사진 판독 중' : result ? '결과 보기' :
            scan?.status === '실패' && !round ? '판독 실패' : day === 2 && !rounds[1] ? '1일차 대기' :
            day === 2 && !round ? '팀 편성 완료' : round ? '기록 확인' :
            day === 1 && board.prediction_open ? '예측 접수 중' : '스코어 대기';
        return '<details class="event-card" data-day="' + day + '"><summary><span class="event-day">' +
            day + '일차</span><span class="event-title">' + name + '</span><span class="event-state">' +
            status + '</span>' + result + '</summary>' + line(eventRules[i], 'event-rule') +
            eventDetail(day, state) + (round ? roundResults(round, ready ? handicaps : []) : '') + '</details>';
    }).join('');
    return (!rounds[1] ? predictionCard(missing) : '') + events +
        card(title('핸디 포인트 순위') + line('개인 핸디 적용 순위별 6~1점 · 동점은 해당 순위의 평균 점수', 'game-note') +
        leaderboard) + awardsCard(state);
}

function manage() {
    const { rounds, drafts = {}, handicaps, lockPrediction } = admin.content;
    const report = TourEvents.awards(board);
    const markInput = (key, index, round) => input(key + index, round ?
        TourEvents.marks(round.scores[index], round.pars)[key] : '',
        'type="number" min="0" max="18" inputmode="numeric"' + (round?.pars?.length === 18 ? ' readonly' : ''));
    const scanRows = (board.scans || []).map(s => '<p class="scan-status">' + escape(s.day + '일차 · ' + s.status + (s.note ? ' · ' + s.note : '')) + '</p>').join('');
    return '<div class="row stack"><button class="primary" type="button" data-action="copy-link">참가 링크 복사</button>' +
        '<button type="button" data-action="logout">운영 로그아웃</button></div>' +
        '<details open><summary>스코어 사진 등록</summary>' + line('전반(OUT)·후반(IN) 사진을 선택하면 6명의 실제 홀별 타수를 판독합니다. 판독에 실패하면 아래에서 직접 수정할 수 있습니다.') +
        line('1일차 사진 등록 시 예측이 마감됩니다. 3일차는 홀별 파도 사진에 포함해 주세요.', 'game-note') +
        '<form data-form="scan"><label>라운드<select name="day">' + eventNames.map((name, i) =>
            '<option value="' + (i + 1) + '">' + (i + 1) + '일차 · ' + name + '</option>').join('') + '</select></label>' +
        label('전반(OUT) 사진', '<input type="file" name="front" accept="image/*" capture="environment" required>') +
        label('후반(IN) 사진', '<input type="file" name="back" accept="image/*" capture="environment" required>') +
        line('한 화면에 6명이 모두 보이지 않으면 2조 사진도 함께 등록하세요.') +
        label('2조 전반(OUT) 사진', '<input type="file" name="front2" accept="image/*" capture="environment">') +
        label('2조 후반(IN) 사진', '<input type="file" name="back2" accept="image/*" capture="environment">') +
        '<button class="primary">사진 업로드 · 자동 판독</button></form>' + scanRows + '</details>' +
        '<div class="award-tools"><div class="game-heading"><h3>종합 및 특별시상</h3><span>' +
        awardProgress(report) + '</span></div>' + awardControls(report) + '</div>' +
        '<details><summary>핸디 · 예상 타수 마감</summary><form data-form="settings">' +
        '<div class="row">' + board.roster.map((name, i) => label(escape(name) + ' 핸디',
            input('handicap' + i, handicaps[i], 'type="number" min="-10" max="54" step="1"'))).join('') +
        '</div>' + line('개인 핸디는 종합 포인트에만 적용됩니다.', 'game-note') +
        (rounds[1]?.published ? line('1일차 예상 타수 접수 마감', 'game-note') :
            label('1일차 예상 타수 접수', '<select name="lock"><option value="open">접수</option>' +
            '<option value="closed"' + (lockPrediction ? ' selected' : '') + '>마감</option></select>')) +
        '<button class="primary">대회 설정 저장</button></form></details>' +
        eventNames.map((name, i) => {
            const round = drafts[i + 1] || rounds[i + 1];
            return '<details><summary>' + (i + 1) + '일차 스코어 · ' + name + (rounds[i + 1]?.published ? ' · 결과 확정' : '') +
                (drafts[i + 1] ? ' · 임시 저장' : '') +
                '</summary><form data-form="round" data-day="' + (i + 1) + '">' +
                line('1~18번 홀 실제 타수를 공백이나 쉼표로 구분해 주세요. 홀별 파를 입력하면 버디와 파 개수가 자동 계산됩니다.', 'game-note') +
                (i === 0 ? line('결과 확정 시 예측을 마감하고 2일차 커플을 편성합니다.', 'game-note') : '') +
                label(i === 2 ? '홀별 파 · 신페리오 확정 시 필수' : '홀별 파 · 미입력 시 버디와 파 개수 직접 입력',
                    input('pars', round?.pars?.join(' ') || '', 'maxlength="95" placeholder="예) 4 5 3 4 …"')) +
                board.roster.map((name, index) =>
                    '<h3>' + escape(name) + '</h3><div class="row">' +
                    label('홀별 실제 타수', input('holes' + index, round?.scores[index].holes.join(' '), 'maxlength="95" required')) +
                    label('버디 수', markInput('birdies', index, round)) +
                    label('파 수', markInput('parCount', index, round)) + '</div>').join('') +
                '<button name="mode" value="draft">임시 저장</button><button class="primary" name="mode" value="publish">결과 확정</button>' +
                '</form></details>';
        }).join('');
}

const parseHoles = text => text.trim() ? text.trim().split(/[\s,]+/).map(Number) : [];

function updateContent(form, publish) {
    const values = new FormData(form);
    const next = structuredClone(admin.content);
    const get = key => values.get(key).trim();
    const optionalNumber = key => get(key) === '' ? null : Number(get(key));
    switch (form.dataset.form) {
    case 'settings':
        next.handicaps = board.roster.map((_, i) => optionalNumber('handicap' + i));
        next.lockPrediction = next.rounds[1]?.published === true || get('lock') === 'closed';
        break;
    case 'round': {
        const day = Number(form.dataset.day);
        const pars = parseHoles(get('pars'));
        if (pars.length && !TourEvents.validHoles(pars, 3, 6))
            throw new Error('홀별 파는 3~6 사이의 숫자 18개를 입력해 주세요.');
        if (day === 3 && publish && !TourEvents.hiddenHoles(pars, 0))
            throw new Error('신페리오 계산에 필요한 18개 홀의 파를 확인해 주세요. 전·후반 각 6홀의 파 합계가 48이어야 합니다.');
        const scores = board.roster.map((name, i) => {
            const holes = parseHoles(get('holes' + i));
            if (!TourEvents.validHoles(holes, 1, 30))
                throw new Error(name + '님의 홀별 타수 18개(각 1~30타)를 확인해 주세요.');
            if (pars.length) return { holes, ...TourEvents.marks({ holes }, pars) };
            const birdies = optionalNumber('birdies' + i), parCount = optionalNumber('parCount' + i);
            if (birdies == null || (publish && parCount == null) || birdies + parCount > 18)
                throw new Error(name + '님의 버디 수와 파 수를 확인해 주세요. 합계는 18개 이하여야 합니다.');
            return { holes, birdies, parCount };
        });
        const result = { scores, published: publish, ...(pars.length ? { pars } : {}) };
        next.drafts ??= {};
        if (publish) {
            TourEvents.prepare(next, day);
            next.rounds[day] = result;
            delete next.drafts[day];
        } else {
            next.drafts[day] = result;
        }
        break;
    }
    }
    return next;
}

async function refresh(background = false) {
    const version = ++readVersion;
    const updated = await rpc('read');
    if (version !== readVersion) return;
    if (!updated) throw new Error('유효한 일본 골프투어 참가 링크를 열어 주세요.');
    if (background && (document.activeElement?.closest('#predict-form, [data-form]') ||
        (operatorOpen && document.querySelector('#operator-content form[data-editing]')))) return;
    if (JSON.stringify(board) === JSON.stringify(updated)) return;
    // 사진 판독이 완료되면 운영 화면도 새 버전에서 정정할 수 있어야 한다.
    if (admin && ownerKey && (JSON.stringify(admin.content.rounds) !== JSON.stringify(updated.content.rounds) ||
        JSON.stringify(admin.content.awardAnnouncement) !== JSON.stringify(updated.content.awardAnnouncement))) {
        const latest = await rpc('manage', { p_owner: ownerKey });
        if (version !== readVersion || !ownerKey) return;
        admin = latest;
    }
    board = updated;
    render();
}

async function saveContent(content) {
    const result = await rpc('manage', {
        p_owner: ownerKey, p_revision: admin.revision, p_content: content
    });
    if (!result) throw new Error('운영 인증이 만료됐습니다. 비밀번호로 다시 인증해 주세요.');
    if (result.conflict) {
        admin = await rpc('manage', { p_owner: ownerKey });
        await refresh();
        throw new Error('다른 기기 또는 사진 판독으로 기록이 변경됐습니다. 최신 기록을 확인한 후 다시 저장해 주세요.');
    }
    admin = result;
}

async function prepareScan(day) {
    const next = structuredClone(admin.content);
    TourEvents.prepare(next, day);
    if (next.lockPrediction !== admin.content.lockPrediction || next.peoriaSeed !== admin.content.peoriaSeed)
        await saveContent(next);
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
    admin = ownerKey = null;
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
async function announceAwards() {
    if (announcing || !admin || !ownerKey) return;
    announcing = true;
    document.querySelectorAll('.award-button').forEach(button => { button.disabled = true; });
    try {
        await refresh();
        if (!admin || !ownerKey) return;
        const announcement = TourEvents.announce(board);
        if (announcement) {
            await saveContent({ ...admin.content, awardAnnouncement: announcement });
            board.content.awardAnnouncement = admin.content.awardAnnouncement;
        } else if (!TourEvents.awards(board).announced) {
            throw new Error('나흘간의 스코어와 파 기록을 확인해 주세요.');
        }
        view = 'competition';
        operatorOpen = false;
        status('수상 결과를 발표했습니다.');
        render();
        $('tour-awards').scrollIntoView({ block: 'start' });
    } catch (err) {
        status(err.message, true);
        $('status').scrollIntoView({ block: 'nearest' });
    } finally {
        announcing = false;
        if (admin && !board.content.awardAnnouncement) {
            document.querySelectorAll('.award-button').forEach(button => {
                button.disabled = !TourEvents.awards(board).ready;
                button.textContent = '수상자 발표';
            });
        }
    }
}

async function handleAction(e) {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'announce-awards') return announceAwards();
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
}
$('view').addEventListener('submit', handleSubmit);
$('operator-content').addEventListener('input', e => {
    const form = e.target.form;
    if (!form) return;
    form.dataset.editing = 'true';
    if (form.dataset.form !== 'round') return;
    const pars = parseHoles(form.elements.pars.value);
    board.roster.forEach((_, i) => {
        const holes = parseHoles(form.elements['holes' + i].value);
        const automatic = TourEvents.validHoles(pars, 3, 6);
        const counts = automatic && TourEvents.validHoles(holes, 1, 30) ? TourEvents.marks({ holes }, pars) : {};
        for (const key of ['birdies', 'parCount']) {
            const field = form.elements[key + i];
            field.readOnly = automatic;
            if (automatic) field.value = counts[key] ?? '';
        }
    });
});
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
            await prepareScan(day);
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
        await saveContent(content);
        if (submitMode === 'publish') {
            view = 'competition';
            operatorOpen = false;
        }
        await refresh();
        render();
        status(submitMode === 'publish' ? '결과를 확정했습니다.' : '저장했습니다.');
        if (submitMode === 'publish') {
            $('view').querySelector('.event-card[data-day="' + form.dataset.day + '"]')?.scrollIntoView({ block: 'center' });
        }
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
        if (board && document.visibilityState === 'visible') refresh(true).catch(() => {});
    };
    document.addEventListener('visibilitychange', refreshVisible);
    setInterval(refreshVisible, 30000);
}
start().catch(err => {
    status(err.message, true);
});
