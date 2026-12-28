# The landing page

The front page of [jamlong.app](https://jamlong.app). This folder holds that page and nothing else: the documentation is in [`apps/docs`](../docs), and the app itself in [`apps/studio`](../studio).

Astro turns it into one static HTML file with all its text in it. The scripts are plain TypeScript, without a framework. They only add motion and the controls.

```text
pnpm landing:dev      the page alone, with hot reload
pnpm build:site       the whole website, in apps/docs/dist
```

## Where things are

```text
src/
  pages/        index.astro lists the sections in their order; robots.txt and a sitemap
  layouts/      the head of the page: title, description, sharing picture, fonts
  sections/     one file for each part of the page, with its styles and its script
  components/   a film with its picture, and the play symbol
  styles/       colours, type, buttons and labels that sections share
  scripts/      what sections share: motion, films, small helpers
  scenes/       the floors that move, drawn on a canvas
  simulation/   the two small simulations of the page, with their tests
  assets/       fonts, films, pictures, and the cut-out 3D models
  site.ts       addresses, menu and search texts
  fleets.ts     results of the Warehouse template for four fleets
  prompts.ts    the example session with a coding agent
public/         files that keep their name: icons, the sharing picture, the font licence
art/            the 3D models and scenes behind the films and pictures
e2e/            tests in a browser
```

## What to keep true

- **Numbers.** `fleets.ts` has results of the real engine, and says how to get them again. Do so when the Warehouse template or the engine changes. The checkouts and the four computers are simulated by the page itself, and the page says so.
- **Text without scripts.** All text is in the HTML, for search engines and for people who block scripts.
- **Motion.** Films and floors move only while they can be seen. They stand still for people who ask for less motion or save data, until they press Play. The pause button stops the whole page.
- **Weight.** The first picture loads first. A film loads when it is about to play, and the pictures of the scenes when their part of the page comes near.
- **Addresses.** Write links in `site.ts`, so that the page also works below another path (`BASE`).
- **Font.** Barlow has the SIL Open Font License. It is agreed for this page only ([ADR 0001](../../docs/adr/0001-repository.md)); the studio and the documentation use the system font.

## Making the films and pictures again

`art/` has everything: the models (`kit.py`, `assets.py`, `shop.py`), the moving warehouse (`scene.py`), the cut-out pieces (`cut.py`), the empty hall (`hall.py`) and the supermarket (`still.py`). They were made with Blender 5.3.1 and an NVIDIA graphics card. Blender, FFmpeg and their licences are not part of the website.

```text
BLENDER=/path/to/blender FFMPEG=/path/to/ffmpeg node art/make.mjs hero --draft
```

`--draft` renders one frame into `art/work/`. Without it, `hero`, `plan`, `robot` and `lift` render 384 frames each, and replace the film in `src/assets/`. `sprites`, `warehouse` and `checkouts` make the rest. `node art/social.mjs` makes the picture for shared links.

What the labels on the films say comes from the same scene (`src/scripts/film-facts.ts`). The pictures of the studio are screenshots of its templates.
