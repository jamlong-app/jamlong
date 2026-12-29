// Writes the reference pages that follow from the code: one page for each
// object and each pack, the file format and the command line. They are never
// edited by hand.
// Each object also needs src/blocks/<kind>.mdx: when to use it, and a live
// model. Without that file, this stops.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { must, root } from "../../scripts/lib.mjs";

const here = import.meta.dirname;
const reference = join(here, "src/content/docs/reference");
const types = join(root, "packages/schema-types/src");
const json = (name) => JSON.parse(readFileSync(join(types, name), "utf8"));
for (const folder of ["objects", "packs"]) {
  mkdirSync(join(reference, folder), { recursive: true });
}

/** Text inside a table or MDX, where these letters mean something. */
const safe = (text) =>
  `${text}`
    .replace(/\s+/g, " ")
    .replace(/[<{|]/g, (letter) => `\\${letter}`)
    .trim();
const page = (title, description, body) =>
  `---\ntitle: ${JSON.stringify(title)}\ndescription: ${JSON.stringify(description)}\neditUrl: false\n---\n\n${body.trim()}\n`;
const table = (head, rows) =>
  [head, head.map(() => ":--"), ...rows]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");

/* Objects */

function shown(value) {
  if (value === undefined || value === null) return "None";
  if (Array.isArray(value)) {
    return value.map((it) => `${it.from}: ${it.level}`).join(", ");
  }
  if (typeof value !== "object") return `${value}`;
  return `${value.value} ${value.unit}`.trim();
}
function expects({ type, ...rest }) {
  switch (type) {
    case "value":
      return rest.empty
        ? `A ${rest.dimension}, which may vary, or empty`
        : `A ${rest.dimension}, which may vary`;
    case "state":
      return "A state of a type of orders";
    case "entityType":
      return rest.empty ? "A type of orders, or empty" : "A type of orders";
    case "attribute":
      return "An attribute of the orders";
    case "attributeValue":
      return "A number or a time, like the attribute";
    case "quantity":
      return `A ${rest.dimension}`;
    case "count":
      return `A whole number from ${rest.min}`;
    case "limit":
      return `A whole number from ${rest.min}, or empty for: ${rest.empty.toLowerCase()}`;
    case "times":
      return "Times of the day, each with a number";
    case "subsystem":
      return "A subsystem of the model";
    case "shown":
      return "A field for each setting that is shown";
    case "percent":
      return "A percentage";
    case "choice":
      return rest.options.map(({ label }) => label).join(", ");
    case "reference":
      return rest.empty ? "Another object, or empty" : "Another object";
    default:
      throw new Error(`Say what a setting of type "${type}" expects`);
  }
}

const specs = json("block-specs.json");
const problems = [];
specs.forEach((spec, order) => {
  const { kind, name, description, settings, defaults } = spec;
  const own = join(here, `src/blocks/${kind}.mdx`);
  const text = existsSync(own) ? readFileSync(own, "utf8") : "";
  for (const part of ["## When to use it", "<Live"]) {
    if (!text.includes(part)) problems.push(`${own} needs "${part}"`);
  }
  const sections = [...new Set(settings.map((it) => it.section))];
  const body = [
    'import Live from "../../../../components/Live.astro";',
    'import Number from "../../../../components/Number.astro";',
    safe(description),
    text,
    "## Settings",
    settings.length === 0 && `A ${name} has no settings of its own.`,
    ...sections.map((section) =>
      [
        `### ${section}`,
        table(
          ["Setting", "What it does", "What it takes", "At first"],
          settings
            .filter((it) => it.section === section)
            .map((it) => [
              `**${safe(it.label)}**`,
              safe(it.help),
              safe(expects(it.type)),
              safe(
                it.type.type === "choice"
                  ? it.type.options.find((o) => o.value === defaults[it.key])
                      ?.label
                  : shown(defaults[it.key]),
              ),
            ]),
        ),
      ].join("\n\n"),
    ),
    spec.costs.length > 0 &&
      [
        "### Costs",
        table(
          ["Amount", "What it is"],
          spec.costs.map(({ label, help }) => [
            `**${safe(label)}**`,
            safe(help),
          ]),
        ),
        "How they are added up: [Costs](../../costs/).",
      ].join("\n\n"),
    "Every object also has a name, notes, a place and a size on the floor, and a colour.",
  ];
  const head = page(name, description, body.filter(Boolean).join("\n\n"));
  writeFileSync(
    join(reference, "objects", `${kind.toLowerCase()}.mdx`),
    head.replace(
      "editUrl: false",
      `editUrl: false\nsidebar:\n  order: ${order}`,
    ),
  );
});
if (problems.length > 0) throw new Error(problems.join("\n"));

/* Packs */

const folder = join(root, "packages/domain-packs");
const packs = readdirSync(folder)
  .filter((name) => existsSync(join(folder, name, "model.json")))
  .sort()
  .reverse();
const specOf = (kind) => specs.find((spec) => spec.kind === kind);
packs.forEach((id, order) => {
  const read = (file) =>
    JSON.parse(readFileSync(join(folder, id, `${file}.json`), "utf8"));
  const model = read("model");
  const part = ({ name, notes, settings, blocks }) => {
    const rows = Object.values(settings ?? {}).map((it) => {
      const block = blocks[it.block];
      const { kind } = block.settings;
      const all = specOf(kind).settings;
      const setting = all.find(({ key }) => key === it.key);
      // Two settings may have the same name in different sections.
      const isOnly = all.filter((s) => s.label === setting.label).length === 1;
      const label = isOnly
        ? setting.label
        : `${setting.section}, ${setting.label.toLowerCase()}`;
      const value = block.settings[it.key] ?? specOf(kind).defaults[it.key];
      return [
        `**${safe(it.name)}**`,
        `${safe(block.name)}: ${safe(label)}`,
        safe(expects(setting.type)),
        safe(shown(value)),
      ];
    });
    const inside = Object.values(blocks).map(({ name: own, settings: s }) => {
      const link = `[${specOf(s.kind).name}](../../objects/${s.kind.toLowerCase()}/)`;
      return own === specOf(s.kind).name ? link : `${safe(own)} (${link})`;
    });
    return [
      `## ${name}`,
      safe(notes),
      table(["Setting", "Inside", "What it takes", "At first"], rows),
      `Made of: ${inside.join(", ")}.`,
    ].join("\n\n");
  };
  const body = [
    'import Live from "../../../../components/Live.astro";',
    `Parts from the group ${model.name} in the Objects panel. Each is a [subsystem](../../../guides/subsystems/), made of the objects that you know, so you can open and change it. How to use them: [Start with ready-made parts](../../../guides/ready-made-parts/).`,
    "This model uses each of them once.",
    `<Live example="${id}" description="Every part of ${model.name}, one after the other." />`,
    ...Object.values(model.subsystems).map(part),
  ];
  writeFileSync(
    join(reference, "packs", `${id}.mdx`),
    page(
      model.name,
      `Ready-made parts of the pack ${model.name}, and their settings.`,
      body.join("\n\n"),
    ).replace("editUrl: false", `editUrl: false\nsidebar:\n  order: ${order}`),
  );
});

/* File format */

const schema = json("model.schema.json");
const link = (ref) => {
  const name = ref.split("/").at(-1);
  return `[${name}](#${name.toLowerCase()})`;
};
function typeOf(it) {
  if (it === true) return "anything";
  if (it.$ref) return link(it.$ref);
  if (it.const !== undefined) return `\`${JSON.stringify(it.const)}\``;
  if (it.enum) return it.enum.map((v) => `\`${JSON.stringify(v)}\``).join(", ");
  const any = it.anyOf ?? it.oneOf ?? it.allOf;
  if (any) return any.map(typeOf).join(" or ");
  if (it.type === "array") return `list of ${typeOf(it.items)}`;
  if (it.additionalProperties)
    return `map from ID to ${typeOf(it.additionalProperties)}`;
  return [it.type].flat().join(" or ");
}
const fields = ({ properties = {}, required = [] }) =>
  table(
    ["Field", "Type", "Needed", "What it is"],
    Object.entries(properties).map(([key, it]) => [
      `\`${key}\``,
      typeOf(it),
      required.includes(key) ? "yes" : "",
      safe(it.description ?? ""),
    ]),
  );
// Only what can stand in the files.
const inFiles = new Set();
const visit = (value) => {
  if (value === null || typeof value !== "object") return;
  if (value.$ref) {
    const name = value.$ref.split("/").at(-1);
    if (inFiles.has(name)) return;
    inFiles.add(name);
    visit(schema.$defs[name]);
  }
  for (const part of Object.values(value)) visit(part);
};
visit(schema.properties.model);
visit(schema.properties.layout);
visit(schema.properties.experiments);
visit(schema.properties.tests);
const parts = [...inFiles].map((name) => {
  const it = schema.$defs[name];
  const kinds = (it.oneOf ?? it.anyOf ?? []).map((kind) => {
    const [key, tag] =
      Object.entries(kind.properties ?? {}).find(([, p]) => p.const) ?? [];
    const title = tag
      ? `\`${key}: ${JSON.stringify(tag.const)}\``
      : typeOf(kind);
    const text = kind.description ? `: ${safe(kind.description)}` : "";
    return kind.properties
      ? `**${title}**${text}\n\n${fields(kind)}`
      : `- ${title}${text}`;
  });
  return [
    `### ${name}`,
    it.description && safe(it.description),
    it.properties && fields(it),
    it.enum && `One of ${typeOf(it)}.`,
    kinds.join(kinds.some((k) => k.startsWith("**")) ? "\n\n" : "\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
});
writeFileSync(
  join(reference, "file-format.md"),
  page(
    "File format",
    "What is inside a .jamlong file.",
    `A \`.jamlong\` file is a zip archive with JSON files. \`model.json\` says how the model works, and \`layout.json\` says where everything stands on the floor. If the model has scenarios, they are in \`experiments.json\`, and what you expect of it is in \`tests.json\`. Pictures and 3D models are in \`assets/\`. You can read them, compare them and keep them in Git.

The format is free to use in your own programs, under the MIT or Apache 2.0 licence. The [JSON Schema](https://github.com/jamlong-app/jamlong/blob/main/packages/schema-types/src/model.schema.json) is made from the same source as this page.

\`model.json\` is a [ModelDocument](#modeldocument), \`layout.json\` a [LayoutDocument](#layoutdocument), \`experiments.json\` an [ExperimentsDocument](#experimentsdocument), and \`tests.json\` a [TestsDocument](#testsdocument).

## Parts

${parts.join("\n\n")}`,
  ),
);

/* Command line */

const { stdout: help } = await must(
  "cargo",
  ["run", "--quiet", "--package", "sim-cli", "--", "--help"],
  { echo: false },
);
const example = "examples/single-server/model.json";
const { stdout: output } = await must(
  "cargo",
  [
    ...["run", "--quiet", "--package", "sim-cli", "--"],
    ...["run", example, "--replications", "30"],
  ],
  { echo: false },
);
writeFileSync(
  join(reference, "command-line.md"),
  page(
    "Command line",
    "Run models without a screen.",
    `The \`jamlong\` program runs a model from a terminal or a script, and prints the same numbers as the studio.

\`\`\`text
${help.trim()}
\`\`\`

There is no download yet. To build it, follow [Set up a computer](../../developers/set-up/).

## Example

Thirty independent days of the single-server model:

\`\`\`bash
jamlong run ${example} --replications 30
\`\`\`

\`\`\`text
${output.trimEnd()}
\`\`\`
`,
  ),
);
console.log(`Wrote ${specs.length + packs.length + 2} reference pages`);
