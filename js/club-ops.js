/* Club operations: no new database paths or secrets. */
let clubKakaoRoomUrl = '';
function koreaMatchDate(date = new Date()) {
    const parts = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short'}).formatToParts(date);
    const field = k => parts.find(p => p.type === k).value;
    return field('year')+'-'+field('month')+'-'+field('day')+' ('+field('weekday')+')';
}
function defaultMatchType(date = new Date()) {
    const day = new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Seoul',weekday:'short'}).format(date);
    return day === 'Sun' ? '정기전' : day === 'Tue' ? '고정번개' : '기타 경기';
}
function recordMatchType(h) {
    if (['정기전','고정번개','기타 경기'].includes(h.matchType)) return h.matchType;
    const match = /^\d{4}-\d{2}-\d{2}/.exec(String(h.date||''));
    const date = match ? new Date(match[0]+'T12:00:00+09:00') : null;
    return date && !isNaN(date.getTime()) ? defaultMatchType(date) : '기타 경기';
}
function getRecordCoverCount(r) {
    if (!r) return 0;
    const marked = ['c1','c2','c3','c4'].filter(k => r[k] === true || r[k] === 1 || r[k] === 'true' || r[k] === '1').length;
    const stored = Number(r.coverCount);
    return Math.max(marked, Number.isFinite(stored) ? Math.max(0, Math.min(4, Math.floor(stored))) : 0);
}
function openMyIndividualStats() {
    if (!currentUser || !isApprovedMember) return;
    const name = String(currentUser.name || '').trim();
    if (isMemberHidden(name)) return alert('통계 제외된 회원입니다.');
    document.querySelector('input[name="statMode"][value="individual"]').checked = true;
    document.getElementById('statPlayerSearch').value = '';
    switchTab('history-tab', document.getElementById('navStats'));
    populateStatPlayerSelect();
    const select = document.getElementById('statPlayerSelect');
    if (Array.from(select.options).some(o => o.value === name)) select.value = name;
    else select.selectedIndex = -1;
    toggleStatMode();
}
function renderMemberAccess() {
    const section = document.getElementById('memberAccessSection');
    if (!section) return;
    const allowed = isAdmin && isSuperAdmin && isApprovedMember;
    section.style.display = allowed ? 'block' : 'none';
    const list = document.getElementById('memberAccessList');
    if (!allowed) { list.textContent = ''; return; }
    const entries = Object.entries(approvedUsers || {}).sort((a,b) => String(a[1]).localeCompare(String(b[1]),'ko'));
    list.innerHTML = entries.length ? entries.map(([uid,name]) =>
        '<div class="access-row"><strong>'+escapeHtml(name)+'</strong><span>'+
        (uid === currentUser.uid ? '기본 관리자' : subAdmins[uid] === true ? '추가 관리자' : '승인 회원')+'</span>'+
        (uid === currentUser.uid ? '' : '<button type="button" class="danger" data-act="revoke-access" data-uid="'+escapeHtml(uid)+'">접속 해제</button>')+'</div>').join('') : '<p class="home-muted">승인 회원을 불러오는 중입니다.</p>';
}
async function revokeMemberAccess(uid) {
    if (!isAdmin || !isSuperAdmin || !isApprovedMember || !currentUser || uid === currentUser.uid || !Object.prototype.hasOwnProperty.call(approvedUsers, uid)) return;
    const name = approvedUsers[uid];
    if (!confirm(name+'님의 접속 권한을 해제하시겠습니까?\n기록과 명부는 유지하며, 추가 관리자 권한·알림 토큰·승인 정보만 삭제합니다. 다시 가입하려면 관리자 승인이 필요합니다.')) return;
    try {
        // Atomic: access and any elevated rights are removed together.
        await db.ref().update({
            ['bowling_approvedKakaoIds/'+uid]:null,
            ['bowling_admins/'+uid]:null,
            ['bowling_pendingApprovals/'+uid]:null,
            ['bowling_fcmTokens/'+uid]:null
        });
        alert(name+'님의 접속 권한을 해제했습니다. 기록은 그대로 유지됩니다.');
    } catch (err) { dbErr(err); }
}
function validManualAssignments(assignments, roster, count) {
    if (!assignments || !roster.length || roster.length < count) return false;
    const sizes = Array(count).fill(0);
    const ids = new Set();
    for (const p of roster) {
        const id = String(p.id);
        if (ids.has(id) || !Object.prototype.hasOwnProperty.call(assignments,id)) return false;
        ids.add(id);
        const v = Number(assignments[id]);
        if (!Number.isInteger(v)||v<1||v>count) return false;
        sizes[v-1]++;
    }
    return Object.keys(assignments).length===roster.length && sizes.every(n=>n>0);
}
function renderManualTeamEditor(mode) {
    const box=document.getElementById('manualTeamUI');
    if (!box) return;
    box.style.display = mode==='manual' && isAdmin && currentTeamCount !== 'solo' ? 'block':'none';
    if (box.style.display==='none') return;
    const count=Math.max(2,Math.min(20,Number(currentTeamCount)||4));
    const rows=document.getElementById('manualTeamRows');
    const game=currentGameTab;
    const previous=rows.dataset.game===String(game) ? Object.fromEntries(Array.from(rows.querySelectorAll('select[data-player-id]')).map(e=>[e.dataset.playerId,e.value])) : {};
    rows.dataset.game=String(game);
    const published=game===1 ? publishedTeamSettings.manualTeams||{} : publishedTeamSettings.manualTeamsByGame?.[game]||{};
    const auto={}; calculateTeamsForGame(game).forEach((t,i)=>t.members.forEach(p=>auto[String(p.id)]=i+1));
    rows.innerHTML=[...matchResults].sort((a,b)=>String(a.name).localeCompare(String(b.name),'ko')).map(p=>{
        const id=String(p.id);
        const val=Number(previous[id]||published[id]||auto[id]||1);
        return '<label class="manual-team-row"><span>'+escapeHtml(p.name)+'</span><select data-player-id="'+escapeHtml(id)+'" onchange="updateManualTeamSummary()">'+Array.from({length:count},(_,i)=>'<option value="'+(i+1)+'" '+(val===i+1?'selected':'')+'>팀 '+(i+1)+'</option>').join('')+'</select></label>';
    }).join('');
    updateManualTeamSummary();
}
function manualAssignmentsFromUI() {
    return Object.fromEntries(Array.from(document.querySelectorAll('#manualTeamRows select[data-player-id]')).map(e=>[e.dataset.playerId,Number(e.value)]));
}
function updateManualTeamSummary() {
    const count=Math.max(2,Math.min(20,Number(currentTeamCount)||4));
    const assignment=manualAssignmentsFromUI();
    const sizes=Array.from({length:count},(_,i)=>matchResults.filter(p=>assignment[String(p.id)]===i+1).length);
    document.getElementById('manualTeamSummary').textContent=sizes.map((n,i)=>'팀 '+(i+1)+': '+n+'명').join(' · ')+(Math.max(...sizes)-Math.min(...sizes)>1?' (인원 차이 주의)':'');
}
function readManualAssignments() {
    const values=manualAssignmentsFromUI(),count=Number(currentTeamCount);
    if (!validManualAssignments(values,matchResults,count)) { alert('모든 참가자를 배정하고 빈 팀이 없도록 설정해주세요.'); return null; }
    return values;
}
async function shareConnectionText(title,text) {
    if (!currentUser || !isApprovedMember) return;
    const message=String(text).trim()+'\n\nhttps://ahnjusik.github.io/Connection-score/';
    if (navigator.share) {
        try { await navigator.share({title,text:message}); return; }
        catch (err) { if (err.name==='AbortError') return; }
    }
    try { await navigator.clipboard.writeText(message); alert('복사했습니다. 카카오톡 단톡방에서 붙여넣기 해주세요.'); }
    catch (_) { prompt('내용을 복사하여 카카오톡에 붙여넣어 주세요.', message); }
}
function shareNoticeText(key) {
    const n=clubNotices.find(n=>n._key===key) || (typeof findCalendarEvent==='function' && findCalendarEvent(key));
    if (!n) return;
    shareConnectionText(n.title || '커넥션 공지', '[Connection] '+(n.title||'')+'\n'+(n.body||'')+(n.eventDate?'\n일정: '+n.eventDate+' '+(n.eventTime||''):'')+(n.eventLocation?'\n장소: '+n.eventLocation:''));
}
document.getElementById('matchTypeSelect').value=defaultMatchType();
function validClubKakaoLink(value) {
    try { const url=new URL(String(value||'').trim()); return url.protocol==='https:' && url.hostname==='open.kakao.com' && /^\/o\/[A-Za-z0-9]+$/.test(url.pathname) && !url.username && !url.password ? url.origin+url.pathname : ''; }
    catch (_) { return ''; }
}
function renderClubKakaoLink(value) {
    clubKakaoRoomUrl=validClubKakaoLink(value);
    const room=document.getElementById('homeKakaoRoom');
    if (clubKakaoRoomUrl) { room.href=clubKakaoRoomUrl; room.hidden=false; }
    else { room.removeAttribute('href'); room.hidden=true; }
    const input=document.getElementById('clubKakaoRoomInput');
    if (document.activeElement!==input) input.value=clubKakaoRoomUrl;
}
function startClubKakaoListener() {
    db.ref('bowling_notices/_clubLinks').on('value',snap=>renderClubKakaoLink(snap.val()?.kakaoRoom),()=>renderClubKakaoLink(''));
}
function saveClubKakaoLink() {
    checkAdminAndExecute(()=>{
        const raw=document.getElementById('clubKakaoRoomInput').value.trim();
        const url=validClubKakaoLink(raw);
        if (raw&&!url) return alert('올바른 카카오 오픈채팅 링크를 입력해주세요.');
        db.ref('bowling_notices/_clubLinks').set(url?{kind:'clubLinks',kakaoRoom:url}:null).then(()=>alert('단톡방 링크를 저장했습니다.')).catch(dbErr);
    });
}
function gameTeamMode(settings, game) {
    if (game === 1) return settings.mode === 'manual' ? 'manual' : 'auto';
    const mode=settings.gameTeamModes?.[game];
    return ['manual','keep','auto'].includes(mode)?mode:'auto';
}
function gameManualAssignments(settings,game) {
    return game===1?settings.manualTeams:settings.manualTeamsByGame?.[game];
}
function adjustedTeamScores(teams) {
    const max=Math.max(0,...teams.map(t=>t.members.length));
    const full=teams.filter(t=>t.members.length===max);
    const scores=full.flatMap(t=>t.members.map(m=>Number(m.displayGameScore)));
    const ready=max>0 && scores.length>0 && scores.every(s=>Number.isFinite(s)&&s>0);
    const dummy=ready?Math.min(...scores):null;
    const allComplete=teams.every(t=>t.members.length>0&&t.members.every(m=>Number(m.displayGameScore)>0));
    return teams.map(t=>{
        const missing=max-t.members.length;
        return {missing,dummy:missing?dummy:null,adjusted:missing&&dummy===null?null:t.liveSumScore+missing*(dummy||0),complete:allComplete};
    });
}

