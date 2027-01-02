document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.classList || !el.classList.contains('hist-edit-input')) return;
    const tr = el.closest('tr');
    if (!tr) return;
    const vals = {};
    tr.querySelectorAll('.hist-edit-input').forEach(inp => { vals['g' + inp.dataset.g] = parseFloat(inp.value) || 0; });
    const stats = getAccurateRecordStats(vals);
    const totCell = tr.querySelector('.h-tot');
    const avgCell = tr.querySelector('.h-avg');
    if (totCell) totCell.innerText = stats.total;
    if (avgCell) avgCell.innerText = stats.avg.toFixed(1);
});

/* ================= 가입 승인 / 관리자 / 푸시 모달 ================= */
function renderPendingApprovals() {
    const container = document.getElementById('pendingApprovalList');
    const section = document.getElementById('pendingApprovalSection');
    const keys = Object.keys(pendingApprovals || {});

    if (keys.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';
    container.innerHTML = keys.map(userId => {
        const info = pendingApprovals[userId] || {};
        const name = info.name || '알수없음';
        const uid = escapeHtml(userId);
        return `
            <div style="display: flex; justify-content: space-between; align-items: center; background: white; padding: 6px 10px; border-radius: 6px; border: 1px solid #cbd5e1; font-size: 12px; gap: 6px;">
                <div><strong>${escapeHtml(name)}</strong> <span style="color:#64748b; font-size:11px;">(${escapeHtml(info.email || '')})</span></div>
                <div style="display: flex; gap: 4px;">
                    <button class="success" data-act="approve" data-uid="${uid}" style="padding: 2px 6px; font-size: 11px;">승인</button>
                    <button class="danger" data-act="reject" data-uid="${uid}" style="padding: 2px 6px; font-size: 11px;">거절</button>
                </div>
            </div>
        `;
    }).join('');
}

function approveUser(userId) {
    checkAdminAndExecute(() => {
        const info = pendingApprovals[userId];
        if (!info || !info.name) return alert('대기 정보를 찾을 수 없습니다.');
        const name = String(info.name).trim().slice(0, 20);

        const updates = {};
        updates['bowling_approvedKakaoIds/' + userId] = name;
        updates['bowling_pendingApprovals/' + userId] = null;

        if (!players.some(p => !p.isDummy && memberNameKey(p.name) === memberNameKey(name))) {
            const newKey = db.ref('bowling_players').push().key;
            updates['bowling_players/' + newKey] = { id: Date.now(), name, score: 150, checked: true, isAuto: false, isDummy: false };
        }

        db.ref().update(updates).then(() => {
            alert(`${name}님의 가입이 승인되었습니다.`);
        }).catch(dbErr);
    });
}

function rejectUser(userId) {
    checkAdminAndExecute(() => {
        if (confirm("가입 신청을 거절하시겠습니까?")) {
            db.ref('bowling_pendingApprovals/' + userId).remove().catch(dbErr);
        }
    });
}

function openSubAdminModal() {
    if (!isAdmin || !isApprovedMember || !isSuperAdmin) return alert('기본 관리자만 추가 관리자를 지정할 수 있습니다.');
    closeAdminMenu();
    const groups=approvalGroups(approvedUsers);
    if(!groups.length)return alert('승인된 회원이 없습니다.');
    document.getElementById('subAdminListContainer').innerHTML=groups.map(([name,uids])=>
        '<div style="border:1px solid var(--border-color);padding:8px;border-radius:6px;margin-bottom:5px;"><strong>'+escapeHtml(name)+'</strong>'+
        uids.map((uid,i)=>{
            const self=currentUser&&currentUser.uid===uid;
            return '<label style="display:flex;align-items:center;gap:6px;padding:4px 0;"><input type="checkbox" class="sub-admin-chk" style="width:16px;" data-uid="'+escapeHtml(uid)+'" '+(self||subAdmins[uid]===true?'checked':'')+' '+(self?'disabled':'')+'>'+
                (self?'기본 관리자':uids.length>1?'계정 '+(i+1):'추가 관리자 권한')+'</label>';
        }).join('')+'</div>').join('');
    document.getElementById('subAdminModal').style.display = 'flex';
}

function closeSubAdminModal() { document.getElementById('subAdminModal').style.display = 'none'; }

function saveSubAdmins() {
    if (!isAdmin || !isApprovedMember || !isSuperAdmin) return;
    let nextAdmins = {};
    document.querySelectorAll('.sub-admin-chk').forEach(chk => {
        const uid = chk.getAttribute('data-uid');
        if (chk.checked && uid && (!currentUser || uid !== currentUser.uid)) nextAdmins[uid] = true;
    });
    db.ref('bowling_admins').set(Object.keys(nextAdmins).length ? nextAdmins : null).then(() => {
        closeSubAdminModal();
        alert('추가 관리자 권한 설정이 저장되었습니다.');
    }).catch(dbErr);
}

function openPushConfigModal() {
    if (!isAdmin || !isApprovedMember || !isSuperAdmin) return alert('기본 관리자만 푸시 서버 설정을 변경할 수 있습니다.');
    closeAdminMenu();
    document.getElementById('gasWebhookUrlInput').value = pushConfig.gasUrl || '';
    document.getElementById('fcmVapidKeyInput').value = pushConfig.vapidKey || '';
    document.getElementById('pushConfigModal').style.display = 'flex';
}

function closePushConfigModal() { document.getElementById('pushConfigModal').style.display = 'none'; }

function savePushConfig() {
    if (!isAdmin || !isApprovedMember || !isSuperAdmin) return;
    const nextCfg = {
        gasUrl: document.getElementById('gasWebhookUrlInput').value.trim(),
        vapidKey: document.getElementById('fcmVapidKeyInput').value.trim()
    };
    if (nextCfg.gasUrl && !/^https:\/\/script\.google\.com\//.test(nextCfg.gasUrl)) {
        return alert('GAS URL은 https://script.google.com/ 로 시작해야 합니다.');
    }
    db.ref('bowling_pushConfig').set(nextCfg).then(() => {
        closePushConfigModal();
        alert('푸시 서버 설정이 저장되었습니다.');
    }).catch(dbErr);
}

/* ================= 역대 기록 조회 / 수정 ================= */
function findHistory(hid) { return history.find(h => String(h.id) === String(hid)); }

function populateHistoryMonthDropdown() {
    const select = document.getElementById('historyFilterMonthSelect');
    const currentVal = select.value || 'all';
    select.innerHTML = '<option value="all">전체 월별</option>';
    getHistoryMonths().sort((a, b) => b.localeCompare(a)).forEach(m => select.appendChild(new Option(m + '월', m)));
    select.value = Array.from(select.options).some(o => o.value === currentVal) ? currentVal : 'all';
}

function startEditHistory(hid) {
    checkAdminAndExecute(() => {
        editingHistoryIds.add(String(hid));
        draftHistoryAdditions[hid] = [];
        draftHistoryDeletions[hid] = new Set();
        draftHistoryEdits[hid] = {};
        filterHistory();
    });
}

function clearHistoryDraft(hid) {
    editingHistoryIds.delete(String(hid));
    delete draftHistoryAdditions[hid];
    delete draftHistoryDeletions[hid];
    delete draftHistoryEdits[hid];
}

function cancelEditHistory(hid) {
    clearHistoryDraft(hid);
    filterHistory();
}

function captureHistoryEdits(hid) {
    const box = document.getElementById(`history_box_${hid}`);
    if (!box) return;
    const edits = draftHistoryEdits[hid] = draftHistoryEdits[hid] || {};
    const drafts = draftHistoryAdditions[hid] || [];
    box.querySelectorAll('tbody tr[data-rid]').forEach(tr => {
        const rid = tr.dataset.rid;
        const vals = {};
        tr.querySelectorAll('.hist-edit-input').forEach(inp => { vals['g' + inp.dataset.g] = parseFloat(inp.value) || 0; });
        if (rid.startsWith('n')) {
            const d = drafts[parseInt(rid.slice(1), 10)];
            if (d) Object.assign(d, vals);
        } else {
            edits[rid] = vals;
        }
    });
}

function stageDeleteHistoryRow(hid, rid) {
    captureHistoryEdits(hid);
    if (rid.startsWith('n')) {
        const idx = parseInt(rid.slice(1), 10);
        (draftHistoryAdditions[hid] || []).splice(idx, 1);
    } else {
        if (!draftHistoryDeletions[hid]) draftHistoryDeletions[hid] = new Set();
        draftHistoryDeletions[hid].add(parseInt(rid.slice(1), 10));
    }
    filterHistory();
}

function stageAddHistoryMember(hid) {
    const selectEl = document.getElementById(`hist_add_select_${hid}`);
    const customEl = document.getElementById(`hist_add_custom_${hid}`);
    const num = (id) => parseFloat(document.getElementById(`${id}_${hid}`)?.value) || 0;
    const g1 = num('hist_add_g1'), g2 = num('hist_add_g2'), g3 = num('hist_add_g3'), g4 = num('hist_add_g4');

    const targetName = ((customEl && customEl.value.trim()) ? customEl.value.trim() : (selectEl ? selectEl.value.trim() : '')).slice(0, 20);
    if (!targetName) return alert('추가할 회원을 선택하거나 이름을 입력하세요.');

    captureHistoryEdits(hid);

    const histObj = findHistory(hid);
    const delSet = draftHistoryDeletions[hid] || new Set();
    const existingActive = histObj ? histObj.records.some((r, i) => String(r.name).trim() === targetName && !delSet.has(i)) : false;
    const existingDraft = (draftHistoryAdditions[hid] || []).some(r => String(r.name).trim() === targetName);
    if (existingActive || existingDraft) return alert(`'${targetName}'님은 이미 이 기록에 포함되어 있습니다.`);

    if (!draftHistoryAdditions[hid]) draftHistoryAdditions[hid] = [];
    draftHistoryAdditions[hid].push({
        name: targetName, g1, g2, g3, g4,
        c1: false, c2: false, c3: false, c4: false,
        coverCount: 0, isNewDraft: true
    });
    filterHistory();
}

function saveEditedHistory(hid) {
    const histObj = findHistory(hid);
    if (!histObj) return;
    captureHistoryEdits(hid);

    const delSet = draftHistoryDeletions[hid] || new Set();
    const edits = draftHistoryEdits[hid] || {};
    const addList = draftHistoryAdditions[hid] || [];

    const updatedRecords = [];
    histObj.records.forEach((r, i) => {
        if (delSet.has(i)) return;
        const rec = { ...r, ...(edits['e' + i] || {}) };
        const stats = getAccurateRecordStats(rec);
        rec.total = stats.total;
        rec.avg = stats.avg.toFixed(1);
        updatedRecords.push(rec);
    });

    addList.forEach(added => {
        const rec = stripMeta(added);
        const stats = getAccurateRecordStats(rec);
        rec.name = String(rec.name).trim();
        rec.total = stats.total;
        rec.avg = stats.avg.toFixed(1);
        updatedRecords.push(rec);
    });

    updatedRecords.sort((a, b) => b.total - a.total);

    db.ref(`bowling_history/${histObj._key}/records`).set(updatedRecords).then(() => {
        clearHistoryDraft(hid);
        alert('수정된 기록(회원 추가/삭제 및 점수)이 DB에 저장되었습니다!');
        filterHistory();
    }).catch(dbErr);
}

function deleteHistory(hid) {
    const h = findHistory(hid);
    if (!h) return;
    if (confirm('삭제하시겠습니까?')) db.ref('bowling_history/' + h._key).remove().catch(dbErr);
}

function getCandidateMemberNames() {
    const nameSet = new Set();
    players.forEach(p => { if (p && p.name) nameSet.add(String(p.name).trim()); });
    history.forEach(h => { if (h && Array.isArray(h.records)) h.records.forEach(r => { if (r && r.name) nameSet.add(String(r.name).trim()); }); });
    return Array.from(nameSet).sort();
}

function getHistoryEditRows(h) {
    const delSet = draftHistoryDeletions[h.id] || new Set();
    const edits = draftHistoryEdits[h.id] || {};
    const rows = [];
    h.records.forEach((r, i) => {
        if (delSet.has(i)) return;
        const rid = 'e' + i;
        rows.push({ rid, r: { ...r, ...(edits[rid] || {}) } });
    });
    (draftHistoryAdditions[h.id] || []).forEach((r, j) => rows.push({ rid: 'n' + j, r, isNew: true }));
    return rows;
}

function renderHistory(dataToRender = history) {
    const container = document.getElementById('historyContainer');
    const loadMoreContainer = document.getElementById('loadMoreContainer');
    if (!dataToRender || dataToRender.length === 0) { loadMoreContainer.style.display = 'none'; return container.innerHTML = `<div class="empty-stats">검색 결과가 없습니다.</div>`; }

    const selectedMonth = document.getElementById('historyFilterMonthSelect').value;
    const keywordInput = document.getElementById('searchInput').value.toLowerCase().trim();
    const searchTokens = keywordInput.replace(/[./]/g, '-').split(/\s+/).filter(k => k);
    const isFiltering = (selectedMonth !== 'all' || keywordInput !== '');

    loadMoreContainer.style.display = (!isFiltering && dataToRender.length > visibleHistoryCount) ? 'block' : 'none';

    const candidateNames = getCandidateMemberNames();

    container.innerHTML = (isFiltering ? dataToRender : dataToRender.slice(0, visibleHistoryCount)).map(h => {
        const isEditing = editingHistoryIds.has(String(h.id));
        const hid = escapeHtml(h.id);

        let filteredRecords = h.records;
        if (!isEditing && searchTokens.length > 0) {
            const dateLower = dateSortKey(h).toLowerCase();
            filteredRecords = h.records.filter(r => searchTokens.some(token => String(r.name).toLowerCase().includes(token) || dateLower.includes(token)));
        }
        if (!isEditing && filteredRecords.length === 0) return '';

        const rows = isEditing ? getHistoryEditRows(h) : filteredRecords.map((r, i) => ({ rid: 'e' + i, r }));

        const actionButtons = isEditing
            ? `
                <button class="success" data-act="hist-save" data-hid="${hid}" style="padding: 3px 8px; font-size: 11px;">💾 저장</button>
                <button class="secondary" data-act="hist-cancel" data-hid="${hid}" style="padding: 3px 8px; font-size: 11px;">취소</button>
              `
            : `
                ${isAdmin ? `<button class="warning" data-act="hist-edit" data-hid="${hid}" style="padding: 3px 7px; font-size: 11px;">✏️ 수정</button>` : ''}
                <button class="success" data-act="hist-img" data-hid="${hid}" style="padding: 3px 6px; font-size: 11px; background-color: #16a34a;">📷 이미지 공유</button>
                <button class="kakao-share" data-act="hist-text" data-hid="${hid}" style="padding: 3px 6px; font-size: 11px;">💬 텍스트공유</button>
                <button class="success" data-act="hist-excel" data-hid="${hid}" style="padding: 3px 6px; font-size: 11px;">📥 엑셀</button>
                ${isAdmin ? `<button class="delete-btn" data-act="hist-del" data-hid="${hid}" style="padding: 3px 6px; font-size: 11px;">삭제</button>` : ''}
              `;

        const addMemberPanel = isEditing ? `
            <div class="hist-add-panel">
                <strong style="color:#1e40af;">➕ 회원 추가:</strong>
                <select id="hist_add_select_${hid}" style="width:auto; min-width:90px; padding:4px 6px; font-size:12px;">
                    <option value="">명부 선택</option>
                    ${candidateNames.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}
                </select>
                <input type="text" id="hist_add_custom_${hid}" placeholder="직접 이름" style="width:82px; padding:4px 6px; font-size:12px; background:white;">
                <input type="number" id="hist_add_g1_${hid}" class="hist-add-input" placeholder="1G">
                <input type="number" id="hist_add_g2_${hid}" class="hist-add-input" placeholder="2G">
                <input type="number" id="hist_add_g3_${hid}" class="hist-add-input" placeholder="3G">
                <input type="number" id="hist_add_g4_${hid}" class="hist-add-input" placeholder="4G">
                <button type="button" data-act="hist-add" data-hid="${hid}" style="padding:4px 8px; font-size:11px;">추가</button>
            </div>
        ` : '';

        return `
        <div class="history-box" id="history_box_${hid}" style="${isEditing ? 'border: 2px solid #2563eb; background: #eff6ff;' : ''}">
            <div style="display: flex; justify-content: space-between; border-bottom: 2px solid var(--primary-color); padding-bottom: 4px; margin-bottom: 8px; align-items: center; flex-wrap: wrap; gap: 6px;">
                <strong style="font-size: 14px; color: var(--primary-color);">📅 ${escapeHtml(h.date)} · ${escapeHtml(recordMatchType(h))} ${isEditing ? '<span style="font-size:11px; color:#d97706;">(수정 모드 - 안 친 게임은 0 또는 빈칸)</span>' : ''}</strong>
                <div class="history-btn-group" style="display: flex; gap: 4px; flex-wrap: wrap;">
                    ${actionButtons}
                </div>
            </div>
            ${addMemberPanel}
            <div style="overflow-x: auto;">
                <table class="score-table ${isEditing ? '' : 'history-mobile-table'}" style="background: white;">
                    <thead><tr><th>순위</th><th>이름</th><th>1G</th><th>2G</th><th>3G</th><th>4G</th><th>총점</th><th>에버</th>${isEditing ? '<th>관리</th>' : ''}</tr></thead>
                    <tbody>${rows.map(({ rid, r, isNew }, i) => {
                        const stats = getAccurateRecordStats(r);
                        const safeName = escapeHtml(r.name);
                        if (isEditing) {
                            const gInput = (g) => `<td><input type="number" class="hist-edit-input" data-g="${g}" value="${r['g' + g] || ''}"></td>`;
                            return `<tr data-rid="${rid}">
                                <td><strong>${i + 1}위</strong></td>
                                <td><strong>${safeName}</strong>${isNew ? ' <span class="auto-badge">신규</span>' : ''}</td>
                                ${gInput(1)}${gInput(2)}${gInput(3)}${gInput(4)}
                                <td class="h-tot" style="font-weight:bold; color:#1e40af;">${stats.total}</td>
                                <td class="h-avg" style="font-weight:bold; color:#16a34a;">${stats.avg.toFixed(1)}</td>
                                <td><button type="button" class="delete-btn" data-act="hist-row-del" data-hid="${hid}" data-rid="${rid}">삭제</button></td>
                            </tr>`;
                        }
                        return `<tr><td><strong>${i + 1}위</strong></td><td><strong>${safeName}</strong> ${getRecordCoverCount(r) ? `<span class="cover-badge">올커버 ${getRecordCoverCount(r)}회</span>` : ''}</td><td>${r.g1 || '-'}</td><td>${r.g2 || '-'}</td><td>${r.g3 || '-'}</td><td>${r.g4 || '-'}</td><td><strong>${stats.total}</strong></td><td>${stats.avg.toFixed(1)}</td></tr>`;
                    }).join('')}</tbody>
                </table>
            </div>
        </div>`;
    }).join('');
}

function loadMoreHistory() { visibleHistoryCount += 5; filterHistory(); }

function filterHistory() {
    const selectedMonth = document.getElementById('historyFilterMonthSelect').value;
    const keywordInput = document.getElementById('searchInput').value.toLowerCase().trim();
    const searchTokens = keywordInput.replace(/[./]/g, '-').split(/\s+/).filter(k => k);

    const filtered = history.filter(h => {
        if (selectedMonth !== 'all' && monthKey(h.date) !== selectedMonth) return false;
        if (searchTokens.length === 0) return true;
        const dateLower = dateSortKey(h).toLowerCase();
        return searchTokens.some(token =>
            dateLower.includes(token) ||
            h.records.some(r => String(r.name).toLowerCase().includes(token))
        );
    });

    renderHistory(filtered);
}

/* ================= 기록 공유 / 백업 / 복원 / 교정 ================= */
function shareHistoryRecordToKakao(hid) {
    const recordObj = findHistory(hid);
    if (!recordObj) return;

    let text = `🎳 [Bowling Connection 경기 결과]\n📅 날짜: ${recordObj.date}\n\n`;
    recordObj.records.forEach((r, idx) => {
        const stats = getAccurateRecordStats(r);
        text += `${idx + 1}위 ${r.name} | 1G:${r.g1} 2G:${r.g2} 3G:${r.g3} 4G:${r.g4} | 총점:${stats.total} (에버:${stats.avg.toFixed(1)}, 올커버:${getRecordCoverCount(r)}회)\n`;
    });

    shareConnectionText('경기 결과', text);
}

async function shareHistoryRecordAsImage(hid) {
    const boxElem = document.getElementById(`history_box_${hid}`);
    if (!boxElem) return alert('공유할 요소를 찾을 수 없습니다.');
    const btnGroup = boxElem.querySelector('.history-btn-group');

    try {
        if (btnGroup) btnGroup.style.display = 'none';
        const canvas = await html2canvas(boxElem, { scale: 2, backgroundColor: '#ffffff' });
        if (btnGroup) btnGroup.style.display = 'flex';

        canvas.toBlob(async (blob) => {
            if (!blob) return alert('이미지 생성에 실패했습니다.');
            const file = new File([blob], `정모결과_${hid}.png`, { type: 'image/png' });
            const filesArray = [file];

            if (navigator.canShare && navigator.canShare({ files: filesArray })) {
                try {
                    await navigator.share({ files: filesArray, title: '정모 결과표', text: '🎳 Bowling Connection 정모 결과표입니다.' });
                } catch (err) {
                    if (err.name !== 'AbortError') alert('공유 중 오류가 발생했습니다.');
                }
            } else {
                const link = document.createElement('a');
                link.download = `정모결과_${hid}.png`;
                link.href = canvas.toDataURL('image/png');
                link.click();
                alert('사진이 저장되었습니다!');
            }
        }, 'image/png');
    } catch (err) {
        if (btnGroup) btnGroup.style.display = 'flex';
        alert('이미지 생성에 실패했습니다.');
    }
}

function shareClubStatsToKakao() {
    const { clubStatsArray, startMonth, endMonth } = getClubStatsArrayData();
    if (clubStatsArray.length === 0) return alert('데이터가 없습니다.');

    const periodStr = (startMonth && endMonth) ? `(${startMonth}~${endMonth})` : '(전체)';
    let text = `🎳 [클럽 전체 순위] ${periodStr}\n\n`;
    clubStatsArray.slice(0, 10).forEach((item) => {
        text += `${item.rank}위 ${item.name} | 에버: ${item.avg.toFixed(1)}점\n`;
    });

    if (navigator.share) {
        navigator.share({ title: '전체 순위', text: text.trim() }).catch(() => {});
    } else {
        navigator.clipboard.writeText(text.trim()).then(() => alert("복사되었습니다!"));
    }
}

function recordsToCsvRows(h) {
    return h.records.map((r, idx) => {
        const stats = getAccurateRecordStats(r);
        return [h.date, `${idx + 1}위`, r.name, r.g1, r.g2, r.g3, r.g4, stats.total, stats.avg.toFixed(1)].map(csvEscape).join(',');
    });
}

const CSV_HEADER = "날짜,순위,선수명,1게임,2게임,3게임,4게임,총점,에버리지\n";

function exportToExcel(hid) {
    const record = findHistory(hid);
    if (!record) return;
    downloadBlob('\uFEFF' + CSV_HEADER + recordsToCsvRows(record).join('\n') + '\n', '기록.csv', 'text/csv;charset=utf-8;');
}

function exportAllCsv() {
    if (history.length === 0) return alert('데이터가 없습니다.');
    const lines = [];
    history.forEach(h => lines.push(...recordsToCsvRows(h)));
    downloadBlob('\uFEFF' + CSV_HEADER + lines.join('\n') + '\n', '전체기록.csv', 'text/csv;charset=utf-8;');
}

function exportAllDB() {
    if (history.length === 0) return alert('데이터가 없습니다.');
    const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        history: history.map(h => ({ id: h.id, date: h.date, matchType: h.matchType || recordMatchType(h), records: h.records }))
    };
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    downloadBlob(JSON.stringify(payload, null, 1), `bowling_backup_${stamp}.json`, 'application/json');
}

