/* Equal-duration comparison based on actual games, not meeting-average averages. */
function calculateGrowthRanking(records, baselineStart, baselineEnd, recentStart, recentEnd, minGames, hideMember) {
    const grouped = new Map();
    for (const h of records || []) {
        const month = monthKey(h.date);
        if (!month) continue;
        const period = month >= baselineStart && month <= baselineEnd ? 'before' :
            month >= recentStart && month <= recentEnd ? 'after' : '';
        if (!period) continue;
        for (const r of h.records || []) {
            const name = String(r.name || '').trim();
            if (!name || hideMember(name)) continue;
            const score = getAccurateRecordStats(r);
            if (!score.validGames || !Number.isFinite(score.total) || score.total < 0) continue;
            if (!grouped.has(name)) grouped.set(name, {name, before:{total:0,games:0}, after:{total:0,games:0}});
            const bucket = grouped.get(name)[period];
            bucket.total += score.total;
            bucket.games += score.validGames;
        }
    }
    const eligible = [];
    let excluded = 0;
    for (const row of grouped.values()) {
        if (row.before.games < minGames || row.after.games < minGames || row.before.total <= 0) {
            excluded++;
            continue;
        }
        const beforeAvg = row.before.total / row.before.games;
        const afterAvg = row.after.total / row.after.games;
        const gain = afterAvg - beforeAvg;
        eligible.push({name:row.name, beforeAvg, afterAvg, gain, rate:gain / beforeAvg * 100, beforeGames:row.before.games, afterGames:row.after.games});
    }
    return {eligible, excluded};
}

function renderGrowthStats() {
    const currentMonth = koreaCalendarMonth();
    const end = shiftClubMonth(currentMonth, -1);
    const initial = [shiftClubMonth(end,-5),shiftClubMonth(end,-3),shiftClubMonth(end,-2),end];
    const ids = ['growthBaseStart','growthBaseEnd','growthRecentStart','growthRecentEnd'];
    const inputs = ids.map(id => document.getElementById(id));
    if (inputs.some(input => !input)) return;
    inputs.forEach((input, i) => { input.min = '2000-01'; input.max = currentMonth; if (!input.value) input.value = initial[i]; });
    const [baselineStart, baselineEnd, recentStart, recentEnd] = inputs.map(input => input.value);
    const minGames = Number(document.getElementById('growthMinGames').value) || 8;
    const sortBy = document.getElementById('growthSort').value;
    const summary = document.getElementById('growthPeriodSummary');
    const ranking = document.getElementById('growthRanking');
    if (inputs.some(input => !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.value) || input.value < '2000-01' || input.value > currentMonth) ||
        baselineStart > baselineEnd || recentStart > recentEnd || baselineEnd >= recentStart) {
        summary.textContent = '기준 기간과 비교 기간의 시작·종료 월을 확인해주세요. 두 기간은 겹치면 안 됩니다.';
        ranking.innerHTML = '';
        return;
    }
    const monthIndex = value => Number(value.slice(0,4))*12 + Number(value.slice(5));
    const unequalPeriods = monthIndex(baselineEnd)-monthIndex(baselineStart) !== monthIndex(recentEnd)-monthIndex(recentStart);
    const {eligible, excluded} = calculateGrowthRanking(history, baselineStart, baselineEnd, recentStart, recentEnd, minGames, isMemberHidden);
    const metric = sortBy === 'points' ? 'gain' : 'rate';
    eligible.sort((a,b) => b[metric]-a[metric] || b.gain-a.gain || b.afterGames-a.afterGames || a.name.localeCompare(b.name,'ko'));
    const format = n => (n > 0 ? '+' : '') + n.toFixed(1);
    summary.innerHTML = '<div><span>비교 기준</span><strong>' + baselineStart + ' ~ ' + baselineEnd + '</strong></div>' +
        '<div><span>비교 기간</span><strong>' + recentStart + ' ~ ' + recentEnd + '</strong></div>' +
        '<p>기간별 ' + minGames + '게임 이상 · 비교 가능 ' + eligible.length + '명 · 기록 부족/기준 에버 없음 ' + excluded + '명 제외' +
        (recentEnd === currentMonth ? ' · 이번 달 진행 중' : '') + (unequalPeriods ? ' · 비교 기간 길이가 다릅니다.' : '') + '</p>';
    if (!eligible.length) {
        ranking.innerHTML = '<div class="empty-stats">비교 가능한 기록이 없습니다. 기간이나 최소 게임 수를 조정해 보세요.</div>';
        return;
    }
    const maxGain = Math.max(1, ...eligible.map(r => Math.abs(r[metric])));
    ranking.innerHTML = eligible.map((r,i) => {
        const cls = r.gain > 0 ? 'positive' : r.gain < 0 ? 'negative' : 'neutral';
        const pct = Math.min(100, Math.abs(r[metric]) / maxGain * 100);
        return '<article class="growth-row"><div class="growth-row-head"><span class="growth-rank">' + (i+1) + '</span><strong>' + escapeHtml(r.name) + '</strong>' +
            '<div class="growth-result ' + cls + '"><strong>' + format(r[metric]) + (metric === 'rate' ? '%' : '점') + '</strong><span>' + format(r[metric === 'rate' ? 'gain' : 'rate']) + (metric === 'rate' ? '점' : '%') + '</span></div></div>' +
            '<div class="growth-avg-line"><div><small>기준 에버</small><b>' + r.beforeAvg.toFixed(1) + '</b><small>' + r.beforeGames + '게임</small></div><span aria-hidden="true">→</span>' +
            '<div><small>비교 에버</small><b>' + r.afterAvg.toFixed(1) + '</b><small>' + r.afterGames + '게임</small></div></div>' +
            '<div class="growth-bar ' + cls + '" aria-hidden="true"><i style="width:' + pct.toFixed(1) + '%"></i></div></article>';
    }).join('');
}
