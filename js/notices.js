function normalizeNoticeImages(notice) {
    if (!notice) return [];
    let list = [];
    if (Array.isArray(notice.images) && notice.images.length > 0) list = notice.images;
    else if (notice.images && typeof notice.images === 'object') list = Object.values(notice.images);
    else if (notice.imageData) list = [notice.imageData];
    return list.filter(isSafeImageSrc);
}

function compressImageToDataUrl(file, maxWidth = 800, quality = 0.72) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type || !file.type.startsWith('image/')) {
            reject(new Error('이미지 파일만 첨부할 수 있습니다.'));
            return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                let w = img.width;
                let h = img.height;
                if (w > maxWidth) {
                    h = Math.round((h * maxWidth) / w);
                    w = maxWidth;
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                canvas.getContext('2d').drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', quality));
            };
            img.onerror = () => reject(new Error('이미지를 불러올 수 없습니다.'));
            img.src = ev.target.result;
        };
        reader.onerror = () => reject(new Error('파일 읽기 실패'));
        reader.readAsDataURL(file);
    });
}

function renderDraftNoticeImagesPreview() {
    const box = document.getElementById('noticeDraftImagesPreviewBox');
    if (!box) return;
    if (!draftNoticeImages || draftNoticeImages.length === 0) {
        box.innerHTML = '';
        box.style.display = 'none';
        return;
    }
    box.style.display = 'block';
    box.innerHTML = `
        <div style="font-size: 11px; color: #475569; margin-bottom: 6px;">첨부된 사진 (${draftNoticeImages.length}장)</div>
        <div class="notice-img-grid">
            ${draftNoticeImages.map((src, idx) => `
                <div class="notice-img-card">
                    <button type="button" class="notice-img-remove-btn" data-act="draft-img-del" data-idx="${idx}" title="삭제">✕</button>
                    <img src="${src}" alt="첨부 미리보기 ${idx + 1}" class="notice-feed-img" data-act="img-popup">
                </div>
            `).join('')}
        </div>
    `;
}

function addDraftNoticeImages(dataUrls) {
    const valid = (Array.isArray(dataUrls) ? dataUrls : [dataUrls]).filter(isSafeImageSrc);
    if (valid.length === 0) return;
    draftNoticeImages = [...draftNoticeImages, ...valid];
    renderDraftNoticeImagesPreview();
}

function removeDraftNoticeImage(index) {
    draftNoticeImages = draftNoticeImages.filter((_, i) => i !== index);
    renderDraftNoticeImagesPreview();
}

function clearNoticeDraftImages() {
    draftNoticeImages = [];
    renderDraftNoticeImagesPreview();
    const fileInp = document.getElementById('noticeImageFile');
    if (fileInp) fileInp.value = '';
}

async function handleNoticeImageFiles(inputEl) {
    const files = inputEl && inputEl.files ? Array.from(inputEl.files) : [];
    if (files.length === 0) return;
    try {
        const compressedList = [];
        for (const f of files) compressedList.push(await compressImageToDataUrl(f));
        addDraftNoticeImages(compressedList);
    } catch (err) {
        alert(err.message);
    } finally {
        inputEl.value = '';
    }
}

function removeEditingNoticeImageAt(index) {
    editingNoticeImages = editingNoticeImages.filter((_, i) => i !== index);
    renderClubNotices();
}

function clearEditingNoticeImages() {
    editingNoticeImages = [];
    renderClubNotices();
}

async function handleEditNoticeImageFiles(inputEl) {
    const files = inputEl && inputEl.files ? Array.from(inputEl.files) : [];
    if (files.length === 0) return;
    try {
        for (const f of files) editingNoticeImages.push(await compressImageToDataUrl(f));
        renderClubNotices();
    } catch (err) {
        alert(err.message);
    } finally {
        inputEl.value = '';
    }
}