function sanitizeImportedRecord(r) {
    const name = String(r.name || '').trim().slice(0, 20);
    if (!name) return null;
    const g = (k) => { const v = parseFloat(r[k]); return (isNaN(v) || v < 0 || v > 300) ? 0 : v; };
    const rec = { name, g1: g('g1'), g2: g('g2'), g3: g('g3'), g4: g('g4') };
    const stats = getAccurateRecordStats(rec);
    rec.total = stats.total;
    rec.avg = stats.avg.toFixed(1);
    ['c1', 'c2', 'c3', 'c4'].forEach(k => { rec[k] = r[k] === true; });
    rec.coverCount = getRecordCoverCount(r);
    return rec;
}

function mergeImportedHistory(items) {
    const updates = {};
    const usedKeys = new Set(history.map(h => String(h._key)));
    const byDate = {};
    history.forEach(h => { byDate[h.date] = { key: h._key, records: [...h.records] }; });
    const newByDate = {};
    let added = 0, skipped = 0;

    items.forEach((item, i) => {
        const date = String(item.date || '').trim();
        if (!/^\d{4}[-./]\d{2}[-./]\d{2}/.test(date)) { skipped++; return; }
        const recs = (item.records || []).map(sanitizeImportedRecord).filter(Boolean);
        if (recs.length === 0) { skipped++; return; }

        let target = byDate[date];
        if (!target) {
            let id = new Date(date.split(' ')[0].replace(/[./]/g, '-')).getTime() || (Date.now() + i);
            while (usedKeys.has(String(id))) id++;
            usedKeys.add(String(id));
            target = byDate[date] = { key: String(id), records: [], isNew: true, id, date };
        }
        recs.forEach(nr => {
            const idx = target.records.findIndex(r => String(r.name).trim() === nr.name);
            if (idx !== -1) target.records[idx] = nr; else target.records.push(nr);
            added++;
        });
        newByDate[date] = target;
    });

    Object.keys(newByDate).forEach(date => {
        const t = newByDate[date];
        t.records.sort((a, b) => b.total - a.total);
        if (t.isNew) updates['bowling_history/' + t.key] = { id: t.id, date: t.date, matchType: t.matchType || recordMatchType(t), records: t.records };
        else updates[`bowling_history/${t.key}/records`] = t.records;
    });

    if (Object.keys(updates).length === 0) return Promise.resolve({ added, skipped });
    return db.ref().update(updates).then(() => ({ added, skipped }));
}

