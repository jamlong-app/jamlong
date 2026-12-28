// Makes the films and pictures of the page. See README.md in this folder.
// node art/make.mjs hero|plan|robot|lift|sprites|warehouse|checkouts|all [--draft]
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pack } from "./pack.mjs";

const here = import.meta.dirname;
const assets = join(here, "../src/assets");
const work = join(here, "work");
const { BLENDER = "blender", FFMPEG = "ffmpeg" } = process.env;
const [what, option] = process.argv.slice(2);
const draft = option === "--draft";

// Lifts the floor of the renders to the colour of the page.
const LIFT = "colorchannelmixer=rr=1.078:gg=1.078:bb=1.074";
/** Camera: where it is, what it looks at, the lens, and the shift. */
const films = {
  hero: {
    camera: [[-19, -31, 24.5], [7.2, 1.2, 1.0], 37, -0.145, 0.005],
    ...{ render: 1920, samples: 96, width: 1920, quality: 23 },
  },
  plan: {
    camera: [[9, 2.5, 125], [9, 2.5001, 0], 82, -0.155, 0],
    ...{ render: 1920, samples: 64, width: 1920, quality: 23 },
  },
  robot: {
    camera: [[18.4, -11.6, 4.7], [13.5, -4.9, 1.5], 35, 0, 0],
    ...{ render: 1440, samples: 80, width: 1280, quality: 24 },
  },
  lift: {
    camera: [[0, 0, 9], [1, 1, 1], 43, 0, 0],
    // How the camera goes with the forklift.
    follow: [-6.3, -11.2, 6.3, 1.05],
    ...{ render: 1440, samples: 80, width: 1600, quality: 28 },
  },
};
const FRAMES = 384;
/** The frame that stands still until the film is there. */
const PICTURE = 100;

function run(command, args, env = {}) {
  const { status, stderr } = spawnSync(command, args, {
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });
  if (status !== 0) throw new Error(`${command} ${args.join(" ")}\n${stderr}`);
}
const blender = (script, args, env) =>
  run(
    BLENDER,
    [
      ...["-b", "--factory-startup", "--python-exit-code", "1"],
      ...["-P", join(here, script), "--", ...args.map(String)],
    ],
    env,
  );
const ffmpeg = (...args) => run(FFMPEG, ["-y", "-loglevel", "error", ...args]);

function film(name) {
  const { camera, follow, render, samples, width, quality } = films[name];
  const folder = join(work, name);
  const env = { CAM: JSON.stringify(camera) };
  if (follow) env.FOLLOW = JSON.stringify(follow);
  const [first, last] = draft ? [PICTURE, PICTURE] : [0, FRAMES - 1];
  const size = [render, draft ? 16 : samples];
  blender("scene.py", [folder, first, last, 1, ...size], env);

  const filter = `${LIFT},scale=${width}:-2:flags=lanczos`;
  const picture = join(folder, `f${String(PICTURE).padStart(4, "0")}.png`);
  const to = draft ? folder : join(assets, "films");
  ffmpeg("-i", picture, "-vf", filter, "-q:v", "4", join(to, `${name}.jpg`));
  if (draft) return;
  const colors = ["-colorspace", "-color_primaries", "-color_trc"];
  ffmpeg(
    ...["-framerate", "24", "-i", join(folder, "f%04d.png")],
    "-vf",
    `${filter},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`,
    ...["-c:v", "libx264", "-preset", "slow", "-crf", String(quality)],
    ...["-g", "48", ...colors.flatMap((name) => [name, "bt709"])],
    ...["-color_range", "tv", "-movflags", "+faststart", "-an"],
    join(to, `${name}.mp4`),
  );
}

const jobs = {
  ...Object.fromEntries(
    Object.keys(films).map((name) => [name, () => film(name)]),
  ),
  /** The pieces that the page moves itself. */
  async sprites() {
    const folder = join(work, "cut");
    blender("cut.py", [folder]);
    for (const view of ["iso", "top", "shop"]) {
      const width = view === "top" ? 1024 : 2048;
      await pack(folder, view, join(assets, "sprites", view), width);
    }
  },
  /** The empty warehouse behind the forklifts. */
  warehouse() {
    const picture = join(work, "warehouse.png");
    blender("hall.py", [picture, 44, 110]);
    const sprites = join(assets, "sprites");
    const jpg = join(sprites, "warehouse.jpg");
    ffmpeg("-i", picture, "-vf", LIFT, "-q:v", "3", jpg);
    copyFileSync(join(work, "warehouse.json"), join(sprites, "warehouse.json"));
  },
  /** The supermarket, as one picture. */
  checkouts() {
    const picture = join(work, "checkouts.png");
    blender("still.py", [picture]);
    const jpg = join(assets, "pictures/checkouts.jpg");
    ffmpeg("-i", picture, "-vf", LIFT, "-q:v", "3", jpg);
  },
};

const chosen = what === "all" ? Object.keys(jobs) : [what];
if (!jobs[chosen[0]]) {
  console.error(`Choose one of ${Object.keys(jobs).join(", ")}, or all`);
  process.exit(1);
}
mkdirSync(work, { recursive: true });
for (const name of chosen) {
  await jobs[name]();
  console.log(`${name} is done`);
}
