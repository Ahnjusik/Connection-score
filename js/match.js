document.getElementById('playerName').addEventListener('keypress', function (e) {
    if (e.key === 'Enter') document.getElementById('playerScore').focus();
});
document.getElementById('playerScore').addEventListener('keypress', function (e) {
    if (e.key === 'Enter') addPlayer();
});

document.getElementById('scoreTableBody').addEventListener('input', (e) => {
    const el = e.target;
    if (!el.classList.contains('score-input')) return;
    const pid = el.dataset.id, g = el.dataset.game;
    const val = el.value === '' ? null : parseFloat(el.value);
    if (val !== null && (isNaN(val) || val < 0 || val > 300)) {
        el.style.borderColor = '#ef4444';
        return;
    }
    el.style.borderColor = '';
    queueLiveWrite(pid, `g${g}`, val);
    refreshRowTotals(pid);
});

document.getElementById('scoreTableBody').addEventListener('change', (e) => {
    const el = e.target;
    if (!el.classList.contains('cover-checkbox')) return;
    queueLiveWrite(el.dataset.id, `c${el.dataset.game}`, el.checked);
});

function syncAdminTeamControlUI(settings) {
    if (!settings) return;
    const radio = document.querySelector(`input[name="teamMode"][value="${settings.mode || 'current'}"]`);
    if (radio) radio.checked = true;
    syncTeamGameEditor();
    const hs = document.getElementById('historyStartMonth');
    const he = document.getElementById('historyEndMonth');
    if (hs && settings.startMonth && Array.from(hs.options).some(o => o.value === settings.startMonth)) {
        hs.value = settings.startMonth;
    }
    if (he && settings.endMonth && Array.from(he.options).some(o => o.value === settings.endMonth)) {
        he.value = settings.endMonth;
    }
}

function handleCustomTeamSpinnerInput(inputEl) {
    const raw = inputEl.value;
    if (raw === '') { prevCustomTeamSpinnerVal = null; return; }
    const num = parseInt(raw, 10);
    if (isNaN(num)) return;
    if (num <= 1) {
        inputEl.value = '2';
        prevCustomTeamSpinnerVal = 2;
        return;
    }
    prevCustomTeamSpinnerVal = num;
}

function applyCustomTeamCount(rawVal) {
    const inputEl = document.getElementById('customTeamCountInput');
    const trimmed = String(rawVal || '').trim();
    const parsed = parseInt(trimmed, 10);

    if (trimmed === '' || isNaN(parsed) || parsed <= 1) {
        if (inputEl) inputEl.value = '2';
        prevCustomTeamSpinnerVal = 2;
        changeTeamCount('2');
        return;
    }
    prevCustomTeamSpinnerVal = parsed;
    changeTeamCount(String(Math.min(parsed, 20)));
}

function changeTeamCount(val) {
    if (!val) return;
    if ([1,2,3,4].some(g=>gameTeamMode(publishedTeamSettings,g)!=='auto') && document.getElementById('resultCard').style.display === 'block' && String(val) !== currentTeamCount) return alert('직접 편성 또는 팀 유지 설정 중에는 먼저 해당 게임을 자동 편성으로 변경해주세요.');
    checkAdminAndExecute(() => {
        currentTeamCount = String(val);
        updateTeamCountUI(currentTeamCount);
        db.ref('bowling_teamCount').set(currentTeamCount).catch(dbErr);
        updateAuthUI();
        computeAndRenderTeams();
    });
}

function updateTeamCountUI(val) {
    const strVal = String(val);
    const quickBtns = document.querySelectorAll('.team-count-btn');
    let matchedQuick = false;
    quickBtns.forEach(btn => {
        if (btn.getAttribute('data-value') === strVal) {
            btn.classList.add('active');
            matchedQuick = true;
        } else {
            btn.classList.remove('active');
        }
    });
    const customInput = document.getElementById('customTeamCountInput');
    if (customInput) {
        if (!matchedQuick && strVal !== 'solo') {
            customInput.value = strVal;
            prevCustomTeamSpinnerVal = parseInt(strVal, 10) || 2;
            customInput.classList.add('active');
        } else {
            customInput.value = '';
            prevCustomTeamSpinnerVal = null;
            customInput.classList.remove('active');
        }
    }
}