function importBackupFile(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
        let items = [];
        const text = String(e.target.result || '');
        try {
            if (/\.json$/i.test(file.name)) {
                const parsed = JSON.parse(text);
                items = Array.isArray(parsed) ? parsed : (parsed.history || []);
            } else {
                const rows = parseCSV(text.replace(/^\uFEFF/, ''));
                const map = {};
                for (let i = 1; i < rows.length; i++) {
                    const cols = rows[i];
                    if (cols.length < 8) continue;
                    const c0 = String(cols[0] || '').trim();
                    const dateStr = /^\d{4}[-./]\d{2}[-./]\d{2}/.test(c0) ? c0 : String(cols[1] || '').trim();
                    if (!map[dateStr]) map[dateStr] = { date: dateStr, records: [] };
                    map[dateStr].records.push({ name: cols[2], g1: cols[3], g2: cols[4], g3: cols[5], g4: cols[6] });
                }
                items = Object.values(map);
            }
        } catch (err) {
            return alert('파일을 읽을 수 없습니다: ' + err.message);
        }
        if (items.length === 0) return alert('가져올 데이터가 없습니다.');
        if (!confirm(`${items.length}개 날짜의 기록을 기존 데이터에 병합하시겠습니까?\n(같은 날짜·같은 이름은 덮어씁니다)`)) return;
        mergeImportedHistory(items)
            .then(r => alert(`완료되었습니다. (반영 ${r.added}건, 건너뜀 ${r.skipped}건)`))
            .catch(dbErr);
    };
    reader.readAsText(file, 'utf-8');
}

