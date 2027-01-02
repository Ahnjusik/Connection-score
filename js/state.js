const APP_BASE_PATH = '/Connection-score/';

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register(APP_BASE_PATH + 'service-worker.js', { scope: APP_BASE_PATH })
            .then((reg) => reg.update())
            .catch(err => console.log('Service Worker registration failed: ', err));
    });
}

const _fbConfig = {
    apiKey: "AIzaSyCJvWHR4L7LtB1OneHBwhuSu_YwenIwq-k",
    authDomain: "connection-score-management.firebaseapp.com",
    databaseURL: "https://connection-score-management-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "connection-score-management",
    storageBucket: "connection-score-management.firebasestorage.app",
    messagingSenderId: "989741595794",
    appId: "1:989741595794:web:80840e8e96310285eafa4b",
    measurementId: "G-6DSMWPKPEF"
};

firebase.initializeApp(_fbConfig);
const db = firebase.database();

// ⚠️ 이 값은 화면 표시용일 뿐, 실제 권한은 Firebase 보안 규칙(database.rules.json)이 결정합니다.
const PRIMARY_ADMIN_EMAILS = ["natase89@gmail.com"];

/* ================= 전역 상태 ================= */
let players = [];
let matchResults = [];
let history = [];
let liveScores = {};
let publishedTeamSettings = { mode: 'current', startMonth: 'all', endMonth: 'all' };
let hiddenStatMembers = {};
let pendingApprovals = {};
let approvedUsers = {};
let approvedUsersLoaded = false;
let subAdmins = {};
let clubNotices = [];
let draftNoticeImages = [];
let editingNoticeKey = null;
let editingNoticeImages = [];
let pushConfig = { gasUrl: '', vapidKey: '' };
let currentTeamCount = "4";
let isAdmin = false;
let isSuperAdmin = false;
let isApprovedMember = false;
let ownAdminFlag = false;
let privilegeInitialized = false;
let currentUser = null;

let prevCustomTeamSpinnerVal = null;
let lastPushSentAt = 0;
let foregroundMessagingInitialized = false;
let pushEnabledState = false;
let toastTimer = null;

let allPlayerNames = [];
let visibleHistoryCount = 3;
let isPlayerListExpanded = false;
let currentGameTab = 1;
let editingHistoryIds = new Set();
let draftHistoryAdditions = {};
let draftHistoryDeletions = {};
let draftHistoryEdits = {};

let currentSortColumn = 'avg';
let currentSortDirection = 'desc';
let statsDirty = true;

let teamAvgChartInstance = null;
let attendanceChartInstance = null;
let indivAvgChartInstance = null;

let memberListenersStarted = false;
let adminListenersStarted = false;
let authBoundUid = null;

const pendingLive = {};
const liveTimers = {};

/* ================= 공통 유틸 ================= */
function escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function snapToList(snap) {
    const out = [];
    snap.forEach(child => {
        const v = child.val();
        if (v && typeof v === 'object') out.push({ ...v, _key: child.key });
    });
    return out;
}

function stripMeta(obj) {
    const { _key, isNewDraft, ...rest } = obj;
    return rest;
}

function isSafeImageSrc(src) {
    return typeof src === 'string' && src.length < 2000000 &&
        /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+\/=]+$/.test(src);
}

function monthKey(dateStr) {
    const m = String(dateStr || '').match(/^(\d{4})[-./](\d{2})/);
    return m ? `${m[1]}-${m[2]}` : null;
}

function dateSortKey(h) {
    return String(h.date || '').replace(/[./]/g, '-');
}

function notifPermission() {
    return ('Notification' in window) ? Notification.permission : 'unsupported';
}

function csvEscape(v) {
    const s = String(v === undefined || v === null ? '' : v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCSV(text) {
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (q) {
            if (c === '"') {
                if (text[i + 1] === '"') { cur += '"'; i++; } else q = false;
            } else cur += c;
        } else if (c === '"') q = true;
        else if (c === ',') { row.push(cur); cur = ''; }
        else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(cur); cur = ''; rows.push(row); row = [];
        } else cur += c;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
}

function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

function showInAppToast(title, body) {
    const toast = document.getElementById('inAppToast');
    const titleEl = document.getElementById('inAppToastTitle');
    const bodyEl = document.getElementById('inAppToastBody');
    if (!toast || !titleEl || !bodyEl) return;
    titleEl.innerText = title;
    bodyEl.innerText = body;
    toast.style.display = 'block';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.style.display = 'none'; }, 5500);
}

function isMemberHidden(name) {
    if (!name || !hiddenStatMembers) return false;
    const clean = String(name).trim();
    if (hiddenStatMembers[clean] === true || hiddenStatMembers[name] === true) return true;
    return Object.keys(hiddenStatMembers).some(k => hiddenStatMembers[k] === true && k.trim() === clean);
}