function applyAvgPreset(presetKey) {
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    const activeBtn = document.getElementById(`preset_${presetKey}`);
    if (activeBtn) activeBtn.classList.add('active');

    const startSelect = document.getElementById('targetStartMonthSelect');
    const endSelect = document.getElementById('targetEndMonthSelect');
    if (!startSelect || !endSelect) return;

    const months = Array.from(startSelect.options).map(o => o.value).filter(v => v && v !== 'all').sort();

    if (presetKey === 'all' || months.length === 0) {
        startSelect.value = 'all';
        endSelect.value = 'all';
    } else {
        const countMap = { '1m': 1, '3m': 3, '6m': 6 };
        const n = countMap[presetKey] || 3;
        startSelect.value = months[Math.max(0, months.length - n)];
        endSelect.value = months[months.length - 1];
    }
    refreshPlayerScoresByMonth();
}

function onTargetMonthManualChange() {
    document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('active'));
    refreshPlayerScoresByMonth();
}

function refreshPlayerScoresByMonth() {
    if (!isAdmin) return;
    const startMonth = document.getElementById('targetStartMonthSelect').value;
    const endMonth = document.getElementById('targetEndMonthSelect').value;

    const updates = {};
    players.forEach(p => {
        if (p.isDummy) return;
        const autoAvg = calculateMemberAvgForRange(p.name, startMonth, endMonth);
        if (autoAvg !== null) {
            updates[`bowling_players/${p._key}/score`] = autoAvg;
            updates[`bowling_players/${p._key}/isAuto`] = true;
        } else {
            updates[`bowling_players/${p._key}/isAuto`] = false;
        }
    });
    if (Object.keys(updates).length > 0) db.ref().update(updates).catch(dbErr);
}

function addPlayer() {
    checkAdminAndExecute(() => {
        const nameInput = document.getElementById('playerName');
        const scoreInput = document.getElementById('playerScore');
        const name = nameInput.value.trim().slice(0, 20);
        let score = parseFloat(scoreInput.value);
        if (!name) return alert('이름을 입력해주세요.');
        if (players.some(p=>!p.isDummy&&memberNameKey(p.name)===memberNameKey(name))) return alert('이미 등록된 회원입니다. 명부에서 기존 회원을 선택해주세요.');

        const isDummy = name.includes('더미') || name.includes('휴식') || name.includes('용병');
        const startMonth = document.getElementById('targetStartMonthSelect').value;
        const endMonth = document.getElementById('targetEndMonthSelect').value;
        let isAuto = false;

        if (isNaN(score) || score <= 0) {
            if (isDummy) { score = 100; }
            else {
                const autoAvg = calculateMemberAvgForRange(name, startMonth, endMonth);
                if (autoAvg !== null) { score = autoAvg; isAuto = true; } else { score = 0; }
            }
        }
        const newRef = db.ref('bowling_players').push();
        newRef.set({ id: Date.now(), name, score, checked: true, isAuto, isDummy }).catch(dbErr);
        nameInput.value = ''; scoreInput.value = ''; nameInput.focus();
    });
}

function findPlayer(key) { return players.find(p => p._key === key); }

function updatePlayerScore(key, newScore) {
    if (!isAdmin) return;
    const parsed = parseFloat(newScore);
    if (!isNaN(parsed) && parsed >= 0) {
        const updates={}; rosterRowsForKey(players,key).forEach(p=>{updates['bowling_players/'+p._key+'/score']=parsed;updates['bowling_players/'+p._key+'/isAuto']=false;});
        if(Object.keys(updates).length)db.ref().update(updates).catch(dbErr);
    }
}

function toggleCheck(key) {
    if (!isAdmin) return;
    const group=rosterRowsForKey(players,key);
    const next=!group.some(p=>p.checked===true);
    const updates={};group.forEach(p=>updates['bowling_players/'+p._key+'/checked']=next);
    if(Object.keys(updates).length)db.ref().update(updates).catch(dbErr);
}