document.addEventListener('paste', async (e) => {
    if (!isAdmin) return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;

    const imageFiles = [];
    for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) imageFiles.push(file);
        }
    }
    if (imageFiles.length === 0) return;

    const activeEl = document.activeElement;
    const isInEditBox = activeEl && activeEl.closest && activeEl.closest('.notice-edit-box');
    const isInComposeArea = activeEl && (
        activeEl.id === 'noticeTitle' ||
        activeEl.id === 'noticeBody' ||
        activeEl.id === 'noticeCategory' ||
        (activeEl.closest && activeEl.closest('#adminNoticeComposeCard'))
    );

    try {
        const compressedList = [];
        for (const file of imageFiles) compressedList.push(await compressImageToDataUrl(file));
        if (editingNoticeKey !== null && (isInEditBox || !isInComposeArea)) {
            e.preventDefault();
            editingNoticeImages = [...editingNoticeImages, ...compressedList];
            renderClubNotices();
        } else if (isInComposeArea || document.getElementById('notice-tab')?.classList.contains('active')) {
            e.preventDefault();
            addDraftNoticeImages(compressedList);
        }
    } catch (err) {
        alert('붙여넣기 이미지 처리 중 오류: ' + err.message);
    }
});

function findNotice(key) { return clubNotices.find(n => n._key === key) || (typeof findCalendarEvent === 'function' ? findCalendarEvent(key) : null); }

function publishClubNotice() {
    checkAdminAndExecute(async () => {
        const category = document.getElementById('noticeCategory').value;
        const title = document.getElementById('noticeTitle').value.trim().slice(0, 80);
        const body = document.getElementById('noticeBody').value.trim().slice(0, 1000);
        const isPinned = document.getElementById('pinNoticeChk')?.checked || false;
        const sendPush = document.getElementById('sendNoticePushChk').checked;

        if (!title || !body) return alert('제목과 내용을 모두 입력해주세요.');
        let eventFields;
        try { eventFields = typeof readNoticeEventFields === 'function' ? readNoticeEventFields('notice', '') : {}; } catch (err) { return alert(err.message); }
        if (category === '행사 일정' && !eventFields.eventDate) return alert('행사 날짜를 선택해주세요.');

        const today = new Date();
        const createdAt = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')} ${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;

        const imagesCopy = draftNoticeImages.filter(isSafeImageSrc);
        const newRef = db.ref('bowling_notices').push();
        const newItem = {
            id: Date.now(), category, title, body, isPinned, ...eventFields,
            imageData: imagesCopy[0] || '',
            author: currentUser.name,
            createdAt
        };
        if (imagesCopy.length > 0) newItem.images = imagesCopy;

        try {
            await newRef.set(newItem);
        } catch (err) { return dbErr(err); }

        document.getElementById('noticeTitle').value = '';
        document.getElementById('noticeBody').value = '';
        if (typeof clearNoticeEventFields === 'function') clearNoticeEventFields();
        if (document.getElementById('pinNoticeChk')) document.getElementById('pinNoticeChk').checked = false;
        clearNoticeDraftImages();

        if (sendPush) {
            await triggerGasPushNotification({ targetType: 'all', title: `[Connection ${category}] ${title}`, body });
        }
        alert('공지/일정이 등록되었습니다.');
    });
}

function togglePinClubNotice(key) {
    checkAdminAndExecute(() => {
        const n = findNotice(key);
        if (!n) return;
        db.ref(`bowling_notices/${key}/isPinned`).set(!n.isPinned).catch(dbErr);
    });
}

function startEditClubNotice(key) {
    checkAdminAndExecute(() => {
        const target = findNotice(key);
        if (!target) return;
        editingNoticeKey = key;
        editingNoticeImages = [...normalizeNoticeImages(target)];
        renderClubNotices();
    });
}

function cancelEditClubNotice() {
    editingNoticeKey = null;
    editingNoticeImages = [];
    renderClubNotices();
}

