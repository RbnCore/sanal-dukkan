/*
 * THE ONLY FILE TO EDIT. app.js reads this and draws it.
 *
 * Units: metres. Plan view as drawn by the owner:
 *   x grows to the right, y grows downwards, origin = top-left inner corner.
 *   "left wall" = x 0, "right wall" = x WIDTH, "top wall" = y 0, "bottom wall" = y LENGTH.
 *
 * Objects (fixtures and items):
 *   x, y       centre of the footprint in the plan
 *   elevation  height of the underside above the floor (default 0)
 *   w, d, h    width, depth, height before rotation
 *   rotation   degrees clockwise in the plan. 0 = front faces down, so:
 *              back against top wall 0, right wall 90, bottom wall 180, left wall 270
 *   estimated  true = guessed, not measured
 *
 * walkThrough: true = does not block walking (flat things on a wall).
 * mountedOn: id of an earlier item this one is fixed inside or under (no overlap warning).
 * cornice: foam moulding where walls meet the ceiling; path = closed list of [x, y] wall
 *   corners, clockwise in the plan; size = its height and how far it sticks out.
 * cable-duct: no x/y/w/d/h but points = [x, y, height] along its centre line, straight runs.
 *   width, depth (default 0.04 × 0.02), compartments: 2 = a dividing wall inside.
 *   open = [{ from, to }] metres along the duct without cover (left or right wall runs);
 *   inlets = [{ at, width }] gaps where another duct comes in;
 *   cables = [{ color, stripe, offset, diameter, label, tag, lead, join }].
 * curtain: two cloth panels on a rail; w along the wall, from elevation up to elevation + h.
 *   The "Perde" button (key P) opens and closes it; closed, it also shuts the sunlight out.
 * sizeKnown: true on an estimated item = its size is measured, only its place is not.
 * washbasin / toilet / shower: bathroom fittings; back of washbasin and toilet = their -z side.
 *   The shower runs from wall to wall: w = depth from its back wall (+x), d = length; the only
 *   glass is the front (-x), one fixed pane and one sliding door.
 * zone wallTile = { height, w, h } tiles the room's inner wall faces; floorTile = floor tile size;
 *   ceiling = suspended slat ceiling of this room only: { label, height, color, slat (width),
 *   along: 'x' | 'y' (direction of the slats), spotColor, spots: [{ x, y }] (recessed) }.
 * cork-board: framed cork board on a wall with a few blank notes; h = height, elevation = underside.
 * router: wireless router flat on a wall with antennas; its cables come from the duct under it.
 * wall-socket: single surface socket; adapter: true = a small black power adapter plugged in.
 * pegboard: printed wall tiles. tile = tile size (columns and rows follow from w and h),
 *   cutouts = [{ x, height, w, h }] openings (centre x, underside), accessories =
 *   [{ type, x (plan), height, color, tool }]: 'screwdriver-rack' (height = the rack),
 *   'sign-letters' (raised letters; text, x = middle, height = their underside, size = letter
 *   height, depth = thickness, colors = one per letter; only R b n 3 d are drawn),
 *   'bin' (height = its underside), 'hook' (height = the peg; tool: 'pliers', 'cutter', 'scraper').
 * table-skirting: upstand where a table top meets the wall; notches = [{ x, w }] gaps in plan x.
 * power-strip: six sockets on a wall; socket = { x, height } of its own wall outlet,
 *   switch: true adds a rocker switch.
 * Item types: column (structural pillar), fuse-box (electrical panel), shelf, table, printer, cabinet, chair, gaming-chair, sign, box,
 *             monitor (mount: 'stand' or 'wall'), pc (open: true shows the inside,
 *             lying: true lays it on its side), keyboard (with mouse), mat.
 * quiet: true hides the name of a small object until the camera is close.
 * Optional fields of a shelf: shelves (number of boards, default 4),
 *   contents: 'spools-and-boxes' (filament spools above, part boxes below; default empty).
 * wall-shelf: one board on L brackets; elevation = underside of the board, h = its thickness,
 *   keepClear = { id, gap }: warn if that earlier item is closer than gap metres in the plan,
 *   brackets = bracket positions in metres from the left end, bracketDrop = how far they hang.
 *   led (optional, no light without it) = strip under the front edge: color, brightness,
 *   reach (how far down it shines), spread (how far sideways), downTo (lowest lit height).
 *   contents (optional list) = things shown on it: { type, x (centre, metres from the left
 *   end), z (towards the front), angle (degrees), color, shape }. Types: 'gpu-box',
 *   'motherboard-box', 'spool', 'printed-model' (shape: 'vase', 'gem', 'knot', 'tower').
 * Kitchen fixtures: 'kitchen' (base units, worktop, sink, tiles; backsplash = tile height)
 *   and 'upper-cabinets'. modules = unit widths from left to right as seen from the front,
 *   front: 'door', 'double' or 'drawers'.
 * Example (2 m shelf on the left wall):
 *   { id: 'shelf-1', type: 'shelf', label: 'Raf', x: 0.20, y: 2.50,
 *     w: 2.00, d: 0.40, h: 1.80, rotation: 270, estimated: true }
 *
 * Optional fields of a table (every section gets the same frame):
 *   sections      number of bolted parts side by side (default 1)
 *   legs          leg positions along a section, 0 = left end, 1 = right end (front and back)
 *   crossRails    front-to-back rails under the top, same 0..1 positions
 *   sideRails     'ends' = low rail on the two outer ends of the whole table
 *   backRail      true = low lengthwise rail at the back
 *   lowRail       height of those low rails above the floor
 *   profile       size of the square steel profile
 *   topThickness  thickness of the table top
 *   frameInset    { left, back } = how far the steel frame stays in from those edges
 */