function toggleAll(status) {
    checkAdminAndExecute(() => {
        const updates = {};
        players.forEach(p => { updates[`bowling_players/${p._key}/checked`] = status; });
        if (Object.keys(updates).length > 0) db.ref().update(updates).catch(dbErr);
    });
}

function removePlayer(key) {
    const player = findPlayer(key);
    if (!player) return;

    checkAdminAndExecute(() => {
        if (confirm(`'${player.name}'님을 명부에서 삭제하시겠습니까? (접속 권한과 기록은 유지됩니다)`)) {
            // Roster removal is separate from account revocation.
            const updates={}; rosterRowsForKey(players,key).forEach(p=>updates['bowling_players/'+p._key]=null);
            if(Object.keys(updates).length)db.ref().update(updates).catch(dbErr);
        }
    });
}

function toggleExpandPlayerList() {
    isPlayerListExpanded = !isPlayerListExpanded;
    const container = document.getElementById('playerListContainer');
    const btn = document.getElementById('expandListBtn');
    if (isPlayerListExpanded) { container.classList.add('expanded'); btn.innerText = "접기"; btn.style.backgroundColor = "#475569"; }
    else { container.classList.remove('expanded'); btn.innerText = "펼치기"; btn.style.backgroundColor = "#0284c7"; }
}

function renderPlayerList() {
    const container = document.getElementById('playerListContainer');
    const roster=uniqueRoster(players);
    const checked = roster.filter(p => p.checked);
    document.getElementById('selectedPlayerCount').textContent = checked.length + '명 (실회원 ' + checked.filter(p => !p.isDummy).length + '명)';
    const duplicates=players.length-roster.length;
    const button=document.getElementById('cleanupDuplicateRosterBtn');
    if (button) {button.style.display=duplicates?'inline-block':'none';button.textContent='중복 '+duplicates+'건 정리';}
    if (roster.length === 0) return container.innerHTML = `<div class="empty-stats">등록된 회원이 없습니다.</div>`;
    container.innerHTML = [...roster].sort((a,b) => String(a.name || '').localeCompare(String(b.name || ''), 'ko')).map(p => {
        const key = escapeHtml(p._key);
        return `
        <div class="player-item">
            <div class="player-info">
                <input type="checkbox" id="chk_${key}" ${p.checked ? 'checked' : ''} data-change="player-check" data-key="${key}">
                <label for="chk_${key}" style="cursor: pointer;"><strong>${escapeHtml(p.name)}</strong> ${p.isDummy ? '<span class="dummy-badge">더미</span>' : (p.isAuto ? '<span class="auto-badge">자동</span>' : '')}</label>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
                <input type="number" class="edit-score-input" value="${Number(p.score) || 0}" data-change="player-score" data-key="${key}">점
                <button class="delete-btn" data-act="player-del" data-key="${key}">삭제</button>
            </div>
        </div>`;
    }).join('');
}

function syncTeamGameEditor() {
    const first=currentGameTab===1;
    document.getElementById('teamEditorHeading').textContent='[관리자] '+currentGameTab+'게임 팀 편성 설정';
    document.getElementById('firstGameModeControls').style.display=first?'flex':'none';
    document.getElementById('laterGameModeControls').style.display=first?'none':'flex';
    document.getElementById('laterGameMode').value=gameTeamMode(publishedTeamSettings,currentGameTab);
    toggleTeamMode();
}
function toggleTeamMode() {
    const mode = currentGameTab===1 ? document.querySelector('input[name="teamMode"]:checked')?.value || 'current' : document.getElementById('laterGameMode').value;
    document.getElementById('historyModeUI').style.display = currentGameTab===1 && mode === 'history' ? 'flex' : 'none';
    renderManualTeamEditor(mode);
}