function checkPrimaryAdmin(user) {
    if (!user || !user.email) return false;
    return user.emailVerified === true && PRIMARY_ADMIN_EMAILS.includes(String(user.email).toLowerCase());
}

function hasAdminPrivilege(user) {
    if (!user) return false;
    return checkPrimaryAdmin(user) || ownAdminFlag === true;
}

function getAccurateRecordStats(r) {
    const g1 = parseFloat(r.g1) || 0;
    const g2 = parseFloat(r.g2) || 0;
    const g3 = parseFloat(r.g3) || 0;
    const g4 = parseFloat(r.g4) || 0;
    const total = g1 + g2 + g3 + g4;
    const validGames = (g1 > 0 ? 1 : 0) + (g2 > 0 ? 1 : 0) + (g3 > 0 ? 1 : 0) + (g4 > 0 ? 1 : 0);
    const avg = validGames > 0 ? parseFloat((total / validGames).toFixed(1)) : 0;
    return { total, avg, validGames };
}

function dbErr(err) {
    console.error(err);
    alert('저장 실패: ' + (err && err.code === 'PERMISSION_DENIED' ? '권한이 없습니다.' : (err && err.message) || err));
}

function checkAdminAndExecute(callback) {
    if (isAdmin && hasAdminPrivilege(currentUser)) {
        callback();
    } else {
        alert('관리자 권한이 필요합니다.');
    }
}

/* ================= 월 선택 공통 ================= */
function getHistoryMonths() {
    const set = new Set();
    history.forEach(h => { const m = monthKey(h.date); if (m) set.add(m); });
    return Array.from(set).sort();
}

function fillRangeSelects(startId, endId, opts = {}) {
    const { allOption = false, suffix = '', emptyValue = '' } = opts;
    const s = document.getElementById(startId), e = document.getElementById(endId);
    if (!s || !e) return;
    const sv = s.value, ev = e.value;
    const months = getHistoryMonths();

    s.innerHTML = ''; e.innerHTML = '';
    if (allOption) { s.appendChild(new Option('전체', 'all')); e.appendChild(new Option('전체', 'all')); }

    if (months.length === 0) {
        if (!allOption) { s.appendChild(new Option('없음', emptyValue)); e.appendChild(new Option('없음', emptyValue)); }
        s.value = allOption ? 'all' : emptyValue;
        e.value = allOption ? 'all' : emptyValue;
        return;
    }

    months.forEach(m => { s.appendChild(new Option(m + suffix, m)); e.appendChild(new Option(m + suffix, m)); });

    if (allOption) {
        s.value = months.includes(sv) ? sv : 'all';
        e.value = months.includes(ev) ? ev : 'all';
    } else {
        s.value = months.includes(sv) ? sv : months[0];
        e.value = months.includes(ev) ? ev : months[months.length - 1];
    }
}

function calculateMemberAvgForRange(memberName, startMonth, endMonth) {
    let totalScoreSum = 0, totalGames = 0;
    const cleanMember = String(memberName).trim();
    history.forEach(h => {
        const hm = monthKey(h.date);
        if (!hm) return;
        if (startMonth !== 'all' && hm < startMonth) return;
        if (endMonth !== 'all' && hm > endMonth) return;

        const record = h.records.find(r => String(r.name).trim() === cleanMember);
        if (record) {
            const stats = getAccurateRecordStats(record);
            if (stats.validGames > 0) {
                totalScoreSum += stats.total;
                totalGames += stats.validGames;
            }
        }
    });
    return totalGames > 0 ? parseFloat((totalScoreSum / totalGames).toFixed(1)) : null;
}

/* ================= 푸시 알림 ================= */
function initForegroundPushListener() {
    if (foregroundMessagingInitialized) return;
    try {
        if (firebase.messaging && firebase.messaging.isSupported()) {
            const messaging = firebase.messaging();
            messaging.onMessage((payload) => {
                if (!pushEnabledState) return;
                const notif = payload.notification || {};
                const data = payload.data || {};
                const title = notif.title || data.title || '🎳 Bowling Connection 알림';
                const body = notif.body || data.body || '새로운 소식이 등록되었습니다.';

                showInAppToast(title, body);

                if (notifPermission() === 'granted' && navigator.serviceWorker) {
                    navigator.serviceWorker.ready.then((reg) => {
                        reg.showNotification(title, {
                            body: body,
                            icon: APP_BASE_PATH + 'logo.png',
                            badge: APP_BASE_PATH + 'logo.png',
                            data: { url: window.location.origin + APP_BASE_PATH }
                        });
                    });
                }
            });
            foregroundMessagingInitialized = true;
        }
    } catch (e) {
        console.log('Foreground messaging init skipped:', e);
    }
}