function normalizeAllHistoryDB() {
    checkAdminAndExecute(() => {
        const updates = {};
        let changedCount = 0;
        history.forEach(h => {
            let changed = false;
            const records = h.records.map(r => {
                const stats = getAccurateRecordStats(r);
                const newAvgStr = stats.avg.toFixed(1);
                if (Number(r.total) !== stats.total || String(r.avg) !== newAvgStr) {
                    changed = true;
                    changedCount++;
                    return { ...r, total: stats.total, avg: newAvgStr };
                }
                return r;
            });
            if (changed) {
                records.sort((a, b) => b.total - a.total);
                updates[`bowling_history/${h._key}/records`] = records;
            }
        });

        if (changedCount === 0) return alert('모든 DB 기록이 이미 최신 계산식과 일치합니다.');
        db.ref().update(updates)
            .then(() => alert(`총 ${changedCount}건의 과거 기록 에버리지 및 총점이 DB에 일괄 교정되었습니다.`))
            .catch(dbErr);
    });
}

function resetData() {
    checkAdminAndExecute(() => {
        if (!confirm('회원 명부를 모두 초기화하시겠습니까?')) return;
        db.ref().update({ bowling_players: null, bowling_matchActive: false }).catch(dbErr);
    });
}

/* ================= 통계 ================= */
function toggleStatMode() {
    const mode = document.querySelector('input[name="statMode"]:checked').value;
    document.getElementById('teamStatView').style.display = mode === 'team' ? 'block' : 'none';
    document.getElementById('individualStatView').style.display = mode === 'individual' ? 'block' : 'none';
    const growthView = document.getElementById('growthStatView');
    if (growthView) growthView.style.display = mode === 'growth' ? 'block' : 'none';
    if (mode === 'team') renderTeamStats(); else if (mode === 'individual') renderIndividualStats(); else if (typeof renderGrowthStats === 'function') renderGrowthStats();
}