function initMatch() {
    checkAdminAndExecute(() => {
        const activePlayers = uniqueRoster(players).filter(p => p.checked);
        if (activePlayers.length < 1) return alert('최소 1명 이상 체크해주세요.');

        currentGameTab=1;
        const selectedMode = document.querySelector('input[name="teamMode"]:checked')?.value || 'current';
        const teamCount = parseInt(currentTeamCount,10);
        if (currentTeamCount !== 'solo' && activePlayers.length < teamCount) return alert('팀 수보다 참석 인원이 적습니다. 팀 수를 줄이거나 개인전을 선택해주세요.');
        const initialSettings = {
            mode: selectedMode === 'manual' ? 'current' : selectedMode,
            matchType: document.getElementById('matchTypeSelect').value,
            startMonth: document.getElementById('historyStartMonth')?.value || 'all',
            endMonth: document.getElementById('historyEndMonth')?.value || 'all'
        };

        db.ref().update({
            bowling_activePlayers: activePlayers.map(stripMeta),
            bowling_publishedTeamSettings: initialSettings,
            bowling_liveScores: null,
            bowling_matchActive: true
        }).then(() => alert('경기가 시작되었습니다!')).catch(dbErr);
    });
}

function cancelMatch() {
    checkAdminAndExecute(() => {
        if (confirm("정모를 취소하시겠습니까?")) {
            db.ref().update({ bowling_matchActive: false, bowling_liveScores: null }).catch(dbErr);
        }
    });
}

function confirmAndPublishTeams() {
    checkAdminAndExecute(async () => {
        const mode = currentGameTab===1 ? document.querySelector('input[name="teamMode"]:checked').value : document.getElementById('laterGameMode').value;
        const startMonth = document.getElementById('historyStartMonth').value;
        const endMonth = document.getElementById('historyEndMonth').value;

        try {
            const game=currentGameTab;
            const next={...publishedTeamSettings, matchType:publishedTeamSettings.matchType||defaultMatchType()};
            if (game===1) {
                Object.assign(next,{mode,startMonth,endMonth});
                if(mode==='manual'){const assignment=readManualAssignments();if(!assignment)return;next.manualTeams=assignment;}
                else delete next.manualTeams;
            } else {
                next.gameTeamModes={...(next.gameTeamModes||{}),[game]:mode};
                next.manualTeamsByGame={...(next.manualTeamsByGame||{})};
                if(mode==='manual'){const assignment=readManualAssignments();if(!assignment)return;next.manualTeamsByGame[game]=assignment;}
                else if(mode==='keep'){
                    const assignment={};calculateTeamsForGame(game-1).forEach((t,i)=>t.members.forEach(p=>assignment[String(p.id)]=i+1));
                    if(!validManualAssignments(assignment,matchResults,Number(currentTeamCount)))return alert('직전 게임의 편성을 확인해주세요.');
                    next.manualTeamsByGame[game]=assignment;
                } else delete next.manualTeamsByGame[game];
            }
            await db.ref('bowling_publishedTeamSettings').set(next);
        } catch (err) { return dbErr(err); }

        const attendeeNames = matchResults.map(p => String(p.name).trim()).filter(Boolean);
        const result = await triggerGasPushNotification({
            targetType: 'attendees',
            attendeeNames: attendeeNames,
            title: `[Connection] ${currentTeamCount}팀 편성 확정 안내`,
            body: `${currentGameTab}게임 팀 편성이 확정되었습니다. 앱에서 본인 팀과 실시간 스코어를 확인하세요!`
        });

        alert(result === 'ok' || result === 'unknown'
            ? '팀 편성이 확정되고 참석자 푸시 알림을 요청했습니다.'
            : '팀 편성은 확정되었지만 푸시 알림은 발송되지 않았습니다.');
    });
}

function updatePublishedModeUI() {
    const mode=gameTeamMode(publishedTeamSettings,currentGameTab);
    const text = mode==='manual' ? currentGameTab+'게임 직접 편성' : mode==='keep' ? '직전 게임 팀 유지' : currentGameTab>1 ? '직전 게임 점수 자동 편성' : publishedTeamSettings.mode === 'current' ? '당일 에버리지 기준' : `누적 에버리지 (${publishedTeamSettings.startMonth} ~ ${publishedTeamSettings.endMonth})`;
    document.getElementById('publishedModeDisplay').innerText = text;
}

