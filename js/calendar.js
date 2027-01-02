/* Annual calendar: dated notices are the single source of truth. */
let calendarEvents = [];
let calendarLoadState = 'loading';
let calendarYear = null;
let calendarMonth = null;

function koreaCalendarMonth() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit'
    }).formatToParts(new Date());
    return parts.find(p => p.type === 'year').value + '-' + parts.find(p => p.type === 'month').value;
}

function shiftClubMonth(month, delta) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month));
    if (!match) return '';
    const index = Number(match[1]) * 12 + Number(match[2]) - 1 + delta;
    return String(Math.floor(index / 12)).padStart(4, '0') + '-' + String((index % 12 + 12) % 12 + 1).padStart(2, '0');
}

function validCalendarDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m || Number(m[1]) < 2000 || Number(m[1]) > 2099) return false;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() + 1 === Number(m[2]) && d.getUTCDate() === Number(m[3]);
}

function safeSomoimLink(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 1000) return '';
    try {
        const url = new URL(value.trim());
        if (url.protocol !== 'https:' || url.username || url.password) return '';
        return url.href;
    } catch (_) { return ''; }
}

function readNoticeEventFields(prefix, suffix) {
    const value = field => (document.getElementById(prefix + field + suffix)?.value || '').trim();
    const eventDate = value('EventDate');
    const eventTime = value('EventTime');
    const eventLocation = value('EventLocation').slice(0, 100);
    const rawUrl = value('EventUrl');
    const eventUrl = safeSomoimLink(rawUrl);
    if (eventDate && !validCalendarDate(eventDate)) throw new Error('행사 날짜를 확인해주세요.');
    if (eventTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(eventTime)) throw new Error('행사 시간을 확인해주세요.');
    if (rawUrl && !eventUrl) throw new Error('소모임 공유 링크는 https:// 로 시작하는 주소를 입력해주세요.');
    if (!eventDate && (eventTime || eventLocation)) throw new Error('시간이나 장소를 입력하려면 행사 날짜도 선택해주세요.');
    return { eventDate: eventDate || null, eventTime: eventTime || null, eventLocation: eventLocation || null, eventUrl: eventUrl || null };
}

function clearNoticeEventFields() {
    ['EventDate', 'EventTime', 'EventLocation', 'EventUrl'].forEach(field => {
        const input = document.getElementById('notice' + field);
        if (input) input.value = '';
    });
}

function renderCalendarEditFields(n, key) {
    return '<fieldset class="event-fields"><legend>달력에 등록할 행사 정보 (선택)</legend>' +
        '<label>행사 날짜<input type="date" min="2000-01-01" max="2099-12-31" id="editNoticeEventDate_' + key + '" value="' + escapeHtml(n.eventDate || '') + '"></label>' +
        '<label>시작 시간<input type="time" id="editNoticeEventTime_' + key + '" value="' + escapeHtml(n.eventTime || '') + '"></label>' +
        '<label>장소<input type="text" maxlength="100" id="editNoticeEventLocation_' + key + '" value="' + escapeHtml(n.eventLocation || '') + '"></label>' +
        '<label>소모임 공유 링크<input type="url" maxlength="1000" id="editNoticeEventUrl_' + key + '" value="' + escapeHtml(n.eventUrl || '') + '"></label></fieldset>';
}

function eventLinkHtml(n) {
    const url = safeSomoimLink(n.eventUrl);
    return url ? '<a class="event-join-link" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">소모임 참여 ↗</a>' : '';
}

function renderNoticeEventMetadata(n) {
    let out = '';
    if (validCalendarDate(n.eventDate)) {
        out += '<span>📅 ' + escapeHtml(n.eventDate) + (n.eventTime ? ' ' + escapeHtml(n.eventTime) : '') + '</span>';
        if (n.eventLocation) out += '<span>📍 ' + escapeHtml(n.eventLocation) + '</span>';
    }
    out += eventLinkHtml(n);
    return out ? '<div class="notice-event-metadata">' + out + '</div>' : '';
}

function startEventCalendarListener() {
    // Separate from the 50-notice feed, so older dated events remain visible in the annual calendar.
    db.ref('bowling_notices').orderByChild('eventDate')
        .startAt('2000-01-01').endAt('2099-12-31').on('value', snap => {
            calendarEvents = snapToList(snap).filter(n => validCalendarDate(n.eventDate))
                .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || String(a.eventTime || '').localeCompare(String(b.eventTime || '')) || String(a.title || '').localeCompare(String(b.title || ''), 'ko'));
            calendarLoadState = 'ready';
            renderEventCalendar();
        }, err => {
            calendarLoadState = 'error';
            console.warn('Calendar events read failed:', err && err.code);
            renderEventCalendar();
        });
}

function findCalendarEvent(key) {
    return calendarEvents.find(n => n._key === key);
}

function eventsForMonth(month) {
    return calendarEvents.filter(n => n.eventDate.slice(0, 7) === month);
}