function updatePushButtonUI() {
    const btn = document.getElementById('pushEnableBtn');
    if (!btn) return;
    if (pushEnabledState && notifPermission() === 'granted') {
        btn.innerText = '🔔 알림 설정됨';
        btn.style.background = '#16a34a';
    } else {
        btn.innerText = '🔕 알림 꺼짐 (허용)';
        btn.style.background = '#64748b';
    }
}

let pushOperationPending = false;

function setPushBusy_(busy) {
    pushOperationPending = busy;
    const btn = document.getElementById('pushEnableBtn');
    if (btn) btn.disabled = busy;
}

function isCurrentPushMember_(uid) {
    return !!(currentUser && currentUser.uid === uid && isApprovedMember);
}

function normalizeVapidKey_(value) {
    const key = typeof value === 'string' ? value.trim().replace(/=+$/, '') : '';
    if (!/^[A-Za-z0-9_-]+$/.test(key)) throw new Error('웹 푸시 공개키(VAPID)가 설정되지 않았거나 잘못되었습니다.');
    let binary;
    try { binary = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - key.length % 4) % 4)); }
    catch (_) { throw new Error('웹 푸시 공개키(VAPID) 형식이 잘못되었습니다.'); }
    if (binary.length !== 65 || binary.charCodeAt(0) !== 4) throw new Error('웹 푸시 공개키(VAPID) 형식이 잘못되었습니다.');
    return key;
}

function pushSubscriptionKey_(subscription) {
    const raw = subscription && subscription.options && subscription.options.applicationServerKey;
    if (!raw) return null;
    const bytes = new Uint8Array(raw);
    if (!bytes.length) return null;
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getPushRegistration_() {
    let timer;
    try {
        return await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('서비스 워커 준비 시간이 초과되었습니다. 새로고침 후 다시 시도해 주세요.')), 12000);
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
}

async function registerPushToken_(uid, explicitEnable) {
    if (!isCurrentPushMember_(uid) || notifPermission() !== 'granted') return false;
    if (!firebase.messaging || !firebase.messaging.isSupported()) {
        throw new Error('이 브라우저는 푸시 알림을 지원하지 않습니다.');
    }

    // Never silently subscribe with the SDK default VAPID key.
    const publicKey = normalizeVapidKey_(
        (await db.ref('bowling_pushConfig/vapidKey').once('value')).val()
    );
    const swReg = await getPushRegistration_();
    const messaging = firebase.messaging();
    const pushManager = swReg.pushManager;
    const tokenRef = db.ref('bowling_fcmTokens/' + uid);
    const latest = (await tokenRef.once('value')).val();
    if (!isCurrentPushMember_(uid) || notifPermission() !== 'granted' ||
        (!explicitEnable && latest && latest.enabled === false)) return false;

    const subscription = await pushManager.getSubscription();
    const subscriptionKey = pushSubscriptionKey_(subscription);
    if (!isCurrentPushMember_(uid)) return false;

    // Only replace a subscription with a confirmed incompatible key.
    if (subscriptionKey && subscriptionKey !== publicKey) {
        try { await messaging.deleteToken(); }
        catch (err) { console.warn('Old FCM token cleanup failed:', err && err.code); }

        const remaining = await pushManager.getSubscription();
        if (remaining && pushSubscriptionKey_(remaining) !== publicKey) {
            await remaining.unsubscribe();
            const afterCleanup = await pushManager.getSubscription();
            if (afterCleanup && pushSubscriptionKey_(afterCleanup) !== publicKey) {
                throw new Error('기존 푸시 구독을 해제할 수 없습니다.');
            }
        }
    }

    if (!isCurrentPushMember_(uid) || notifPermission() !== 'granted') return false;
    const token = await messaging.getToken({
        serviceWorkerRegistration: swReg,
        vapidKey: publicKey
    });
    if (!token) throw new Error('푸시 토큰을 발급받지 못했습니다.');
    const activeSubscription = await pushManager.getSubscription();
    const activeKey = pushSubscriptionKey_(activeSubscription);
    if (activeKey && activeKey !== publicKey) throw new Error('푸시 인증 정보가 일치하지 않습니다.');
    if (!isCurrentPushMember_(uid) || notifPermission() !== 'granted') return false;

    // Respect an OFF setting written by another tab/device during automatic repair.
    const result = await tokenRef.transaction(current => {
        if (!isCurrentPushMember_(uid) || notifPermission() !== 'granted') return;
        if (!explicitEnable && current && current.enabled === false) return;
        if (current && current.enabled === true && current.token === token &&
            current.name === currentUser.name) return;
        return { token: token, name: currentUser.name, enabled: true, updatedAt: Date.now() };
    }, undefined, false);

    if (!isCurrentPushMember_(uid)) return false;
    const saved = result.snapshot.val();
    return !!(saved && saved.enabled !== false && saved.token === token && notifPermission() === 'granted');
}

