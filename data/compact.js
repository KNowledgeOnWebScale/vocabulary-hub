
import fs from "fs";
import path from "path";
import jsonld from "jsonld";

// ---- Helper: print usage ----
function usage() {
  console.error(`
Usage:
  node compact-jsonld.js <input.jsonld> <output.jsonld>

Description:
  Compacts a JSON-LD document using its internal @context.
  Assumes all important nodes (e.g. Location) have IRIs.

Example:
  node compact-jsonld.js catalog.raw.jsonld catalog.compacted.jsonld
`);
  process.exit(1);
}

// ---- Parse CLI args ----
const [, , inputPath, outputPath] = process.argv;

if (!inputPath || !outputPath) {
  usage();
}

// ---- Main logic ----
async function compactJsonLd(inputPath, outputPath) {
  // Resolve paths
  const inPath = path.resolve(inputPath);
  const outPath = path.resolve(outputPath);

  // Read input
  let input;
  try {
    input = JSON.parse(fs.readFileSync(inPath, "utf8"));
  } catch (err) {
    throw new Error(`Failed to read or parse input file: ${inPath}`);
  }

  if (!input["@context"]) {
    throw new Error("Input JSON-LD document does not contain an @context");
  }

  const context = input["@context"];

  // Expand (normalize RDF graph)
  const expanded = await jsonld.expand(input);

  // Compact using the *internal* context
  const compacted = await jsonld.compact(expanded, context);

  // Ensure the original context is retained as-is
  compacted["@context"] = context;

  // Write output
  fs.writeFileSync(
    outPath,
    JSON.stringify(compacted, null, 2),
    "utf8"
  );

  console.error(`✅ Compacted JSON-LD written to ${outPath}`);
}

// ---- Run ----
compactJsonLd(inputPath, outputPath).catch(err => {
  console.error("❌ JSON-LD compaction failed:");
  console.error(err.message);
  process.exit(2);
});
``