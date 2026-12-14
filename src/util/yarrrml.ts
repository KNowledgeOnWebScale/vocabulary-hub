/**
 * YARRRML, the YAML syntax of RML mappings (https://w3id.org/yarrrml/spec/).
 *
 * - The registry marks a mapping in YARRRML on the resource that holds it: its media type is YAML (dcat:mediaType
 *   "application/yaml"), or it conforms to the YARRRML specification (dct:conformsTo <https://w3id.org/yarrrml/spec/>).
 *   Without a media type, a mapping that the registry links to in a .yml or .yaml document is in YARRRML too.
 * - The hub keeps a YARRRML mapping as it was written. It converts it to RML only to check it, with RMLio's
 *   yarrrml-parser, which loads on first use. The parser writes RML in its original namespaces
 *   (http://semweb.mmlab.be/ns/rml# and R2RML's), not in those of RML-Core (http://w3id.org/rml/).
 */
import type { Quad } from "@rdfjs/types";

export const YARRRML_SPEC = "https://w3id.org/yarrrml/spec/";

/** The media type of YAML (RFC 9512). */
export const YAML_MEDIA_TYPE = "application/yaml";

const YAML_MEDIA_TYPES = new Set([YAML_MEDIA_TYPE, "text/yaml", "application/x-yaml", "text/x-yaml"]);
/** A media type may be given as an IANA IRI, as in dct:format <https://www.iana.org/assignments/media-types/text/turtle>. */
const IANA_MEDIA_TYPES = /^https?:\/\/www\.iana\.org\/assignments\/media-types\//i;
/** The specification, at its w3id.org IRI or at the rml.io page that it redirects to. */
const YARRRML_SPECS = /^https?:\/\/(w3id\.org|rml\.io)\/yarrrml(\/|$)/i;
const R2RML_TRIPLES_MAP = "http://www.w3.org/ns/r2rml#TriplesMap";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

/** Whether the resource that holds an RML mapping says that the mapping is in YARRRML. */
export function describesYarrrml({ mediaTypes, conformsTo, artifact }: { mediaTypes: string[]; conformsTo: string[]; artifact: string }): boolean {
  if (conformsTo.some((standard) => YARRRML_SPECS.test(standard))) return true;
  if (mediaTypes.length > 0) {
    return mediaTypes.some((type) => YAML_MEDIA_TYPES.has(type.replace(IANA_MEDIA_TYPES, "").split(";")[0].trim().toLowerCase()));
  }
  return /^https?:\/\/\S+\.ya?ml([?#]\S*)?$/i.test(artifact.trim());
}

/**
 * The RML rules of a YARRRML mapping. Throws an Error that tells the user what to fix: the text is not YAML, the
 * parser reports an error, or the mapping has no triples map.
 */
export async function yarrrmlToRml(yarrrml: string): Promise<Quad[]> {
  const { default: YarrrmlToRml } = await import("@rmlio/yarrrml-parser/lib/rml-generator");
  const parser = new YarrrmlToRml();
  // The parser logs its errors and goes on; it throws only when it cannot go on.
  const loggedErrors = () => parser.getLogger().getAll().filter((entry) => entry.level === "ERROR").map((entry) => entry.message);
  let quads: Quad[];
  try {
    quads = parser.convert(yarrrml);
  } catch (error) {
    const { code, message, parsedLine, snippet } = error as { code?: string; message?: string; parsedLine?: number; snippet?: string };
    if (code === "INVALID_YAML") {
      throw new Error(`The YARRRML mapping is not valid YAML: ${message}${parsedLine !== undefined ? ` (line ${parsedLine}${snippet ? `: ${snippet.trim()}` : ""})` : ""}`);
    }
    // When the parser gives up, an error that it logged first says more than the exception does.
    const logged = loggedErrors();
    throw new Error(`The YARRRML mapping cannot be converted to RML: ${logged.length > 0 ? logged.join(" ") : message ?? String(error)}`);
  }
  const logged = loggedErrors();
  if (logged.length > 0) throw new Error(`The YARRRML mapping has errors: ${logged.join(" ")}`);
  if (!quads.some((quad) => quad.predicate.value === RDF_TYPE && quad.object.value === R2RML_TRIPLES_MAP)) {
    throw new Error("The YARRRML mapping defines no mappings: give it a mappings key with at least one mapping.");
  }
  return quads;
}