async function checkExistingPushTokenStatus(uid) {
    if (!uid || pushOperationPending || !isCurrentPushMember_(uid)) return;
    setPushBusy_(true);
    try {
        const val = (await db.ref('bowling_fcmTokens/' + uid).once('value')).val();
        if (!isCurrentPushMember_(uid)) return;
        pushEnabledState = false;
        updatePushButtonUI();
        if (val && val.enabled === false) return;
        if (notifPermission() === 'granted') {
            const enabled = await registerPushToken_(uid, false);
            if (!isCurrentPushMember_(uid)) return;
            pushEnabledState = enabled;
            updatePushButtonUI();
            if (enabled) initForegroundPushListener();
        } else if (notifPermission() === 'default') {
            const btn = document.getElementById('pushEnableBtn');
            if (btn) btn.innerText = '🔔 알림 허용하기';
        }
    } catch (err) {
        if (isCurrentPushMember_(uid)) {
            pushEnabledState = false;
            updatePushButtonUI();
            const btn = document.getElementById('pushEnableBtn');
            if (btn && notifPermission() === 'granted') btn.innerText = '🔔 알림 재연결';
        }
        console.warn('Push initialization failed:', err && err.message);
    } finally {
        setPushBusy_(false);
    }
}

async function togglePushNotifications() {
    if (!currentUser || !currentUser.uid) return alert('로그인 후 이용해 주세요.');
    if (!isApprovedMember) return alert('회원 승인 후 이용해 주세요.');
    if (pushOperationPending) return;

    const uid = currentUser.uid;
    if (pushEnabledState) {
        if (!confirm('푸시 알림을 해제하시겠습니까?\n(다시 받으려면 버튼을 눌러 허용할 수 있습니다.)')) return;
        setPushBusy_(true);
        try {
            await db.ref('bowling_fcmTokens/' + uid).set({ enabled: false, updatedAt: Date.now() });
            if (!isCurrentPushMember_(uid)) return;
            pushEnabledState = false;
            updatePushButtonUI();
            try {
                if (firebase.messaging && firebase.messaging.isSupported()) {
                    await firebase.messaging().deleteToken();
                }
            } catch (err) {
                console.warn('FCM token cleanup failed:', err && err.code);
            }
            alert('푸시 알림이 해제되었습니다.');
        } catch (err) {
            console.error('푸시 알림 해제 오류:', err);
            alert('알림 해제 중 오류가 발생했습니다: ' + err.message);
        } finally {
            setPushBusy_(false);
        }
        return;
    }

    if (!('Notification' in window)) return alert('이 브라우저는 푸시 알림을 지원하지 않습니다.\n(아이폰은 홈 화면에 앱을 추가한 뒤 실행해 주세요.)');

    setPushBusy_(true);
    try {
        const permission = await Notification.requestPermission();
        if (!isCurrentPushMember_(uid)) return;
        if (permission !== 'granted') {
            pushEnabledState = false;
            updatePushButtonUI();
            return alert('알림 권한이 차단/거부되어 있습니다. 브라우저 주소창 옆 설정에서 알림을 허용해 주세요.');
        }

        const enabled = await registerPushToken_(uid, true);
        if (!isCurrentPushMember_(uid)) return;
        pushEnabledState = enabled;
        updatePushButtonUI();
        if (enabled) {
            initForegroundPushListener();
            alert('푸시 알림이 활성화되었습니다!');
        } else {
            alert('알림 설정이 변경되었습니다. 다시 확인해 주세요.');
        }
    } catch (err) {
        console.error('FCM 토큰 등록 오류:', err);
        alert('알림 토큰 등록 중 확인이 필요합니다: ' + err.message);
    } finally {
        setPushBusy_(false);
    }
}

