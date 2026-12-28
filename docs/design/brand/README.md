# Jamlong logo files

The mark is one stroke with three readings: the Thai letter จ (the first of จำลอง, "to simulate"), the Latin letter J, and a link in the app, where a dot enters a route and arrives at a node.

This page holds the rules needed to use the files. The full guideline also covers colour, type, the route as a graphic element, motion and words.

![The guideline boards, the app icon and the name](guideline.jpg)

| Use | File |
| :-- | :-- |
| Browser tab, Windows shortcut | `favicon.ico` (16, 32, 48 and 256 px) |
| App icon, any size above 32 px | `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-1024.png` |
| App icon, 32 px and below | `icon-small.svg`: same idea, redrawn on the 16 px grid |
| Phones and other systems that cut their own corners | `icon-full-bleed.svg`, `icon-maskable-512.png`, `apple-touch-icon.png` |
| Top of the program, website header | `name-on-light.svg`, `name-on-dark.svg` |
| On yellow | `name-on-yellow.svg` |
| One-colour print, other dark colours | `name-black.svg`, `name-white.svg` |
| Opening the app, and while something loads | `mark-moving-*.svg`: one 3.6 second loop. Shows the still logo when the system asks for less motion |
| Top of the project's README | `readme/banner-light.svg`, `readme/banner-dark.svg`: orders ride along the painted J, and stand still when the system asks for less motion. The small tiles beside them are the app's default models |
| The J without its tile | `mark-on-*.svg`, `mark-black.svg`, `mark-white.svg`, chosen like the name |

- The dot is yellow, except on yellow, where it is white. The icon is always yellow.
- Keep the width of the loop's hole free on every side.
- The dot is 7 units wide on a line of 8, and it fits the 9-unit hole.
- Smallest sizes: icon 16 px, name 18 px high.
- Do not stretch, turn, recolour or retype it, leave out the dot, or put it on a busy background.
- Colours: safety yellow `#f2b90f`, ink `#1d1f1b`, floor `#dcdcd4`, panel `#f3f3ef`. In code, take them from the studio's token file.

The shapes are our own drawing and use no font, so no font licence applies to them.

## Who may use them

The logo is not under the licence of the code. You may show it unmodified to refer to Jamlong. The [logo licence](LICENSE) and the [trademark policy](../../../TRADEMARK.md) say what else is allowed.

The logo files carry no ™ sign. Put the sign in the text instead, once, at the first or most visible mention of Jamlong™.

## Sources

| Folder | Holds |
| :-- | :-- |
| `guideline/` | The boards of the "Jamlong brand" design: logo, guideline, and templates for share images, slides, a banner and a lesson cover. They run only in Claude's design viewer |
| `source/` | The scripts that draw everything: `shapes.mjs` (the J and the letters), `motion.mjs` (the moving dot), `boards.mjs` (writes `guideline/`), `files.mjs` (writes the logo files) and `readme.mjs` (writes `readme/`) |

Do not edit the logo files or the boards by hand. Change the scripts, then run them:

```text
node docs/design/brand/source/boards.mjs
node docs/design/brand/source/files.mjs
node docs/design/brand/source/readme.mjs
```

## Still open

- The boards load Barlow and IBM Plex Sans Thai Looped from Google. Their licence needs the font decision in [ROADMAP.md](../../ROADMAP.md).
- Nobody has searched for similar logos or trademarks yet.
- The prototype uses the logo in its header and in About. The studio does not use it yet.