function isHistoryTabActive() {
    return document.getElementById('history-tab').classList.contains('active');
}

function updateStatistics() {
    statsDirty = true;
    if (isHistoryTabActive()) flushStatistics();
}

function flushStatistics() {
    if (!statsDirty && history.length > 0 && teamAvgChartInstance) return;
    statsDirty = false;
    populateStatPlayerSelect();
    fillRangeSelects('attendStartMonth', 'attendEndMonth');
    fillRangeSelects('indivStartMonth', 'indivEndMonth');
    fillRangeSelects('clubStatStartMonth', 'clubStatEndMonth');
    toggleStatMode();
}

function populateStatPlayerSelect() {
    const set = new Set();
    players.forEach(p => { if (p && p.name && !isMemberHidden(p.name)) set.add(String(p.name).trim()); });
    history.forEach(h => { if (h && h.records) h.records.forEach(r => { if (r && r.name && !isMemberHidden(r.name)) set.add(String(r.name).trim()); }); });
    allPlayerNames = Array.from(set).sort((a,b)=>a.localeCompare(b,'ko'));
    filterStatPlayerDropdown(false);
}

function filterStatPlayerDropdown(render = true) {
    const query = document.getElementById('statPlayerSearch').value.toLowerCase().trim();
    const select = document.getElementById('statPlayerSelect');
    const currentSelected = select.value;
    const filtered = allPlayerNames.filter(n => n.toLowerCase().includes(query));
    select.innerHTML = filtered.length === 0 ? '<option value="">없음</option>' : filtered.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
    if (filtered.includes(currentSelected)) select.value = currentSelected;
    if (render) renderIndividualStats();
}