async function triggerGasPushNotification({ targetType, attendeeNames, title, body }) {
    if (!isAdmin || !hasAdminPrivilege(currentUser)) return 'skip';
    if (!pushConfig || !pushConfig.gasUrl) {
        showInAppToast('푸시 미설정', '푸시 서버(GAS) URL이 설정되지 않아 알림을 보내지 못했습니다.');
        return 'skip';
    }

    const wait = 3000 - (Date.now() - lastPushSentAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastPushSentAt = Date.now();

    try {
        const idToken = await firebase.auth().currentUser.getIdToken(true);
        const res = await fetch(pushConfig.gasUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
                idToken: idToken,
                targetType: targetType,
                attendeeNames: attendeeNames || [],
                title: title,
                body: body
            })
        });
        const data = await res.json();
        if (data && data.ok) {
            showInAppToast('푸시 발송 완료', `${data.sent || 0}명에게 발송 (실패 ${data.failed || 0})`);
            return 'ok';
        }
        showInAppToast('푸시 발송 실패', '서버 응답: ' + ((data && data.error) || '알 수 없음'));
        return 'fail';
    } catch (e) {
        console.error('GAS 푸시 발송 요청 오류:', e);
        showInAppToast('푸시 요청 전송됨', '응답을 확인할 수 없습니다. 알림이 도착했는지 확인해 주세요.');
        return 'unknown';
    }
}

/* ================= 인증 / 실시간 구독 ================= */
function loginWithGoogle() {
    const provider = new firebase.auth.GoogleAuthProvider();
    firebase.auth().signInWithPopup(provider).catch((error) => {
        console.error("로그인 에러:", error);
        alert("로그인 중 오류가 발생했습니다: " + error.message);
    });
}

function registerNewGoogleUser(user) {
    const name = prompt("본인의 클럽 회원 이름을 정확히 입력해주세요:\n(입력 후 관리자가 승인하면 즉시 입장됩니다)", user.displayName || "");
    if (!name || !name.trim()) { firebase.auth().signOut().then(() => location.reload()); return; }

    const cleanName = name.trim().slice(0, 20);
    db.ref('bowling_pendingApprovals/' + user.uid).set({
        name: cleanName,
        email: user.email || '',
        requestedAt: new Date().toLocaleString()
    }).then(() => {
        currentUser.name = cleanName;
        checkAuthAndRender();
    }).catch(err => alert('가입 신청 중 오류가 발생했습니다: ' + err.message));
}

function bindUserListeners(user) {
    const uid = user.uid;
    const warn = (n) => (e) => console.warn(n + ' 읽기 실패:', e && e.code ? e.code : e);

    db.ref('bowling_admins/' + uid).on('value', (snap) => {
        ownAdminFlag = snap.val() === true;
        applyPrivileges();
    }, warn('admins/self'));

    let registerChecked = false;
    db.ref('bowling_approvedKakaoIds/' + uid).on('value', (snap) => {
        const approvedName = snap.val();
        if (approvedName) {
            isApprovedMember = true;
            currentUser.name = String(approvedName);
            applyPrivileges();
            checkAuthAndRender();
            startMemberListeners();
            checkExistingPushTokenStatus(uid);
            return;
        }

        const wasApproved = isApprovedMember;
        isApprovedMember = false;
        if (wasApproved && !isSuperAdmin) {
            isAdmin = false;
            pushEnabledState = false;
            checkAuthAndRender();
            firebase.auth().signOut().then(() => location.reload()).catch(() => location.reload());
            return;
        }
        if (isSuperAdmin) {
            db.ref('bowling_approvedKakaoIds/' + uid).set((user.displayName || '기본 관리자').slice(0, 20));
            return;
        }
        if (registerChecked) { checkAuthAndRender(); return; }
        registerChecked = true;
        db.ref('bowling_pendingApprovals/' + uid).once('value').then((p) => {
            if (p.exists()) {
                currentUser.name = (p.val() && p.val().name) || '';
                checkAuthAndRender();
            } else {
                registerNewGoogleUser(user);
            }
        });
    }, warn('approved/self'));
}

function applyPrivileges() {
    const can = hasAdminPrivilege(currentUser);
    if (!can) {
        isAdmin = false;
        privilegeInitialized = false;
    } else if (!privilegeInitialized) {
        isAdmin = true;
        privilegeInitialized = true;
    }
    if (can && isApprovedMember) startAdminListeners();
    if (currentUser && isApprovedMember) updateAuthUI();
}

function startAdminListeners() {
    if (adminListenersStarted) return;
    adminListenersStarted = true;
    const warn = (n) => (e) => console.warn(n + ' 읽기 실패:', e && e.code ? e.code : e);

    db.ref('bowling_pushConfig').on('value', (snapshot) => {
        pushConfig = Object.assign({ gasUrl: '', vapidKey: '' }, snapshot.val() || {});
    }, warn('pushConfig'));

    db.ref('bowling_pendingApprovals').on('value', (snapshot) => {
        pendingApprovals = snapshot.val() || {};
        renderPendingApprovals();
    }, warn('pendingApprovals'));

    db.ref('bowling_approvedKakaoIds').on('value', (snapshot) => {
        approvedUsers = snapshot.val() || {};
        approvedUsersLoaded = true;
        if (typeof renderMemberAccess === 'function') renderMemberAccess();
    }, warn('approvedKakaoIds'));

    if (isSuperAdmin) {
        db.ref('bowling_admins').on('value', (snapshot) => {
            subAdmins = snapshot.val() || {};
            if (typeof renderMemberAccess === 'function') renderMemberAccess();
        }, warn('admins'));
    }
}

