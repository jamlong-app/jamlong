// Permissive npm licences only (CLAUDE.md, invariant 10). Ask before adding an exception.
import { pathToFileURL } from "node:url";
import { must } from "./lib.mjs";

const allowed = new Set([
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "ISC",
  "Zlib",
  "Unicode-3.0",
]);

// Build tools, not shipped in the app. Agreed in docs/adr/0001-repository.md.
const exceptions = [
  { licence: "MPL-2.0", name: /^lightningcss(-[a-z0-9-]+)?$/ },
  { licence: "PSF-2.0", name: /^argparse$/ },
];

/** Whether an SPDX expression can be met with allowed licences alone. */
export function isAllowed(expression) {
  const tokens = expression.match(/[()]|[^\s()]+/g) ?? [];
  let at = 0;
  const term = () => {
    if (tokens[at] !== "(") return allowed.has(tokens[at++]);
    at++;
    const value = either();
    return tokens[at++] === ")" && value;
  };
  const both = () => {
    let value = term();
    while (tokens[at] === "AND") {
      at++;
      value = term() && value;
    }
    return value;
  };
  const either = () => {
    let value = both();
    while (tokens[at] === "OR") {
      at++;
      value = both() || value;
    }
    return value;
  };
  return either() && at === tokens.length;
}

export function violations(byLicence) {
  return Object.entries(byLicence).flatMap(([licence, packages]) =>
    isAllowed(licence)
      ? []
      : packages
          .filter(
            ({ name }) =>
              !exceptions.some(
                (e) => e.licence === licence && e.name.test(name),
              ),
          )
          .map(({ name }) => `${name}: ${licence}`),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { stdout } = await must("pnpm", ["licenses", "list", "--json"], {
    echo: false,
  });
  const byLicence = JSON.parse(stdout);
  const found = violations(byLicence);
  if (Object.keys(byLicence).length === 0) {
    throw new Error("pnpm listed no packages. Run: pnpm install");
  }
  if (found.length > 0) {
    console.error(`Licences that are not allowed:\n${found.join("\n")}`);
    process.exitCode = 1;
  }
}
