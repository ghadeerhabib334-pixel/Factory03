// All dimensions in millimetres, times in seconds.
// Plan coordinates: x = along the table (left -> right), y = across the table
// (positive = "top" of the sketch / back of the table), h = height above table top.

export const COLORS = ['red', 'blue', 'green', 'purple'];

export const COLOR_HEX = {
  red: 0xe0524f,
  blue: 0x4f8fe0,
  green: 0x56b85a,
  purple: 0x9a62c9,
};

// Minimal compact table fitting 4 trays (400x800 mm), 300 mm middle space & 20 mm outer tray gaps
export const TABLE = { length: 1980, width: 840, thickness: 40, legHeight: 760 };

// Chocolate (round praline)
export const CHOC = { diameter: 28, height: 14 };

// Feeder trays: 40 x 80 cm (400 x 800 mm), 30 cm (300 mm) middle space between inner trays
export const TRAY = {
  sizeX: 400, sizeY: 800, wall: 20, floor: 5,
  margin: 26,     // minimum distance from tray outer edge to chocolate centre
  minGap: 34,     // minimum centre-to-centre distance between chocolates (diameter 28 + 6 mm gap)
};
export const TRAY_X = { red: -770, blue: -350, green: 350, purple: 770 };
export const TRAY_COUNT = { min: 40, max: 55 };
export const MAX_PIECES_PER_TRAY = TRAY_COUNT.max;

// Selectable physical box formats (all centered at (0, 0) in the 30 cm middle space):
// 2x2 = 11x11 cm (4 pcs), 3x3 = 14x14 cm (9 pcs), 5x5 = 20x20 cm (25 pcs)
export const BOX_FORMATS = {
  2: { grid: 2, size: 110, pitch: 46, aperture: 122, barrierY: -67,  barrierWidth: 94,  label: '2×2 (11×11 cm)' },
  3: { grid: 3, size: 140, pitch: 42, aperture: 152, barrierY: -82,  barrierWidth: 124, label: '3×3 (14×14 cm)' },
  5: { grid: 5, size: 200, pitch: 37, aperture: 212, barrierY: -114, barrierWidth: 164, label: '5×5 (20×20 cm)' },
};
export const VALID_BOX_GRIDS = [2, 3, 5];

// Default active box (5x5, 20 x 20 cm = 200 x 200 mm)
export const BOX = { grid: 5, pitch: 37, size: 200, wall: 25, floor: 5, center: { x: 0, y: 0 } };
export function boxSpec(grid = BOX.grid) {
  return { ...BOX, ...(BOX_FORMATS[grid] || BOX_FORMATS[BOX.grid]) };
}
// Only one tool may be inside this circle at any time (box mutex).
export const BOX_ZONE_RADIUS = 150;

// Output conveyor belt along the front of the compact table (operator collects boxes manually)
export const CONVEYOR = {
  y: -575,          // plan y (directly in front of table front edge at -420)
  xMin: -720,       // left (operator collection / discharge) end
  xMax: 300,        // right (infeed) end
  width: 250,       // belt + frame depth along Y (fits 200x200 mm box)
  beltSpeed: 220,   // mm/s belt transport speed
  pitchX: 235,      // spacing between queued 200 mm boxes on the conveyor
  slot0X: -560,     // frontmost operator collection slot
  maxBeforePause: 3,// machine auto-pauses when > 3 boxes are on the conveyor
};

// Alias kept for compatibility with HMI positioning
export const SHELF = {
  maxVisible: 5,
  y: CONVEYOR.y,
  pitchX: CONVEYOR.pitchX,
};

// Under-table empty box magazine & vertical push-up lifter
export const BOX_STORE = {
  capacity: 8,        // max spare empty 5x5 boxes stacked under the table
  aperture: 212,      // square tabletop opening (mm) around the 200x200 box
  stackPitch: 28,     // vertical pitch per stacked box (25 mm wall + 3 mm clearance)
  stagingTopH: -44,   // height of topmost stored box's top edge at rest (4 mm under tabletop bottom)
  lifterBaseH: -760,  // floor level (matches -TABLE.legHeight)
  lifterBodyH: 390,   // pneumatic lift cylinder barrel height
};

// Tabletop back pusher cylinder (CYL-1) & under-table vertical Z-stroke barrier cylinder (CYL-2)
export const BOX_CLAMP = {
  jawHeight: 22,      // jaw & barrier height (mm), sits at h = 2..24 mm (below TOOL.cupUp = 79 mm)
  jawThick: 10,       // U-jaw backplate & arm thickness
  jawArmLen: 42,      // inward return arm length on CYL-1
  backHomeY: 145,     // retracted position of back jaw face (clear of aperture y = +106)
  backBodyStartY: 165,// front face of back cylinder fixed barrel
  backBodyEndY: 405,  // rear face of back cylinder fixed barrel (fits inside compact table y = +420)
  barrierY: -114,     // plan Y center of under-table CYL-2 stop bar (just in front of box front y = -100 & aperture -106)
  barrierWidth: 164,  // width of horizontal stop bar along X (mm)
  barrierHeight: 22,  // stop bar vertical height (mm)
  barrierThick: 12,   // stop bar thickness along Y (mm)
  barrierClosedH: 13, // raised Z-center height when blocking box (top at +24 mm above table)
  barrierOpenH: -15,  // retracted Z-center height below tabletop surface (top at -4 mm, clear for ejection)
  barrierBodyLen: 155,// vertical cylinder barrel length mounted underneath tabletop
  frontRaiseH: 13,    // back jaw center height above tabletop
  swapDuration: 3.0,  // total pneumatic swap duration (s)
  refillLiftDuration: 1.1, // push-up + clamp duration when refilling an empty table
};

// Pneumatic tool
export const TOOL = {
  cupDown: BOX.floor + CHOC.height,    // cup bottom height when Z is extended (touching a chocolate)
  stroke: 60,                          // Z stroke
  bodyBottom: 140,                     // cylinder body bottom height
  columnRadius: 18,                    // used for collision checks
};
TOOL.cupUp = TOOL.cupDown + TOOL.stroke;

export const LINK_LENGTH = 890;
export const RAIL_HALF_LENGTH = 1920;  // wall-mounted rail spanning full compact table + 40x80 trays
export const CARRIAGE_LIMIT = 1880;
export const MIN_SPREAD = 120;         // min distance between the two carriages of a robot (singularity guard)
export const WALL_Y = 495;             // plan Y of the back mounting wall directly behind compact table (y = +420)

// Single wall-mounted biglide arm (R1):
// Linear rail & servo axes are fixed directly to the back wall (WALL_Y = 495);
// the compact table sits underneath it and R1 reaches all 4 trays (40x80 cm) + central 5x5 box (20x20 cm).
export const ROBOTS = [
  { id: 'R1', name: 'Robot 1 (wall-mounted)', accent: 0x56b85a, homeX: -600, railY: 415, h: 310, side: 'top', rail: 'wall',
    quadrant: { xMin: -980, xMax: 980, yMin: -400, yMax: 400 }, colors: ['red', 'blue', 'green', 'purple'], ySign: 0,
    wait: { x: 0, y: 205 }, park: { x: 0, y: 270 } },
];

export const MOTION = {
  vmax: 2200,     // mm/s tool-tip speed in XY
  accel: 14000,   // mm/s^2
  zTime: 0.10,    // Z cylinder stroke time (each way)
  vacTime: 0.07,  // vacuum build-up until B1 (vacuum switch) confirms grip
  blowTime: 0.05, // blow-off pulse
  settle: 0.02,   // short settle before Z down
};

export const STORAGE_KEY = 'chocoPattern';
