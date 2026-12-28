// Names, addresses and search texts, all in one place.
const base = import.meta.env.BASE_URL.replace(/\/$/, "");
const repository = "https://github.com/jamlong-app/jamlong";

/** What search engines and shared links show. */
export const page = {
  title: "Open-source warehouse simulation software | Jamlong",
  description:
    "Build your warehouse or factory in 3D, run a working day in seconds and see where orders pile up. Free and open source. No account.",
  picture: `${base}/social.jpg`,
  pictureText:
    "A warehouse in 3D with racks, forklifts and a robot, and the words: Run the warehouse before you build it.",
};

export const links = {
  home: `${base}/`,
  studio: `${base}/studio/`,
  docs: `${base}/docs/`,
  quickStart: `${base}/quick-start/`,
  firstLesson: `${base}/lessons/first-queue/`,
  whenNotToTrust: `${base}/concepts/when-not-to-trust-a-model/`,
  guides: `${base}/guides/find-out-why/`,
  examples: `${base}/examples/`,
  repository,
  roadmap: `${repository}/blob/main/docs/ROADMAP.md`,
  architecture: `${repository}/blob/main/docs/ARCHITECTURE.md`,
  issues: `${repository}/issues/new`,
  licence: `${repository}/blob/main/LICENSE`,
  fontLicence: `${base}/licences/barlow.txt`,
  trademark: `${repository}/blob/main/TRADEMARK.md`,
};

/** The menu: parts of this page. */
export const menu = [
  { name: "Why simulate", href: "#why" },
  { name: "Diffable models", href: "#diff" },
  { name: "AI-ready", href: "#ai" },
  { name: "The studio", href: "#studio" },
  { name: "Compare", href: "#compare" },
  { name: "Questions", href: "#questions" },
];

/** The first day of the project's own commands, as the page offers to copy. */
export const buildCommands = [
  `git clone ${repository}`,
  "cd jamlong",
  "pnpm install",
  "pnpm bootstrap",
  "pnpm dev",
].join("\n");