function inMonthRange(h, startM, endM) {
    const hm = monthKey(h.date);
    if (!hm) return true;
    return (!startM || hm >= startM) && (!endM || hm <= endM);
}

function renderTeamStats() {
    if (history.length === 0) { document.getElementById('teamStatContent').style.display = 'none'; document.getElementById('emptyTeamStats').style.display = 'block'; return; }
    document.getElementById('teamStatContent').style.display = 'block'; document.getElementById('emptyTeamStats').style.display = 'none';

    const chrono = [...history].reverse();
    document.getElementById('statTotalMeets').innerText = `${history.length}회`;
    let totalScoreSum = 0, totalGames = 0;
    const teamAvgs = chrono.map(h => {
        let hScoreSum = 0, hGames = 0;
        h.records.forEach(r => {
            if (!isMemberHidden(r.name)) {
                const stats = getAccurateRecordStats(r);
                if (stats.validGames > 0) {
                    hScoreSum += stats.total;
                    hGames += stats.validGames;
                    totalScoreSum += stats.total;
                    totalGames += stats.validGames;
                }
            }
        });
        return hGames > 0 ? (hScoreSum / hGames).toFixed(1) : 0;
    });
    document.getElementById('statOverallAvg').innerText = totalGames > 0 ? `${(totalScoreSum / totalGames).toFixed(1)}` : '0';

    if (teamAvgChartInstance) teamAvgChartInstance.destroy();
    teamAvgChartInstance = new Chart(document.getElementById('teamAvgChart').getContext('2d'), {
        type: 'line', data: { labels: chrono.map(h => String(h.date).split(' ')[0]), datasets: [{ label: '팀 평균', data: teamAvgs, borderColor: '#2563eb', backgroundColor: 'rgba(37, 99, 235, 0.1)', fill: true }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 6, maxRotation: 0 } } }, elements: { point: { radius: 2, hoverRadius: 5 }, line: { tension: 0.2 } } }
    });

    const startM = document.getElementById('attendStartMonth').value, endM = document.getElementById('attendEndMonth').value;
    const filteredH = history.filter(h => inMonthRange(h, startM, endM));

    const attend = {};
    filteredH.forEach(h => h.records.forEach(r => {
        const cleanName = String(r.name).trim();
        if (!isMemberHidden(cleanName)) attend[cleanName] = (attend[cleanName] || 0) + 1;
    }));
    const showAll = document.getElementById('showAllAttendance').checked;
    let sortedAttend = Object.keys(attend).map(n => ({ name: n, count: attend[n] })).sort((a, b) => b.count - a.count);

    document.getElementById('attendanceChartTitle').innerText = showAll ? '🏆 멤버별 출석률 (전체)' : '🏆 멤버별 출석률 (Top 10)';
    if (!showAll) sortedAttend = sortedAttend.slice(0, 10);
    document.getElementById('attendanceChartWrapper').style.height = `${Math.max(220, sortedAttend.length * 32 + 38)}px`;

    if (attendanceChartInstance) attendanceChartInstance.destroy();
    attendanceChartInstance = new Chart(document.getElementById('attendanceChart').getContext('2d'), {
        type: 'bar', data: { labels: sortedAttend.map(a => a.name), datasets: [{ label: '출석', data: sortedAttend.map(a => a.count), backgroundColor: '#16a34a' }] },
        options: { responsive: true, maintainAspectRatio: false, indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { precision: 0 } }, y: { grid: { display: false } } } }
    });
}

