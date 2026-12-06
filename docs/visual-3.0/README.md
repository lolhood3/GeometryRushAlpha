# Visual direction study

Pictures for `docs/VISUAL-3.0.md`. Start with `comparison.jpg`, or open
`index.html` (with the dev server running: `/docs/visual-3.0/index.html`).

| File | What it is |
|---|---|
| `v26-<track>.jpg` | **The game**, 2.6.0 (commit `2ce61f8`). |
| `current-<track>.jpg` | **The game**, the 3.0 branch after M1–M4 (commit `563fd7b`). |
| `intended-<track>.jpg` | **A mock-up**: the same moment, drawn as proposed. |
| `arc-<track>-8/55/100.jpg` | **Mock-ups**: that moment as the place would stand in the first bars, at the first drop, in the last bars. |
| `intended-eclipse.jpg` | **A mock-up** of Eclipse's place alone. It has no level, so nothing of the game is in it. |
| `comparison.jpg`, `arcs.jpg` | The above on one sheet each. |
| `built-genesis.jpg` | **The game** with Genesis's scene built, in play at the same moment, beside 2.6.0, the branch before scenes and the mock-up. |
| `built-genesis-arc.jpg` | **The game**: Genesis's scene at four moments of its song (the look room's run), then at Medium and at Low. |
| `mockup.js` | The script that draws the mock-ups, with the browser's 2D canvas. Not the game's renderer, not fast, not measured. |
| `mockup.html` | One mock-up, full size: `mockup.html?track=apex&k=0.55&move=1` (`k`: how far through the song; `move`: sway the camera). |
| `states.js` | What was on screen when each `current-` picture was taken: camera, palette, player, objects. The mock-ups draw from it. |

How the game's pictures were taken: headless Chromium with the software
renderer, 1366 × 768, High quality, the stored reference run played to nine
beats into the first drop, the game paused and the pause dialog hidden. The
capture scripts were tools of the session and are not in the repository.

Nothing here is used by the game or by the build.