function switchGameTab(gameNum) {
    currentGameTab = gameNum;
    for (let i = 1; i <= 4; i++) {
        const btn = document.getElementById(`gTab${i}`);
        if (btn) btn.style.background = (i === gameNum) ? 'var(--primary-color)' : '#64748b';
    }
    syncTeamGameEditor();
    updatePublishedModeUI();
    computeAndRenderTeams();
}

function calculateTeamsForGame(gameNum) {
    if (currentTeamCount === 'solo') return [];

    const teamCount = Math.max(2, Math.min(20, parseInt(currentTeamCount, 10) || 4));
    const mode = publishedTeamSettings.mode || 'current';
    const startMonth = publishedTeamSettings.startMonth || 'all';
    const endMonth = publishedTeamSettings.endMonth || 'all';

    const evalPlayers = matchResults.map(p => {
        let score = 0;
        if (gameNum === 1) {
            score = p.score;
            if (mode === 'history') {
                const avgVal = calculateMemberAvgForRange(p.name, startMonth, endMonth);
                if (avgVal !== null) score = avgVal;
            }
        } else {
            const pLive = liveScores[p.id] || {};
            const prevScore = parseFloat(pLive[`g${gameNum - 1}`]);
            if (!isNaN(prevScore) && prevScore > 0) {
                score = prevScore;
            } else {
                score = p.score;
                if (mode === 'history') {
                    const avgVal = calculateMemberAvgForRange(p.name, startMonth, endMonth);
                    if (avgVal !== null) score = avgVal;
                }
            }
        }
        return { ...p, sortingScore: score };
    });

    evalPlayers.sort((a, b) => b.sortingScore - a.sortingScore);

    const teams = Array.from({ length: teamCount }, () => ({ memberIds: new Set(), members: [], totalScore: 0, liveSumScore: 0 }));

    const gameMode=gameTeamMode(publishedTeamSettings,gameNum);
    let specified=gameManualAssignments(publishedTeamSettings,gameNum);
    if(gameMode==='keep' && gameNum>1 && !validManualAssignments(specified,evalPlayers,teamCount)) {
        specified={}; calculateTeamsForGame(gameNum-1).forEach((t,i)=>t.members.forEach(p=>specified[String(p.id)]=i+1));
    }
    const manual=gameMode!=='auto' && validManualAssignments(specified,evalPlayers,teamCount);
    evalPlayers.forEach((player) => {
        const minLen = Math.min(...teams.map(t => t.members.length));
        let best = null;
        teams.forEach((t) => {
            if (t.members.length !== minLen) return;
            if (best === null || t.totalScore < best.totalScore) best = t;
        });
        const team = manual ? teams[Number(specified[String(player.id)]) - 1] : best || teams[0];

        const pLive = liveScores[player.id] || {};
        const dispScore = parseFloat(pLive[`g${gameNum}`]) || 0;

        team.memberIds.add(player.id);
        team.members.push({ ...player, displayGameScore: dispScore });
        team.totalScore += player.sortingScore;
        team.liveSumScore += dispScore;
    });

    return teams;
}