function renderIndividualStats() {
    const name = document.getElementById('statPlayerSelect').value;
    const startM = document.getElementById('indivStartMonth').value, endM = document.getElementById('indivEndMonth').value;
    if (!name || history.length === 0 || isMemberHidden(name)) {
        document.getElementById('indivStatContent').style.display = 'none';
        document.getElementById('emptyIndivStats').style.display = 'block';
        return;
    }
    document.getElementById('indivStatContent').style.display = 'block'; document.getElementById('emptyIndivStats').style.display = 'none';

    const filteredH = history.filter(h => inMonthRange(h, startM, endM));
    const chrono = [...filteredH].reverse();
    let attend = 0, sumTotal = 0, totalGames = 0, high = 0, covers = 0;
    const cleanSelected = String(name).trim();
    const avgs = chrono.map(h => {
        const r = h.records.find(rec => String(rec.name).trim() === cleanSelected);
        if (r) {
            const stats = getAccurateRecordStats(r);
            attend++;
            if (stats.validGames > 0) {
                sumTotal += stats.total;
                totalGames += stats.validGames;
            }
            [r.g1, r.g2, r.g3, r.g4].forEach(g => { if (parseFloat(g) > high) high = parseFloat(g); });
            covers += getRecordCoverCount(r);
            return stats.avg;
        }
        return null;
    });

    document.getElementById('indivAttendRate').innerText = `${filteredH.length > 0 ? ((attend / filteredH.length) * 100).toFixed(0) : 0}%`;
    document.getElementById('indivAttendCount').innerText = `출석 ${attend}회`;
    document.getElementById('indivOverallAvg').innerText = totalGames > 0 ? `${(sumTotal / totalGames).toFixed(1)}` : '0';
    document.getElementById('indivHighGame').innerText = `${high}`;
    document.getElementById('indivCoverCount').innerText = `${covers}회`;

    if (indivAvgChartInstance) indivAvgChartInstance.destroy();
    indivAvgChartInstance = new Chart(document.getElementById('indivAvgChart').getContext('2d'), {
        type: 'line', data: { labels: chrono.map(h => String(h.date).split(' ')[0]), datasets: [{ label: `${name} 에버`, data: avgs, borderColor: '#f59e0b', backgroundColor: 'rgba(245, 158, 11, 0.1)', fill: true, spanGaps: true }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 6, maxRotation: 0 } } }, elements: { point: { radius: 2, hoverRadius: 5 }, line: { tension: 0.2 } } }
    });

    renderClubStatsTable();
}

function getClubStatsArrayData() {
    const startM = document.getElementById('clubStatStartMonth').value, endM = document.getElementById('clubStatEndMonth').value;
    const filteredH = history.filter(h => inMonthRange(h, startM, endM));

    const map = {};
    filteredH.forEach(h => h.records.forEach(r => {
        const cleanName = String(r.name || '').trim();
        if (!cleanName || isMemberHidden(cleanName)) return;
        const stats = getAccurateRecordStats(r);
        if (!map[cleanName]) map[cleanName] = { name: cleanName, sumTotal: 0, high: 0, low: 999, games: 0, covers: 0 };
        map[cleanName].covers += getRecordCoverCount(r);
        if (stats.validGames > 0) {
            map[cleanName].sumTotal += stats.total;
        }
        [r.g1, r.g2, r.g3, r.g4].forEach(g => {
            const s = parseFloat(g);
            if (s > 0) {
                if (s > map[cleanName].high) map[cleanName].high = s;
                if (s < map[cleanName].low) map[cleanName].low = s;
                map[cleanName].games++;
            }
        });
    }));

    const arr = Object.values(map).map(item => ({
        name: item.name,
        avg: parseFloat(item.games > 0 ? (item.sumTotal / item.games).toFixed(1) : 0),
        high: item.high,
        low: item.low === 999 ? 0 : item.low,
        diff: (item.high > 0 && item.low !== 999) ? (item.high - item.low) : 0,
        games: item.games, covers: item.covers
    }));

    arr.sort((a, b) => b.avg - a.avg || b.games - a.games);
    arr.forEach((item, idx) => { item.rank = idx + 1; });

    arr.sort((a, b) => {
        const col = currentSortColumn === 'rank' ? 'rank' : currentSortColumn;
        const vA = a[col], vB = b[col];
        return typeof vA === 'string'
            ? (currentSortDirection === 'asc' ? vA.localeCompare(vB,'ko') : vB.localeCompare(vA,'ko'))
            : (currentSortDirection === 'asc' ? vA - vB : vB - vA);
    });
    return { clubStatsArray: arr, startMonth: startM, endMonth: endM };
}

