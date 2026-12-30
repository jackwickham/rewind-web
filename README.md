# Rewind

First-person browser puzzle prototype. Use Node 24 and npm. Run `npm ci` after cloning,
then `npm run dev`. Use `npm test` for the simulation tests and `npm run build` to
type-check and build the static site in dist/. Serve at the root of a web origin.

Choose a chamber or the sandbox on the start screen, then click Enter to capture
the mouse. Escape pauses and restores the selector. Choosing a room restarts it.
X resets only the current room. Falling into a pit also resets that room.

## Chambers

Fields detect cube centres anywhere in the marked volume. Match the particles
to the coloured dots beside each mechanism and lift arrow.

- 01 Recall introduces carrying, impulse and rewind. The violet field extends both bridges,
  raises the central barrier and powers the exit.
- 02 Out of Sync adds right-click freeze. The violet entrance field controls the barrier
  and the shelf in the shaft. The lower amber field also raises the barrier.
  Freeze a cube in that field and rewind the
  other cube into the entrance field. Once the shelf retracts, board the glass lift.
  Hold Q and right-click through the viewing pane to thaw the cube. Its return
  through the upper blue field powers the lift and opens the raised exit. The
  signal stays active if you miss the lift. The central divider blocks shots.
- Entering an airlock closes the door and burns away remaining cubes. Walk through
  the airlock as the opposite doors slide apart. The next room shares the
  physics world and starts a fresh rewind history.

The sandbox exposes all abilities, including R for conversion and B for the
manual barrier. Use WASD, mouse look and Space to move.
E picks up or drops a cube. Carry the shimmering cube across the room, drop it,
and hold Q to watch it return. Press E while aiming at it during rewind to intercept
it. Drop it and press Q again to continue. X resets the room. Escape pauses.

## Sound

Press M during play to mute or restore effects. Escape suspends audio along
with the simulation. The game synthesizes effects locally using Web Audio.
Listen for matching pitches at a sensor and its mechanisms. The blue field
chimes when the rewinding cube powers the exit. A forward drop stays silent
at that field. The barrier buzz fades out four metres from its nearest point.

## Energy emitter

With empty hands, aim at either cube. Left click gives it a single push through
its centre along the sight line. Right click freezes it in place or releases it
with its previous velocity. Both reach the first solid hit at any distance.
Blue cubes with pause marks stay fixed through rewind. Their own clocks stop
until release. A thawed cube can rewind its remaining history even when the
room clock has reached zero. Frozen cubes cannot be carried or pushed. The emitter does
not affect the lift or cubes currently travelling backwards.

Try pushing the shimmering cube past the grey one. Put the grey cube in
the return path, freeze it and hold Q. When the obstruction turns coral,
right click it again to let rewind continue.

## Structure

- src/chambers.ts defines room geometry, signals, bridge movement and exit logic.
- src/chamberView.ts draws the chambers and updates the indicators.
- src/main.ts handles pointer lock, input and a fixed 60 Hz simulation loop.
- src/simulation.ts owns Rapier, room dimensions and the timeline. Rewind steps
  back three ticks at a time. Rewinding bodies become kinematic to interact with
  the present. On release they regain their recorded velocities. Future frames
  are discarded. No time cap is applied, so memory grows with active history.
- src/view.ts draws the room and animates the iridescent material independently
  of the simulation. All visuals are procedural.

## Sandbox moving platform and conversion

Jump onto the iridescent platform on the left to ride up to the ledge.
Its round trip takes ten seconds, including a pause at each end. Q reverses
the platform along with the cubes. Release Q to travel forward again.

Pick up the grey cube with E and press R. Its surface changes over 1.35 seconds.
Recording starts immediately. Move it, drop it and hold Q. The colour recedes as you rewind
the conversion. At the conversion pose the cube turns grey and resumes ordinary
physics, even while Q stays down. Pick it up and press R to convert it again.
The platform is already rewindable and cannot be picked up.

## Sandbox barrier experiment

Carry the shimmering cube across the slot towards the 01 sign. Drop it and
back up across the slot. Press B to raise a fixed barrier, then hold Q. When
the barrier turns coral, the timeline has reached the last safe sample. Press
B again while holding Q to continue. The barrier waits for the opening to clear
before appearing. Either cube inside the violet field also holds the barrier up,
independently of B. The player does not activate the field.

## Causality rules for new levels

The checks in src/causality.ts apply to every enabled solid collider in the
Rapier world. Fixed colliders, frozen cubes and kinematic bodies outside the
timeline block rewind. Dynamic bodies can be pushed. Mark triggers as sensors
so they do not obstruct playback. Moving platforms also pause in forward time
when obstructed, and record those pauses for rewind.

Register each additional rewind mover as a Track with its body and a pose
function in Simulation.rewindTimeline. Each mover currently uses one collider
centred on the body. Check the entire group before committing the next tick.
Recorded contact depths allow normal landing compression. A changed obstacle
or incompatible pair of poses stops the group at the last safe tick.

All three intermediate ticks are checked at 3× playback. Translations over
10 cm also get shape casts against solids in both directions. Rotations and
track-to-track contacts are sampled at 60 Hz. Test thin spinning obstacles
and unusually fast crossings separately when designing new mechanics.

## Container deployment

Build and run locally from the repository root.

```sh
docker build -t rewind .
docker run --rm -p 127.0.0.1:8080:8080 rewind
```

Open http://localhost:8080/. The build runs the simulation tests and compiles
the game with Node 24. Unprivileged Nginx serves the static output on **HTTP
port 8080**. Put the container on Traefik's network and route the host root
to port 8080. Traefik handles TLS. No host port mapping is needed on the
shared network. For an explicit Docker provider port, use the label
`traefik.http.services.rewind.loadbalancer.server.port=8080`.

GitHub Actions builds on pull requests. Pushes to `main` also publish
Linux AMD64 and ARM64 images to GitHub Container Registry with the
repository's built-in `GITHUB_TOKEN` and `packages: write` permission.

- `ghcr.io/<owner>/<repository>:latest` follows main.
- `ghcr.io/<owner>/<repository>:sha-<full-commit-sha>` selects a specific build.

Use lowercase names. For a private package, authenticate the deployment
host to ghcr.io with read access to the package before pulling.
