// Reads Mother Puppers' staff schedule from PawPartner (Staffing → Scheduling). PawPartner
// has no API; this uses the schedule's "Link Calendar" iCal feed (PAWPARTNER_ICS_URL), one
// small file fetched without signing in, so it puts almost no load on PawPartner (unlike
// the dashboard scraping that got Dog walks paused).
//
// Each event is either a shift, "First Last (Job)" with "Jobs: …", or a time the person
// marked themselves unavailable, "First Last" with "Note: …". Those notes can be personal
// (medical), so the portal only shows them to the person and to admins.
const TZ = 'America/Denver';

// Undo iCal line folding and escaping. PawPartner's feed sometimes runs a property straight
// into the next one ("…unavailable. tloX-ALT-DESC…"; "tlo" is Tammie's initials), so cut those off too.
function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}
const unescape = (s) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();
const cutRunOn = (s) => s.replace(/(?:X-ALT-DESC|TRANSP:|X-MICROSOFT)[\s\S]*$/, '').trim()
  .replace(/([^\s])tlo$/, '$1 tlo');   // the signature lost its space when the line was unfolded

// "20261127T060000" (+ TZID=America/Denver, or Z for UTC) → { date: '2026-11-27', time: '06:00' } in Denver time.
function when(params, value) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, hh, mm, z] = m;
  if (hh == null) return { date: `${y}-${mo}-${d}`, time: null };
  if (!z) return { date: `${y}-${mo}-${d}`, time: `${hh}:${mm}` };
  const t = new Date(Date.UTC(+y, +mo - 1, +d, +hh, +mm));
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(t).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

function parse(ics) {
  const out = [];
  for (const block of unfold(ics).split('BEGIN:VEVENT').slice(1)) {
    const body = block.split('END:VEVENT')[0];
    const prop = (name) => {
      const m = new RegExp(`^${name}((?:;[^:\\n]*)?):(.*)$`, 'm').exec(body);
      return m ? { params: m[1], value: m[2] } : null;
    };
    const uid = prop('UID'), s = prop('DTSTART'), e = prop('DTEND'), sum = prop('SUMMARY'), desc = prop('DESCRIPTION');
    if (!uid || !s || !sum) continue;
    const start = when(s.params, s.value), end = e ? when(e.params, e.value) : start;
    if (!start) continue;
    const summary = cutRunOn(unescape(sum.value));
    const description = desc ? cutRunOn(unescape(desc.value)) : '';
    const sm = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(summary);
    const jobs = /^Jobs:\s*(.*)$/im.exec(description);
    const note = /^Note:\s*([\s\S]*)$/im.exec(description);
    const job = (sm && sm[2]) || (jobs && jobs[1].trim()) || null;
    out.push({
      uid: uid.value.trim(),
      person: (sm ? sm[1] : summary).trim(),
      kind: job ? 'shift' : 'unavailable',
      job,
      note: note ? note[1].trim() || null : null,
      start_date: start.date, start_time: start.time,
      end_date: (end || start).date, end_time: (end || start).time,
    });
  }
  return out;
}

async function fetchIcs(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'MotherPuppersHR/1.0' } });
  if (!res.ok) throw new Error(`PawPartner calendar answered ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('PawPartner calendar feed looks wrong');
  return text;
}

async function fetchSchedule() {
  const url = process.env.PAWPARTNER_ICS_URL;
  if (!url) throw new Error('PAWPARTNER_ICS_URL is not set');
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'MotherPuppersHR/1.0' } });
  if (!res.ok) throw new Error(`PawPartner calendar answered ${res.status}`);
  const text = await res.text();
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('PawPartner calendar feed looks wrong');
  return parse(text);
}

module.exports = { parse, fetchSchedule };