function eventListHtml(items, withAdmin) {
    if (calendarLoadState === 'loading') return '<p class="event-muted">일정을 불러오는 중입니다.</p>';
    if (calendarLoadState === 'error') return '<p class="event-muted" role="alert">일정을 불러오지 못했습니다. 새로고침 후 다시 확인하세요.</p>';
    if (!items.length) return '<p class="event-muted">등록된 일정이 없습니다.</p>';
    return items.map(n => {
        const day = Number(n.eventDate.slice(8, 10));
        const weekday = new Intl.DateTimeFormat('ko-KR', {weekday:'short',timeZone:'UTC'}).format(new Date(n.eventDate + 'T00:00:00Z'));
        const time = n.eventTime ? '<span>' + escapeHtml(n.eventTime) + '</span>' : '';
        const place = n.eventLocation ? '<span class="event-place">' + escapeHtml(n.eventLocation) + '</span>' : '';
        const edit = withAdmin && isAdmin ? '<button type="button" class="secondary event-edit-btn" data-calendar-edit="' + escapeHtml(n._key) + '">수정</button>' : '';
        return '<article class="event-list-item"><div class="event-date-tile"><strong>' + day + '</strong><span>' + weekday + '</span></div>' +
            '<div class="event-list-info"><span class="event-category">' + escapeHtml(n.category || '행사 일정') + '</span><strong>' + escapeHtml(n.title || '제목 없음') + '</strong>' +
            '<div class="event-list-meta">' + time + place + '</div>' +
            (withAdmin && n.body ? '<p class="event-body">' + escapeHtml(n.body) + '</p>' : '') +
            '<div class="event-list-actions">' + eventLinkHtml(n) + edit + '</div></div></article>';
    }).join('');
}

function renderEventCalendar() {
    if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
    const current = koreaCalendarMonth();
    const next = shiftClubMonth(current, 1);
    const upcoming = document.getElementById('upcomingEventGrid');
    if (upcoming) {
        upcoming.innerHTML = [[current, '이번 달'], [next, '다음 달']].map(([month, title]) => {
            const events = eventsForMonth(month);
            return '<section class="event-month-panel"><div class="event-panel-title"><div><span>' + title + '</span><h4>' + Number(month.slice(5)) + '월 행사</h4></div>' +
                '<span class="event-count">' + (calendarLoadState === 'ready' ? events.length + '건' : '—') + '</span></div>' +
                eventListHtml(events.slice(0, 2), false) + (events.length > 2 ? '<button type="button" class="event-more" data-calendar-open="' + month + '">전체 ' + events.length + '건 보기 ›</button>' : '') + '</section>';
        }).join('');
    }
    const dialog = document.getElementById('eventCalendarDialog');
    if (!dialog || !dialog.open) return;
    const year = calendarYear || Number(current.slice(0, 4));
    const selected = calendarMonth || current;
    document.getElementById('eventCalendarYear').textContent = year + '년';
    const months = document.getElementById('eventCalendarMonths');
    months.innerHTML = Array.from({length: 12}, (_, i) => {
        const month = year + '-' + String(i + 1).padStart(2, '0');
        const entries = eventsForMonth(month);
        const cls = 'event-month-tile' + (month === selected ? ' selected' : '') + (month === current ? ' current' : '') + (month === next ? ' next' : '');
        const hint = month === current ? '이번 달' : month === next ? '다음 달' : '';
        return '<button type="button" class="' + cls + '" data-calendar-month="' + month + '" aria-pressed="' + (month === selected) + '">' +
            '<strong>' + (i + 1) + '월</strong><span>' + (calendarLoadState === 'ready' ? entries.length + '건' : '—') + '</span><small>' + (hint || (entries[0] ? escapeHtml(entries[0].title) : '')) + '</small></button>';
    }).join('');
    document.getElementById('eventMonthDetails').innerHTML = '<h3>' + selected.slice(0,4) + '년 ' + Number(selected.slice(5)) + '월 행사</h3>' + eventListHtml(eventsForMonth(selected), true);
}

function openEventCalendar(month) {
    if (!currentUser || !isApprovedMember) return;
    const current = koreaCalendarMonth();
    calendarMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(month)) ? month : current;
    calendarYear = Number(calendarMonth.slice(0, 4));
    const dialog = document.getElementById('eventCalendarDialog');
    if (!dialog.open) dialog.showModal();
    renderEventCalendar();
}

function closeEventCalendar() {
    const dialog = document.getElementById('eventCalendarDialog');
    if (dialog.open) dialog.close();
}

function moveEventCalendarYear(delta) {
    const year = calendarYear + delta;
    if (year < 2000 || year > 2099) return;
    calendarYear = year;
    calendarMonth = String(year) + '-' + calendarMonth.slice(5);
    renderEventCalendar();
}

document.addEventListener('click', e => {
    const openButton = e.target.closest('[data-calendar-open]');
    if (openButton) openEventCalendar(openButton.dataset.calendarOpen);
    const monthButton = e.target.closest('[data-calendar-month]');
    if (monthButton) {
        calendarMonth = monthButton.dataset.calendarMonth;
        renderEventCalendar();
        const newButton = document.querySelector('[data-calendar-month="' + calendarMonth + '"]');
        if (newButton) newButton.focus();
    }
    const editButton = e.target.closest('[data-calendar-edit]');
    if (editButton && isAdmin && hasAdminPrivilege(currentUser)) {
        const key = editButton.dataset.calendarEdit;
        closeEventCalendar();
        startEditClubNotice(key);
        const title = document.getElementById('editNoticeTitle_' + key);
        if (title) { title.scrollIntoView({block:'center'}); title.focus(); }
    }
});
