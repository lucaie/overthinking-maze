// ============================================================
// SURVEY: short questionnaire after the last shift, before the leaderboard.
//   Part 1  Maximization Scale, short form (Nenkov et al., 2008)      ms1..ms6   1-7
//           sv2: items 1, 2, 4 reworded for modern contexts (radio -> music/podcast, job -> job or studies,
//           renting videos -> choosing something to watch); items 3, 5, 6 as published
//   Part 2  Ruminative Responses Scale, brooding (Treynor et al., 2003) rrs1..rrs5 1-4
//   Part 3  Intolerance of Uncertainty Scale, IUS-12 (Carleton et al., 2007) ius1..ius12 1-5
// No items are reverse-scored. Every click is sent at once to the Google Sheet as a
// {type:'survey'} row: "survey" tab, one row per player + session (same as the game), updated with
// each answer, so partial answers are kept. Needs the receiver.gs version with the survey tab.
// ?survey = standalone link for people who already played: uses the device code saved in
// this browser, or asks for the code from their end screen.
// ============================================================
const SURVEY_VERSION = 'sv2';
const SV_PER_PAGE = 4;   // items per screen, so a page fits without scrolling
const SURVEY = [
  { key: 'ms', title: 'How much do you agree with each statement?', sub: 'There are no right or wrong answers.',
    n: 7, lo: 'Completely disagree', hi: 'Completely agree', items: [
      'When I\'m listening to music or a podcast, I often switch to see if something better is on, even if I\'m relatively satisfied with what I\'m listening to.',
      'No matter how satisfied I am with my job or studies, it\'s only right for me to be on the lookout for better opportunities.',
      'I often find it difficult to shop for a gift for a friend.',
      'Choosing something to watch (e.g. on Netflix) is really difficult. I\'m always struggling to pick the best one.',
      'No matter what I do, I have the highest standards for myself.',
      'I never settle for second best.'] },
  { key: 'rrs', title: 'When you feel down, sad, or depressed, how often do you…', sub: 'There are no right or wrong answers.',
    n: 4, lo: 'Almost never', hi: 'Almost always', items: [
      'think "What am I doing to deserve this?"',
      'think "Why do I always react this way?"',
      'think about a recent situation, wishing it had gone better',
      'think "Why do I have problems other people don\'t have?"',
      'think "Why can\'t I handle things better?"'] },
  { key: 'ius', title: 'How characteristic of you is each statement?', sub: 'There are no right or wrong answers.',
    n: 5, lo: 'Not at all characteristic of me', hi: 'Entirely characteristic of me', items: [
      'Unforeseen events upset me greatly.',
      'It frustrates me not having all the information I need.',
      'Uncertainty keeps me from living a full life.',
      'One should always look ahead so as to avoid surprises.',
      'A small unforeseen event can spoil everything, even with the best of planning.',
      'When it\'s time to act, uncertainty paralyses me.',
      'When I am uncertain I can\'t function very well.',
      'I always want to know what the future has in store for me.',
      'I can\'t stand being taken by surprise.',
      'The smallest doubt can stop me from acting.',
      'I should be able to organize everything in advance.',
      'I must get away from all uncertain situations.'] }
];

// flat list of screens: {part index, first item, last item}
const SV_PAGES = SURVEY.flatMap((P, pi) => { const k = Math.ceil(P.items.length / SV_PER_PAGE), per = Math.ceil(P.items.length / k);
  return Array.from({ length: k }, (_, j) => ({ pi, a: j * per, b: Math.min(P.items.length, (j + 1) * per) })); });
let svAns = {}, svPage = 0, svDone = null, svWho = null, svT0 = 0, svTimer = null;

function svShow(id) { ['svIntro', 'survey', 'svThanks'].forEach(s => $(s).classList.toggle('hide', s !== id)); }

// send everything answered so far (debounced: quick re-clicks become one request)
function svSend(extra = {}) {
  if (svWho.preview) return;
  const store = 'goldmine_survey_' + svWho.player + '_' + svWho.session;
  try { localStorage.setItem(store, JSON.stringify(svAns)); } catch (e) { }
  clearTimeout(svTimer);
  const go = () => post({ type: 'survey', player: svWho.player, session: svWho.session, survey_version: SURVEY_VERSION,
    survey_source: svWho.standalone ? 'link' : 'game', survey_page: svPage + 1, survey_ms: Math.round(performance.now() - svT0), ...svAns, ...extra });
  if (Object.keys(extra).length) go(); else svTimer = setTimeout(go, 400);
}

