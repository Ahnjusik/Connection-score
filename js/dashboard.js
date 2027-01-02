/* Read-only home view: existing authenticated member data, no extra database requests. */
let homeMatchActive = null;
function setHomeMatchActive(active) {
    homeMatchActive = active;
    renderHomeDashboard();
}

function getHomeRecordStats(records, name) {
    let sum = 0, count = 0, best = 0;
    if (!name) return { average: null, best: null, count };
    for (const meeting of records) {
        for (const row of (Array.isArray(meeting.records) ? meeting.records : [])) {
            if (!row || String(row.name || '').trim() !== name.trim()) continue;
            for (const key of ['g1','g2','g3','g4']) {
                const score = Number(row[key]);
                if (!Number.isFinite(score) || score <= 0 || score > 300) continue;
                sum += score; count++; best = Math.max(best, score);
            }
        }
    }
    return { average: count ? sum / count : null, best: count ? best : null, count };
}

function renderHomeDashboard() {
    if (!currentUser || !isApprovedMember) return;
    const el = id => document.getElementById(id);
    if (!el('homeGreeting')) return;
    el('homeGreeting').textContent = (currentUser.name || '회원') + '님, 안녕하세요!';
    el('homeDate').textContent = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(new Date());
    el('homeMatchStatus').textContent = homeMatchActive === null ? '경기 상태 확인 중' : homeMatchActive ? '● 경기 진행 중' : '● 경기 대기 중';
    el('homeMatchStatus').classList.toggle('is-live', homeMatchActive === true);
    el('homeMatchTitle').textContent = homeMatchActive ? '지금 진행 중인 '+(publishedTeamSettings.matchType || '경기') : '실시간 경기';
    el('homeMatchDescription').textContent = homeMatchActive === false ? '다음 정모에서 실시간 점수를 기록하세요.' : '라이브 점수판에서 경기 상황을 확인하세요.';
    const hidden=isMemberHidden(currentUser.name);
    const stats = getHomeRecordStats(hidden ? [] : history, currentUser.name);
    el('homeAverage').textContent = stats.average === null ? '—' : stats.average.toFixed(1);
    el('homeBest').textContent = stats.best === null ? '—' : stats.best;
    el('homeGames').textContent = stats.count || '—';
    el('homeStatsHint').textContent = hidden ? '통계 제외된 회원입니다.' : stats.count ? '저장된 전체 경기 기록 기준' : '표시할 개인 경기 기록이 아직 없습니다.';
    const events = el('homeEvents');
    const month = koreaCalendarMonth(), next = shiftClubMonth(month, 1);
    events.innerHTML = [[month,'이번 달'],[next,'다음 달']].map(([m,label]) =>
        '<section class="home-month"><h4>'+label+' · '+Number(m.slice(5))+'월</h4>'+eventListHtml(eventsForMonth(m).slice(0,1), false)+'</section>').join('');
    const list = el('homeNotices');
    if (!clubNotices.length) {
        list.innerHTML = '<p class="home-muted">표시할 공지가 없습니다.</p>';
    } else {
        list.innerHTML = clubNotices.slice(0,3).map(n => '<div class="home-notice"><span>'+escapeHtml(n.category || '공지')+'</span><strong>'+(n.isPinned ? '📌 ' : '')+escapeHtml(n.title || '제목 없음')+'</strong></div>').join('');
    }
}

function setConnectionTheme(theme) {
    const dark = theme === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const button = document.getElementById('themeToggle');
    if (button) {
        button.innerHTML = dark ? '☀ <span>라이트 모드</span>' : '◐ <span>다크 모드</span>';
        button.setAttribute('aria-pressed', String(dark));
        button.setAttribute('aria-label', dark ? '밝은 화면으로 전환' : '어두운 화면으로 전환');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#161b24' : '#f7f8fa';
}
function toggleConnectionTheme() {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    setConnectionTheme(theme);
    try { localStorage.setItem('connection-theme', theme); } catch (_) {}
}
try { setConnectionTheme(localStorage.getItem('connection-theme') === 'dark' ? 'dark' : 'light'); }
catch (_) { setConnectionTheme('light'); }