function saveEditedClubNotice(key) {
    checkAdminAndExecute(async () => {
        const category = document.getElementById(`editNoticeCat_${key}`)?.value || '공지사항';
        const title = (document.getElementById(`editNoticeTitle_${key}`)?.value || '').trim().slice(0, 80);
        const body = (document.getElementById(`editNoticeBody_${key}`)?.value || '').trim().slice(0, 1000);
        const isPinned = document.getElementById(`editNoticePin_${key}`)?.checked || false;
        const sendPush = document.getElementById(`editNoticePush_${key}`)?.checked || false;

        if (!title || !body) return alert('제목과 내용을 모두 입력해주세요.');
        let eventFields;
        try { eventFields = typeof readNoticeEventFields === 'function' ? readNoticeEventFields('editNotice', '_' + key) : {}; } catch (err) { return alert(err.message); }
        if (category === '행사 일정' && !eventFields.eventDate) return alert('행사 날짜를 선택해주세요.');

        const imgs = editingNoticeImages.filter(isSafeImageSrc);
        try {
            await db.ref('bowling_notices/' + key).update({
                category, title, body, isPinned, ...eventFields,
                images: imgs.length > 0 ? imgs : null,
                imageData: imgs[0] || '',
                updatedAt: new Date().toLocaleString()
            });
        } catch (err) { return dbErr(err); }

        editingNoticeKey = null;
        editingNoticeImages = [];
        renderClubNotices();

        if (sendPush) {
            await triggerGasPushNotification({ targetType: 'all', title: `[Connection ${category} 수정] ${title}`, body });
        }
        alert('공지/일정이 수정되었습니다.');
    });
}

function deleteClubNotice(key) {
    checkAdminAndExecute(() => {
        if (!confirm('이 공지/일정을 삭제하시겠습니까?')) return;
        if (editingNoticeKey === key) {
            editingNoticeKey = null;
            editingNoticeImages = [];
        }
        db.ref('bowling_notices/' + key).remove().catch(dbErr);
    });
}

function openNoticeImagePopup(src) {
    if (!isSafeImageSrc(src)) return;
    const win = window.open('', '_blank');
    if (!win) return;
    win.document.title = '첨부 사진 보기';
    win.document.body.style.cssText = 'margin:0;background:#0f172a;display:flex;justify-content:center;align-items:center;min-height:100vh;';
    const img = win.document.createElement('img');
    img.src = src;
    img.style.cssText = 'max-width:100%;max-height:100vh;object-fit:contain;';
    win.document.body.appendChild(img);
}

