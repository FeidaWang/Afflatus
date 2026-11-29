import { ELECTION_EVENTS, PARTIES, daysUntil, eventById, eventPhase, nextEvent, railPositions } from '../lib/electionRules.js';
import { bindSeatCatalogue, createChamberLayout, seatMark } from '../lib/chamberLayout.js';
import { renderPartyBadge } from '../lib/electionPartyMarkup.js';
import { VEC_POLLS_CLOSE, VEC_PUBLIC_FEED_BASE, isVecElectionNight, sourceById } from '../config/electionSources.js';

const $ = (id) => document.getElementById(id);
const DASH = '—';
const keepDate = (text) => text.replace(/\d+ [年月日](?: \d+ [月日])*/g, (date) => date.replaceAll(' ', '\u00a0'));

export const electionLabel = (pair, lang) => (lang === 'zh' ? keepDate(pair.zh) : pair.en);
export const electionLocale = () => window.AfflatusI18N?.get() ?? (document.documentElement.lang.startsWith('zh') ? 'zh' : 'en');

// For a week after polls close the calendar leads with the Victorian count instead of the next election.
const RESULTS_LEAD_MS = 7 * 86_400_000;
const resultsEvent = (now) => {
  const since = now - Date.parse(VEC_POLLS_CLOSE);
  return since >= 0 && since < RESULTS_LEAD_MS ? eventById('vic-2026') : null;
};

let hubCount = null;
let hubCheck = null;
// True once the first VEC read has answered (with or without a count), so the calendar stops holding its place.
let hubSettled = false;
let repaintHubCount = null;
// The US midterm count on the calendar: civicAPI read in the browser, as the results page does.
let usCount = null;
let usCheck = null;
// How long after the calendar's first frame the counts start loading.
const COUNT_START_DELAY_MS = 300;
// True once the first civicAPI read has answered (with or without a count), so the calendar stops holding its place.
let usSettled = false;
// The seat list, loaded with the first count, so the calendar's chambers can seat parties on their sides.
let hubCatalogue = null;

export function stopElectionHub() {
  for (const check of [hubCheck, usCheck]) {
    check?.listeners.abort();
    check?.feed?.stop();
  }
  hubCheck = null;
  usCheck = null;
  hubSettled = false;
  usSettled = false;
  repaintHubCount = null;
}

const usCountExpected = (event) => {
  const civic = sourceById('civicapi');
  return Boolean(civic?.enabled && civic.browserDirect && civic.eventId === event.id);
};
// While the first read is out, the calendar draws the result's frame so the count fills it without moving the page.
const usLoading = (event) => !usCount && !usSettled && usCountExpected(event);

