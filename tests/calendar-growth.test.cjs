const fs=require('fs'), assert=require('assert');
const read=n=>fs.readFileSync(require('path').join(__dirname,'../js',n),'utf8');
const p=read('state.js'), raw=p.slice(p.indexOf('function getAccurateRecordStats('),p.indexOf('function dbErr(')), monthFn=p.slice(p.indexOf('function monthKey('),p.indexOf('function dateSortKey('));
const ids={};const el=id=>ids[id]??(ids[id]={value:"",innerHTML:"",textContent:"",open:false,showModal(){this.open=true},close(){this.open=false}});
const doc={getElementById:el,addEventListener(){}};
const htmlEscape=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
const f=new Function("document","escapeHtml",raw+"\n"+monthFn+"\n"+read('calendar.js')+"\n"+read('growth.js')+
'\nlet currentUser={uid:"x"}, isApprovedMember=true,isAdmin=true,history=[];function isMemberHidden(n){return n==="Hidden"};function hasAdminPrivilege(){return true} koreaCalendarMonth=()=> "2027-01";return {validCalendarDate,shiftClubMonth,safeSomoimLink,readNoticeEventFields,renderNoticeEventMetadata,renderEventCalendar,openEventCalendar,moveEventCalendarYear,calculateGrowthRanking,renderGrowthStats,setCalendar(v){calendarEvents=v;calendarLoadState="ready"},setHistory(v){history=v}};')(doc,htmlEscape);
const assertions=[];function check(name,val){assert(val,name);assertions.push(name)}
check("valid date and leap year",f.validCalendarDate("2028-02-29")&&!f.validCalendarDate("2027-02-29")&&!f.validCalendarDate("2027-04-31"));
check("next year and previous year",f.shiftClubMonth("2026-12",1)==="2027-01"&&f.shiftClubMonth("2027-01",-1)==="2026-12");
check("only safe URL",f.safeSomoimLink("https://www.somoim.co.kr/sample")&& !f.safeSomoimLink("javascript:alert(1)")&&!f.safeSomoimLink("http://site.test")&&!f.safeSomoimLink("https://user@site.test"));
el("noticeEventDate").value="2027-01-20";el("noticeEventTime").value="19:30";el("noticeEventLocation").value="Test";el("noticeEventUrl").value="https://www.somoim.co.kr/test";
check("notice event fields",f.readNoticeEventFields("notice","").eventDate==="2027-01-20");
check("escaped event content",!f.renderNoticeEventMetadata({eventDate:"2027-01-01",eventLocation:"<script>",eventUrl:"javascript:alert(1)"}).includes("<script>"));
f.setCalendar([{_key:"a",eventDate:"2027-01-10",title:"Jan",eventUrl:"https://www.somoim.co.kr/test"},{_key:"b",eventDate:"2027-02-10",title:"Feb"},{_key:"c",eventDate:"2028-01-10",title:"Next year"}]);f.renderEventCalendar();
check("current and next month",el("upcomingEventGrid").innerHTML.includes("Jan")&&el("upcomingEventGrid").innerHTML.includes("Feb")&&!el("upcomingEventGrid").innerHTML.includes("Next year"));
f.openEventCalendar();check("annual calendar popup",el("eventCalendarDialog").open&&el("eventCalendarMonths").innerHTML.split("data-calendar-month=").length===13&&el("eventMonthDetails").innerHTML.includes("Jan"));f.moveEventCalendarYear(1);check("calendar year navigation",el("eventCalendarYear").textContent==="2028년"&&el("eventMonthDetails").innerHTML.includes("Next year"));
const row=(name,n,m=4)=>({name,...Object.fromEntries(Array.from({length:4},(_,i)=>["g"+(i+1),i<m?n:0]))});
const hist=[{date:"2026-07-01",records:[row("A",100),row("B",180),row("Hidden",100)]},{date:"2026-09-01",records:[row("A",200,1),row("B",180),row("Hidden",100)]},{date:"2026-10-01",records:[row("A",150),row("B",170),row("Hidden",200),row("C",200)]},{date:"2026-11-01",records:[row("A",150),row("B",170),row("Hidden",200)]},{date:"2026-12-01",records:[row("A",300),row("B",300)]}];
const a=f.calculateGrowthRanking(hist,"2026-07","2026-09","2026-10","2026-11",4,n=>n==="Hidden");
check("weighted average, not meeting average",a.eligible.find(x=>x.name==="A").beforeAvg===120&&a.eligible.find(x=>x.name==="A").afterAvg===150);
check("rate and points",a.eligible.find(x=>x.name==="A").rate===25&&a.eligible.find(x=>x.name==="A").gain===30);
check("hidden and missing baseline excluded",a.eligible.length===2&&a.excluded===1);
const b=f.calculateGrowthRanking(hist,"2026-07","2026-09","2026-10","2026-11",8,n=>n==="Hidden");check("minimum games both periods",b.eligible.length===1&&b.eligible[0].name==="B");
f.setHistory(hist);for(const [id,value] of Object.entries({growthBaseStart:"2026-07",growthBaseEnd:"2026-09",growthRecentStart:"2026-10",growthRecentEnd:"2026-11",growthMinGames:"4",growthSort:"rate"}))el(id).value=value;
f.renderGrowthStats();
check("custom end respected, sorted growth",el("growthRanking").innerHTML.includes("+25.0%")&&!el("growthRanking").innerHTML.includes("300.0")&&el("growthRanking").innerHTML.indexOf(">A<")<el("growthRanking").innerHTML.indexOf(">B<"));el("growthRecentStart").value="2026-09";f.renderGrowthStats();check("overlap rejected",el("growthPeriodSummary").textContent.includes("겹치면")&&el("growthRanking").innerHTML==="");
console.log(JSON.stringify({passed:assertions.length,tests:assertions},null,2));