window.LAYOUT = (function () {
  'use strict';

  var TABLE_LENGTH = 4.68;   // given by the owner
  // Pillar in the top left corner. The table starts at its face and ends at the right wall.
  var COLUMN_W = 0.05;       // how far it sticks out from the left wall (owner: "about 5 cm")
  var COLUMN_D = 0.48;       // comes forward up to the cable duct beside the table (estimated)
  // The owner first gave the width as 4.70, but pillar + table is 4.73: to be measured.
  var WIDTH = COLUMN_W + TABLE_LENGTH;
  var LENGTH = 7.00;         // estimated from the drawing
  var HEIGHT = 2.80;         // estimated
  var OUTER_WALL = 0.20;     // estimated
  var INNER_WALL = 0.10;     // estimated

  var BATH_X = 2.05;         // outer face of the bathroom's left wall
  var BATH_Y = 5.00;         // outer face of the bathroom's top wall
  var WINDOW_START = 2.30;
  var WINDOW_END = 4.30;
  var WINDOW_SILL = 1.00;
  var WINDOW_HEIGHT = 1.30;
  var COUNTER_HEIGHT = 0.90;
  // Black curtain over the window. It ends where the kitchen worktop starts.
  var CURTAIN_START = WINDOW_START - 0.10;
  var CURTAIN_END = WINDOW_END;
  var CURTAIN_BOTTOM = WINDOW_SILL - 0.09;
  var CURTAIN_ROD = WINDOW_SILL + WINDOW_HEIGHT + 0.12;
  var ENTRY_CENTER = 1.00;   // side confirmed by the owner, exact position estimated
  var ENTRY_WIDTH = 1.00;

  // Bathroom inside faces and fittings. Seen from the door (looking +x): washbasin and toilet on
  // the left (top wall), shower opposite in the right wall's lower corner. Sizes are estimated.
  var BATH_IN_X = BATH_X + INNER_WALL;
  var BATH_IN_Y = BATH_Y + INNER_WALL;
  var BASIN_W = 0.50, BASIN_D = 0.42, BASIN_X = BATH_IN_X + 0.40;
  var TOILET_W = 0.37, TOILET_D = 0.65, TOILET_X = BATH_IN_X + 1.15;
  var SHOWER_DEPTH = 0.90;                       // wall to wall along the wall opposite the door
  var BATH_CEILING_HEIGHT = 2.50;                // suspended ceiling, underside (estimated)
  var BATH_SPOTS = [
    { x: (BASIN_X + TOILET_X) / 2, y: BATH_IN_Y + 0.90 },        // in front of basin and toilet
    { x: WIDTH - SHOWER_DEPTH / 2, y: BATH_IN_Y + 0.95 }         // shower side
  ];

  // Upper kitchen units: same modules as the base units so the doors line up.
  var UPPER_DEPTH = 0.35;
  var UPPER_HEIGHT = 0.70;
  var UPPER_BOTTOM = 1.45;
  var KITCHEN_MODULES = [
    { width: 0.475, front: 'door' },
    { width: 0.80, front: 'double' },    // under the sink
    { width: 0.70, front: 'drawers' },
    { width: 0.675, front: 'door' }
  ];

  // Fuse box on the left wall, just inside the entrance. Position and sizes are estimated.
  var FUSE_Y = 6.30;         // centre, measured from the top wall
  var FUSE_BOTTOM = 1.75;    // underside above the floor
  var FUSE_W = 0.35;
  var FUSE_H = 0.45;
  var FUSE_D = 0.10;         // how far it sticks out from the wall

  // Router on the left wall, just above the fuse box and to the table side of its duct. A short
  // duct runs under it from the fuse box's duct to a single surface socket, so no cable hangs.
  var BRANCH_HEIGHT = FUSE_BOTTOM + FUSE_H + 0.04;      // centre of the short duct
  var BRANCH_WIDTH = 0.04;
  var ROUTER_Y = FUSE_Y - 0.20;                         // centre from the top wall
  var ROUTER_W = 0.26;
  var ROUTER_H = 0.14;
  var ROUTER_D = 0.04;
  var ROUTER_BOTTOM = BRANCH_HEIGHT + BRANCH_WIDTH / 2; // sits on the short duct
  var SOCKET_Y = FUSE_Y - 0.44;                         // the router's own socket
  var SOCKET_SIZE = 0.07;

  // Power: a new line from the fuse box to three separate wall outlets under and above
  // the table, each feeding one 6-way strip. All positions are estimated.
  var CORNICE_SIZE = 0.08;     // foam cornice under the ceiling: height and depth (estimated)
  // run along the left wall: the 4 cm duct sits right under the cornice
  var DUCT_HIGH = HEIGHT - CORNICE_SIZE - 0.02;
  var DUCT_LOW = 0.55;         // run along the top wall, under the table
  var DUCT_GAP_Y = COLUMN_D + 0.02;   // comes down flush against the pillar, in the table's wall gap
  var TEST_OUTLET_X = 2.58;    // comes up behind the table for the test corner
  var STRIP_LOW = 0.59;        // underside of the two strips under the table
  var STRIP_TEST = 0.92;       // underside of the strip above the table
  var OUTLET_TEST = 0.95;      // centre height of the outlet above the table
  var DUCT_POINTS = [
    [0.01, FUSE_Y, FUSE_BOTTOM + FUSE_H],
    [0.01, FUSE_Y, DUCT_HIGH],
    [0.01, DUCT_GAP_Y, DUCT_HIGH],
    [0.01, DUCT_GAP_Y, DUCT_LOW],
    [0.01, COLUMN_D + 0.01, DUCT_LOW],              // round the pillar
    [COLUMN_W + 0.01, COLUMN_D + 0.01, DUCT_LOW],
    [COLUMN_W + 0.01, 0.01, DUCT_LOW],
    [TEST_OUTLET_X, 0.01, DUCT_LOW],
    [TEST_OUTLET_X, 0.01, OUTLET_TEST - 0.04]
  ];

  var BRANCH_END = SOCKET_Y + SOCKET_SIZE / 2 + 0.001;
  var BRANCH_POINTS = [[0.0075, FUSE_Y - 0.02, BRANCH_HEIGHT], [0.0075, BRANCH_END, BRANCH_HEIGHT]];
  // The fuse box duct is left without its cover from the box up, round the corner and 0.60 m
  // on towards the table, so that the cables show. Distances are metres along the duct.
  var DUCT_UP = DUCT_HIGH - (FUSE_BOTTOM + FUSE_H);
  var DUCT_OPEN = [{ from: 0, to: DUCT_UP + 0.60 }];

  // Cables in the open ducts. offset = across the fuse box duct from its divider (+ power side,
  // - network side, towards the table). lead = corner points [x, y, height, bend radius] run
  // before the duct part; join = where the cable then follows the fuse box duct (no join = it
  // ends with the lead). Diameters are slightly larger than real so the wires can be told apart.
  function wireX(diameter) { return 0.0016 + diameter / 2; }   // lying on the duct's base
  function tap(color, offset, across, bend, extra) {   // power for the router's socket
    var x = wireX(0.0044), front = x + 0.0048, z = FUSE_Y + offset, from = BRANCH_HEIGHT - 0.036;
    return Object.assign({ color: color, offset: offset, diameter: 0.0044, lead: [
      [x, z, from], [front, z, from + 0.01, 0.006], [front, z, BRANCH_HEIGHT + across, bend],
      [front, BRANCH_END - 0.012, BRANCH_HEIGHT + across]] }, extra);
  }
  function net(color, offset, across, routerY, bendDown, bendUp) {   // Cat6 from the router
    var x = wireX(0.0064), h = BRANCH_HEIGHT + across;
    return { color: color, offset: offset, diameter: 0.0064,
      lead: [[x, routerY, ROUTER_BOTTOM + 0.012], [x, routerY, h, bendDown],
        [x, FUSE_Y + offset, h, bendUp]],
      join: h - (FUSE_BOTTOM + FUSE_H) + 0.04 };
  }
  var FEED_X = wireX(0.003), FEED_Y = ROUTER_Y - 0.08;
  var DUCT_CABLES = [
    { label: 'Faz (kahverengi)', color: '#8a4418', offset: 0.0143, diameter: 0.0044,
      tag: [0.03, FUSE_Y + 0.07, 2.58] },
    { label: 'Nötr (mavi)', color: '#1565d8', offset: 0.0095, diameter: 0.0044,
      tag: [0.03, FUSE_Y + 0.07, 2.49] },
    { label: 'Toprak (sarı-yeşil)', color: '#f6d40f', stripe: '#1f9a3a', offset: 0.0047, diameter: 0.0044,
      tag: [0.03, FUSE_Y + 0.07, 2.40] },
    tap('#8a4418', 0.0143, -0.0047, 0.018, { label: 'Priz – router', tag: [0.04, SOCKET_Y - 0.02, 2.31] }),
    tap('#1565d8', 0.0095, -0.0095, 0.014),
    tap('#f6d40f', 0.0047, -0.0143, 0.01, { stripe: '#1f9a3a' }),
    Object.assign(net('#f4791f', -0.0059, 0.0082, ROUTER_Y + 0.02, 0.022, 0.02),
      { label: 'İnternet – Cat6 (2 adet)', tag: [0.03, ROUTER_Y - 0.40, 2.62] }),
    net('#10b4b0', -0.013, 0.0152, ROUTER_Y + 0.036, 0.012, 0.012),
    // the adapter's low-voltage lead: a short taut run into the duct, then up into the router
    { label: 'Router beslemesi', color: '#141619', offset: 0, diameter: 0.003,
      tag: [0.04, FUSE_Y - 0.33, 2.17],
      lead: [[0.034, SOCKET_Y + 0.022, BRANCH_HEIGHT + 0.003],
        [FEED_X, BRANCH_END + 0.008, BRANCH_HEIGHT + 0.003, 0.008],
        [FEED_X, FEED_Y, BRANCH_HEIGHT + 0.003, 0.012], [FEED_X, FEED_Y, ROUTER_BOTTOM + 0.012]] }
  ];

  var TEST_MONITOR = { id: 'test-monitor', type: 'monitor', mount: 'wall', label: 'Test monitörü',
    x: 3.95, y: 0.03, elevation: 1.20, w: 0.61, d: 0.06, h: 0.36, estimated: true };

  // 3D printed pegboard on the wall behind the table. The printer model is not known yet:
  // change TILE to its printable size and the number of tiles follows.
  var TILE = 0.20;
  var PEG_LEFT = 0.09;       // left edge, plan x
  var PEG_RIGHT = 4.69;
  var PEG_BOTTOM = 1.00;     // above the test strip
  var PEG_TOP = 2.00;        // below the shelf brackets (they reach down to about 2.09)
  var PEG_COLUMNS = Math.floor((PEG_RIGHT - PEG_LEFT) / TILE + 1e-6);
  var PEG_ROWS = Math.floor((PEG_TOP - PEG_BOTTOM) / TILE + 1e-6);

  // Air conditioner on the right wall (rotation 90: its front faces left).
  // AC_FROM_TOP_WALL is an estimate, still to be measured: change only this number.
  // It has to leave room for the wall shelf, which runs behind the unit up to the top wall.
  var AC_FROM_TOP_WALL = 0.35;   // distance from the top wall to the near end of the unit
  var AC_LENGTH = 0.90;
  var AC = { id: 'ac', type: 'ac', label: 'Klima', x: WIDTH - 0.11, y: AC_FROM_TOP_WALL + AC_LENGTH / 2,
    elevation: 2.28, w: AC_LENGTH, d: 0.22, h: 0.30, rotation: 90, estimated: true };

  var SHELF_TOP = AC.elevation;  // top face level with the underside of the air conditioner
  var SHELF_THICK = 0.03;

  // Work table: length (above), depth and height come from the owner.
  var TABLE_DEPTH = 0.75;
  var TABLE_HEIGHT = 0.75;
  var MAT = 0.006;           // thickness of the antistatic mat
  // 3D printers: first one's centre, shared size, free space between them (bed travel and hands).
  var PRINTER_X = 0.35, PRINTER_Y = 0.36, PRINTER_W = 0.40, PRINTER_D = 0.40, PRINTER_H = 0.46;
  var PRINTER_GAP = 0.18;
  var DESK_X = 2.02;         // monitor, keyboard and chair stand in one line
  var DESK_MONITOR_H = 0.43; // with its stand
  var PC_WALL_GAP = 0.046;   // air between the pegboard face and the hung PC case
  var PC_DEPTH = 0.21;
  var PC_FRONT = 0.019 + PC_WALL_GAP + PC_DEPTH;   // front glass, from the wall
  var PC_DROP = 0.125;       // lower third of the case, hidden behind the screen
  var DESK_MONITOR_Y = PC_FRONT + 0.018;           // keeps the screen in front of the case

  return {
    room: {
      width: WIDTH,
      length: LENGTH,
      height: HEIGHT,
      wallThickness: OUTER_WALL,
      estimated: { width: true, length: true, height: true }
    },

    // Where the walk starts. heading: 0 = looking up the plan, 90 = looking right.
    start: { x: ENTRY_CENTER, y: LENGTH - 0.45, heading: 0 },

    // The four outer walls are built from `room`; their ids are
    // wall-top, wall-bottom, wall-left, wall-right.
    interiorWalls: [
      { id: 'wall-bath-top', label: 'Banyo üst duvarı', x: BATH_X, y: BATH_Y,
        w: WIDTH - BATH_X, d: INNER_WALL, estimated: true },
      { id: 'wall-bath-left', label: 'Banyo sol duvarı', x: BATH_X, y: BATH_Y + INNER_WALL,
        w: INNER_WALL, d: LENGTH - BATH_Y - INNER_WALL, estimated: true }
    ],

    // Rooms inside the shop: only a label and a floor colour.
    zones: [
      { id: 'bathroom', label: 'Banyo / WC', x: BATH_X + INNER_WALL, y: BATH_Y + INNER_WALL,
        w: WIDTH - BATH_X - INNER_WALL, d: LENGTH - BATH_Y - INNER_WALL,
        floorColor: '#c9cccd', floorTile: 0.45,
        // black plastic (PVC) slats, running parallel to the short side of the room
        ceiling: { label: 'Asma tavan (siyah lambri)', height: BATH_CEILING_HEIGHT, color: '#1b1b1d',
          slat: 0.10, along: 'y', spotColor: '#ffe6bf', spots: BATH_SPOTS },
        wallTile: { height: 2.10, w: 0.25, h: 0.40 }, estimated: true }
    ],

    // start = position along the wall (x on top/bottom walls, y on left/right walls).
    // Doors: swingTo = side the leaf opens to ('+x', '-x', '+y', '-y'); hinge = 'start' or 'end'.
    openings: [
      { id: 'door-entry', type: 'door', label: 'Giriş', wall: 'wall-bottom',
        start: ENTRY_CENTER - ENTRY_WIDTH / 2, width: ENTRY_WIDTH, sill: 0, height: 2.10,
        hinge: 'start', swingTo: '+y', estimated: true },
      { id: 'door-bath', type: 'door', label: 'Banyo kapısı', wall: 'wall-bath-left',
        start: 5.70, width: 0.80, sill: 0, height: 2.05,
        hinge: 'end', swingTo: '+x', estimated: true },
      { id: 'window-right', type: 'window', label: 'Pencere', wall: 'wall-right',
        start: WINDOW_START, width: WINDOW_END - WINDOW_START, sill: WINDOW_SILL, height: WINDOW_HEIGHT,
        estimated: true }
    ],

    // Fixed things that already exist in the shop.
    fixtures: [
      { id: 'column', type: 'column', label: 'Kolon', x: COLUMN_W / 2, y: COLUMN_D / 2,
        w: COLUMN_W, d: COLUMN_D, h: HEIGHT, estimated: true },
      AC,
      { id: 'curtain', type: 'curtain', label: 'Siyah perde', x: WIDTH - 0.12,
        y: (CURTAIN_START + CURTAIN_END) / 2, elevation: CURTAIN_BOTTOM,
        w: CURTAIN_END - CURTAIN_START, d: 0.07, h: CURTAIN_ROD - CURTAIN_BOTTOM, rotation: 90,
        walkThrough: true, estimated: true },
      { id: 'fuse-box', type: 'fuse-box', label: 'Sigorta panosu', x: FUSE_D / 2, y: FUSE_Y,
        elevation: FUSE_BOTTOM, w: FUSE_W, d: FUSE_D, h: FUSE_H, rotation: 270,
        walkThrough: true, estimated: true },
      // Round the main area, the outer faces of the bathroom and the pillar (not inside the bathroom).
      { id: 'cornice', type: 'cornice', label: 'Kartonpiyer', size: CORNICE_SIZE, estimated: true,
        path: [[COLUMN_W, 0], [WIDTH, 0], [WIDTH, BATH_Y], [BATH_X, BATH_Y], [BATH_X, LENGTH],
          [0, LENGTH], [0, COLUMN_D], [COLUMN_W, COLUMN_D]] },
      // Two compartments: power in one, the network cable in the other.
      { id: 'cable-duct', type: 'cable-duct', label: 'Kablo kanalı (bölmeli)', points: DUCT_POINTS,
        compartments: 2, open: DUCT_OPEN, cables: DUCT_CABLES, estimated: true,
        inlets: [{ at: BRANCH_HEIGHT - (FUSE_BOTTOM + FUSE_H), width: BRANCH_WIDTH - 0.0014 }] },
      // Short duct under the router: socket power below the divider, network and feed above.
      { id: 'router-duct', type: 'cable-duct', label: 'Router dal kanalı', width: BRANCH_WIDTH,
        depth: 0.015, compartments: 2, estimated: true, open: [{ from: 0, to: 9 }],
        points: BRANCH_POINTS },
      { id: 'router-socket', type: 'wall-socket', label: 'Priz – router', x: 0.015, y: SOCKET_Y,
        elevation: BRANCH_HEIGHT - SOCKET_SIZE / 2, w: SOCKET_SIZE, d: 0.03, h: SOCKET_SIZE,
        rotation: 270, adapter: true, walkThrough: true, quiet: true, estimated: true },
      { id: 'kitchen', type: 'kitchen', label: 'Mutfak tezgâhı',
        x: (BATH_X + WIDTH) / 2, y: (WINDOW_END + BATH_Y) / 2, elevation: 0,
        w: WIDTH - BATH_X, d: BATH_Y - WINDOW_END, h: COUNTER_HEIGHT, rotation: 180,
        sinkOffset: -0.45,   // sink centre, metres along the counter from its middle
        modules: KITCHEN_MODULES, backsplash: UPPER_BOTTOM - COUNTER_HEIGHT, estimated: true },
      { id: 'kitchen-upper', type: 'upper-cabinets', label: 'Mutfak dolapları (üst)',
        x: (BATH_X + WIDTH) / 2, y: BATH_Y - UPPER_DEPTH / 2, elevation: UPPER_BOTTOM,
        w: WIDTH - BATH_X, d: UPPER_DEPTH, h: UPPER_HEIGHT, rotation: 180,
        modules: KITCHEN_MODULES, estimated: true }
    ],

    // Furniture and equipment.
    items: [
      // Work table against the top wall, three equal bolted parts (owner's decision).
      // Length, depth and height are the owner's. The frame details below are ESTIMATED:
      // 40x40 mm dark grey profile, 18 mm wooden top, leg and rail positions, back legs
      // in line with the front ones, low side and back rails (suggested against wobble),
      // bolt positions.
      { id: 'work-table', type: 'table', label: 'Çalışma masası',
        x: COLUMN_W + TABLE_LENGTH / 2, y: TABLE_DEPTH / 2, w: TABLE_LENGTH, d: TABLE_DEPTH, h: TABLE_HEIGHT,
        rotation: 0, estimated: false, showLeftGap: true,
        // The frame stays 2.5 cm in at the left and back so the cable duct can pass the legs.
        frameInset: { left: 0.025, back: 0.025 },
        sections: 3, legs: [0, 1], crossRails: [0.5], sideRails: 'ends', backRail: true,
        lowRail: 0.15, profile: 0.04, topThickness: 0.018 },

      // Upstand on the table top along the top wall, so screws cannot fall behind the table.
      // It follows the table's measurements; the gap lets the cable duct through.
      { id: 'table-skirting', type: 'table-skirting', label: 'Masa süpürgeliği',
        x: COLUMN_W + TABLE_LENGTH / 2, y: 0.009, elevation: TABLE_HEIGHT, w: TABLE_LENGTH,
        d: 0.018, h: 0.06, notches: [{ x: TEST_OUTLET_X, w: 0.04 }],
        walkThrough: true, quiet: true, estimated: true },

      // Left part of the table: two identical 3D printers side by side. Sizes and places are estimated.
      { id: 'printer-1', type: 'printer', label: '3D yazıcı 1', x: PRINTER_X, y: PRINTER_Y,
        elevation: TABLE_HEIGHT, w: PRINTER_W, d: PRINTER_D, h: PRINTER_H, estimated: true },
      { id: 'printer-2', type: 'printer', label: '3D yazıcı 2', x: PRINTER_X + PRINTER_W + PRINTER_GAP,
        y: PRINTER_Y, elevation: TABLE_HEIGHT, w: PRINTER_W, d: PRINTER_D, h: PRINTER_H,
        partColor: '#2fb24c', estimated: true },
      // Aquarium case hung on the wall right behind and just above the monitor, on two hidden steel
      // brackets through the pegboard. Its underside follows the monitor's top.
      { id: 'desktop-pc', type: 'pc', glass: true, mount: 'wall', label: 'Masaüstü PC', x: DESK_X,
        y: PC_FRONT - PC_DEPTH / 2, elevation: TABLE_HEIGHT + DESK_MONITOR_H - PC_DROP,
        w: 0.34, d: PC_DEPTH, h: 0.38, wallGap: PC_WALL_GAP, cableDrop: DESK_MONITOR_H - PC_DROP,
        shroud: PC_DROP,   // inside, the power supply cover fills the part hidden by the screen
        walkThrough: true, estimated: true },
      { id: 'desktop-monitor', type: 'monitor', mount: 'stand', label: 'Monitör', x: DESK_X, y: DESK_MONITOR_Y,
        mountedOn: 'desktop-pc',   // only the screen stands in front of the hung case, no real overlap
        elevation: TABLE_HEIGHT, w: 0.54, d: 0.18, h: DESK_MONITOR_H, estimated: true, quiet: true },
      { id: 'desktop-keyboard', type: 'keyboard', label: 'Klavye ve fare', x: DESK_X, y: 0.53,
        elevation: TABLE_HEIGHT, w: 0.58, d: 0.17, h: 0.035, estimated: true, quiet: true },
      // Armrests (top about 0.69 m) have no real room under the frame: chair stays in front.
      // It is the only seat: the owner rolls along the table with it, so the strip in front of
      // the table (y 0.75 to 1.60) is kept free of anything else.
      { id: 'gaming-chair', type: 'gaming-chair', label: 'Oyuncu koltuğu', x: DESK_X, y: 1.15,
        w: 0.68, d: 0.68, h: 1.28, rotation: 180, estimated: true },

      // Right half: PC building, repair and testing.
      TEST_MONITOR,
      { id: 'esd-mat', type: 'mat', label: 'Antistatik altlık', x: 3.65, y: 0.40,
        elevation: TABLE_HEIGHT, w: 1.00, d: 0.55, h: MAT, estimated: true },
      { id: 'test-case', type: 'pc', open: true, lying: true, label: 'Test kasası', x: 3.46, y: 0.37,
        elevation: TABLE_HEIGHT + MAT, w: 0.45, d: 0.43, h: 0.20, estimated: true },
      { id: 'test-keyboard', type: 'keyboard', label: 'Klavye ve fare', x: 4.03, y: 0.53,
        elevation: TABLE_HEIGHT + MAT, w: 0.56, d: 0.17, h: 0.035, estimated: true, quiet: true },

      // Filament and parts shelf on the left wall.
      { id: 'filament-shelf', type: 'shelf', label: 'Filament ve parça rafı', x: 0.20, y: 2.60,
        w: 2.00, d: 0.40, h: 1.80, rotation: 270, estimated: true,
        shelves: 5, contents: 'spools-and-boxes' },

      { id: 'router', type: 'router', label: 'Router (TP-Link AX12)', x: ROUTER_D / 2, y: ROUTER_Y,
        elevation: ROUTER_BOTTOM, w: ROUTER_W, d: ROUTER_D, h: ROUTER_H, rotation: 270,
        walkThrough: true, quiet: true, estimated: true },

      { id: 'washbasin', type: 'washbasin', label: 'Lavabo', x: BASIN_X, y: BATH_IN_Y + BASIN_D / 2,
        w: BASIN_W, d: BASIN_D, h: 0.85, rotation: 0, estimated: true },
      { id: 'toilet', type: 'toilet', label: 'Klozet', x: TOILET_X, y: BATH_IN_Y + TOILET_D / 2,
        w: TOILET_W, d: TOILET_D, h: 0.80, rotation: 0, estimated: true },
      { id: 'shower', type: 'shower', label: 'Duşakabin', x: WIDTH - SHOWER_DEPTH / 2,
        y: (BATH_IN_Y + LENGTH) / 2, w: SHOWER_DEPTH, d: LENGTH - BATH_IN_Y, h: 1.95, rotation: 0,
        estimated: true },

      // Small cork board under the air conditioner (size from the owner, place estimated).
      { id: 'cork-board', type: 'cork-board', label: 'Mantar pano', x: WIDTH - 0.01, y: AC.y,
        elevation: 1.50, w: 0.40, d: 0.02, h: 0.30, rotation: 90, walkThrough: true, estimated: true, sizeKnown: true },

      // Power strips on the top wall, each in its own outlet (not chained together).
      { id: 'strip-printer', type: 'power-strip', label: '6\'lı priz – yazıcı', x: 0.50, y: 0.025,
        elevation: STRIP_LOW, w: 0.40, d: 0.05, h: 0.06, socket: { x: 0.82, height: DUCT_LOW },
        walkThrough: true, mountedOn: 'work-table', quiet: true, estimated: true },
      { id: 'strip-pc', type: 'power-strip', label: '6\'lı priz – PC', x: 1.92, y: 0.025,   // right of the table's left joint legs
        elevation: STRIP_LOW, w: 0.40, d: 0.05, h: 0.06, socket: { x: 2.24, height: DUCT_LOW },
        walkThrough: true, mountedOn: 'work-table', quiet: true, estimated: true },
      { id: 'strip-test', type: 'power-strip', label: '6\'lı priz – test (anahtarlı)', x: 2.85,
        y: 0.025, elevation: STRIP_TEST, w: 0.40, d: 0.05, h: 0.06, switch: true,
        socket: { x: TEST_OUTLET_X, height: OUTLET_TEST }, walkThrough: true, quiet: true,
        estimated: true },

      // Stands 15 mm off the wall, 4 mm thick. Busy at the test corner (right), a few things
      // above the printer (left), almost empty above the PC.
      { id: 'pegboard', type: 'pegboard', label: 'Delikli pano (3D baskı)',
        x: PEG_LEFT + PEG_COLUMNS * TILE / 2, y: 0.017, elevation: PEG_BOTTOM,
        w: PEG_COLUMNS * TILE, d: 0.004, h: PEG_ROWS * TILE, tile: TILE, color: '#b9c0bf',
        cutouts: [{ x: TEST_MONITOR.x, height: TEST_MONITOR.elevation - 0.01,
          w: TEST_MONITOR.w + 0.02, h: TEST_MONITOR.h + 0.02 }],
        accessories: [
          // the shop name, 3D printed raised letters in the middle
          { type: 'sign-letters', text: 'Rbn3d', x: (PEG_LEFT + PEG_RIGHT) / 2, height: 1.68,
            size: 0.22, depth: 0.03,
            colors: ['#e53228', '#f5861f', '#f7c81a', '#2fb24c', '#1f7ae0'] },
          // left, above the printer
          { type: 'hook', tool: 'scraper', x: 0.26, height: 1.62, color: '#0f3f3e' },
          { type: 'hook', tool: 'cutter', x: 0.42, height: 1.62, color: '#c23b2e' },
          { type: 'bin', x: 0.62, height: 1.40, color: '#e0782f' },
          { type: 'bin', x: 0.76, height: 1.40, color: '#2a8a80' },
          // right, the test corner
          { type: 'bin', x: 2.55, height: 1.12, color: '#e0782f' },
          { type: 'bin', x: 2.71, height: 1.12, color: '#2a8a80' },
          { type: 'bin', x: 2.87, height: 1.12, color: '#d9a520' },
          { type: 'bin', x: 3.30, height: 1.28, color: '#2f5f8f' },
          { type: 'bin', x: 3.46, height: 1.28, color: '#c23b2e' },
          { type: 'screwdriver-rack', x: 2.78, height: 1.52, color: '#0f3f3e' },
          { type: 'hook', tool: 'pliers', x: 3.14, height: 1.57, color: '#c23b2e' },
          { type: 'hook', tool: 'cutter', x: 3.32, height: 1.57, color: '#2f5f8f' },
          { type: 'hook', tool: 'pliers', x: 3.50, height: 1.57, color: '#d9a520' }
        ],
        walkThrough: true, mountedOn: 'test-monitor', estimated: true },

      // One long board above the work table. Brackets avoid the wall monitor.
      { id: 'wall-shelf', type: 'wall-shelf', label: 'Duvar rafı', x: COLUMN_W + TABLE_LENGTH / 2, y: 0.15,
        elevation: SHELF_TOP - SHELF_THICK, w: TABLE_LENGTH, d: 0.30, h: SHELF_THICK,
        keepClear: { id: 'ac', gap: 0.05 },   // warns if the unit leaves less room than this
        brackets: [0.06, 0.78, 1.50, 2.22, 2.90, 3.55, 4.33], bracketDrop: 0.16,
        // LED strip, neutral white. It lights the table and the wall behind it only.
        led: { color: '#fff0dd', brightness: 2.4, reach: 1.9, spread: 1.1,
          downTo: TABLE_HEIGHT - 0.02 },
        // Display pieces. The last ~0.40 m at the right end stays empty.
        contents: [
          // left, above the printer: filament and printed models
          { type: 'spool', x: 0.11, color: '#2a8a80' },
          { type: 'spool', x: 0.35, color: '#e0782f', angle: 14 },
          { type: 'printed-model', shape: 'vase', x: 0.61, color: '#e8e6e0' },
          { type: 'printed-model', shape: 'gem', x: 0.81, z: 0.03, color: '#e0782f' },
          // middle: a bit of everything
          { type: 'spool', x: 1.25, color: '#8a9095', angle: -12 },
          { type: 'printed-model', shape: 'knot', x: 1.50, color: '#2a8a80' },
          { type: 'gpu-box', x: 1.93, angle: 10, color: '#4a5055' },
          { type: 'printed-model', shape: 'tower', x: 2.29, z: 0.02, color: '#e0782f' },
          { type: 'spool', x: 2.55, color: '#2b2f33' },
          // right, above the test corner: graphics card and mainboard boxes
          { type: 'motherboard-box', x: 3.00, angle: 9 },
          { type: 'gpu-box', x: 3.47, color: '#1d2023' },
          { type: 'motherboard-box', x: 3.99, angle: -10, color: '#2b2f33' }
        ],
        estimated: true }
    ],

    colors: {
      wall: '#f3eee4',
      wallTop: '#5d5a55',
      ceiling: '#faf7f1',
      floor: '#c9ab82',      // wooden planks
      skirting: '#ffffff',
      accent: '#0f3f3e',
      wood: '#b98d5c',
      metal: '#9aa0a3',
      profile: '#474b4f',    // dark grey steel profile
      cardboard: '#b88a55',
      kitchenFront: '#f8f4ea',
      worktop: '#c69c6d',
      tile: '#eef2f0'
    }
  };
}());