function svRender() {
  const pg = SV_PAGES[svPage], P = SURVEY[pg.pi];
  $('svPart').textContent = `Part ${pg.pi + 1} of ${SURVEY.length}`;
  $('svHead').textContent = svWho.standalone ? 'QUESTIONNAIRE' : 'BEFORE YOUR SCORE';
  $('svProg').innerHTML = SV_PAGES.map((x, i) => `<i class="${i <= svPage ? 'f' : ''}${i && SV_PAGES[i - 1].pi !== x.pi ? ' gap' : ''}"></i>`).join('');
  $('svTitle').textContent = P.title;
  $('svScale').innerHTML = `<span>1 = ${P.lo}</span><span>${P.n} = ${P.hi}</span>`;
  $('svItems').innerHTML = P.items.slice(pg.a, pg.b).map((t, ii) => {
    const k = P.key + (pg.a + ii + 1);
    return `<div class="svit"><p>${t}</p><div class="svsc" style="grid-template-columns:repeat(${P.n},1fr)">`
      + Array.from({ length: P.n }, (_, j) => `<button class="svo${svAns[k] === j + 1 ? ' on' : ''}" data-k="${k}" data-v="${j + 1}">${j + 1}</button>`).join('')
      + `</div></div>`;
  }).join('');
  $('svItems').querySelectorAll('.svo').forEach(b => b.onclick = () => {
    svAns[b.dataset.k] = +b.dataset.v;
    b.parentElement.querySelectorAll('.svo').forEach(x => x.classList.toggle('on', x === b));
    svCount(); svSend();
  });
  $('svBack').classList.toggle('invis', svPage === 0);
  $('svNext').textContent = svPage === SV_PAGES.length - 1 ? 'FINISH ▶' : 'NEXT ▶';
  svCount();
}
function svCount() {
  const pg = SV_PAGES[svPage], P = SURVEY[pg.pi], n = P.items.slice(pg.a, pg.b).filter((_, i) => svAns[P.key + (pg.a + i + 1)]).length;
  const all = SURVEY.reduce((t, Q) => t + Q.items.length, 0), done = SURVEY.reduce((t, Q) => t + Q.items.filter((_, i) => svAns[Q.key + (i + 1)]).length, 0);
  $('svCount').textContent = `${done} of ${all} answered`;   // NEXT still needs every item on this screen
  $('svNext').disabled = !svWho.preview && n < pg.b - pg.a;
}

// who: {player, session, standalone}; done: called when all pages are answered
function runSurvey(who, done) {
  svWho = who; svDone = done; svPage = 0; svT0 = performance.now();
  try { svAns = JSON.parse(localStorage.getItem('goldmine_survey_' + who.player + '_' + who.session) || '{}') || {}; } catch (e) { svAns = {}; }
  phase = 'survey'; show([]); svShow('svIntro');
  $('svIntroTitle').textContent = who.standalone ? 'ONE MORE THING!' : 'ALMOST DONE!';
  $('svIntroTxt').innerHTML = who.standalone
    ? '<span class="str">Answer a short questionnaire</span><br><span class="str">about how you make decisions.</span>'
    : '<span class="str">Answer a short questionnaire</span><br><span class="str">to see your score.</span>';
  $('svStart').onclick = () => { svShow('survey'); svRender(); svSend({ survey_started: true }); };
  $('svBack').onclick = () => { if (svPage > 0) { svPage--; svRender(); } };
  $('svNext').onclick = () => {
    if ($('svNext').disabled) return;
    if (svPage < SV_PAGES.length - 1) { svPage++; svRender(); svSend({ survey_page_reached: svPage + 1 }); return; }
    svSend({ survey_done: true }); svShow(null); done();
  };
}

// --- ?survey: standalone link for people who played before the questionnaire existed ---
function startSurveyLink() {
  $('loadScr') && ($('loadScr').style.display = 'none');
  const d = (() => { try { return JSON.parse(localStorage.getItem(DEVICE_KEY)); } catch (e) { return null; } })();
  const begin = code => runSurvey({ player: code, session: 'survey-' + new Date().toISOString(), standalone: true }, () => svShow('svThanks'));
  if (d && d.code && (d.finished > 0 || d.sessions > 0)) return begin(d.code);
  // no game on this browser: ask for the code from the end screen
  show([]); svShow('svIntro');
  $('svCodeRow').classList.remove('hide'); $('svStart').classList.add('hide'); $('svIntroTitle').textContent = 'ONE MORE THING!';
  $('svIntroTxt').innerHTML = '<span class="str">Type the code from the end of</span><br><span class="str">your game to start.</span>';
  $('svCodeBtn').onclick = () => {
    const c = $('svCodeIn').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 8) { $('svCodeNote').textContent = 'The code has 8 letters/numbers, like ABCD-1234.'; return; }
    $('svCodeRow').classList.add('hide'); $('svStart').classList.remove('hide');
    begin(c.slice(0, 4) + '-' + c.slice(4)); $('svStart').click();
  };
}

// --- presenter demo (?demo): every questionnaire screen as its own step; nothing is saved, NEXT is never locked ---
function svPreview(v) {
  svWho = { player: 'demo', session: '', preview: true, standalone: v === 'linkcode' || v === 'thanks' }; svT0 = performance.now();
  show([]); phase = 'survey';
  $('svCodeRow').classList.add('hide'); $('svStart').classList.remove('hide'); $('svCodeNote').textContent = '';
  if (v === 'intro') {
    $('svIntroTitle').textContent = 'ALMOST DONE!';
    $('svIntroTxt').innerHTML = '<span class="str">Answer a short questionnaire</span><br><span class="str">to see your score.</span>';
    $('svStart').onclick = () => presGo(seg + 1); svShow('svIntro');
  } else if (v === 'linkcode') {
    $('svIntroTitle').textContent = 'ONE MORE THING!';
    $('svIntroTxt').innerHTML = '<span class="str">Type the code from the end of</span><br><span class="str">your game to start.</span>';
    $('svCodeRow').classList.remove('hide'); $('svStart').classList.add('hide'); $('svCodeBtn').onclick = () => presGo(seg + 1); svShow('svIntro');
  } else if (v === 'thanks') svShow('svThanks');
  else {
    if (v === 0) svAns = {};
    svPage = v; svShow('survey'); svRender();
    $('svBack').onclick = () => presGo(seg - 1); $('svNext').onclick = () => presGo(seg + 1);
  }
}
