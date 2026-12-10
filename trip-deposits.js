// 여행 경비와 별개로 총무 계좌에 오간 원화만 기록한다.
const TRIP_DEPOSIT_TYPES = { deposit: '입금', credit: '경비 차감', refund: '환급' };
const TRIP_DEPOSIT_DEFAULT = 500000;
const TRIP_DEPOSIT_LIMIT = 19;
let tripDepositSetup = null;
let tripDepositMember = '';
let tripDepositSaving = false;

function tripDepositManager(trip) {
    const me = localStorage.getItem('jtfag_my_name');
    return me === SCORE_OWNER || (golfers.includes(trip.payer) && me === trip.payer);
}
function tripDepositLedger(tripId, data = appData) {
    return data.tripDeposits?.[tripId] || null;
}
function tripDepositWon(amount) { return formatNumber(amount) + '원'; }
function tripDepositAmount(value) {
    const digits = String(value || '').trim().replace(/,/g, '');
    return /^\d{1,9}$/.test(digits) ? Number(digits) : 0;
}
function tripDepositTotals(member, target) {
    let received = 0, used = 0, refunded = 0;
    for (const entry of member.entries) {
        if (entry.type === 'deposit') received += entry.amount;
        if (entry.type === 'credit') used += entry.amount;
        if (entry.type === 'refund') refunded += entry.amount;
    }
    const balance = received - used - refunded;
    return { received, used, refunded, due: Math.max(0, target - balance), extra: Math.max(0, balance - target) };
}
function tripDepositNewMember(name = '') {
    return { id: crypto.randomUUID(), name, entries: [] };
}

function tripDepositBase(ledger) {
    return Number.isFinite(Number(ledger?.base)) && ledger?.base != null
        ? Number(ledger.base) : TRIP_DEPOSIT_DEFAULT;
}
function tripDepositShareSnapshot(ledger, trip) {
    const target = trip ? tripDepositExpectedTarget(costSummary(trip).byStatus.paid, ledger) : ledger.target;
    return {
        base: tripDepositBase(ledger), target,
        members: ledger.members.map(m => ({ name: m.name, ...tripDepositTotals(m, target) }))
    };
}