function sortClubStats(col) {
    if (currentSortColumn === col) currentSortDirection = currentSortDirection === 'asc' ? 'desc' : 'asc';
    else { currentSortColumn = col; currentSortDirection = (col === 'name' || col === 'rank') ? 'asc' : 'desc'; }
    renderClubStatsTable();
}

function renderClubStatsTable() {
    const { clubStatsArray } = getClubStatsArrayData();
    const tbody = document.getElementById('clubStatsTableBody');
    if (!tbody) return;
    renderClubStatsMobile(clubStatsArray);
    if (clubStatsArray.length === 0) return tbody.innerHTML = `<tr><td colspan="8" style="padding: 20px; color: #94a3b8;">데이터 없음</td></tr>`;
    tbody.innerHTML = clubStatsArray.map((item) => `
        <tr>
            <td><strong>${item.rank}위</strong></td>
            <td><strong>${escapeHtml(item.name)}</strong></td>
            <td style="color: var(--primary-color); font-weight: bold;">${item.avg.toFixed(1)}</td>
            <td style="color: #16a34a; font-weight: bold;">${item.high}</td>
            <td style="color: #ef4444; font-weight: bold;">${item.low}</td>
            <td>${item.diff}</td>
            <td>${item.games}</td><td>${item.covers}회</td>
        </tr>
    `).join('');
}

function openMemberFilterModal() {
    if(!isAdmin || !hasAdminPrivilege(currentUser) || !isApprovedMember)return;
    closeAdminMenu();
    const set = new Set();
    players.forEach(p => { if (p && p.name) set.add(String(p.name).trim()); });
    history.forEach(h => { if (h && h.records) h.records.forEach(r => { if (r && r.name) set.add(String(r.name).trim()); }); });
    const names = Array.from(set).sort();
    if (names.length === 0) return alert('회원이 없습니다.');
    document.getElementById('modalMemberListContainer').innerHTML = names.map(n => `
        <div style="display: flex; align-items: center; justify-content: space-between; padding: 4px 6px; background: white; border-radius: 4px; margin-bottom: 4px; border: 1px solid var(--border-color);">
            <label style="cursor: pointer; display: flex; align-items: center; gap: 6px; width: 100%;">
                <input type="checkbox" class="member-filter-chk" data-name="${escapeHtml(n)}" ${!isMemberHidden(n) ? 'checked' : ''} style="width: 16px; height: 16px;">
                <strong>${escapeHtml(n)}</strong>
            </label>
        </div>
    `).join('');
    document.getElementById('memberFilterModal').style.display = 'flex';
}

function closeMemberFilterModal() { document.getElementById('memberFilterModal').style.display = 'none'; }
function toggleAllMemberFilter(status) { document.querySelectorAll('.member-filter-chk').forEach(c => c.checked = status); }

function saveMemberFilterSettings() {
    checkAdminAndExecute(() => {
        const newH = {};
        document.querySelectorAll('.member-filter-chk').forEach(c => {
            const cleanName = String(c.getAttribute('data-name') || '').trim();
            if (!c.checked && cleanName) newH[cleanName] = true;
        });
        db.ref('bowling_hiddenStatMembers').set(Object.keys(newH).length ? newH : null).then(() => {
            closeMemberFilterModal();
            alert('저장되었습니다.');
        }).catch(dbErr);
    });
}

function exportClubStatsExcel() {
    const { clubStatsArray } = getClubStatsArrayData();
    if (clubStatsArray.length === 0) return;
    let csv = '\uFEFF' + "순위,이름,에버리지,High,Low,편차,게임수,올커버\n";
    clubStatsArray.forEach((item) => { csv += [`${item.rank}위`, item.name, item.avg, item.high, item.low, item.diff, item.games, item.covers].map(csvEscape).join(',') + '\n'; });
    downloadBlob(csv, '클럽통계.csv', 'text/csv;charset=utf-8;');
}

function sortClubStatsMobile(value) {
    const [col, direction] = value.split(':');
    if (!['rank','name','avg','high','low','diff','games','covers'].includes(col) || !['asc','desc'].includes(direction)) return;
    currentSortColumn = col;
    currentSortDirection = direction;
    renderClubStatsTable();
}

function renderClubStatsMobile(items) {
    const container = document.getElementById('clubStatsMobileList');
    const select = document.getElementById('clubStatsMobileSort');
    if (!container) return;
    const current = currentSortColumn + ':' + currentSortDirection;
    if (select && Array.from(select.options).some(o => o.value === current)) select.value = current;
    if (!items.length) {
        container.innerHTML = '<div class="empty-stats">데이터 없음</div>';
        return;
    }
    container.innerHTML = items.map(r =>
        '<article class="mobile-stat-card"><div class="mobile-stat-top"><span class="mobile-rank">' + r.rank + '위</span><strong>' + escapeHtml(r.name) + '</strong><div><small>에버</small><b>' + r.avg.toFixed(1) + '</b></div></div>' +
        '<div class="mobile-stat-metrics"><div><small>High</small><b>' + r.high + '</b></div><div><small>Low</small><b>' + r.low + '</b></div><div><small>편차</small><b>' + r.diff + '</b></div><div><small>게임</small><b>' + r.games + '</b></div><div><small>올커버</small><b>' + r.covers + '회</b></div></div></article>'
    ).join('');
}