function renderClubNotices() {
    const container = document.getElementById('clubNoticeListContainer');
    if (!container) return;
    // Keep unsaved editor values when image previews or admin UI re-render.
    const editFields = ['Cat','Title','Body','EventDate','EventTime','EventLocation','EventUrl','Pin','Push'];
    const savedDraft = {};
    if (editingNoticeKey && isAdmin) editFields.forEach(field => {
        const el = document.getElementById('editNotice' + field + '_' + editingNoticeKey);
        if (el) savedDraft[field] = el.type === 'checkbox' ? el.checked : el.value;
    });
    if (typeof renderEventCalendar === 'function') renderEventCalendar();
    const feed = [...(clubNotices || [])];
    const editing = editingNoticeKey && typeof findCalendarEvent === 'function' && findCalendarEvent(editingNoticeKey);
    if (editing && !feed.some(n => n._key === editingNoticeKey)) feed.unshift(editing);
    if (feed.length === 0) {
        container.innerHTML = `<div class="empty-stats">등록된 공지사항이나 일정이 없습니다.</div>`;
        return;
    }
    container.innerHTML = feed.map(n => {
        const key = escapeHtml(n._key);
        const isEditing = isAdmin && (editingNoticeKey === n._key);
        const pinClass = n.isPinned ? 'pinned' : '';
        const noticeImgs = normalizeNoticeImages(n);

        if (isEditing) {
            return `
                <div class="notice-feed-item ${pinClass}">
                    <div class="notice-edit-box">
                        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                            <select id="editNoticeCat_${key}" style="width: auto; min-width: 110px; font-size: 12px;">
                                <option value="정모 일정" ${n.category === '정모 일정' ? 'selected' : ''}>📅 정모 일정</option>
                                <option value="행사 일정" ${n.category === '행사 일정' ? 'selected' : ''}>🎳 행사 일정</option>
                                <option value="공지사항" ${n.category === '공지사항' ? 'selected' : ''}>📢 공지사항</option>
                            </select>
                            <input type="text" id="editNoticeTitle_${key}" value="${escapeHtml(n.title)}" style="flex: 1; min-width: 160px; font-size: 13px;">
                        </div>
                        ${typeof renderCalendarEditFields === 'function' ? renderCalendarEditFields(n, key) : ''}
                        <textarea id="editNoticeBody_${key}" rows="3" style="font-size: 13px;">${escapeHtml(n.body)}</textarea>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; background: white; padding: 6px 8px; border-radius: 6px; border: 1px dashed #93c5fd;">
                            <span>🖼️ 사진 추가/붙여넣기(Ctrl+V):</span>
                            <input type="file" accept="image/*" multiple style="width: auto; max-width: 190px; font-size: 11px; padding: 3px;" onchange="handleEditNoticeImageFiles(this)">
                            ${editingNoticeImages.length > 0 ? `<button type="button" class="danger" data-act="edit-img-clear" style="padding: 3px 7px; font-size: 11px;">전체 사진 삭제</button>` : ''}
                        </div>
                        ${editingNoticeImages.length > 0 ? `
                            <div class="notice-img-grid">
                                ${editingNoticeImages.map((src, idx) => `
                                    <div class="notice-img-card">
                                        <button type="button" class="notice-img-remove-btn" data-act="edit-img-del" data-idx="${idx}" title="삭제">✕</button>
                                        <img src="${src}" alt="수정 미리보기 ${idx + 1}" class="notice-feed-img" data-act="img-popup">
                                    </div>
                                `).join('')}
                            </div>
                        ` : ''}
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                            <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                                <label style="font-size: 12px; color: #0f172a; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                                    <input type="checkbox" id="editNoticePin_${key}" ${n.isPinned ? 'checked' : ''} style="width: 14px; height: 14px;"> 📌 상단 고정
                                </label>
                                <label style="font-size: 12px; color: #1e40af; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                                    <input type="checkbox" id="editNoticePush_${key}" style="width: 14px; height: 14px;"> 수정 내용 전체 푸시 발송
                                </label>
                            </div>
                            <div style="display: flex; gap: 6px;">
                                <button type="button" class="success" data-act="notice-save" data-key="${key}" style="padding: 5px 10px; font-size: 12px;">💾 저장</button>
                                <button type="button" class="secondary" data-act="notice-cancel" style="padding: 5px 10px; font-size: 12px;">취소</button>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }

        return `
            <div class="notice-feed-item ${pinClass}">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 4px; flex-wrap: wrap;">
                        ${n.isPinned ? '<span class="pin-badge">📌 고정</span>' : ''}
                        <span class="auto-badge">${escapeHtml(n.category)}</span>
                        <strong style="font-size: 14px; margin-left: 2px;">${escapeHtml(n.title)}</strong>
                    </div>
                    <div style="display: flex; align-items: center; gap: 5px;">
                        <span style="font-size: 11px; color: #64748b;">${escapeHtml(n.createdAt)}</span>
                        <button type="button" class="kakao-share" data-act="notice-share" data-key="${key}" style="padding:3px 6px;font-size:11px;">공유</button>
                        ${isAdmin ? `<button type="button" class="${n.isPinned ? 'secondary' : 'warning'}" data-act="notice-pin" data-key="${key}" style="padding: 3px 6px; font-size: 11px;">${n.isPinned ? '고정해제' : '상단고정'}</button>` : ''}
                        ${isAdmin ? `<button type="button" class="warning" data-act="notice-edit" data-key="${key}" style="padding: 3px 6px; font-size: 11px;">수정</button>` : ''}
                        ${isAdmin ? `<button type="button" class="delete-btn" data-act="notice-delete" data-key="${key}">삭제</button>` : ''}
                    </div>
                </div>
                ${typeof renderNoticeEventMetadata === 'function' ? renderNoticeEventMetadata(n) : ''}
                <div style="white-space: pre-line; color: #334155; line-height: 1.45;">${escapeHtml(n.body)}</div>
                ${noticeImgs.length > 0 ? `
                    <div class="notice-img-grid">
                        ${noticeImgs.map((src, idx) => `<img src="${src}" alt="공지 첨부 이미지 ${idx + 1}" class="notice-feed-img" data-act="img-popup">`).join('')}
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');
    Object.entries(savedDraft).forEach(([field, value]) => {
        const el = document.getElementById('editNotice' + field + '_' + editingNoticeKey);
        if (el) { if (el.type === 'checkbox') el.checked = value; else el.value = value; }
    });
}