function tripDepositsHtml(trip) {
    if (!tripDepositManager(trip)) return '';
    const ledger = tripDepositLedger(trip.id);
    if (tripEditing === 'deposit-setup' && tripDepositSetup?.tripId === trip.id) return tripDepositSetupHtml();
    const target = ledger ? tripDepositExpectedTarget(costSummary(trip).byStatus.paid, ledger) : 0;
    const rows = (ledger?.members || []).map(member => ({ member, totals: tripDepositTotals(member, target) }));
    const participants = rows.map(({ member, totals }) => {
        const { received, due, extra } = totals;
        const label = due ? (received ? '일부 입금' : '미입금') : '납부 완료';
        const editing = tripEditing === 'deposit-entry' && tripDepositMember === member.id;
        return `<article class="deposit-person">
            <div class="deposit-person-row">
              <div class="deposit-person-head"><strong>${escapeHtml(member.name)}</strong>
                <span class="deposit-state${due ? ' pending' : ''}">${label}</span></div>
              <dl class="deposit-amounts"><div><dt>누적 입금</dt><dd>${tripDepositWon(received)}</dd></div>
                <div><dt>${due ? '미입금' : '선입금 잔액'}</dt><dd>${tripDepositWon(due || extra)}</dd></div></dl>
              ${editing ? '' : `<div class="deposit-actions"><button type="button" class="deposit-add" aria-label="${escapeHtml(member.name)} 거래 기록 추가" onclick="editTripDepositEntry('${member.id}')">추가</button>
                ${due ? `<button type="button" class="deposit-add deposit-complete" onclick="completeTripDeposit('${member.id}')">입금 완료</button>` : ''}</div>`}
            </div>
            ${editing ? tripDepositEntryHtml(member, totals) : ''}
            ${member.entries.length ? `<details class="deposit-history"><summary>거래 내역 ${member.entries.length}건</summary>
              <ul>${member.entries.slice().reverse().map(e => `<li><div>${escapeHtml(e.on)} · ${TRIP_DEPOSIT_TYPES[e.type]}
                ${e.note ? `<small>${escapeHtml(e.note)}</small>` : ''}</div><b>${tripDepositWon(e.amount)}</b></li>`).join('')}</ul>
              <button type="button" class="trip-link" onclick="removeLastTripDeposit('${member.id}', '${member.entries.at(-1).id}')">마지막 기록 취소</button>
            </details>` : ''}
        </article>`;
    }).join('');
    const sum = key => rows.reduce((total, row) => total + row.totals[key], 0);
    return `<div class="trip-day" id="tripDepositCard">
        <div class="trip-day-head">여행 입금 장부</div>
        ${ledger ? `
          <div class="trip-hint">입금 대상 ${rows.length}명 · 1인 필요액 ${tripDepositWon(target)} (기본 선납금 ${tripDepositWon(tripDepositBase(ledger))} + 결제 완료 경비)</div>
          <div class="trip-hint">여행 공유 링크에서 이름과 입금 현황을 볼 수 있습니다.</div>
          <dl class="deposit-amounts deposit-summary">
            <div><dt>누적 입금</dt><dd>${tripDepositWon(sum('received'))}</dd></div>
            <div><dt>미입금 합계</dt><dd>${tripDepositWon(sum('due'))}</dd></div>
            <div><dt>선입금 잔액</dt><dd>${tripDepositWon(sum('extra'))}</dd></div>
          </dl>
          <div class="deposit-list">${participants}</div>
          <div class="trip-actions light"><button type="button" class="trip-link" onclick="editTripDepositSetup()">분담금·참가자 설정</button></div>`
        : `<div class="trip-memo empty">동반자의 입금액과 남은 선입금을 기록합니다.</div>
          <div class="trip-actions light"><button type="button" class="trip-link" onclick="editTripDepositSetup()">입금 장부 시작</button></div>`}
    </div>`;
}
function tripDepositSetupHtml() {
    const draft = tripDepositSetup;
    return `<div class="trip-day editing" id="tripDepositCard">
        <div class="trip-day-head">입금 장부 설정</div>
        <label class="trip-field row"><span>1인 기본 선납금</span><input id="tripDepositTarget" inputmode="numeric" value="${escapeHtml(draft.base)}" maxlength="12" required></label>
        <div class="trip-hint">결제 완료 경비를 추가하면 1인 필요액이 자동으로 늘어납니다.</div>
        <div class="trip-hint">총무 본인을 포함할 수 있습니다. 총무 본인의 부담액은 송금 안내 합계에서 제외됩니다.</div>
        <div class="deposit-list">${draft.members.map((m,i) => `
          <div class="deposit-setup-row">
            <label class="trip-field row"><span>동반자 ${i + 1}</span><input data-deposit-name maxlength="30" value="${escapeHtml(m.name)}" placeholder="이름"></label>
            ${!m.entries.length ? `<button type="button" class="cost-x" aria-label="동반자 ${i + 1} 삭제" onclick="changeTripDepositMembers(${i})">✕</button>` : ''}
          </div>`).join('')}</div>
        ${draft.members.length < TRIP_DEPOSIT_LIMIT ? '<button type="button" class="trip-link" onclick="changeTripDepositMembers()">＋ 동반자 추가</button>' : ''}
        <div class="trip-actions">
          <button type="button" class="trip-btn ghost" onclick="cancelTripEdit()">취소</button>
          <button type="button" class="trip-btn primary" id="tripDepositSaveSetup" onclick="saveTripDepositSetup()">저장</button>
        </div>
    </div>`;
}
function tripDepositEntryHtml(member, totals) {
    return `<form class="deposit-form" onsubmit="event.preventDefault(); saveTripDepositEntry('${member.id}')">
        <label class="trip-field row"><span>구분</span><select id="tripDepositType">
          <option value="deposit">입금</option>
          ${totals.extra ? '<option value="credit">경비 차감</option><option value="refund">환급</option>' : ''}
        </select></label>
        <label class="trip-field row"><span>금액(원)</span><input id="tripDepositEntryAmount" inputmode="numeric" maxlength="12" required></label>
        <label class="trip-field row"><span>일자</span><input type="date" id="tripDepositEntryDate" value="${kstToday()}" required></label>
        <label class="trip-field row"><span>메모</span><input id="tripDepositEntryNote" maxlength="60" placeholder="항공료 차감 등"></label>
        ${totals.extra ? `<div class="trip-hint">경비 차감·환급 가능 ${tripDepositWon(totals.extra)}</div>` : ''}
        <div class="trip-actions">
          <button type="button" class="trip-btn ghost" onclick="cancelTripEdit()">취소</button>
          <button type="submit" class="trip-btn primary" id="tripDepositSaveEntry">기록 저장</button>
        </div>
    </form>`;
}