function startMemberListeners() {
    if (memberListenersStarted) return;
    memberListenersStarted = true;
    const warn = (n) => (e) => console.warn(n + ' 읽기 실패:', e && e.code ? e.code : e);

    if (typeof startEventCalendarListener === 'function') startEventCalendarListener();
    if (typeof startClubKakaoListener === 'function') startClubKakaoListener();
    db.ref('bowling_notices').limitToLast(50).on('value', (snapshot) => {
        clubNotices = snapToList(snapshot).filter(n=>n._key !== '_clubLinks' && n.kind !== 'clubLinks');
        clubNotices.sort((a, b) => {
            const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
            if (pinDiff !== 0) return pinDiff;
            return (Number(b.id) || 0) - (Number(a.id) || 0);
        });
        if (editingNoticeKey === null) renderClubNotices();
        if (typeof renderHomeDashboard === "function") renderHomeDashboard();
    }, warn('notices'));

    db.ref('bowling_players').on('value', (snapshot) => {
        players = snapToList(snapshot);
        if (typeof renderMemberAccess === 'function') renderMemberAccess();
        fillRangeSelects('targetStartMonthSelect', 'targetEndMonthSelect', { allOption: true, suffix: '월' });
        renderPlayerList();
        updateStatistics();
        document.getElementById('loadingMsg').style.display = 'none';
    }, warn('players'));

    db.ref('bowling_history').on('value', (snapshot) => {
        history = snapToList(snapshot)
            .filter(h => h.date && h.records)
            .map(h => {
                h.records = (Array.isArray(h.records) ? h.records : Object.values(h.records)).filter(Boolean);
                return h;
            });
        history.sort((a, b) => dateSortKey(b).localeCompare(dateSortKey(a)) || (Number(b.id) || 0) - (Number(a.id) || 0));

        fillRangeSelects('targetStartMonthSelect', 'targetEndMonthSelect', { allOption: true, suffix: '월' });
        populateHistoryMonthDropdown();
        fillRangeSelects('historyStartMonth', 'historyEndMonth', { emptyValue: 'all' });
        syncAdminTeamControlUI(publishedTeamSettings);
        renderPlayerList();
        if (editingHistoryIds.size === 0) filterHistory();
        updateStatistics();
        if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
        document.getElementById('loadingMsg').style.display = 'none';
    }, warn('history'));

    db.ref('bowling_hiddenStatMembers').on('value', (snapshot) => {
        const rawHidden = snapshot.val() || {};
        const normalizedHidden = {};
        Object.keys(rawHidden).forEach(k => {
            if (rawHidden[k] === true) normalizedHidden[k.trim()] = true;
        });
        hiddenStatMembers = normalizedHidden;
        updateStatistics();
        if (typeof renderHomeDashboard==='function')renderHomeDashboard();
    }, warn('hiddenStatMembers'));

    db.ref('bowling_teamCount').on('value', (snapshot) => {
        const count = snapshot.val();
        if (count) {
            currentTeamCount = String(count);
            updateTeamCountUI(currentTeamCount);
            updateAuthUI();
            computeAndRenderTeams();
        }
    }, warn('teamCount'));

    db.ref('bowling_publishedTeamSettings').on('value', (snapshot) => {
        const settings = snapshot.val();
        if (settings) {
            publishedTeamSettings = settings;
            if (typeof renderHomeDashboard === 'function') renderHomeDashboard();
            updatePublishedModeUI();
            syncAdminTeamControlUI(publishedTeamSettings);
            computeAndRenderTeams();
        }
    }, warn('publishedTeamSettings'));

    db.ref('bowling_liveScores').on('value', (snapshot) => {
        liveScores = snapshot.val() || {};
        if (matchResults.length > 0 && document.getElementById('resultCard').style.display === 'block') {
            updateScoreTableInputsFromLive(matchResults);
        }
    }, warn('liveScores'));

    db.ref('bowling_matchActive').on('value', (snapshot) => {
        const isActive = snapshot.val();
        if (typeof setHomeMatchActive === 'function') setHomeMatchActive(!!isActive);
        if (isActive) {
            db.ref('bowling_activePlayers').once('value', (snap) => {
                const activeList = snapToList(snap);
                matchResults = activeList.length > 0 ? activeList : uniqueRoster(players).filter(p => p.checked);
                renderScoreTable(matchResults);
                fillRangeSelects('historyStartMonth', 'historyEndMonth', { emptyValue: 'all' });
                syncAdminTeamControlUI(publishedTeamSettings);
                document.getElementById('waitingNoticeCard').style.display = 'none';
                document.getElementById('resultCard').style.display = 'block';
            });
        } else {
            document.getElementById('resultCard').style.display = 'none';
            document.getElementById('waitingNoticeCard').style.display = 'block';
        }
    }, warn('matchActive'));
}

