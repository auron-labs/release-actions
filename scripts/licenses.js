// Writes dist/licenses.txt with the licence of every production dependency
// bundled into dist/index.js, as their licences require.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Walks the production dependency tree through node_modules, since bun has no
// equivalent of `npm ls --parseable`.
function find(name, from) {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidate = join(dir, "node_modules", name);

    try {
      readdirSync(candidate);

      return candidate;
    } catch {}

    if (dir === dirname(dir)) {
      throw new Error(`Cannot resolve ${name} from ${from}`);
    }
  }
}

const visited = new Set();

function walk(dir) {
  const { dependencies = {}, optionalDependencies = {} } = JSON.parse(
    readFileSync(join(dir, "package.json"), "utf-8")
  );

  for (const name of Object.keys({
    ...dependencies,
    ...optionalDependencies,
  })) {
    let child;

    try {
      child = find(name, dir);
    } catch (error) {
      if (name in optionalDependencies) {
        continue;
      }

      throw error;
    }

    if (visited.has(child)) {
      continue;
    }

    visited.add(child);
    walk(child);
  }
}

walk(process.cwd());

const dirs = [...visited].sort();
const seen = new Set();
const sections = [];

for (const dir of dirs) {
  const { name, version, license } = JSON.parse(
    readFileSync(join(dir, "package.json"), "utf-8")
  );

  if (seen.has(`${name}@${version}`)) {
    continue;
  }

  seen.add(`${name}@${version}`);
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));

  const text = file
    ? readFileSync(join(dir, file), "utf-8").trim()
    : `License: ${license ?? "unknown"}`;

  sections.push(`${name}@${version}\n\n${text}`);
}

writeFileSync("dist/licenses.txt", `${sections.join("\n\n---\n\n")}\n`);
