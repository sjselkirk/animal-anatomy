// Player screen: what people see on their phones after scanning the QR code.

const Player = (() => {
  let code, pid, name;
  let peer = null, conn = null;
  let connected = false;
  let state = null;
  let renderedKey = null;
  let retryTimer = null, openTimer = null;
  let localGuess = null;      // shown immediately on tap, before the host confirms
  let hostMissing = false;

  function start(joinCode) {
    code = joinCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    pid = store.get('gtbp-pid') || randomId();
    store.set('gtbp-pid', pid);
    name = store.get('gtbp-name', '');
    if (name && store.get('gtbp-joined') === code) connect();
    else renderNameForm();
  }

  function renderNameForm() {
    app().innerHTML = `
      <div class="player">
        <div class="center-card">
          <div class="emoji-row">🐔🐊🦒🦐</div>
          <h1>Guess the Body Part</h1>
          <p>Game <b>${esc(code)}</b></p>
          <form id="nameForm">
            <label for="nameInput">Your name</label>
            <input id="nameInput" maxlength="20" autocomplete="nickname" placeholder="e.g. Ciara" value="${esc(name)}" required>
            <button class="big" type="submit">Join game</button>
          </form>
        </div>
      </div>`;
    const input = document.getElementById('nameInput');
    input.focus();
    document.getElementById('nameForm').onsubmit = e => {
      e.preventDefault();
      const n = input.value.replace(/\s+/g, ' ').trim();
      if (!n) return;
      name = n;
      store.set('gtbp-name', name);
      store.set('gtbp-joined', code);
      connect();
    };
  }

  function connect() {
    renderWaiting('Connecting to the game…');
    makePeer();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !connected) retryNow();
    });
  }

  function makePeer() {
    peer = new Peer(undefined, peerOptions());
    peer.on('open', openConn);
    peer.on('error', err => {
      console.warn('peer error', err.type, err);
      if (err.type === 'peer-unavailable') {
        hostMissing = true;
        if (!state) renderWaiting(`Looking for game ${code}… Check the code on the big screen.`);
      }
      scheduleRetry();
    });
    peer.on('disconnected', scheduleRetry);
  }

  function openConn() {
    if (conn) { try { conn.close(); } catch { /* ignore */ } }
    const c = peer.connect(PEER_PREFIX + code, { reliable: true });
    conn = c;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => { if (conn === c && !c.open) scheduleRetry(); }, 8000);
    c.on('open', () => {
      if (conn !== c) return;
      clearTimeout(openTimer);
      connected = true;
      hostMissing = false;
      c.send({ type: 'hello', pid, name });
      // Re-send a tap that happened while we were offline.
      if (localGuess && state && state.phase === 'question') {
        c.send({ type: 'guess', qIndex: state.qIndex, x: localGuess.x, y: localGuess.y });
      }
      setNet();
    });
    c.on('data', msg => { if (conn === c && msg && msg.type === 'state') onState(msg); });
    c.on('close', () => { if (conn === c) { connected = false; setNet(); scheduleRetry(); } });
    c.on('error', () => { if (conn === c) { connected = false; setNet(); scheduleRetry(); } });
  }

  function scheduleRetry() {
    connected = false;
    setNet();
    if (retryTimer) return;
    retryTimer = setTimeout(retryNow, 2500);
  }

  function retryNow() {
    clearTimeout(retryTimer);
    retryTimer = null;
    if (!peer || peer.destroyed) return makePeer();
    if (peer.disconnected) { peer.reconnect(); return; }  // 'open' fires again and reconnects
    openConn();
  }

  function onState(s) {
    const prevQ = state && state.qIndex;
    state = s;
    if (s.qIndex !== prevQ || s.phase !== 'question') localGuess = null;
    render();
  }

  function setNet() {
    const el = document.getElementById('pnet');
    if (el) {
      el.className = 'net ' + (connected ? 'online' : 'reconnecting');
      el.textContent = connected ? '● connected' : '● reconnecting…';
    }
  }

  function renderWaiting(msg) {
    app().innerHTML = `<div class="player"><div class="center-card"><div class="spinner"></div><p>${esc(msg)}</p></div></div>`;
    renderedKey = null;
  }

  function shell(body) {
    const y = state.you;
    return `
      <div class="player phase-${state.phase}">
        <header class="pbar">
          <span class="me"><span class="sw" style="--c:${y.color}"></span>${esc(y.name)}</span>
          <span class="score">${y.score} pts</span>
          <span id="pnet" class="net"></span>
        </header>
        <main>${body}</main>
      </div>`;
  }

  function myDots(guess) {
    return guess ? [{ ...guess, color: state.you.color, kind: 'mine' }] : [];
  }

  function render() {
    const s = state;
    const key = s.phase + ':' + s.qIndex;
    if (key === renderedKey && s.phase === 'question') { updateQuestion(); return; }
    renderedKey = key;
    let body = '';
    const q = s.question;
    const qnum = `<div class="qnum">Question ${s.qIndex + 1} of ${s.total}</div>`;

    if (s.phase === 'lobby') {
      body = `
        <div class="center-card">
          <div class="emoji-row">🎉</div>
          <h1>You're in!</h1>
          <p>Your colour is <span class="sw big" style="--c:${s.you.color}"></span></p>
          <p class="muted">Watch the big screen. The game starts soon.</p>
        </div>`;
    } else if (s.phase === 'question') {
      body = `
        ${qnum}
        <h2 class="prompt">${esc(q.prompt)}</h2>
        <div id="picHolder">${pictureHTML(q, { dots: myDots(localGuess || s.guess) })}</div>
        <p id="guessStatus" class="guess-status"></p>
        ${creditHTML(q)}`;
    } else if (s.phase === 'dots') {
      body = `
        ${qnum}
        <h2 class="prompt">Voting closed! 👀</h2>
        <p class="muted">Look at the big screen to see everyone's guesses.</p>
        ${pictureHTML(q, { dots: myDots(s.guess) })}`;
    } else if (s.phase === 'reveal') {
      body = `
        ${qnum}
        <div class="points-pop ${s.points >= 800 ? 'great' : s.points > 0 ? 'ok' : 'none'}">
          ${s.guess ? `+${s.points}` : 'No guess'}
          ${s.closest ? '<div class="closest">🎯 Closest guess!</div>' : ''}
        </div>
        ${pictureHTML(q, { dots: myDots(s.guess), answer: s.answer, lines: true, aspect: q.aspect })}
        <div class="fact">${esc(s.fact)}</div>`;
    } else if (s.phase === 'leaderboard' || s.phase === 'final') {
      const final = s.phase === 'final';
      body = `
        <div class="center-card">
          <h1>${final ? '🏆 Game over!' : 'Leaderboard'}</h1>
          <p class="you-rank">You're <b>${ordinal(s.you.rank)}</b> of ${s.you.players} with <b>${s.you.score}</b> points</p>
          <ol class="leader small">
            ${(s.top || []).map(t => `<li><span class="rk">${t.rank}</span><span class="sw" style="--c:${t.color}"></span><span class="nm">${esc(t.name)}</span><span class="sc">${t.score}</span></li>`).join('')}
          </ol>
          ${final ? '<p class="muted">Thanks for playing!</p>' : '<p class="muted">Next question coming up…</p>'}
        </div>`;
    }
    app().innerHTML = shell(body);
    setNet();
    if (s.phase === 'question') { bindTap(); updateQuestion(); }
  }

  function bindTap() {
    const pic = document.querySelector('#picHolder .pic');
    const img = pic.querySelector('img');
    pic.addEventListener('click', ev => {
      if (state.phase !== 'question') return;
      const g = eventToFraction(ev, img);
      localGuess = g;
      if (conn && conn.open) conn.send({ type: 'guess', qIndex: state.qIndex, x: g.x, y: g.y });
      updateQuestion();
    });
  }

  function updateQuestion() {
    const holder = document.getElementById('picHolder');
    if (!holder) return;
    const g = localGuess || state.guess;
    holder.querySelectorAll('.dot').forEach(d => d.remove());
    if (g) {
      const d = document.createElement('div');
      d.className = 'dot mine';
      d.style.cssText = `left:${g.x * 100}%;top:${g.y * 100}%;--c:${state.you.color}`;
      holder.querySelector('.pic').appendChild(d);
    }
    const confirmed = state.guess && localGuess
      ? Math.abs(state.guess.x - localGuess.x) < 1e-6 && Math.abs(state.guess.y - localGuess.y) < 1e-6
      : !!state.guess;
    const st = document.getElementById('guessStatus');
    st.className = 'guess-status ' + (confirmed ? 'ok' : '');
    st.textContent = !g ? '👆 Tap the photo to place your dot'
      : confirmed ? '✓ Guess locked in. Tap again to move it.'
      : 'Sending…';
  }

  return { start };
})();
