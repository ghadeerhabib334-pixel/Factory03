# ChocoSort: wall-mounted packing cell

**A 3D simulation of a compact packing cell with one wall-mounted robot arm.** It fills chocolate boxes in three sizes and is operated from a touchscreen HMI inside the scene.

### [▶ Launch the live demo](https://ghadeerhabib334-pixel.github.io/Factory03/)

![Wall-mounted arm filling a 5×5 box](docs/images/demo.gif)

| Touchscreen HMI | Box close-up |
| --- | --- |
| ![HMI](docs/images/hmi.jpg) | ![Box close-up](docs/images/box.jpg) |
| **Event sequence** | **Pattern editor** |
| ![Sequence panel](docs/images/sequence.jpg) | ![Pattern editor](docs/images/pattern.jpg) |

## Purpose

This is the second design of the cell in [Factory02](https://github.com/ghadeerhabib334-pixel/Factory02). It asks what changes when two arms become one: a smaller table and no arm-to-arm conflicts, in exchange for longer cycles.

| | Factory02 | Factory03 |
| --- | --- | --- |
| Arms | 2, on table rails | 1, on a wall rail |
| Table | 2060 × 1000 mm | 1980 × 840 mm |
| Box sizes | 3×3 | 2×2, 3×3, 5×5 |
| Tray size | 250 × 620 mm | 400 × 800 mm |
| Operator controls | Button console | Touchscreen HMI |
| Mean 3×3 cycle | 9.7 s | 11.6 s |

## Results

Simulated time to fill one box, over 200 random patterns per size:

| Box | Pieces | Mean | Range |
| --- | --- | --- | --- |
| 2×2 | 4 | 5.3 s | 4.4 to 6.1 s |
| 3×3 | 9 | 11.6 s | 9.9 to 13.3 s |
| 5×5 | 25 | 31.8 s | 29.9 to 34.4 s |

All **53 automated tests** pass (27 December 2026). They cover reach, pick-and-place order, box handling and pattern storage.

## Features

- One biglide arm that reaches all four trays and every box slot
- Three box sizes, with pushers and barriers that adapt to each
- Live HMI with tray stock, arm telemetry, active pattern and controls
- Automatic box ejection, conveyor queue and refill from an under-table store
- Auto and manual modes, E-Stop, and a pause when the conveyor is full
- Box pattern editor, scrubbable timeline and first-person view

## How it works

```mermaid
flowchart LR
    A[Pattern and box size] --> B[Scheduler]
    T[Random tray contents] --> B
    B --> K[Inverse kinematics]
    K --> L[Timeline]
    L --> V[3D scene]
    L --> H[Touchscreen HMI]
    H -->|start, stop, replace, mode| V
```

When a box is full, the cell swaps it in five steps:

```mermaid
flowchart LR
    1[Lower barrier] --> 2[Push box to conveyor] --> 3[Retract pusher] --> 4[Lift empty box] --> 5[Raise barrier and clamp]
```

## Run locally

Requires Node.js 18 or newer. There is nothing to install.

```bash
npm start     # then open http://localhost:8080
npm test
```

On Windows you can double-click `run.bat`.

**Shortcuts:** `Space` play or pause, `V` human view, `E` interact, `Esc` leave human view.

## Project structure

```text
js/config.js          Dimensions, box formats and motion limits
js/sequencer.js       Scheduling and timeline
js/kinematics.js      Forward and inverse kinematics
js/box-handling*.js   Box swap, conveyor and refill
js/scene.js, robot.js, industrial.js, factory-env.js   3D scene and HMI
pattern.html          Box pattern editor
tests/                Automated tests
```

## Built with

JavaScript (ES modules), Three.js, Node.js test runner

## Limits

Times come from an idealised motion model, not from real hardware.
