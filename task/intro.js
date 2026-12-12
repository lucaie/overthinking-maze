// Loading screen: wait for the title page's pictures and the fonts, so nothing pops in piece by piece.
// Then quietly preload every other picture, so later pages (rules, game, breaks, end) appear instantly.
(() => {
  const I = 'task/img/', first = ['title_bg.jpg', 'title.png', 'cart.png', 'howtoplay.png', 'inside_sharp.jpg', 'icon_tent.png', 'icon_pickrock.png', 'icon_switch.png', 'icon_lantern.png', 'tile_gold.png', 'tile_rock.png', 'tile_dynamite.png'];
  const later = ['board_bg2.jpg', 'panel_top.png', 'panel_mid.png', 'panel_bot.png', 'pop_frame.png', 'brk_day.jpg', 'brk_night.jpg', 'brk_bulbs.png', 't_dayshift.png', 't_nightshift.png', 't_practice.png',
    'tile_hidden.png', 'end_bg.jpg', 'end_glow.png', 'end_sp1.png', 'end_sp2.png', 't_youmined.png', 't_gold.png', 't_highscores.png'];
  const load = f => new Promise(r => { const im = new Image(); im.onload = im.onerror = r; im.src = I + f; (im.decode ? im.decode().then(r, r) : 0); });
  const fonts = ['16px "Press Start 2P"', '24px "Jersey 15"', '24px "Jersey 10"', '600 20px "Pixelify Sans"'].map(f => document.fonts ? document.fonts.load(f) : 0);
  let done = 0; const jobs = first.map(load).concat(fonts).map(p => Promise.resolve(p).then(() => { done++; const b = document.getElementById('loadBar'); if (b) b.style.width = Math.round(100 * done / jobs.length) + '%'; }));
  const reveal = () => { const s = document.getElementById('loadScr'); if (!s || s.dataset.gone) return; s.dataset.gone = 1; s.style.opacity = 0; setTimeout(() => s.remove(), 550); later.forEach(load); };
  Promise.all(jobs).then(reveal); setTimeout(reveal, 9000);   // never block for long on a slow connection
})();
// ============================================================
// INTRO (v4.2): title screen -> the cart rolls into the mine -> instructions -> quiz pop-up.
// The quiz must be all correct to start; wrong answers show red with a hint and can be retried.
// Answer order is shuffled for each player (data-j keeps each answer's original index).
// comp_attempts (logged) = 1 + number of wrong answers clicked (1 = all right first time).
// Loaded after art.js, before game.js (game.js reads quizOk() and quizWrong).
// ============================================================
const QUIZ = [
  { q: 'What is a tunnel worth?', a: ['Only the spots I drilled', 'All 8 spots added up', 'Its last spot'], ok: 1, card: 'THE GOAL' },
  { q: 'What does one drill cost?', a: ['1 gold', 'No gold, but 1 second of shift time', 'Nothing at all'], ok: 1, card: 'DRILL' },
  { q: 'At night, what happens when the lantern runs out?', a: ['The shift ends', 'I can\'t drill anymore, but I can still pick', 'I lose my gold'], ok: 1, card: 'SHIFTS' },
  { q: 'How many rounds are in a shift?', a: ['One', 'As many as I can play in 2.5 minutes', 'Eight'], ok: 1, card: 'SHIFTS' },
];
let quizWrong = 0;
const quizSolved = QUIZ.map(() => false);
const quizOk = () => quizSolved.every(Boolean);

(() => {
  const stage = $('stage'), RMI = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // the stage (text, cards, buttons) is fitted inside the window; the pictures behind it are scaled up a further --k so they
  // fill the window edge to edge (cropping a little art instead of leaving dark bars when the window isn't 16:10)
  const fit = () => {
    const s = Math.min(innerWidth / 1280, innerHeight / 800);
    const padX = (innerWidth / s - 1280) / 2, padY = (innerHeight / s - 800) / 2;   // window space beyond the stage, in stage px
    // pictures scale about (640, 304) (the camera-move origin), so each side needs its own share of the extra scale
    // capped: normal laptop/browser shapes fill completely; very odd shapes (near-square, ultrawide) keep dark edges
    // rather than zooming the picture in so far that it looks wrong
    const k = Math.min(1.3, 1 + Math.max(padX / 640, padY / 304, padY / 496));
    stage.style.transform = `translate(-50%,-50%) scale(${s})`; stage.style.setProperty('--k', k.toFixed(4));
  };
  addEventListener('resize', fit); fit();
  // phones: the board is too small to play on, so stop here and ask for a computer (tablets and laptops pass)
  const phone = Math.min(screen.width, screen.height) < 600 && matchMedia('(pointer:coarse)').matches;
  if (phone && !/[?&]phoneok/.test(location.search)) {
    const url = location.origin + location.pathname;
    document.getElementById('phoneUrl').textContent = url.replace(/^https?:\/\//, '');
    document.getElementById('phoneScr').classList.remove('hide');
    document.getElementById('phoneCopy').onclick = e => {
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => e.target.textContent = 'COPIED!', () => e.target.textContent = 'COPY FAILED');
    };
  }

  // gold sparkles: each star pops up at a new spot on the gold pile every cycle
  document.querySelectorAll('.spk2').forEach((s, k) => {
    const place = () => { s.style.left = (18 + Math.random() * 160) + 'px'; s.style.top = (2 + Math.random() * 55) + 'px'; };
    place(); s.style.animationDelay = (k * 0.45) + 's'; s.addEventListener('animationiteration', place);
  });

  // title -> instructions: the camera moves forward into the mine and stops there; the zoomed title scene stays as the
  // background of the instructions (titleScr is never hidden), then the cards fade in
  $('howBtn').onclick = () => {
    $('howBtn').disabled = true; $('titleScr').classList.add('go');
    setTimeout(() => {
      $('instrScr').classList.remove('hide');
      requestAnimationFrame(() => requestAnimationFrame(() => $('instrScr').classList.remove('pre')));
    }, RMI ? 300 : 1700);
  };

  // quiz
  $('quizQs').innerHTML = QUIZ.map((x, i) => `<div class="qq" data-q="${i}"><div class="lg">${i + 1}. ${x.q}</div>`
    + shuffle(x.a.map((a, j) => [a, j])).map(([a, j]) => `<button class="qopt" data-j="${j}"><i class="r"></i>${a}</button>`).join('') + `<div class="why"></div></div>`).join('');
  $('quizQs').addEventListener('click', e => {
    const b = e.target.closest('.qopt'); if (!b || b.disabled) return;
    const box = b.closest('.qq'), i = +box.dataset.q, j = +b.dataset.j, x = QUIZ[i];
    box.querySelectorAll('.qopt').forEach(o => o.classList.remove('ok', 'bad'));
    if (j === x.ok) { b.classList.add('ok'); quizSolved[i] = true; box.querySelector('.why').textContent = ''; box.querySelectorAll('.qopt').forEach(o => o.disabled = true); }
    else { b.classList.add('bad'); quizWrong++; box.querySelector('.why').textContent = `Not quite. Try again (see the ${x.card} card).`; }
    $('startBtn').disabled = !quizOk();
  });
  $('readyBtn').onclick = () => $('quizW').classList.remove('hide');
  $('backBtn').onclick = () => $('quizW').classList.add('hide');
})();
