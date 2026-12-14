/**
 * What the hub's registries (alignment pipelines, dataset profiles) have in common:
 * - Each registry is a Turtle file that is published with the hub and loaded at startup.
 * - What users add in the hub is kept in their browser (localStorage) as Turtle blocks without
 *   prefixes, one per entry, and listed on top of the file's entries. This is a proof of concept,
 *   so that storage is best effort.
 * - Users can also edit any entry, including the file's. The edited entry is kept in the browser like
 *   an addition, under the same IRI, and is listed instead of the file's.
 * - Downloading a registry gives its file with the browser's entries: the added ones appended, and
 *   the edited ones in place of the file's.
 */

import type { Quad, Quad_Subject, Term } from "@rdfjs/types";
import { DataFactory, type QuadStore } from "./rdf";
import { turtleIri, turtleStatements } from "./turtleText";

export { turtleIri, turtleLiteral, turtleLongLiteral, writeTurtle } from "./turtleText";

const DCT_TITLE = "http://purl.org/dc/terms/title";
const DCT_DESCRIPTION = "http://purl.org/dc/terms/description";
const DCT_CREATED = "http://purl.org/dc/terms/created";
const DCT_MODIFIED = "http://purl.org/dc/terms/modified";
const XSD_DATE_TIME = "http://www.w3.org/2001/XMLSchema#dateTime";

/** An entry added or edited in this browser: the Turtle block that describes it, without prefixes. */
export interface BrowserAddition {
  id: string;
  turtle: string;
}

/** The additions kept in this browser under `storageKey`. Storage that cannot be read gives none. */
export function readBrowserAdditions(storageKey: string): BrowserAddition[] {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (!Array.isArray(stored?.additions)) return [];
    return stored.additions.filter((addition: Partial<BrowserAddition> | null) =>
      typeof addition?.id === "string" && typeof addition?.turtle === "string");
  } catch {
    return [];
  }
}

/** Keeps the additions in this browser under `storageKey`. Best effort: this is a proof of concept. */
export function writeBrowserAdditions(storageKey: string, additions: BrowserAddition[]): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ version: 1, additions }));
  } catch (error) {
    console.error(`Could not keep the registry additions in this browser (${storageKey})`, error);
  }
}

/** The parts of a registry download: the file, and this browser's added and edited entries. */
export interface RegistryDownloadParts {
  /** The registry file as loaded; `fallback` stands in for a file that could not be loaded. */
  fileText?: string;
  fileUrl: string;
  fallback: string;
  /** The prefixes the Turtle of browser entries uses. */
  prefixes: string;
  added: { heading: string; entries: BrowserAddition[] };
  edited: { heading: string; entries: BrowserAddition[] };
}

/**
 * The registry file with this browser's entries. The file's statements about an edited entry are taken
 * out, and a comment marks where they were; the rest of the file, comments included, stays as it is.
 * The added and the edited entries follow, each group under its heading and after the prefixes they use
 * (Turtle allows prefixes to be declared again).
 */
export function registryFileWithBrowserEntries({ fileText, fileUrl, fallback, prefixes, added, edited }: RegistryDownloadParts): string {
  const editedIds = new Set(edited.entries.map((entry) => entry.id));
  const file = fileText?.trimEnd() ? withoutStatementsAbout(fileText, editedIds, fileUrl).trimEnd() : fallback;
  const parts = [file];
  for (const group of [added, edited]) {
    if (group.entries.length) parts.push([group.heading, prefixes, ...group.entries.map((entry) => entry.turtle)].join("\n\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

/** The Turtle text without its statements about the given subjects; a comment marks where each subject's statements were. */
function withoutStatementsAbout(text: string, subjects: Set<string>, base: string): string {
  const marked = new Set<string>();
  let result = "";
  let at = 0;
  for (const statement of turtleStatements(text, base)) {
    if (!statement.subject || !subjects.has(statement.subject)) continue;
    result += text.slice(at, statement.start);
    if (!marked.has(statement.subject)) {
      result += `# ${turtleIri(statement.subject)} was edited in the browser: its description is below.`;
      marked.add(statement.subject);
    }
    at = statement.end;
  }
  return (result + text.slice(at)).replace(/\n{3,}/g, "\n\n");
}

/** The quads that describe a subject: its own, and those of the blank nodes it uses, as a registry entry is written. */
export function entryQuads(store: QuadStore, subject: Term): Quad[] {
  const quads: Quad[] = [];
  const seen = new Set<string>();
  const queue: Term[] = [subject];
  while (queue.length) {
    const node = queue.shift()!;
    const key = `${node.termType}:${node.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const quad of store.getQuads(node, null, null, null)) {
      quads.push(quad);
      if (quad.object.termType === "BlankNode") queue.push(quad.object);
    }
  }
  return quads;
}

/**
 * The entry's quads with one text value changed: the `predicate` literal of `subject` that reads `before`
 * becomes `after`, in the same language. An empty `after` removes it; a value that was not there is added,
 * after the subject's other values of the predicate or its title, in the language of its title.
 */
export function replaceText(quads: Quad[], subject: Quad_Subject, predicate: string, before: string, after: string): Quad[] {
  const old = before.trim();
  const next = after.trim();
  if (old === next) return quads;
  const isValue = (quad: Quad) => quad.subject.equals(subject) && quad.predicate.value === predicate && quad.object.termType === "Literal";
  const index = old ? quads.findIndex((quad) => isValue(quad) && quad.object.value.trim() === old) : -1;
  const title = quads.find((quad) => quad.subject.equals(subject) && quad.predicate.value === DCT_TITLE && quad.object.termType === "Literal");
  const language = index >= 0 ? languageOf(quads[index].object) : title ? languageOf(title.object) : undefined;
  const replacement = next ? [DataFactory.quad(subject, DataFactory.namedNode(predicate), DataFactory.literal(next, language))] : [];
  if (index >= 0) return [...quads.slice(0, index), ...replacement, ...quads.slice(index + 1)];
  return insertAfter(quads, (quad) => isValue(quad) || quad === title, replacement);
}

/** The entry's quads with `subject`'s dct:modified set to `date`. */
export function setModified(quads: Quad[], subject: Quad_Subject, date: Date): Quad[] {
  const kept = quads.filter((quad) => !(quad.subject.equals(subject) && quad.predicate.value === DCT_MODIFIED));
  const modified = DataFactory.quad(subject, DataFactory.namedNode(DCT_MODIFIED), DataFactory.literal(date.toISOString(), DataFactory.namedNode(XSD_DATE_TIME)));
  return insertAfter(kept, (quad) => quad.subject.equals(subject) && [DCT_TITLE, DCT_DESCRIPTION, DCT_CREATED].includes(quad.predicate.value), [modified]);
}

/** The quads with `inserted` after the last quad that `after` accepts, or after the first quad when none does. */
export function insertAfter(quads: Quad[], after: (quad: Quad) => boolean, inserted: Quad[]): Quad[] {
  let index = -1;
  quads.forEach((quad, at) => {
    if (after(quad)) index = at;
  });
  const at = index >= 0 ? index + 1 : Math.min(1, quads.length);
  return [...quads.slice(0, at), ...inserted, ...quads.slice(at)];
}

function languageOf(term: Term): string | undefined {
  return term.termType === "Literal" && term.language ? term.language : undefined;
}