function editTripDepositSetup() {
    const trip = findTrip(tripOpenId);
    if (!trip || !tripDepositManager(trip) || tripDepositSaving) return;
    const current = tripDepositLedger(trip.id);
    const captain = golfers.includes(trip.payer) ? trip.payer : SCORE_OWNER;
    const members = current ? structuredClone(current.members) : golfers.filter(name => name !== captain).map(tripDepositNewMember);
    if (!current) while (members.length < tripPeople(trip) - 1) members.push(tripDepositNewMember());
    tripDepositSetup = { tripId: trip.id, before: current, base: String(tripDepositBase(current)), members };
    beginTripEdit('deposit-setup');
    renderTripPage();
    document.getElementById('tripDepositCard')?.scrollIntoView({ block: 'start' });
}
function readTripDepositSetup() {
    const draft = tripDepositSetup;
    if (!draft || draft.tripId !== tripOpenId || tripEditing !== 'deposit-setup') return null;
    draft.base = document.getElementById('tripDepositTarget').value;
    document.querySelectorAll('[data-deposit-name]').forEach((input,i) => { draft.members[i].name = input.value.trim(); });
    return draft;
}
function changeTripDepositMembers(removeIndex) {
    if (tripDepositSaving) return;
    const draft = readTripDepositSetup();
    if (!draft) return;
    if (removeIndex === undefined && draft.members.length < TRIP_DEPOSIT_LIMIT) draft.members.push(tripDepositNewMember());
    else if (draft.members[removeIndex] && !draft.members[removeIndex].entries.length) draft.members.splice(removeIndex,1);
    renderTripPage();
}
async function saveTripDepositSetup() {
    if (tripDepositSaving) return;
    const draft = readTripDepositSetup();
    if (!draft) return;
    const base = tripDepositAmount(draft.base);
    const members = draft.members.filter(m => m.name || m.entries.length);
    if (!base || !members.length || members.some(m => !m.name) || new Set(members.map(m => m.name)).size !== members.length) {
        showToast('기본 선납금과 중복 없는 동반자 이름을 입력해 주세요.');
        return;
    }
    await writeTripDeposits(draft.tripId, 'tripDepositSaveSetup', latest => {
        if (!tripValueEqual(latest, draft.before)) return null;
        return { base, members };
    }, '입금 장부를 설정했습니다.');
}
function editTripDepositEntry(memberId) {
    const trip = findTrip(tripOpenId);
    if (!trip || !tripDepositManager(trip) || tripDepositSaving || !tripDepositLedger(trip.id)?.members.some(m => m.id === memberId)) return;
    tripDepositMember = memberId;
    beginTripEdit('deposit-entry');
    renderTripPage();
    document.getElementById('tripDepositEntryAmount')?.focus();
}
async function saveTripDepositEntry(memberId) {
    if (tripDepositSaving || tripEditing !== 'deposit-entry' || tripDepositMember !== memberId) return;
    const id = tripOpenId;
    const value = field => document.getElementById(field).value;
    const type = value('tripDepositType'), amount = tripDepositAmount(value('tripDepositEntryAmount'));
    const on = value('tripDepositEntryDate'), note = value('tripDepositEntryNote').trim();
    if (!Object.hasOwn(TRIP_DEPOSIT_TYPES, type) || !amount || !ISO_RE.test(on)) {
        showToast('거래 구분, 원화 금액과 일자를 확인해 주세요.');
        return;
    }
    const entry = { id: crypto.randomUUID(), type, amount, on, note };
    await writeTripDeposits(id, 'tripDepositSaveEntry', (latest, currentTrip) => {
        const member = latest?.members.find(m => m.id === memberId);
        const target = tripDepositExpectedTarget(costSummary(currentTrip).byStatus.paid, latest);
        if (!member || (entry.type !== 'deposit' && entry.amount > tripDepositTotals(member, target).extra)) return null;
        return { ...latest, members: latest.members.map(m => m.id === memberId ? {...m, entries:[...m.entries, entry]} : m) };
    }, '거래를 기록했습니다.');
}
async function completeTripDeposit(memberId) {
    const trip = findTrip(tripOpenId);
    if (!trip || !tripDepositManager(trip) || tripDepositSaving) return;
    await writeTripDeposits(trip.id, '', (latest, currentTrip) => {
        const member = latest?.members.find(m => m.id === memberId);
        if (!member) return null;
        const target = tripDepositExpectedTarget(costSummary(currentTrip).byStatus.paid, latest);
        const due = tripDepositTotals(member, target).due;
        if (!due) return null;
        const entry = { id: crypto.randomUUID(), type: 'deposit', amount: due, on: kstToday(), note: '추가 분담금' };
        return { ...latest, members: latest.members.map(m => m.id === memberId ? {...m, entries:[...m.entries, entry]} : m) };
    }, '입금 완료로 기록했습니다.');
}
async function removeLastTripDeposit(memberId, entryId) {
    const id = tripOpenId;
    const trip = findTrip(id);
    const member = tripDepositLedger(id)?.members.find(m => m.id === memberId);
    const entry = member?.entries.at(-1);
    if (!trip || !tripDepositManager(trip) || tripDepositSaving || entry?.id !== entryId) return;
    if (!await showConfirmPrompt(`${escapeHtml(member.name)}님의 ${tripDepositWon(entry.amount)} ${TRIP_DEPOSIT_TYPES[entry.type]} 기록을 취소할까요?`, '기록 취소')) return;
    await writeTripDeposits(id, '', latest => {
        if (latest?.members.find(m => m.id === memberId)?.entries.at(-1)?.id !== entryId) return null;
        return { ...latest, members: latest.members.map(m => m.id === memberId ? {...m, entries:m.entries.slice(0,-1)} : m) };
    }, '마지막 거래 기록을 취소했습니다.');
}
async function writeTripDeposits(id, buttonId, update, success) {
    const trip = findTrip(id);
    if (tripDepositSaving || !trip || !tripDepositManager(trip)) return;
    if (!leagueReadReady) { showToast('서버 연결을 확인한 뒤 다시 저장해 주세요.'); return; }
    const mode = tripEditing;
    const button = document.getElementById(buttonId);
    if (button) button.disabled = true;
    tripDepositSaving = true;
    try {
        const saved = await updateLeaguePayload(latest => {
            const currentTrip = Array.isArray(latest.trips) && latest.trips.find(t => t?.id === id);
            if (!currentTrip) return null;
            const ledger = update(tripDepositLedger(id, latest), currentTrip);
            if (!ledger) return null;
            ledger.base = tripDepositBase(ledger);
            ledger.target = tripDepositExpectedTarget(costSummary(currentTrip).byStatus.paid, ledger);
            return {
                ...latest,
                tripDeposits: { ...latest.tripDeposits, [id]: ledger },
                tripDepositShares: { ...latest.tripDepositShares, [id]: tripDepositShareSnapshot(ledger, currentTrip) }
            };
        });
        if (!saved) { showToast('장부가 변경됐거나 선입금 잔액이 부족합니다. 입력 내용을 확인해 주세요.'); return; }
        leagueReadVersion++;
        appData.tripDeposits = saved.tripDeposits;
        appData.tripDepositShares = saved.tripDepositShares;
        showToast(success);
        if (tripOpenId === id && tripEditing === mode && mode?.startsWith('deposit-')) cancelTripEdit();
        else if (!tripEditing) renderTripPage();
    } catch (error) {
        console.error('여행 입금 장부 저장 실패:', error);
        showToast('입금 장부를 저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    } finally {
        tripDepositSaving = false;
        if (button) button.disabled = false;
    }
}