function computeAndRenderTeams() {
    const isSolo = currentTeamCount === 'solo';

    document.getElementById('teamsContainer').style.display = isSolo ? 'none' : 'grid';
    document.getElementById('gameTabContainer').style.display = isSolo ? 'none' : 'flex';
    document.getElementById('teamModeNoticeBox').style.display = isSolo ? 'none' : 'block';
    document.getElementById('resultCardTitle').innerText = isSolo ? '🎮 게임별 실시간 스코어 (개인전)' : `🎮 게임별 실시간 팀 매칭 & 스코어 (${currentTeamCount}팀)`;

    if (isSolo) {
        for (let g = 1; g <= 4; g++) document.getElementById(`thG${g}`).innerText = `${g}게임 (올커버)`;
        matchResults.forEach(p => {
            for (let g = 1; g <= 4; g++) {
                const badgeElem = document.getElementById(`team_badge_g${g}_${p.id}`);
                if (badgeElem) badgeElem.style.display = 'none';
            }
        });
        return;
    }

    for (let g = 1; g <= 4; g++) document.getElementById(`thG${g}`).innerText = `${g}게임 (올커버/팀)`;

    const currentTeams = calculateTeamsForGame(currentGameTab);
    const fairness=document.getElementById('teamFairnessNotice');
    const adjusted=adjustedTeamScores(currentTeams);
    const hasMissing=adjusted.some(t=>t.missing>0);
    const allComplete=adjusted.every(t=>t.complete);
    fairness.textContent=hasMissing ? '인원이 부족한 팀: 최대 인원 팀들의 최저 실점수 × 부족 인원을 더합니다. 모든 점수가 입력되면 순위가 확정됩니다.' : '';
    if (gameTeamMode(publishedTeamSettings,currentGameTab)==='manual' && !validManualAssignments(gameManualAssignments(publishedTeamSettings,currentGameTab),matchResults,currentTeams.length)) fairness.textContent='직접 편성 정보가 맞지 않아 자동 편성으로 표시됩니다. 팀 편성을 다시 확정해주세요.';
    const uniqueLiveScores=allComplete?[...new Set(adjusted.map(t=>t.adjusted))].sort((a,b)=>b-a):[];

    document.getElementById('teamsContainer').innerHTML = currentTeams.map((team, idx) => {
        const avg = team.members.length > 0 ? (team.totalScore / team.members.length).toFixed(1) : 0;
        const completed = team.members.filter(m => m.displayGameScore > 0).length;
        const liveAvg = completed ? (team.liveSumScore / completed).toFixed(1) : '—';
        let rankClass = '';
        const result=adjusted[idx];
        if (allComplete && result.adjusted !== null) {
            if (result.adjusted === uniqueLiveScores[0]) rankClass = 'rank-1';
            else if (result.adjusted === uniqueLiveScores[1]) rankClass = 'rank-2';
            else rankClass = 'rank-3';
        }

        return `
            <div class="team-box ${rankClass}">
                <h3>팀 ${idx + 1} <span style="font-size:12px;">(${allComplete ? '보정 '+result.adjusted : '실점수 '+team.liveSumScore})</span></h3>
                <div class="team-stats">기준점수 합계: ${team.totalScore.toFixed(1)} | 평균: ${avg}<br>실합계: ${team.liveSumScore} · 평균: ${liveAvg} · 입력 ${completed}/${team.members.length}명${result.missing ? '<br>더미 '+result.missing+'명 × '+(result.dummy===null?'대기':result.dummy+'점')+' · 보정 합계 '+(result.adjusted===null?'대기':result.adjusted)+'점' : ''}${allComplete ? '<br>보정 순위: '+(uniqueLiveScores.indexOf(result.adjusted)+1)+'위' : ''}</div>
                <div>${team.members.map(m => `
                    <div class="team-member">
                        <span>${escapeHtml(m.name)}</span>
                        <span style="display: flex; gap: 6px; align-items: center;">
                            <span style="font-size: 11px; color: #64748b;">(직전:${m.sortingScore})</span>
                            <strong style="color: var(--primary-color); font-size: 13px;">${m.displayGameScore > 0 ? m.displayGameScore + '점' : '-'}</strong>
                        </span>
                    </div>`).join('')}
                </div>
            </div>`;
    }).join('');

    for (let g = 1; g <= 4; g++) {
        const gTeams = calculateTeamsForGame(g);
        matchResults.forEach(p => {
            let assignedTeam = 1;
            gTeams.forEach((t, tIndex) => { if (t.memberIds.has(p.id)) assignedTeam = tIndex + 1; });

            const badgeElem = document.getElementById(`team_badge_g${g}_${p.id}`);
            if (badgeElem) {
                badgeElem.style.display = 'inline-block';
                badgeElem.innerText = `[팀 ${assignedTeam}]`;
                const colorIdx = ((assignedTeam - 1) % 10) + 1;
                badgeElem.className = `team-badge team-badge-${colorIdx}`;
            }
        });
    }
}