async function startUsCount(event) {
  if (usCheck || !usCountExpected(event)) return;
  const check = { listeners: new AbortController(), feed: null };
  usCheck = check;
  try {
    const [results, { seatCatalogue }, { createFeedController, VISIBLE_CHECK_MS }, { CIVIC_BASE, createCivicReader }] = await Promise.all([
      import('../lib/electionResults.js'), import('../lib/electionCatalogue.js'), import('../lib/electionFeed.js'), import('../lib/civicApi.js'),
    ]);
    if (usCheck !== check) return;
    hubCatalogue = seatCatalogue;
    const fetchJson = (url) => fetch(url, { cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer' }).then((response) => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    });
    check.feed = createFeedController({
      base: CIVIC_BASE,
      eventId: event.id,
      hostname: window.location.hostname,
      fetchJson: createCivicReader({ fetchJson }),
      isHidden: () => document.hidden,
      visibleCheckMs: () => VISIBLE_CHECK_MS,
      onChange({ snapshot, pointer }) {
        if (snapshot) {
          const states = results.seatStates(snapshot, pointer);
          usCount = Object.fromEntries(event.offices.map((office) => {
            const seats = seatCatalogue(event.id, office.id);
            const races = snapshot.races.filter((race) => race.office === office.id);
            return [office.id, {
              states,
              tally: results.partyTally(seats, states, PARTIES.us),
              contests: seats.filter((seat) => seat.onBallot).length,
              reported: races.filter((race) => (race.progress?.reported ?? 0) > 0).length,
            }];
          }));
        }
        usSettled = true;
        repaintHubCount?.();
      },
    });
    document.addEventListener('visibilitychange', check.feed.visibilityChanged, { signal: check.listeners.signal });
    await check.feed.start();
  } catch {
    if (usCheck === check) {
      usCheck = null;
      usSettled = true;
      repaintHubCount?.();
    }
  }
}

/** The calendar and workbench use the same validated pointer and refresh policy. */
async function startHubCount(event) {
  if (hubCheck) return;
  const check = { listeners: new AbortController(), feed: null };
  hubCheck = check;
  try {
    const [results, { seatCatalogue }, { createFeedController, fetchFeedJson, VISIBLE_CHECK_MS }] = await Promise.all([
      import('../lib/electionResults.js'), import('../lib/electionCatalogue.js'), import('../lib/electionFeed.js'),
    ]);
    if (hubCheck !== check) return;
    hubCatalogue = seatCatalogue;
    check.feed = createFeedController({
      base: VEC_PUBLIC_FEED_BASE,
      eventId: event.id,
      hostname: window.location.hostname,
      serverApprovedSource: 'vec-2026',
      fetchJson: fetchFeedJson,
      isHidden: () => document.hidden,
      visibleCheckMs: (now) => isVecElectionNight(now) ? 15_000 : VISIBLE_CHECK_MS,
      onChange({ snapshot, pointer, status }) {
        if (snapshot) {
          const states = results.seatStates(snapshot, pointer);
          const tally = results.partyTally(seatCatalogue(event.id, 'assembly'), states, PARTIES[event.family]);
          const files = pointer.sources[0]?.feeds ?? [];
          hubCount = {
            states,
            tally,
            assembly: results.vicOfficeCount(snapshot, 'assembly'),
            council: results.vicOfficeCount(snapshot, 'council'),
            fileTimes: Object.fromEntries(files.map(({ office, publishedAt }) => [office, publishedAt])),
            delayed: status === 'error' || files.some((file) => file.status === 'error' || file.status === 'delayed') ||
              results.ageSeconds(pointer.sources[0]?.lastCheckedAt, Date.now()) >= 20 * 60,
          };
        }
        hubSettled = true;
        repaintHubCount?.();
      },
    });
    document.addEventListener('visibilitychange', check.feed.visibilityChanged, { signal: check.listeners.signal });
    await check.feed.start();
  } catch {
    if (hubCheck === check) {
      hubCheck = null;
      hubSettled = true;
      repaintHubCount?.();
    }
  }
}

export function setElectionText(element, en, zh, lang) {
  element.setAttribute('data-en', en);
  element.setAttribute('data-zh', zh);
  element.textContent = lang === 'zh' ? zh : en;
}

/** The strip's flag: a mode ("Preview") or a named source ("Source · VEC"). Phones show only the name. */
export const SOURCE_PREFIX = Object.freeze({ en: 'Source · ', zh: '数据来源 · ' });
// The data statement: short in every election page's footer (the calendar's too), in full in the Sources popover.
// Worded to the VEC results data feed terms of use (no misrepresentation of the data or of the feed), the VEC
// website's CC BY 4.0 attribution and civicAPI's attribution rule.
const CIVIC_LINK = '<a href="https://www.civicapi.org" target="_blank" rel="noopener noreferrer">civicapi.org</a>';
export const DATA_NOTICE = Object.freeze({
  short: {
    en: 'Sources: the VEC for Victoria (used with permission for neutral reporting, © Victorian Electoral Commission) and civicAPI for the US. Official results prevail; “Projected by RSI AI” marks this site’s estimates, not official results. For reference only; not the political position of RSI AI or the site’s author, and not endorsed by these organisations.',
    zh: '数据来源：维州为 VEC（经许可用于中立播报，© Victorian Electoral Commission），美国为 civicAPI。计票数字以官方公布为准；“Projected by RSI AI”为本站推算，不是官方结果。仅供参考，不代表 RSI AI 或本站作者的政治立场，也未获上述机构认可。',
  },
  full: Object.freeze([
    {
      en: 'Victorian results: data from the Victorian Electoral Commission (VEC), used with the VEC’s permission for neutral reporting of election results. © Victorian Electoral Commission. Figures during the count are not final; the results the VEC publishes and declares prevail.',
      zh: '维州结果：数据由维多利亚州选举委员会（VEC）提供，本站经 VEC 许可用于中立的选举结果播报。© Victorian Electoral Commission。计票期间的数字不是最终结果，以 VEC 公布和宣布的结果为准。',
    },
    {
      en: `US results: data from civicAPI (${CIVIC_LINK}); states certify the official results.`,
      zh: `美国结果：数据来自 civicAPI（${CIVIC_LINK}），正式结果由各州认证。`,
    },
    {
      en: 'Seats marked “Projected by RSI AI” are this site’s statistical estimates from published counts. They are not results or decisions of the VEC or any official body, and may be wrong.',
      zh: '标为“Projected by RSI AI”的席位是本站根据公开计票数据所作的统计推算，不是 VEC 或任何官方机构的结果或判定，可能有误。',
    },
    {
      en: 'This site is not affiliated with or endorsed by the VEC, civicAPI, or any party or candidate. These figures are for reference only. They are not a statement of political position and do not represent the political positions or views of RSI AI or the site’s author. We make no warranty that the data is accurate, complete or current, and accept no liability for any loss arising from its use.',
      zh: '本站与 VEC、civicAPI 及任何政党、候选人均无关联，也未获其认可。本页数据仅供参考，不是政治立场的展示，也不代表 RSI AI 或本站作者本人的政治立场或观点。本站不保证数据准确、完整或及时，也不对因使用本页信息造成的任何损失负责。',
    },
  ]),
});
export const dataNoticeHtml = (lang) => `<p class="el-foot-note" id="el-notice">${electionLabel(DATA_NOTICE.short, lang)}</p>`;
export function setStripFlag(name, lang, prefix = { en: '', zh: '' }) {
  setElectionText($('el-strip-prefix'), prefix.en, prefix.zh, lang);
  setElectionText($('el-strip-name'), name.en, name.zh, lang);
}

export function renderElectionHub(now, lang) {
  const T = (en, zh) => (lang === 'zh' ? zh : en);
  const L = (pair) => electionLabel(pair, lang);
  const setText = (element, en, zh) => setElectionText(element, en, zh, lang);
  const eventHref = (event, office = event.offices[0].id) => `?${new URLSearchParams({ event: event.id, office })}`;

  function formatNow() {
    const options = { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', year: 'numeric' };
    return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-AU', options).format(now);
  }

  // A chamber in the shape of the room. With a count each seat takes its party's colour on its party's side
  // (bindSeatCatalogue); a lead is paler than a decided seat. Without one it is a grey outline.
  function renderMiniChamber(event, office = event.offices[0], states = null) {
    const layout = createChamberLayout(event.id, office.id);
    if (!layout) {
      const markX = ((office.majority / office.seats) * 296 + 12).toFixed(1);
      return `<svg class="el-mini-chamber el-mini-scale" viewBox="0 0 320 68" aria-hidden="true">
        <rect class="el-mini-track" x="12" y="28" width="296" height="14" rx="2"/>
        <line class="el-mini-line" x1="${markX}" y1="14" x2="${markX}" y2="54"/>
        <text class="el-mini-num" x="${markX}" y="11" text-anchor="middle">${office.majority}</text>
      </svg>`;
    }
    const parties = PARTIES[event.family];
    const coloured = Boolean(states && hubCatalogue);
    const slots = coloured ? bindSeatCatalogue(event.id, office.id, hubCatalogue(event.id, office.id), states, parties).slots : layout.slots;
    const marks = slots.map((slot) => {
      const mark = coloured ? seatMark(slot.seat, states[slot.seat.seatId], parties) : null;
      const paint = mark?.party ? ` style="fill:${mark.party.color};stroke:none${mark.status === 'leading' ? ';fill-opacity:.55' : ''}"` : mark?.status === 'off' ? ' class="is-off"' : '';
      if (!layout.desk) return `<circle cx="${slot.x}" cy="${slot.y}" r="${slot.radius}"${paint}/>`;
      const { width, height } = layout.desk;
      return `<rect x="${(slot.x - width / 2).toFixed(1)}" y="${(slot.y - height / 2).toFixed(1)}" width="${width}" height="${height}" transform="rotate(${slot.rotation} ${slot.x} ${slot.y})"${paint}/>`;
    }).join('');
    return `<svg class="el-mini-chamber${coloured ? ' is-coloured' : ''}" data-chamber="${layout.kind}" viewBox="${layout.viewBox.join(' ')}" aria-hidden="true">${marks}</svg>`;
  }

  // Seats by party for one house, largest first: [party, seats], decided and leading together.
  const partyTotals = (event, tally) => PARTIES[event.family]
    .map((party) => [party, tally[party.id].decided + tally[party.id].leading])
    .filter(([, seats]) => seats > 0)
    .sort((a, b) => b[1] - a[1]);

  const partyRows = (event, data) => partyTotals(event, data.tally)
    .map(([party, count]) => `<li data-party-row="${party.id}">${renderPartyBadge(event.family, party.id, 'sm')}<span>${L(party)}</span><b>${count}</b></li>`).join('');
  function officeLine(event, office, data, reporting) {
    if (!data) {
      const status = reporting ?? T('reading the count', '正在读取计票');
      return office.heldSeatsUnknown
        ? T(`${office.seats} seats · ${status}`, `${office.seats} 席 · ${status}`)
        : T(`${office.majority} for a majority · ${status}`, `${office.majority} 席过半 · ${status}`);
    }
    const [leader, seats] = partyTotals(event, data.tally)[0] ?? [];
    const majority = office.heldSeatsUnknown
      ? T(`${data.contests} of ${office.seats} seats up`, `${office.seats} 席中 ${data.contests} 席改选`)
      : leader && seats >= office.majority
        ? T(`${L(leader)} majority · ${office.majority} needed`, `${L(leader)}过半 · ${office.majority} 席过半`)
        : T(`${office.majority} for a majority · no party there yet`, `${office.majority} 席过半 · 暂无政党过半`);
    return `${majority}${reporting ? ` · ${reporting}` : ''}`;
  }

  // One house's result: the coloured chamber, seats by party, the majority line and how much has reported.
  // Without data it is the same frame, grey and empty, for the count to fill in place.
  function renderOfficeResult(event, office, data, reporting) {
    return `<div class="el-hub-office${data ? '' : ' is-loading'}" data-office="${office.id}">
      ${renderMiniChamber(event, office, data?.states ?? null)}
      <div class="el-hub-office-body">
        <h4>${L(office.fullName)}</h4>
        <ul class="el-hub-parties">${data ? partyRows(event, data) : ''}</ul>
        <p class="el-next-facts">${officeLine(event, office, data, reporting)}</p>
      </div>
    </div>`;
  }

  // Fill a drawn frame in place: the paragraphs stay, so the page does not move and its first paint stands.
  function fillOfficeResult(block, event, office, data, reporting) {
    block.classList.remove('is-loading');
    block.querySelector('.el-mini-chamber').outerHTML = renderMiniChamber(event, office, data.states);
    block.querySelector('.el-hub-parties').innerHTML = partyRows(event, data);
    block.querySelector('.el-next-facts').innerHTML = officeLine(event, office, data, reporting);
  }

  // Under a stop on the timeline: the result so far, by party letter and seats, for an election with a count.
  function railResult(event) {
    const data = event.id === 'vic-2026' ? hubCount : event.id === 'us-2026' ? usCount?.[event.offices[0].id] : null;
    if (!data) return '';
    return partyTotals(event, data.tally).slice(0, 2)
      .map(([party, count]) => `<span style="--seat:${party.color}"><i></i>${L(party.tag)} ${count}</span>`).join(' ');
  }
  const railLeader = (event) => {
    const data = event.id === 'vic-2026' ? hubCount : event.id === 'us-2026' ? usCount?.[event.offices[0].id] : null;
    return data ? partyTotals(event, data.tally)[0]?.[0].color ?? null : null;
  };

  function renderRail() {
    const { stops, nowLeft } = railPositions(now);
    const next = nextEvent(now);
    return `<div class="el-rail">
      <span class="el-rail-now" style="left:${nowLeft}%">${T('NOW', '现在')} · ${formatNow()}</span>
      <ol class="el-rail-line">${stops.map(({ event, left }) => {
      const phase = eventPhase(event, now);
      const kind = phase === 'past' ? 'past' : event === next ? 'next' : '';
      const colour = railLeader(event);
      return `<li class="el-rail-stop ${kind}" style="left:${left}%${colour ? `;--rail:${colour}` : ''}" data-rail-stop="${event.id}"><a href="${eventHref(event)}" data-nav><i></i><b>${L(event.region)}</b><span>${L(event.dateLabel)}</span><em class="el-rail-result" data-rail="${event.id}">${railResult(event)}</em></a></li>`;
    }).join('')}</ol>
    </div>`;
  }

  const officeFacts = (event) => {
    const main = event.offices[0];
    const unit = main.unit ? L(main.unit) : T('seats', '席');
    return `${L(main.fullName)} ${main.seats} ${unit} · ${L(main.majorityLabel)}`;
  };

  function renderNextCard(event) {
    const days = daysUntil(event, now);
    return `<section class="el-next" aria-labelledby="el-next-title">
      <div class="el-next-body">
        <p class="el-card-date">${L(event.dateLabel)} · ${L(event.pollsClose)}</p>
        <h2 id="el-next-title">${L(event.headline)}</h2>
        <p class="el-next-facts">${officeFacts(event)} · ${L(event.extraFact)}</p>
        <a class="el-btn" href="${eventHref(event)}" data-nav>${T(`Open ${L(event.short)}`, `打开${L(event.short)}`)} →</a>
      </div>
      <div class="el-next-visual">
        ${renderMiniChamber(event)}
        <div class="el-countdown">
          ${days === null
      ? `<strong>${DASH}</strong><span>${L(event.dateLabel)}</span>`
      : `<strong>${days}</strong><span>${T('days', '天')}</span>`}
        </div>
      </div>
    </section>`;
  }

  // The Victorian count: the Assembly drawn as on its results page, seated by party, then both houses' reporting.
  // After polls close, the same frame stands, grey and empty, until a count fills it in place; it stays (and says so)
  // if none is published, so the page never grows or shrinks around it.
  const hubFramed = () => !hubCount && now.getTime() >= Date.parse(VEC_POLLS_CLOSE);
  const hubAhead = () => T('declared or ahead on the current 2CP count', '已宣布或按当前两候选人计票领先');
  const hubWaiting = () => (hubSettled ? T('no count published yet', '尚未发布计票') : null);
  function renderHubCount(event) {
    if (!hubCount && !hubFramed()) return '';
    const reporting = hubCount ? renderHubReporting() : T(`Assembly ${DASH}/88 districts reporting<br>Council ${DASH}/8 regions reporting`, `立法议会 ${DASH}/88 个选区已报票<br>立法院 ${DASH}/8 个大区已报票`);
    return `${renderOfficeResult(event, event.offices[0], hubCount, hubCount ? hubAhead() : hubWaiting())}
      <p class="el-next-facts" data-hub-reporting>${reporting}</p>`;
  }
  function paintHubCount(host, event) {
    const frame = host.querySelector('[data-office]');
    if (!frame) {
      host.innerHTML = renderHubCount(event);
    } else if (hubCount) {
      fillOfficeResult(frame, event, event.offices[0], hubCount, hubAhead());
      host.querySelector('[data-hub-reporting]').innerHTML = renderHubReporting();
    } else frame.querySelector('.el-next-facts').innerHTML = officeLine(event, event.offices[0], null, hubWaiting());
  }
  // A held card's own small chamber stands in only while there is no result or frame to show.
  function setCardChamber(host, event, shown) {
    const top = host.closest('.el-card')?.querySelector('.el-card-top');
    const chamber = top?.querySelector(':scope > .el-mini-chamber');
    if (!shown) chamber?.remove();
    else if (top && !chamber) top.insertAdjacentHTML('beforeend', renderMiniChamber(event));
  }
  const vicPill = () => `<span class="el-pill">${T('Voted · count loading', '已投票 · 正在读取计票')}</span>`;

  // The US count: House and Senate seated by party, with how many contests have reported.
  const usReporting = (data) => T(`${data.reported}/${data.contests} reporting`, `${data.reported}/${data.contests} 场已报告`);
  function renderUsResult(event) {
    if (!usCount && !usLoading(event)) return `<span class="el-pill">${T('Voted · no verified results loaded', '已投票 · 未加载经核验的结果')}</span>`;
    return `<div class="el-hub-offices-result">${event.offices.map((office) => {
      const data = usCount?.[office.id] ?? null;
      return renderOfficeResult(event, office, data, data && usReporting(data));
    }).join('')}</div>`;
  }

  function renderHubReporting() {
    if (!hubCount) return '';
    const { assembly, council, fileTimes, delayed } = hubCount;
    const time = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-AU', { timeZone: 'Australia/Melbourne', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const fromFile = (office) => fileTimes[office] ? ` · ${time.format(new Date(fileTimes[office]))}` : '';
    return `${T(`Assembly ${assembly.reported}/88 districts reporting · ${assembly.declared} declared`, `立法议会 ${assembly.reported}/88 个选区已报票 · ${assembly.declared} 席已宣布`)}${fromFile('assembly')}
      <br>${T(`Council ${council.reported}/8 regions reporting · ${council.declared} declared`, `立法院 ${council.reported}/8 个大区已报票 · ${council.declared} 个大区已宣布`)}${fromFile('council')}${delayed ? ` · ${T('Updates delayed', '更新延迟')}` : ''}`;
  }

  function renderResultsCard(event) {
    const night = isVecElectionNight(now.getTime());
    return `<section class="el-next el-next-live" aria-labelledby="el-next-title">
      <div class="el-next-body">
        <p class="el-live-flag">${night ? T('Counting now', '正在计票') : T('Latest count', '最新计票')}</p>
        <h2 id="el-next-title">${night ? T('Victoria is counting', '维多利亚州正在计票') : T('Victoria: the count so far', '维多利亚州：目前计票结果')}</h2>
        <p class="el-next-facts">${officeFacts(event)} · ${L(event.extraFact)}</p>
        <div class="el-hub-count" id="el-hub-count">${renderHubCount(event)}</div>
        <div class="el-hub-offices"><a class="el-btn" href="${eventHref(event)}" data-nav>${T('Assembly results', '立法议会结果')} →</a>
        <a class="el-btn el-btn-o" href="${eventHref(event, 'council')}" data-nav>${T('Council results', '立法院结果')} →</a></div>
      </div>
    </section>`;
  }

  // A held election gets a full card with its count; one still to come is a single compact row.
  function renderCard(event) {
    const phase = eventPhase(event, now);
    if (phase === 'past') {
      const result = event.id === 'us-2026'
        ? `<div class="el-card-result" id="el-result-us-2026">${renderUsResult(event)}</div>`
        : event.id === 'vic-2026'
          ? `<div class="el-card-result" id="el-result-vic-2026">${hubCount || hubFramed() ? renderHubCount(event) : vicPill()}</div>`
          : `<span class="el-pill">${T('Voted · no verified results loaded', '已投票 · 未加载经核验的结果')}</span>`;
      return `<li class="el-card el-card-wide el-card-held" data-event="${event.id}">
        <a href="${eventHref(event)}" data-nav>
          <div class="el-card-top">
            <div>
              <h3>${L(event.name)}</h3>
              <span class="el-card-date">${L(event.dateLabel)} · ${T('voted', '已投票')}</span>
            </div>
            ${(event.id === 'us-2026' && (usCount || usLoading(event))) || (event.id === 'vic-2026' && (hubCount || hubFramed())) ? '' : renderMiniChamber(event)}
          </div>
          ${result}
        </a>
      </li>`;
    }
    const days = daysUntil(event, now);
    return `<li class="el-card el-card-compact" data-event="${event.id}">
      <a href="${eventHref(event)}" data-nav>
        ${renderMiniChamber(event)}
        <div>
          <h3>${L(event.region)}</h3>
          <span class="el-card-date">${L(event.dateLabel)}</span>
          <span class="el-card-facts">${officeFacts(event)}</span>
        </div>
        <span class="el-card-days">${days === null ? DASH : `<b>${days}</b> ${T('days', '天')}`}</span>
      </a>
    </li>`;
  }

  const lead = resultsEvent(now.getTime());
  const strip = $('el-strip');
  $('el-strip-meta').innerHTML = `<span>5 ${T('events', '场')}</span><span>AEDT · ET</span>`;

  setText($('el-title-main'), 'ELECTIONS', '选举');
  const sub = $('el-title-sub');
  sub.hidden = false;
  setText(sub, '2026–28', '2026–28');

  const eventsNav = $('el-events');
  eventsNav.hidden = true;
  eventsNav.innerHTML = '';
  $('el-hero-controls').innerHTML = '';
  document.body.dataset.view = 'hub';

  const next = lead || nextEvent(now);
  // Held elections first, then the ones to come in date order.
  const others = ELECTION_EVENTS.filter((event) => event !== next)
    .sort((a, b) => (eventPhase(b, now) === 'past') - (eventPhase(a, now) === 'past'));
  $('el-view').innerHTML = `${renderRail()}
    <div class="el-bento">
      ${lead ? renderResultsCard(lead) : next ? renderNextCard(next) : ''}
      <ul class="el-cards">${others.map((event) => renderCard(event)).join('')}</ul>
    </div>
    <p class="el-foot">${T('Australia/Melbourne & America/New_York · Checked against official sources Nov 2026.', '墨尔本与纽约时区 · 2026 年 11 月对照官方来源核对。')}</p>
    ${dataNoticeHtml(lang)}`;
  repaintHubCount = () => {
    // The strip names every source whose count is on the page.
    const sources = [...(hubCount ? ['VEC'] : []), ...(usCount ? ['civicAPI'] : [])];
    strip.dataset.mode = sources.length ? 'live' : 'preview';
    if (sources.length) setStripFlag({ en: sources.join(' · '), zh: sources.join(' · ') }, lang, SOURCE_PREFIX);
    else setStripFlag({ en: 'Preview', zh: '预览' }, lang);
    const countHost = $('el-hub-count');
    if (countHost && lead) paintHubCount(countHost, lead);
    const vicHost = $('el-result-vic-2026');
    if (vicHost) {
      const vic = eventById('vic-2026');
      if (hubCount || hubFramed()) paintHubCount(vicHost, vic);
      else vicHost.innerHTML = vicPill();
      setCardChamber(vicHost, vic, !hubCount && !hubFramed());
    }
    const usHost = $('el-result-us-2026');
    if (usHost) {
      const us = eventById('us-2026');
      const frames = usCount ? [...usHost.querySelectorAll('[data-office]')] : [];
      if (frames.length === us.offices.length) {
        for (const office of us.offices) fillOfficeResult(usHost.querySelector(`[data-office="${office.id}"]`), us, office, usCount[office.id], usReporting(usCount[office.id]));
      } else usHost.innerHTML = renderUsResult(us);
      setCardChamber(usHost, us, !usCount && !usLoading(us));
    }
    for (const stop of document.querySelectorAll('[data-rail-stop]')) {
      const event = eventById(stop.dataset.railStop);
      const colour = railLeader(event);
      if (colour) stop.style.setProperty('--rail', colour);
      const result = stop.querySelector('[data-rail]');
      if (result) result.innerHTML = railResult(event);
    }
  };
  repaintHubCount();
  // Read the counts shortly after the calendar is on screen: their modules and files then never hold up its first
  // paint, and the frames drawn above keep the page still when they arrive.
  const repaint = repaintHubCount;
  requestAnimationFrame(() => setTimeout(() => {
    if (repaintHubCount !== repaint) return;
    if (now.getTime() >= Date.parse(VEC_POLLS_CLOSE)) void startHubCount(eventById('vic-2026'));
    if (eventPhase(eventById('us-2026'), now) === 'past') void startUsCount(eventById('us-2026'));
  }, COUNT_START_DELAY_MS));
}
