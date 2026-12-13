// Answer-spot editor (open the site with ?edit). Click a photo to move the nearest correct spot,
// or switch on "Add spot" for body parts with more than one right answer (eyes, ears, feet).
// Then copy the numbers into questions.js.

const Editor = (() => {
  let i = 0;
  let adding = false;
  const answers = QUESTIONS.map(q => answerSpots(q.answer).map(a => ({ ...a })));

  function start() { render(); }

  function fmt(spots) {
    const one = a => `{ x: ${a.x}, y: ${a.y} }`;
    return spots.length === 1 ? one(spots[0]) : `[${spots.map(one).join(', ')}]`;
  }

  function render() {
    const q = { ...QUESTIONS[i], answer: answers[i] };
    app().innerHTML = `
      <div class="editor">
        <header class="hostbar"><div class="brand">🛠 Answer spot editor</div>
          <div class="hostbar-right"><a href="?host">Host a game</a></div></header>
        <main>
          <div class="ed-nav">
            <button class="ghost" id="prev">◀</button>
            <select id="pick">${QUESTIONS.map((qq, k) => `<option value="${k}" ${k === i ? 'selected' : ''}>${k + 1}. ${esc(qq.animal)}: ${esc(qq.part)}</option>`).join('')}</select>
            <button class="ghost" id="next">▶</button>
          </div>
          <h2 class="prompt">${esc(q.prompt)}</h2>
          <div class="row">
            <button class="ghost" id="add">${adding ? 'Adding: click the photo' : 'Add spot'}</button>
            <button class="ghost" id="removeLast" ${answers[i].length < 2 ? 'disabled' : ''}>Remove last spot</button>
          </div>
          <p class="muted">Click the photo to move the nearest spot.</p>
          <div class="pic-area">${pictureHTML(q, { answer: q.answer })}</div>
          <p>This question: <code>answer: ${esc(fmt(answers[i]))},</code></p>
          <details><summary>All answers (copy into questions.js)</summary>
            <textarea rows="20" readonly>${esc(QUESTIONS.map((qq, k) => `${qq.id}: ${fmt(answers[k])}`).join('\n'))}</textarea></details>
        </main>
      </div>`;
    document.getElementById('prev').onclick = () => { i = (i + QUESTIONS.length - 1) % QUESTIONS.length; render(); };
    document.getElementById('next').onclick = () => { i = (i + 1) % QUESTIONS.length; render(); };
    document.getElementById('pick').onchange = e => { i = Number(e.target.value); render(); };
    document.getElementById('add').onclick = () => { adding = !adding; render(); };
    document.getElementById('removeLast').onclick = () => { answers[i].pop(); render(); };
    const pic = document.querySelector('.pic');
    pic.addEventListener('click', ev => {
      const g = eventToFraction(ev, pic.querySelector('img'));
      const spot = { x: Math.round(g.x * 1000) / 1000, y: Math.round(g.y * 1000) / 1000 };
      if (adding) {
        answers[i].push(spot);
        adding = false;
      } else {
        const near = nearestSpot(spot, answers[i]);
        answers[i][answers[i].indexOf(near)] = spot;
      }
      render();
    });
  }

  return { start };
})();
