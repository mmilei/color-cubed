# Color³

A tilt-controlled arcade game for phones, built with three.js. It is the 3D remake of
[Color²](https://gamejolt.com/games/color-squared/16026), a small Java game from 2013: the same
rules, now inside a box you hold in your hand.

## How to play

- Hold the phone flat. Tilt it and the cube slides that way; it only rests when the phone is level.
- Eat the things. A new one appears when the countdown on the floor hits zero, a little faster each time.
- Five things alive at once and you lose.
- Eating quickly builds a combo worth up to +5 per thing. The cube shrinks as it eats.
- Every 8 things a power-up appears for 7 seconds:

| Power-up | Effect |
|----------|--------|
| Bomb | Kills every thing and scores one point each |
| Slow | Things and the countdown slow down for 5 seconds |
| Magnet | Things fly to the cube for 5 seconds |
| Big | The cube grows back past its starting size |

The two colors drift at random for the whole game, as in the original. One is the box, the other
is the neon that lights it.

On a computer the mouse position or the arrow keys stand in for the tilt.

## Run it

No build step. Serve the folder over HTTP and open it:

```
python -m http.server 8000
```

Phones only expose the gyroscope on HTTPS pages, and iOS asks for permission on the first tap.
Add `?mute` to the URL to start silent.

## Code

- `src/main.js`: game, rendering and input. Tuning constants are at the top.
- `src/audio.js`: music and effects, synthesized with the Web Audio API (no audio files).
- `vendor/`: three.js r187 (MIT, see `vendor/THREE-LICENSE`).