window.onload = function () {
    initForegroundPushListener();

    firebase.auth().onAuthStateChanged((user) => {
        if (!user) {
            authBoundUid = null;
            privilegeInitialized = false;
            currentUser = null;
            isAdmin = false;
            isSuperAdmin = false;
            isApprovedMember = false;
            ownAdminFlag = false;
            pushEnabledState = false;
            updatePushButtonUI();
            checkAuthAndRender();
            return;
        }
        if (authBoundUid === user.uid) return;
        authBoundUid = user.uid;

        currentUser = {
            uid: user.uid,
            id: user.uid,
            name: user.displayName || '',
            email: user.email || '',
            emailVerified: user.emailVerified === true
        };
        isSuperAdmin = checkPrimaryAdmin(currentUser);
        bindUserListeners(user);
        checkAuthAndRender();
    });
};

function logoutSession() {
    firebase.auth().signOut().then(() => location.reload());
}

function checkAuthAndRender() {
    if (!currentUser) {
        document.getElementById('authOverlay').style.display = 'flex';
        document.getElementById('loginCardView').style.display = 'block';
        document.getElementById('pendingCardView').style.display = 'none';
        document.getElementById('mainContainer').style.display = 'none';
        return;
    }

    if (isApprovedMember) {
        document.getElementById('authOverlay').style.display = 'none';
        document.getElementById('mainContainer').style.display = 'block';
        document.getElementById('userInfoDisplay').innerText = `(${currentUser.name})`;
        updateAuthUI();
        if (typeof renderHomeDashboard === "function") renderHomeDashboard();
        return;
    }

    document.getElementById('authOverlay').style.display = 'flex';
    document.getElementById('loginCardView').style.display = 'none';
    document.getElementById('pendingCardView').style.display = 'block';
    document.getElementById('mainContainer').style.display = 'none';
    document.getElementById('pendingNameDisplay').innerText = currentUser.name;
}

function toggleAuthMode() {
    if (!hasAdminPrivilege(currentUser)) {
        alert('관리자 권한이 지정된 구글 계정만 관리자 모드로 전환할 수 있습니다.');
        return;
    }
    isAdmin = !isAdmin;
    if (!isAdmin) {
        editingHistoryIds.clear();
        draftHistoryAdditions = {};
        draftHistoryDeletions = {};
        draftHistoryEdits = {};
        editingNoticeKey = null;
        editingNoticeImages = [];
    }
    updateAuthUI();
    filterHistory();
}

function updateAuthUI() {
    const indicator = document.getElementById('modeIndicator');
    const switchBtn = document.getElementById('authSwitchBtn');
    const adminMenuBtn = document.getElementById('adminMenuBtn');
    const accountingMenuBtn = document.getElementById('accountingMenuBtn');
    const purgeMemberBtn = document.getElementById('purgeMemberBtn');
    const adminControlCard = document.getElementById('adminControlCard');
    const adminDBControlCard = document.getElementById('adminDBControlCard');
    const adminNoticeComposeCard = document.getElementById('adminNoticeComposeCard');
    const saveRecordContainer = document.getElementById('saveRecordContainer');
    const cancelMatchBtn = document.getElementById('cancelMatchBtn');
    const adminTeamControlPanel = document.getElementById('adminTeamControlPanel');
    const manageSubAdminsBtn = document.getElementById('manageSubAdminsBtn');
    const configurePushBtn = document.getElementById('configurePushBtn');

    const canBeAdmin = hasAdminPrivilege(currentUser);
    if (switchBtn) switchBtn.style.display = canBeAdmin ? 'inline-block' : 'none';

    const isSolo = currentTeamCount === 'solo';

    if (isAdmin && canBeAdmin) {
        indicator.innerText = isSuperAdmin ? "👑 기본 관리자" : "🛡️ 추가 관리자";
        indicator.style.color = "#16a34a";
        switchBtn.innerText = "일반 전환";
        adminControlCard.style.display = 'block';
        adminDBControlCard.style.display = 'block';
        adminMenuBtn.style.display = 'inline-block';
        if (accountingMenuBtn) accountingMenuBtn.style.display = 'inline-block';
        purgeMemberBtn.style.display = isSuperAdmin ? 'inline-block' : 'none';
        if (adminNoticeComposeCard) adminNoticeComposeCard.style.display = 'block';
        if (saveRecordContainer) saveRecordContainer.style.display = 'block';
        if (cancelMatchBtn) cancelMatchBtn.style.display = 'inline-block';
        if (adminTeamControlPanel) adminTeamControlPanel.style.display = isSolo ? 'none' : 'block';
        if (manageSubAdminsBtn) manageSubAdminsBtn.style.display = isSuperAdmin ? 'inline-block' : 'none';
        if (configurePushBtn) configurePushBtn.style.display = isSuperAdmin ? 'inline-block' : 'none';
    } else {
        indicator.innerText = "👤 일반 회원";
        indicator.style.color = "var(--primary-color)";
        if (canBeAdmin) switchBtn.innerText = "관리자 전환";
        adminControlCard.style.display = 'none';
        adminDBControlCard.style.display = 'none';
        adminMenuBtn.style.display = 'none';
        if (accountingMenuBtn) accountingMenuBtn.style.display = 'none';
        purgeMemberBtn.style.display = 'none';
        if(typeof closeManagementModals === 'function')closeManagementModals();
        if (adminNoticeComposeCard) adminNoticeComposeCard.style.display = 'none';
        if (saveRecordContainer) saveRecordContainer.style.display = 'none';
        if (cancelMatchBtn) cancelMatchBtn.style.display = 'none';
        if (adminTeamControlPanel) adminTeamControlPanel.style.display = 'none';
        if (manageSubAdminsBtn) manageSubAdminsBtn.style.display = 'none';
        if (configurePushBtn) configurePushBtn.style.display = 'none';
    }
    if (typeof renderMemberAccess === 'function') renderMemberAccess();
    renderClubNotices();
}

