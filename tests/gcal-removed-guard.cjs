// Guard: the Google Calendar import path (Google Identity Services / OAuth client, Calendar API v3 calls,
// month sync / range import, write-back to Google, ICS file import, their UI) was removed on 2026-12-09.
// Fails if any of it returns to the shipped application. Stored Google/ICS calendar records and their display
// (source labels, colours, bizGoogleMergeEvent, googleEventId fields) are intentionally kept and not flagged.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ROOT=path.join(__dirname,'..');
const shipped=['index.html','manifest.webmanifest','sw.js',...fs.readdirSync(path.join(ROOT,'js')).filter(n=>n.endsWith('.js')).map(n=>'js/'+n)];
const src=Object.fromEntries(shipped.map(f=>[f,fs.readFileSync(path.join(ROOT,f),'utf8')]));
const FORBIDDEN=[
 ['Google Identity Services script',/accounts\.google\.com\/gsi/],
 ['Google API endpoint',/googleapis\.com\/(calendar|oauth)/],
 ['OAuth client ID',/\.apps\.googleusercontent\.com/],
 ['Calendar OAuth scope',/auth\/calendar/],
 ['Google token client',/initTokenClient|requestAccessToken|oauth2\.revoke/],
 ['OAuth / import constants',/TSUKINOWA_GOOGLE_(CLIENT_ID|SCOPE)|TSUKINOWA_SHARED_CALENDAR_NAME|BIZ_GOOGLE_IMPORT_MAX_MONTHS/],
 ['OAuth / import / push functions',/\b(bizGoogle(Init|Connect|EnsureToken|Fetch|LoadCalendars|SelectCalendar|Enabled|ApplyEnabled|SetEnabled|RefreshAuthUI|NormalizeEvent|ImportWindow|SyncMonth|ImportRange|SystemDescription|PatchEvent|CreatePending|PatchNow|NeedToken)|icsUnescape|icsDateToIso|parseIcsText|importIcsCalendar|bizCalendarImportDefaults|showGooglePending)\s*\(/],
 ['Google import UI',/id=["'](googleCalendarSync|googleCalendarImport|googleCalendarReconnect|googleCalendarConnect|googleCalendarSetting|googleCalendarEnabled|googleCalendarSelect|googleCalendarStatus|calendarImportFrom|calendarImportTo|icsFile|ddLePush|ddGooglePanel)["']/],
 ['Google calendar localStorage keys',/tsukinowa_google_calendar_(enabled|id)/],
 ['ICS file input',/text\/calendar/],
];
test('no Google Calendar import / OAuth / ICS import code or UI in the shipped application',()=>{
 const bad=[];
 for(const [f,s] of Object.entries(src))for(const [label,re] of FORBIDDEN){const m=s.match(re);if(m)bad.push(f+': '+label+' ('+m[0]+')');}
 assert.deepEqual(bad,[]);
});
test('guard self-check: planted Google import code is detected',()=>{
 for(const planted of ['<script src="https://accounts.google.com/gsi/client"><\/script>','fetch("https://www.googleapis.com/calendar/v3/calendars/x/events")','123-abc.apps.googleusercontent.com','google.accounts.oauth2.initTokenClient({})','async function bizGoogleSyncMonth(){}','<button id="googleCalendarImport">','<input type="file" id="icsFile" accept="text/calendar">'])
  assert(FORBIDDEN.some(([,re])=>re.test(planted)),planted);
 for(const kept of ['bizGoogleMergeEvent({googleEventId:"e1"})','e.googleEventId||""','kind-google','Google日程取消'])
  assert(!FORBIDDEN.some(([,re])=>re.test(kept)),kept);
});
