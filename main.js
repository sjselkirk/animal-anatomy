// Picks the screen to show from the URL: ?host, ?join=CODE, ?edit, or the welcome page.

(function main() {
  const p = new URLSearchParams(location.search);
  if (p.has('join')) return Player.start(p.get('join'));
  if (p.has('host')) return Host.start();
  if (p.has('edit')) return Editor.start();

  app().innerHTML = `
    <div class="landing">
      <div class="center-card">
        <div class="emoji-row">🐔🐊🦒🦐🦉</div>
        <h1>Guess the Body Part</h1>
        <p>Where are a chicken's knees? Where is a shrimp's heart? Put a dot on the photo and see who's closest.</p>
        <a class="big button" href="?host${passThroughParams()}">Host a game on this screen</a>
        <form id="joinForm" class="join-form">
          <label for="codeInput">Or join a game</label>
          <div class="row">
            <input id="codeInput" maxlength="4" placeholder="CODE" autocapitalize="characters" autocomplete="off">
            <button type="submit">Join</button>
          </div>
        </form>
      </div>
    </div>`;
  document.getElementById('joinForm').onsubmit = e => {
    e.preventDefault();
    const code = document.getElementById('codeInput').value.trim().toUpperCase();
    if (code) location.href = `?join=${encodeURIComponent(code)}${passThroughParams()}`;
  };
})();