function switchTab(tabId, btnElement) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.nav-tab-btn').forEach(btn => { btn.classList.remove('active'); btn.removeAttribute('aria-current'); });
    document.getElementById(tabId).classList.add('active');
    btnElement.classList.add('active');
    btnElement.setAttribute('aria-current', 'page');
    if (tabId === 'home-tab' && typeof renderHomeDashboard === 'function') renderHomeDashboard();
    window.scrollTo(0, 0);
    if (tabId === 'history-tab') { flushStatistics(); if (document.getElementById('growthStatView')?.style.display === 'block' && typeof renderGrowthStats === 'function') renderGrowthStats(); }
    if (tabId === 'notice-tab' && typeof renderEventCalendar === 'function') renderEventCalendar();
}

/* ================= 이벤트 위임 (인라인 onclick 제거) ================= */
const CLICK_ACTIONS = {
    'approve': el => approveUser(el.dataset.uid),
    'revoke-access': el => revokeMemberAccess(el.dataset.uid),
    'notice-share': el => shareNoticeText(el.dataset.key),
    'reject': el => rejectUser(el.dataset.uid),
    'player-del': el => removePlayer(el.dataset.key),
    'notice-pin': el => togglePinClubNotice(el.dataset.key),
    'notice-edit': el => startEditClubNotice(el.dataset.key),
    'notice-delete': el => deleteClubNotice(el.dataset.key),
    'notice-save': el => saveEditedClubNotice(el.dataset.key),
    'notice-cancel': () => cancelEditClubNotice(),
    'draft-img-del': el => removeDraftNoticeImage(parseInt(el.dataset.idx, 10)),
    'edit-img-del': el => removeEditingNoticeImageAt(parseInt(el.dataset.idx, 10)),
    'edit-img-clear': () => clearEditingNoticeImages(),
    'img-popup': el => openNoticeImagePopup(el.getAttribute('src')),
    'hist-edit': el => startEditHistory(el.dataset.hid),
    'hist-save': el => saveEditedHistory(el.dataset.hid),
    'hist-cancel': el => cancelEditHistory(el.dataset.hid),
    'hist-img': el => shareHistoryRecordAsImage(el.dataset.hid),
    'hist-text': el => shareHistoryRecordToKakao(el.dataset.hid),
    'hist-excel': el => exportToExcel(el.dataset.hid),
    'hist-del': el => checkAdminAndExecute(() => deleteHistory(el.dataset.hid)),
    'hist-add': el => stageAddHistoryMember(el.dataset.hid),
    'hist-row-del': el => stageDeleteHistoryRow(el.dataset.hid, el.dataset.rid)
};

const CHANGE_ACTIONS = {
    'player-check': el => toggleCheck(el.dataset.key),
    'player-score': el => updatePlayerScore(el.dataset.key, el.value)
};

document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = CLICK_ACTIONS[el.dataset.act];
    if (fn) fn(el, e);
});

document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-change]');
    if (!el) return;
    const fn = CHANGE_ACTIONS[el.dataset.change];
    if (fn) fn(el, e);
});
