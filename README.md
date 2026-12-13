# Guess the Body Part 🐔🦒🦐

A party game for one host screen and lots of phones. Each round shows a real photo of an
animal and asks where a body part is (where is a chicken's knee? where is a shrimp's heart?).
Everyone taps the photo to place a dot. When the host closes voting, all the dots appear on
the big screen, then the answer is revealed and everyone scores up to 1000 points depending
on how close they were.

## Playing

1. Open the site on the screen everyone can see (a laptop on a TV works well) and click
   **Host a game on this screen**.
2. Guests scan the QR code (or go to the site and type the 4-letter code) and enter their name.
3. Click **Start game**. For each question:
   - **Close voting** shows everyone's dots,
   - **Reveal the answer** shows the right spot, a fun fact and the points,
   - **Leaderboard**, then **Next question**.
4. You can skip a question, hide the name labels if the screen gets crowded, or finish early
   from the leaderboard.

Keep the host tab open during the game: the host's browser runs the game and phones connect to
it directly. If the host page is refreshed by accident, choose **Resume that game** and phones
reconnect by themselves. Players who refresh or lose signal rejoin automatically too.

## Putting it on GitHub Pages

1. Create a new repository on GitHub (for example `animal-anatomy-quiz`). It must be public
   for free GitHub Pages.
2. On the repository page, click **Add file → Upload files** and drag in everything from this
   folder (including the `images` and `vendor` folders). Click **Commit changes**.
3. Go to **Settings → Pages**. Under **Build and deployment**, set Source to
   **Deploy from a branch**, choose the `main` branch and the `/ (root)` folder, and save.
4. After a minute or two the site is live at `https://<your-username>.github.io/<repo-name>/`.

## Changing questions or answer spots

- Questions, fun facts and photo credits are in `questions.js`.
- To move an answer spot, open the site with `?edit` on the end of the address
  (for example `https://<your-username>.github.io/<repo-name>/?edit`), click the right place on
  each photo, then copy the numbers into the matching `answer: { x: ..., y: ... }` in
  `questions.js`.

## How scoring works

Distance is measured as a fraction of the photo's diagonal, so tall and wide photos are fair.
Within 1.5% of the right spot you get the full 1000 points. After that points fall off steeply
on a bell curve: roughly 870 at 3% of the diagonal away, 570 at 4.5%, 280 at 6%, 80 at 8%, and
zero beyond about 11%. So you need to be on the right part of the animal to score well. To make
one question more or less forgiving, add `tolerance: 1.5` (or `0.7`) to it in `questions.js`. The closest guess each round gets a 🎯.

## Credits

Photos come from Wikimedia Commons under the licences shown under each photo in the game.
Live connections use [PeerJS](https://peerjs.com/) (MIT licence) and its free public
connection broker; QR codes use [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT licence).
