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
/* Names identify club members, not login credentials. Keep account UIDs intact until explicitly revoked. */
function memberNameKey(name) { return String(name || '').normalize('NFC').trim(); }
function rosterGroups(list) {
    const groups=new Map();
    for (const p of list) {
        const name=memberNameKey(p.name);
        // Intentional dummy/guest rows are separate participants.
        const key=p.isDummy || !name ? 'row:'+p._key : 'member:'+name;
        if (!groups.has(key)) groups.set(key,[]);
        groups.get(key).push(p);
    }
    return [...groups.values()];
}
function representativeRosterMember(group) {
    const ordered=[...group].sort((a,b)=>(Number(b.id)||0)-(Number(a.id)||0)||String(b._key).localeCompare(String(a._key)));
    const valid=ordered.find(p=>Number.isFinite(Number(p.score))&&Number(p.score)>0);
    const keep=valid || ordered[0];
    return {...keep,name:memberNameKey(keep.name),checked:group.some(p=>p.checked===true)};
}
function uniqueRoster(list) { return rosterGroups(list).map(representativeRosterMember); }
function rosterRowsForKey(list,key) {
    const group=rosterGroups(list).find(g=>g.some(p=>p._key===key));
    return group||[];
}
function approvalGroups(map) {
    const groups=new Map();
    Object.entries(map||{}).forEach(([uid,name])=>{
        const n=memberNameKey(name);
        if (!n) return;
        if(!groups.has(n))groups.set(n,[]);
        groups.get(n).push(uid);
    });
    return [...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],'ko'));
}
function renderMemberAccess() {
    const section=document.getElementById('memberAccessSection');
    if(!section)return;
    const allowed=isAdmin&&isSuperAdmin&&isApprovedMember;
    section.style.display=allowed?'block':'none';
    const list=document.getElementById('memberAccessList');
    if(!allowed){list.textContent='';return;}
    const entries=approvalGroups(approvedUsers);
    list.innerHTML=entries.length?entries.map(([name,uids])=>{
        const self=uids.includes(currentUser.uid);
        const admin=uids.some(uid=>subAdmins[uid]===true);
        return '<div class="access-row"><strong>'+escapeHtml(name)+'</strong><span>'+
            (self?'기본 관리자':admin?'추가 관리자':'승인 회원')+(uids.length>1?' · 계정 '+uids.length+'개':'')+'</span>'+
            (self?'':'<button type="button" class="danger" data-act="revoke-access" data-uid="'+escapeHtml(uids[0])+'">접속 해제</button>')+'</div>';
    }).join(''):'<p class="home-muted">승인 회원이 없습니다.</p>';
    renderUnapprovedRoster();
}
function renderUnapprovedRoster() {
    const container=document.getElementById('unapprovedRosterList');
    if(!container)return;
    const isReady=isAdmin&&isSuperAdmin&&isApprovedMember&&approvedUsersLoaded;
    if(!isReady){container.textContent='';return;}
    const names=new Set(approvalGroups(approvedUsers).map(([name])=>name));
    const rows=uniqueRoster(players).filter(p=>!p.isDummy&&!names.has(memberNameKey(p.name))).sort((a,b)=>a.name.localeCompare(b.name,'ko'));
    const selected=new Set([...container.querySelectorAll('input:checked')].map(e=>e.value));
    container.innerHTML=rows.length?rows.map(p=>'<label class="access-row"><input type="checkbox" style="width:auto" value="'+escapeHtml(p.name)+'" '+(selected.has(p.name)?'checked':'')+'><strong>'+escapeHtml(p.name)+'</strong></label>').join(''):'<p class="home-muted">미승인 명부 회원이 없습니다.</p>';
}
async function removeSelectedUnapprovedRoster() {
    if(!isAdmin||!isSuperAdmin||!isApprovedMember||!approvedUsersLoaded)return;
    const names=new Set([...document.querySelectorAll('#unapprovedRosterList input:checked')].map(e=>memberNameKey(e.value)));
    if(!names.size)return alert('제외할 회원을 선택해주세요.');
    try{
        const [a,p]=await Promise.all([db.ref('bowling_approvedKakaoIds').once('value'),db.ref('bowling_players').once('value')]);
        const approved=new Set(approvalGroups(a.val()).map(([name])=>name));
        const eligible=snapToList(p).filter(row=>!row.isDummy&&names.has(memberNameKey(row.name))&&!approved.has(memberNameKey(row.name)));
        if(!eligible.length)return alert('제외할 미승인 회원이 없습니다.');
        const distinct=[...new Set(eligible.map(row=>memberNameKey(row.name)))];
        if(!confirm(distinct.join(', ')+'님을 참석 명부에서만 제외하시겠습니까? 과거 기록은 유지됩니다.'))return;
        const updates={}; eligible.forEach(row=>updates['bowling_players/'+row._key]=null);
        await db.ref().update(updates);
        alert('선택한 회원을 참석 명부에서 제외했습니다.');
    }catch(err){dbErr(err);}
}
async function cleanupDuplicateRoster(){
    if(!isAdmin||!isApprovedMember)return;
    try {
        const ref=db.ref('bowling_players');
        const snap=await ref.once('value');
        const groups=rosterGroups(snapToList(snap)).filter(g=>g.length>1);
        if(!groups.length)return alert('중복 회원이 없습니다.');
        const labels=groups.map(g=>memberNameKey(g[0].name)+' ('+g.length+'개 → 1개)');
        if(!confirm('중복 명부를 정리하시겠습니까?\n'+labels.join('\n')+'\n최근 유효한 기준 에버와 체크 상태를 유지하며 경기 기록·로그인 계정은 변경하지 않습니다.'))return;
        // Reevaluate within the transaction; only approved candidate names are merged.
        const target=new Set(groups.map(g=>memberNameKey(g[0].name)));
        const result=await ref.transaction(raw=>{
            if(!raw)return;
            const rows=Object.entries(raw).filter(([,v])=>v&&typeof v==='object').map(([key,v])=>({...v,_key:key}));
            const next={...raw};let changed=false;
            for(const group of rosterGroups(rows)){
                if(group.length<2||!target.has(memberNameKey(group[0].name)))continue;
                const keep=representativeRosterMember(group);
                const key=keep._key;
                next[key]=stripMeta(keep);
                group.forEach(p=>{if(p._key!==key)delete next[p._key];});
                changed=true;
            }
            return changed?next:undefined;
        },undefined,false);
        alert(result.committed?'중복 회원 명부를 정리했습니다.':'이미 정리되었거나 변경된 명부가 없습니다.');
    }catch(err){dbErr(err);}
}
async function revokeMemberAccess(uid) {
    if(!isAdmin||!isSuperAdmin||!isApprovedMember||!currentUser||uid===currentUser.uid)return;
    try {
        const [a,p]=await Promise.all([db.ref('bowling_approvedKakaoIds').once('value'),db.ref('bowling_players').once('value')]);
        const approved=a.val()||{};
        if(!Object.prototype.hasOwnProperty.call(approved,uid))return alert('이미 접속 권한이 해제되었습니다.');
        const name=memberNameKey(approved[uid]);
        if(!name)return alert('회원 이름을 확인할 수 없습니다.');
        const uids=Object.keys(approved).filter(id=>memberNameKey(approved[id])===name);
        if(uids.includes(currentUser.uid))return alert('기본 관리자 계정과 동일한 이름의 권한은 해제할 수 없습니다.');
        if(!confirm(name+'님의 모든 승인 계정('+uids.length+'개)과 참석 명부를 해제하시겠습니까?\n과거 경기 기록은 유지됩니다. 다시 가입하려면 관리자 승인이 필요합니다.'))return;
        const updates={};
        for(const id of uids){
            updates['bowling_approvedKakaoIds/'+id]=null;
            updates['bowling_admins/'+id]=null;
            updates['bowling_pendingApprovals/'+id]=null;
            updates['bowling_fcmTokens/'+id]=null;
        }
        snapToList(p).filter(row=>!row.isDummy&&memberNameKey(row.name)===name).forEach(row=>updates['bowling_players/'+row._key]=null);
        await db.ref().update(updates);
        alert(name+'님의 접속 권한과 참석 명부를 해제했습니다. 과거 경기 기록은 유지됩니다.');
    }catch(err){dbErr(err);}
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


/* Central administrator menu; regular members cannot open management dialogs. */
function canManageClub() {
    return !!(isAdmin && isApprovedMember && currentUser && hasAdminPrivilege(currentUser));
}
function canPurgeClubMember() {
    return canManageClub() && isSuperAdmin && checkPrimaryAdmin(currentUser);
}
function closeAdminMenu() { document.getElementById('adminMenuModal').style.display='none'; }
function openAdminMenu() {
    if(!canManageClub())return;
    renderMemberAccess();
    document.getElementById('adminMenuModal').style.display='flex';
}
function closeManagementModals() {
    for(const id of ['adminMenuModal','memberFilterModal','subAdminModal','pushConfigModal','purgeMemberModal']){
        const el=document.getElementById(id); if(el)el.style.display='none';
    }
}
function closePurgeMemberModal() {document.getElementById('purgeMemberModal').style.display='none';}
function openPurgeMemberModal() {
    if(!canPurgeClubMember()||!approvedUsersLoaded)return alert('기본 관리자만 사용할 수 있습니다. 회원 정보가 로딩되었는지 확인해주세요.');
    const approved=new Set(approvalGroups(approvedUsers).map(([name])=>name));
    const names=new Set();
    players.forEach(p=>names.add(memberNameKey(p.name)));
    history.forEach(h=>h.records.forEach(r=>names.add(memberNameKey(r.name))));
    Object.keys(hiddenStatMembers).forEach(n=>names.add(memberNameKey(n)));
    const members=[...names].filter(n=>n&&!approved.has(n)&&n!==memberNameKey(currentUser.name)).sort((a,b)=>a.localeCompare(b,'ko'));
    const select=document.getElementById('purgeMemberSelect');
    select.innerHTML='<option value="">탈퇴·미승인 회원 선택</option>'+members.map(n=>'<option value="'+escapeHtml(n)+'">'+escapeHtml(n)+'</option>').join('');
    document.getElementById('purgeMemberConfirmName').value='';
    updatePurgePreview();
    closeAdminMenu();
    document.getElementById('purgeMemberModal').style.display='flex';
}
function countPurgeRecords(meetings,name) {
    let rows=0,games=0,dates=0;
    for(const h of meetings){
        const records=Array.isArray(h.records)?h.records:Object.values(h.records||{});
        const matches=records.filter(r=>r&&memberNameKey(r.name)===name);
        if(matches.length){dates++;rows+=matches.length;matches.forEach(r=>['g1','g2','g3','g4'].forEach(k=>{if(Number(r[k])>0)games++;}));}
    }
    return {rows,games,dates};
}
function updatePurgePreview(){
    const name=memberNameKey(document.getElementById('purgeMemberSelect').value);
    document.getElementById('purgeMemberConfirmName').value='';
    const count=countPurgeRecords(history,name);
    document.getElementById('purgeMemberPreview').textContent=name ? name+' · '+count.dates+'개 모임 / '+count.rows+'개 기록 / '+count.games+'게임 삭제 예정' : '승인된 회원은 먼저 접속 권한을 해제해야 합니다.';
    document.getElementById('purgeMemberConfirmBtn').disabled=!name;
}
/* Pure transformation used inside a Realtime Database transaction. Only the target rows are removed. */
function purgeHistoryForName(raw,name) {
    if(!raw||typeof raw!=='object'||!name)return {value:raw,changed:false};
    const next={...raw};let changed=false;
    for(const [key,h] of Object.entries(raw)){
        if(!h||typeof h!=='object'||!h.records||typeof h.records!=='object')continue;
        const entries=Object.entries(h.records);
        const matches=entries.filter(([,row])=>row&&memberNameKey(row.name)===name);
        if(!matches.length)continue;
        changed=true;
        const kept=entries.filter(([,row])=>row&&memberNameKey(row.name)!==name);
        if(!kept.length){delete next[key];continue;}
        const records=Array.isArray(h.records)?kept.map(([,row])=>row):Object.fromEntries(kept);
        next[key]={...h,records};
    }
    return {value:changed&&Object.keys(next).length===0?null:next,changed};
}
async function purgeSelectedMemberRecords() {
    if(!canPurgeClubMember()||!approvedUsersLoaded)return;
    const name=memberNameKey(document.getElementById('purgeMemberSelect').value);
    const confirmName=memberNameKey(document.getElementById('purgeMemberConfirmName').value);
    if(!name||name!==confirmName||name===memberNameKey(currentUser.name))return alert('삭제할 회원 이름을 정확히 입력해주세요.');
    const button=document.getElementById('purgeMemberConfirmBtn');
    if(button.disabled)return;
    button.disabled=true;let historyRemoved=false;
    try {
        const [a,m,h,p,f]=await Promise.all([
            db.ref('bowling_approvedKakaoIds').once('value'),db.ref('bowling_matchActive').once('value'),db.ref('bowling_history').once('value'),
            db.ref('bowling_players').once('value'),db.ref('bowling_hiddenStatMembers').once('value')
        ]);
        if(!canPurgeClubMember())return;
        if(m.val())return alert('경기가 진행 중입니다. 경기 종료 후 다시 시도해주세요.');
        if(approvalGroups(a.val()).some(([n])=>n===name))return alert('승인된 계정이 남아 있습니다. 먼저 해당 회원의 접속 권한을 해제해주세요.');
        const count=countPurgeRecords(snapToList(h),name);
        const roster=snapToList(p).filter(row=>!row.isDummy&&memberNameKey(row.name)===name);
        const filters=Object.keys(f.val()||{}).filter(n=>memberNameKey(n)===name);
        if(!count.rows&&!roster.length&&!filters.length)return alert('삭제할 정보가 없습니다.');
        if(!confirm(name+'님의 '+count.dates+'개 모임, '+count.rows+'개 점수 기록, '+count.games+'게임과 남은 참석 명부/통계 제외 설정을 영구 삭제합니다.\\n다른 회원 기록은 유지됩니다. 복구할 수 없습니다. 계속하시겠습니까?'))return;
        const [a2,m2]=await Promise.all([db.ref('bowling_approvedKakaoIds').once('value'),db.ref('bowling_matchActive').once('value')]);
        if(!canPurgeClubMember()||m2.val()||approvalGroups(a2.val()).some(([n])=>n===name))return alert('권한 또는 경기 상태가 변경되었습니다. 다시 확인해주세요.');
        // Transaction protects other members against concurrent history edits.
        if(count.rows){
            const result=await db.ref('bowling_history').transaction(raw=>{
                const transformed=purgeHistoryForName(raw,name);
                return transformed.changed?transformed.value:undefined;
            },undefined,false);
            historyRemoved=result.committed;
        }
        // Account permission stays a separate operation. Only clean residual roster/stat filter paths.
        const [a3,p3,f3]=await Promise.all([db.ref('bowling_approvedKakaoIds').once('value'),db.ref('bowling_players').once('value'),db.ref('bowling_hiddenStatMembers').once('value')]);
        if(!canPurgeClubMember()||approvalGroups(a3.val()).some(([n])=>n===name))return alert('회원 상태가 변경되어 명부 정리를 중단했습니다. 과거 기록 삭제 여부를 확인해주세요.');
        const updates={};
        snapToList(p3).filter(row=>!row.isDummy&&memberNameKey(row.name)===name).forEach(row=>updates['bowling_players/'+row._key]=null);
        Object.keys(f3.val()||{}).filter(n=>memberNameKey(n)===name).forEach(n=>updates['bowling_hiddenStatMembers/'+n]=null);
        if(Object.keys(updates).length)await db.ref().update(updates);
        closePurgeMemberModal();
        alert(name+'님의 과거 기록 및 남은 명부를 정리했습니다. 통계가 다시 계산됩니다.');
    }catch(err){
        if(historyRemoved)alert('과거 경기 기록 삭제는 완료되었으나 명부 정리 중 오류가 발생했습니다. 관리자 메뉴에서 다시 확인해주세요.');
        else dbErr(err);
    }finally{button.disabled=false;}
}