function renderScoreTable(activePlayers) {
    matchResults = activePlayers;
    const isSolo = currentTeamCount === 'solo';

    document.getElementById('scoreTableBody').innerHTML = activePlayers.map(p => {
        const pid = escapeHtml(p.id);
        return `
        <tr>
            <td style="font-weight: 600; font-size:13px;">${escapeHtml(p.name)} ${p.isDummy ? '(더미)' : ''}</td>
            ${[1, 2, 3, 4].map(g => `
                <td>
                    <div style="display:flex; flex-direction:column; align-items:center; gap:2px;">
                        <div style="display:flex; align-items:center; gap:2px;">
                            <input type="number" min="0" max="300" class="score-input" data-id="${pid}" data-game="${g}">
                            <label style="font-size:10px; cursor:pointer;"><input type="checkbox" class="cover-checkbox" data-id="${pid}" data-game="${g}">올커버</label>
                        </div>
                        <span id="team_badge_g${g}_${pid}" class="team-badge team-badge-1" style="${isSolo ? 'display:none;' : ''}">[팀 1]</span>
                    </div>
                </td>
            `).join('')}
            <td id="tot_${pid}" style="font-weight: 600;">0</td>
            <td id="avg_${pid}">0.0</td>
        </tr>`;
    }).join('');
    updateScoreTableInputsFromLive(activePlayers);
    if (typeof syncTeamGameEditor === 'function') syncTeamGameEditor();
}

function queueLiveWrite(pid, field, value) {
    if (!liveScores[pid]) liveScores[pid] = {};
    if (value === null) delete liveScores[pid][field]; else liveScores[pid][field] = value;

    const path = `bowling_liveScores/${pid}/${field}`;
    pendingLive[path] = true;
    clearTimeout(liveTimers[path]);
    liveTimers[path] = setTimeout(() => {
        db.ref(path).set(value).catch(err => {
            console.warn('점수 저장 실패', err);
            showInAppToast('점수 저장 실패', err && err.code === 'PERMISSION_DENIED' ? '권한이 없거나 허용 범위(0~300)를 벗어났습니다.' : '네트워크를 확인해 주세요.');
        }).finally(() => { delete pendingLive[path]; });
    }, 300);
}

function refreshRowTotals(pid) {
    let sum = 0, count = 0;
    for (let g = 1; g <= 4; g++) {
        const inp = document.querySelector(`input.score-input[data-id="${pid}"][data-game="${g}"]`);
        const v = inp ? parseFloat(inp.value) : NaN;
        if (!isNaN(v) && v > 0) { sum += v; count++; }
    }
    const totElem = document.getElementById(`tot_${pid}`);
    const avgElem = document.getElementById(`avg_${pid}`);
    if (totElem) totElem.innerText = sum;
    if (avgElem) avgElem.innerText = count > 0 ? (sum / count).toFixed(1) : '0.0';
}

function updateScoreTableInputsFromLive(activePlayers) {
    activePlayers.forEach(p => {
        const pScores = liveScores[p.id] || {};
        for (let g = 1; g <= 4; g++) {
            const inputElem = document.querySelector(`input.score-input[data-id="${p.id}"][data-game="${g}"]`);
            const coverElem = document.querySelector(`input.cover-checkbox[data-id="${p.id}"][data-game="${g}"]`);
            if (inputElem) {
                const path = `bowling_liveScores/${p.id}/g${g}`;
                if (document.activeElement !== inputElem && !pendingLive[path]) {
                    const serverVal = pScores[`g${g}`] !== undefined ? String(pScores[`g${g}`]) : '';
                    if (inputElem.value !== serverVal) inputElem.value = serverVal;
                }
            }
            if (coverElem) {
                const cpath = `bowling_liveScores/${p.id}/c${g}`;
                if (document.activeElement !== coverElem && !pendingLive[cpath]) {
                    coverElem.checked = pScores[`c${g}`] === true;
                }
            }
        }
        refreshRowTotals(p.id);
    });
    computeAndRenderTeams();
}

