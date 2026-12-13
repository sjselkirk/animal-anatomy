// Host screen: runs the game. The host's browser is the "server" that every phone connects to.

const Host = (() => {
  const SAVE_KEY = 'gtbp-host-game';
  let G = null;               // game state, saved to localStorage so a refresh can resume
  const conns = new Map();    // player id -> PeerJS connection
  let peer = null;
  let peerStatus = 'connecting';
  let idRetries = 0;
  const aspects = {};         // question index -> photo width / height

  function preloadPhotos() {
    QUESTIONS.forEach((q, i) => {
      const img = new Image();
      img.onload = () => { aspects[i] = img.naturalWidth / img.naturalHeight; };
      img.src = q.image;
    });
  }

  function newGame() {
    return {
      code: randomCode(),
      phase: 'lobby',
      qIndex: -1,
      order: [],
      players: {},
      showNames: true,
      lastRound: null,
    };
  }

  function save() { store.set(SAVE_KEY, G); }

  function start() {
    preloadPhotos();
    const saved = store.get(SAVE_KEY);
    if (saved && saved.code && (saved.order.length || saved.phase !== 'lobby') && saved.phase !== 'final') {
      const where = saved.phase === 'lobby' ? 'in the lobby' : `on question ${saved.qIndex + 1} of ${QUESTIONS.length}`;
      app().innerHTML = `
        <div class="center-card">
          <h1>Welcome back</h1>
          <p>There's a game in progress (code <b>${esc(saved.code)}</b>, ${saved.order.length} players, ${where}).</p>
          <div class="row">
            <button class="big" id="resume">Resume that game</button>
            <button class="ghost" id="fresh">Start a new game</button>
          </div>
        </div>`;
      document.getElementById('resume').onclick = () => launch(saved);
      document.getElementById('fresh').onclick = () => launch(newGame());
    } else {
      launch(newGame());
    }
  }

  function launch(game) {
    G = game;
    save();
    openPeer();
    render();
  }

  function openPeer() {
    peerStatus = 'connecting';
    peer = new Peer(PEER_PREFIX + G.code, peerOptions());
    peer.on('open', () => { peerStatus = 'online'; idRetries = 0; refreshLive(); });
    peer.on('connection', onConnection);
    peer.on('disconnected', () => {
      peerStatus = 'reconnecting';
      refreshLive();
      setTimeout(() => { if (peer && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 2000);
    });
    peer.on('error', err => {
      console.warn('peer error', err.type, err);
      if (err.type === 'unavailable-id') {
        peer.destroy();
        if (!G.order.length && G.phase === 'lobby') {
          // A brand-new game whose code happens to be taken: just pick another.
          G.code = randomCode();
          save();
          openPeer();
          render();
        } else if (idRetries++ < 20) {
          // After a refresh the old connection can linger on the broker for a few seconds.
          peerStatus = 'reconnecting';
          refreshLive();
          setTimeout(openPeer, 3000);
        } else {
          peerStatus = 'error';
          refreshLive();
        }
      } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
        peerStatus = 'reconnecting';
        refreshLive();
        setTimeout(() => {
          if (peer.destroyed) openPeer();
          else if (peer.disconnected) peer.reconnect();
        }, 3000);
      }
    });
  }

  function onConnection(conn) {
    conn.on('data', msg => handleMessage(conn, msg));
    conn.on('close', () => dropConnection(conn));
    conn.on('error', () => dropConnection(conn));
  }

  function dropConnection(conn) {
    if (conn._pid && conns.get(conn._pid) === conn) {
      conns.delete(conn._pid);
      refreshLive();
    }
  }

  function uniqueName(name) {
    const taken = new Set(G.order.map(id => G.players[id].name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  function handleMessage(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'hello' && typeof msg.pid === 'string') {
      const pid = msg.pid.slice(0, 64);
      let p = G.players[pid];
      if (!p) {
        const name = uniqueName(String(msg.name || '').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Player');
        p = { pid, name, color: colorFor(G.order.length), score: 0, guesses: {} };
        G.players[pid] = p;
        G.order.push(pid);
        save();
      }
      const old = conns.get(pid);
      if (old && old !== conn) { old._pid = null; try { old.close(); } catch { /* ignore */ } }
      conn._pid = pid;
      conns.set(pid, conn);
      send(pid);
      refreshLive();
      if (G.phase === 'lobby') pulseChip(pid);
    } else if (msg.type === 'guess' && conn._pid) {
      const p = G.players[conn._pid];
      const x = Number(msg.x), y = Number(msg.y);
      if (!p || G.phase !== 'question' || msg.qIndex !== G.qIndex) return;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
      p.guesses[G.qIndex] = { x, y };
      save();
      send(conn._pid);
      refreshLive();
    }
  }

  function ranking() {
    const list = G.order.map(id => G.players[id]).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    const rankOf = {};
    list.forEach((p, i) => { rankOf[p.pid] = i > 0 && p.score === list[i - 1].score ? rankOf[list[i - 1].pid] : i + 1; });
    return { list, rankOf };
  }

  function stateFor(pid) {
    const p = G.players[pid];
    const q = QUESTIONS[G.qIndex];
    const { list, rankOf } = ranking();
    const s = {
      type: 'state',
      phase: G.phase,
      code: G.code,
      qIndex: G.qIndex,
      total: QUESTIONS.length,
      you: { name: p.name, color: p.color, score: p.score, rank: rankOf[pid], players: G.order.length },
    };
    if (q && ['question', 'dots', 'reveal'].includes(G.phase)) {
      s.question = { prompt: q.prompt, animal: q.animal, image: q.image, credit: q.credit, creditUrl: q.creditUrl, aspect: aspects[G.qIndex] || 1.5 };
      const g = p.guesses[G.qIndex];
      s.guess = g ? { x: g.x, y: g.y } : null;
    }
    if (G.phase === 'reveal' || G.phase === 'leaderboard') {
      const r = G.lastRound && G.lastRound.results.find(r => r.pid === pid);
      s.points = r ? r.pts : 0;
      s.closest = !!(r && r.closest);
    }
    if (G.phase === 'reveal') {
      s.answer = q.answer;
      s.fact = q.fact;
      s.reveal = q.reveal;
    }
    if (G.phase === 'leaderboard' || G.phase === 'final') {
      s.top = list.slice(0, 5).map(t => ({ name: t.name, color: t.color, score: t.score, rank: rankOf[t.pid] }));
    }
    return s;
  }

  function send(pid) {
    const c = conns.get(pid);
    if (c && c.open) {
      try { c.send(stateFor(pid)); } catch (e) { console.warn('send failed', e); }
    }
  }

  function broadcast() { for (const pid of conns.keys()) send(pid); }

  function setPhase(phase) {
    G.phase = phase;
    save();
    render();
    broadcast();
  }

  // ---- game flow ----

  function startGame() {
    G.qIndex = 0;
    G.lastRound = null;
    setPhase('question');
  }

  function closeVoting() {
    const q = QUESTIONS[G.qIndex];
    const aspect = aspects[G.qIndex] || 1.5;
    const results = [];
    for (const pid of G.order) {
      const p = G.players[pid];
      const g = p.guesses[G.qIndex];
      if (!g) continue;
      const dist = distanceFraction(g, q.answer, aspect);
      const pts = pointsFor(dist, q.tolerance || 1);
      g.pts = pts;
      p.score += pts;
      results.push({ pid, dist, pts });
    }
    results.sort((a, b) => a.dist - b.dist);
    if (results.length) {
      const best = results[0].dist;
      results.forEach(r => { r.closest = r.dist - best < 1e-9; });
    }
    G.lastRound = { qIndex: G.qIndex, results };
    setPhase('dots');
  }

  function nextQuestion() {
    if (G.qIndex + 1 >= QUESTIONS.length) return setPhase('final');
    G.qIndex += 1;
    G.lastRound = null;
    setPhase('question');
  }

  function skipQuestion() {
    for (const pid of G.order) delete G.players[pid].guesses[G.qIndex];
    nextQuestion();
  }

  function newGameFromScratch() {
    if (!confirmInline('newgame')) return;
    store.del(SAVE_KEY);
    for (const c of conns.values()) { try { c.close(); } catch { /* ignore */ } }
    conns.clear();
    if (peer) peer.destroy();
    launch(newGame());
  }

  // Two-tap confirm so we never use blocking browser dialogs.
  const armed = {};
  function confirmInline(key) {
    const btn = document.querySelector(`[data-confirm="${key}"]`);
    if (armed[key]) { armed[key] = false; return true; }
    armed[key] = true;
    if (btn) { btn.dataset.label = btn.textContent; btn.textContent = 'Tap again to confirm'; }
    setTimeout(() => {
      armed[key] = false;
      if (btn && btn.dataset.label) btn.textContent = btn.dataset.label;
    }, 3000);
    return false;
  }

  // ---- rendering ----

  function joinURL() {
    return `${location.origin}${location.pathname}?join=${G.code}${passThroughParams()}`;
  }

  function header() {
    const q = G.qIndex >= 0 && G.phase !== 'final' && G.phase !== 'lobby'
      ? `<span class="qprogress">Question ${G.qIndex + 1} of ${QUESTIONS.length}</span>` : '';
    return `
      <header class="hostbar">
        <div class="brand">🦴 Guess the Body Part</div>
        ${q}
        <div class="hostbar-right">
          <span class="joinchip">Join: <b>${esc(G.code)}</b></span>
          <span id="pcount-chip" class="pill"></span>
          <span id="netstatus" class="net"></span>
        </div>
      </header>`;
  }

  function render() {
    const view = {
      lobby: renderLobby,
      question: renderQuestion,
      dots: renderDots,
      reveal: renderReveal,
      leaderboard: renderLeaderboard,
      final: renderFinal,
    }[G.phase];
    app().innerHTML = `<div class="host phase-${G.phase}">${header()}<main>${view()}</main></div>`;
    bind();
    refreshLive();
  }

  function renderLobby() {
    const url = joinURL();
    return `
      <div class="lobby">
        <section class="lobby-join">
          <h1 class="title">Guess the<br>Body Part!</h1>
          <p class="tag">Scan to join on your phone</p>
          <div class="qr">${qrSVG(url)}</div>
          <a class="joinurl" href="${esc(url)}" target="_blank" rel="noopener">${esc(url.replace(/^https?:\/\//, ''))}</a>
          <div class="bigcode">Game code: <b>${esc(G.code)}</b></div>
        </section>
        <section class="lobby-players">
          <h2><span id="pcount">0</span> players</h2>
          <div id="chips" class="chips"></div>
          <p class="hint">${QUESTIONS.length} animals. Tap where you think the body part is. The closer you are, the more points you get (up to 1000).</p>
          <button class="big" id="startBtn">Start game ▶</button>
        </section>
      </div>`;
  }

  function renderQuestion() {
    const q = QUESTIONS[G.qIndex];
    return `
      <div class="stage">
        <h1 class="prompt">${esc(q.prompt)}</h1>
        <div class="stage-body">
          <div class="pic-area">${pictureHTML(q)}${creditHTML(q)}</div>
          <aside class="side">
            <div class="answered"><b id="acount">0</b> / <span id="ptotal">0</span> answered</div>
            <div id="chips" class="chips small"></div>
            <div class="mini-join">${qrSVG(joinURL(), 3)}<div>Late? Join with code <b>${esc(G.code)}</b></div></div>
          </aside>
        </div>
        <div class="controls">
          <button class="ghost" id="skipBtn" data-confirm="skip">Skip question</button>
          <button class="big" id="closeBtn">Close voting</button>
        </div>
      </div>`;
  }

  function guessDots() {
    return G.order
      .map(pid => G.players[pid])
      .filter(p => p.guesses[G.qIndex])
      .map(p => ({ ...p.guesses[G.qIndex], color: p.color, label: p.name }));
  }

  function namesToggle() {
    return `<button class="ghost" id="namesBtn">${G.showNames ? 'Hide names' : 'Show names'}</button>`;
  }

  function renderDots() {
    const q = QUESTIONS[G.qIndex];
    const dots = guessDots();
    return `
      <div class="stage">
        <h1 class="prompt">${esc(q.prompt)}</h1>
        <div class="stage-body">
          <div class="pic-area">${pictureHTML(q, { dots, showLabels: G.showNames, extraClass: 'drop-in' })}${creditHTML(q)}</div>
          <aside class="side">
            <div class="answered big-note">${dots.length ? `${dots.length} guess${dots.length === 1 ? '' : 'es'}. Who's closest?` : 'Nobody guessed!'}</div>
          </aside>
        </div>
        <div class="controls">
          ${namesToggle()}
          <button class="big" id="revealBtn">Reveal the answer 🥁</button>
        </div>
      </div>`;
  }

  function roundResultsHTML(limit = 8) {
    const res = (G.lastRound ? G.lastRound.results : []).slice(0, limit);
    if (!res.length) return '<p class="muted">No guesses this round.</p>';
    return `<ol class="results">` + res.map(r => {
      const p = G.players[r.pid];
      return `<li><span class="sw" style="--c:${p.color}"></span><span class="nm">${r.closest ? '🎯 ' : ''}${esc(p.name)}</span><span class="pts">+${r.pts}</span></li>`;
    }).join('') + `</ol>`;
  }

  function renderReveal() {
    const q = QUESTIONS[G.qIndex];
    const dots = guessDots();
    const last = G.qIndex + 1 >= QUESTIONS.length;
    return `
      <div class="stage">
        <h1 class="prompt">${esc(q.reveal || q.prompt)}</h1>
        <div class="stage-body">
          <div class="pic-area">${pictureHTML(q, { dots, answer: q.answer, lines: true, showLabels: G.showNames, extraClass: 'revealed', aspect: aspects[G.qIndex] || 1.5 })}${creditHTML(q)}</div>
          <aside class="side">
            <div class="fact">${esc(q.fact)}</div>
            <h3>This round</h3>
            ${roundResultsHTML()}
          </aside>
        </div>
        <div class="controls">
          ${namesToggle()}
          <button class="big" id="boardBtn">${last ? 'Final results 🏆' : 'Leaderboard'}</button>
        </div>
      </div>`;
  }

  function renderLeaderboard() {
    const { list, rankOf } = ranking();
    const gained = {};
    (G.lastRound ? G.lastRound.results : []).forEach(r => { gained[r.pid] = r.pts; });
    const last = G.qIndex + 1 >= QUESTIONS.length;
    return `
      <div class="board">
        <h1>Leaderboard</h1>
        <ol class="leader">
          ${list.map((p, i) => `
            <li style="--i:${i}">
              <span class="rk">${rankOf[p.pid]}</span>
              <span class="sw" style="--c:${p.color}"></span>
              <span class="nm">${esc(p.name)}</span>
              <span class="gain">${gained[p.pid] ? '+' + gained[p.pid] : ''}</span>
              <span class="sc">${p.score}</span>
            </li>`).join('') || '<p class="muted">No players yet.</p>'}
        </ol>
        <div class="controls">
          ${last ? '' : '<button class="ghost" id="finishBtn" data-confirm="finish">Finish game now</button>'}
          <button class="big" id="nextBtn">${last ? 'Final results 🏆' : 'Next question ▶'}</button>
        </div>
      </div>`;
  }

  function renderFinal() {
    const { list, rankOf } = ranking();
    const podium = list.slice(0, 3);
    const order = [1, 0, 2].filter(i => podium[i]);
    return `
      <div class="final">
        <h1>🏆 Final results 🏆</h1>
        <div class="podium">
          ${order.map(i => `
            <div class="step s${i + 1}">
              <div class="who" style="--c:${podium[i].color}">${esc(podium[i].name)}</div>
              <div class="block"><span class="place">${ordinal(rankOf[podium[i].pid])}</span><span class="sc">${podium[i].score}</span></div>
            </div>`).join('')}
        </div>
        <ol class="leader rest" start="4">
          ${list.slice(3).map(p => `<li><span class="rk">${rankOf[p.pid]}</span><span class="sw" style="--c:${p.color}"></span><span class="nm">${esc(p.name)}</span><span class="sc">${p.score}</span></li>`).join('')}
        </ol>
        <div class="controls">
          <button class="ghost" id="newBtn" data-confirm="newgame">New game</button>
        </div>
      </div>
      <div class="confetti" aria-hidden="true">${Array.from({ length: 60 }, (_, i) => `<i style="--x:${Math.random() * 100};--d:${(Math.random() * 3 + 3).toFixed(2)}s;--delay:${(Math.random() * 3).toFixed(2)}s;--c:${colorFor(i)}"></i>`).join('')}</div>`;
  }

  function bind() {
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    on('startBtn', () => { if (G.order.length) startGame(); });
    on('closeBtn', closeVoting);
    on('skipBtn', () => { if (confirmInline('skip')) skipQuestion(); });
    on('revealBtn', () => setPhase('reveal'));
    on('boardBtn', () => setPhase(G.qIndex + 1 >= QUESTIONS.length ? 'final' : 'leaderboard'));
    on('nextBtn', nextQuestion);
    on('finishBtn', () => { if (confirmInline('finish')) setPhase('final'); });
    on('newBtn', newGameFromScratch);
    on('namesBtn', () => { G.showNames = !G.showNames; save(); render(); });
  }

  // Updates the bits that change while a phase is on screen (who has joined, who has answered).
  function refreshLive() {
    if (!G) return;
    const total = G.order.length;
    const online = G.order.filter(id => conns.has(id)).length;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.innerHTML = v; };
    set('pcount', total);
    set('ptotal', total);
    set('pcount-chip', `👥 ${online}${online !== total ? ' / ' + total : ''}`);
    const net = { online: '● live', connecting: '● connecting…', reconnecting: '● reconnecting…', error: '● code in use, please reload' }[peerStatus];
    const netEl = document.getElementById('netstatus');
    if (netEl) { netEl.textContent = net; netEl.className = 'net ' + peerStatus; }
    if (G.phase === 'question') {
      set('acount', G.order.filter(id => G.players[id].guesses[G.qIndex]).length);
    }
    const chips = document.getElementById('chips');
    if (chips) {
      chips.innerHTML = G.order.map(id => {
        const p = G.players[id];
        const done = G.phase === 'question' && p.guesses[G.qIndex];
        return `<span class="chip ${conns.has(id) ? '' : 'offline'} ${done ? 'done' : ''}" data-pid="${esc(id)}" style="--c:${p.color}">${done ? '✓ ' : ''}${esc(p.name)}</span>`;
      }).join('') || `<span class="muted">Waiting for players to join…</span>`;
    }
    const startBtn = document.getElementById('startBtn');
    if (startBtn) startBtn.disabled = !total;
  }

  function pulseChip(pid) {
    const el = document.querySelector(`.chip[data-pid="${CSS.escape(pid)}"]`);
    if (el) el.classList.add('pop');
  }

  return { start };
})();