function saveMatchRecord() {
    checkAdminAndExecute(() => {
        if (matchResults.length === 0) return;

        const invalidInputs = Array.from(document.querySelectorAll('#scoreTableBody input.score-input')).filter(inp => {
            if (inp.value === '') return false;
            const v = parseFloat(inp.value);
            return isNaN(v) || v < 0 || v > 300;
        });
        if (invalidInputs.length > 0) {
            invalidInputs[0].style.borderColor = '#ef4444';
            invalidInputs[0].focus();
            return alert('점수는 0~300 사이의 값만 입력할 수 있습니다. 빨간색 입력칸을 확인해주세요.');
        }

        const dateStr = koreaMatchDate();
        const matchType = publishedTeamSettings.matchType || defaultMatchType();
        const dayPart = dateStr.split(' ')[0];

        const q = (sel) => document.querySelector(sel);
        let records = matchResults.map(p => {
            const gv = (g) => parseFloat(q(`input.score-input[data-id="${p.id}"][data-game="${g}"]`).value) || 0;
            const cv = (g) => q(`input.cover-checkbox[data-id="${p.id}"][data-game="${g}"]`).checked;
            const g1 = gv(1), g2 = gv(2), g3 = gv(3), g4 = gv(4);
            const c1 = g1 > 0 && cv(1), c2 = g2 > 0 && cv(2), c3 = g3 > 0 && cv(3), c4 = g4 > 0 && cv(4);

            const stats = getAccurateRecordStats({ g1, g2, g3, g4 });
            const coverCount = (c1 ? 1 : 0) + (c2 ? 1 : 0) + (c3 ? 1 : 0) + (c4 ? 1 : 0);

            return { name: String(p.name).trim(), g1, g2, g3, g4, c1, c2, c3, c4, total: stats.total, avg: stats.avg.toFixed(1), coverCount, _valid: stats.validGames };
        });

        records = records.filter(r => r._valid > 0).map(({ _valid, ...rest }) => rest);
        if (records.length === 0) return alert('입력된 점수가 없어 저장할 기록이 없습니다.');
        records.sort((a, b) => b.total - a.total);

        const existing = history.find(h => String(h.date).startsWith(dayPart));
        let savePromise;
        if (existing) {
            const combined = [...existing.records];
            records.forEach(nr => {
                const idx = combined.findIndex(r => String(r.name).trim() === nr.name);
                if (idx !== -1) combined[idx] = nr; else combined.push(nr);
            });
            combined.sort((a, b) => b.total - a.total);
            savePromise = db.ref(`bowling_history/${existing._key}`).update({ records: combined, matchType: existing.matchType || matchType });
        } else {
            const newRef = db.ref('bowling_history').push();
            savePromise = newRef.set({ id: Date.now(), date: dateStr, matchType, records });
        }

        savePromise
            .then(() => db.ref('bowling_matchActive').set(false))
            .then(() => alert('저장되었습니다!'))
            .catch(dbErr);
    });
}

function shareMatchToKakao() {
    const isSolo = currentTeamCount === 'solo';
    let summaryText = isSolo ? "🎳 [Bowling Connection 개인전 실시간 현황]\n\n" : `🎳 [Bowling Connection ${currentTeamCount}개 팀전 정모 현황]\n\n`;

    if (!isSolo) {
        const teamBoxes = document.querySelectorAll('.team-box');
        teamBoxes.forEach((box) => {
            const title = box.querySelector('h3').innerText;
            const stats = box.querySelector('.team-stats').innerText;
            summaryText += `📌 ${title} (${stats})\n`;
            box.querySelectorAll('.team-member').forEach(m => { summaryText += `  • ${m.innerText.replace('\n', ': ')}\n`; });
            summaryText += "\n";
        });
    } else {
        summaryText += "개인전 모드로 진행 중입니다.\n";
    }

    shareConnectionText('경기 현황', summaryText.trim());
}
