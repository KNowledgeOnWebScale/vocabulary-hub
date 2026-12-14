/**
 * Turtle as text, for the hub's registries:
 * - terms written as Turtle (IRIs and literals);
 * - `writeTurtle`, which writes a small graph, such as one registry entry, as readable Turtle statements;
 * - `turtleStatements`, which finds the statements of a Turtle document and their subjects, so that the
 *   statements about an entry can be taken out of a registry file while the rest of it, comments
 *   included, stays as it was written.
 */

import type { Quad, Term } from "@rdfjs/types";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
const RDF_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString";

/** An IRI in Turtle. Throws when the value has characters an IRI cannot have. */
export function turtleIri(value: string): string {
  if (!/^[^\s<>"{}|^`\\]*$/.test(value)) throw new Error(`Not a valid IRI: ${value}`);
  return `<${value}>`;
}

/** A single-line string literal in Turtle. */
export function turtleLiteral(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r")}"`;
}

/** A multi-line string literal in Turtle: newlines stay as they are; backslashes and quotes are escaped. */
export function turtleLongLiteral(value: string): string {
  return `"""${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"""`;
}

export interface TurtleWriteOptions {
  /** The prefixes the text is read with, by name: IRIs in these namespaces are written as prefixed names. */
  prefixes: Record<string, string>;
  /**
   * The URL of the document the text belongs to. IRIs in its folder are written relative to it, as the
   * registry files write the documents next to them, and the document itself as <>.
   */
  base?: string;
}

/**
 * The graph as Turtle: one statement per subject IRI, in the order the subjects first appear, with
 * the predicates in the order they first appear. A blank node that is the object of one triple only
 * is written in place, as [ ... ]; other blank nodes get a label.
 */
export function writeTurtle(quads: Quad[], options: TurtleWriteOptions): string {
  const bySubject = new Map<string, { subject: Term; quads: Quad[] }>();
  const uses = new Map<string, number>();
  for (const quad of quads) {
    const key = termKey(quad.subject);
    const entry = bySubject.get(key) ?? { subject: quad.subject, quads: [] };
    entry.quads.push(quad);
    bySubject.set(key, entry);
    if (quad.object.termType === "BlankNode") uses.set(quad.object.value, (uses.get(quad.object.value) ?? 0) + 1);
  }

  const folder = options.base ? new URL(".", options.base).href : undefined;
  const prefixes = Object.entries(options.prefixes).sort((a, b) => b[1].length - a[1].length);
  const iri = (value: string): string => {
    if (options.base && value === options.base) return "<>";
    if (folder && value.startsWith(folder) && value.length > folder.length && !/^[#?]/.test(value.slice(folder.length))) {
      return turtleIri(value.slice(folder.length));
    }
    for (const [name, namespace] of prefixes) {
      const local = value.slice(namespace.length);
      if (value.startsWith(namespace) && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(local)) return `${name}:${local}`;
    }
    return turtleIri(value);
  };
  const literal = (term: Term & { termType: "Literal" }): string => {
    const text = term.value.includes("\n") ? turtleLongLiteral(term.value) : turtleLiteral(term.value);
    if (term.language) return `${text}@${term.language}`;
    const datatype = term.datatype?.value;
    return datatype && datatype !== XSD_STRING && datatype !== RDF_LANG_STRING ? `${text}^^${iri(datatype)}` : text;
  };

  const inline = (term: Term) => term.termType === "BlankNode" && uses.get(term.value) === 1 && bySubject.has(termKey(term));
  const written = new Set<string>();
  const indent = (depth: number) => "    ".repeat(depth);

  const object = (term: Term, depth: number): string => {
    if (term.termType === "NamedNode") return iri(term.value);
    if (term.termType === "Literal") return literal(term as Term & { termType: "Literal" });
    if (term.termType === "BlankNode") {
      if (inline(term) && !written.has(termKey(term))) {
        written.add(termKey(term));
        return `[\n${properties(bySubject.get(termKey(term))!.quads, depth + 1)}\n${indent(depth)}]`;
      }
      return `_:${term.value}`;
    }
    throw new Error(`Cannot write a ${term.termType} in Turtle.`);
  };

  const properties = (subjectQuads: Quad[], depth: number): string => {
    const byPredicate = new Map<string, Term[]>();
    for (const quad of subjectQuads) byPredicate.set(quad.predicate.value, [...(byPredicate.get(quad.predicate.value) ?? []), quad.object]);
    return [...byPredicate]
      .map(([predicate, objects]) =>
        `${indent(depth)}${predicate === RDF_TYPE ? "a" : iri(predicate)} ${objects.map((term) => object(term, depth)).join(", ")}`)
      .join(" ;\n");
  };

  const statements: string[] = [];
  for (const [key, { subject, quads: subjectQuads }] of bySubject) {
    if (inline(subject) || written.has(key)) continue;
    written.add(key);
    const head = subject.termType === "NamedNode" ? iri(subject.value) : `_:${subject.value}`;
    statements.push(`${head}\n${properties(subjectQuads, 1)} .`);
  }
  return statements.join("\n\n");
}

function termKey(term: Term): string {
  return `${term.termType}:${term.value}`;
}

/** A statement in a Turtle document: where it starts and ends, and its subject's IRI when the subject is an IRI. */
export interface TurtleStatement {
  start: number;
  /** Just after the statement's closing dot. */
  end: number;
  subject?: string;
}

/**
 * The statements of a Turtle document, with their subjects' IRIs resolved against `base` and the
 * prefixes the document declares. Directives (@prefix, @base, PREFIX, BASE) are statements without a
 * subject. The text is assumed to be valid Turtle: the hub checks that before it splits a file.
 */
export function turtleStatements(text: string, base: string): TurtleStatement[] {
  const statements: TurtleStatement[] = [];
  const prefixes: Record<string, string> = {};
  let currentBase = base;
  let i = 0;

  const skipSpace = () => {
    while (i < text.length) {
      if (/\s/.test(text[i])) i++;
      else if (text[i] === "#") while (i < text.length && text[i] !== "\n") i++;
      else break;
    }
  };
  const readIri = () => {
    const end = text.indexOf(">", i);
    const value = text.slice(i + 1, end);
    i = end + 1;
    return value;
  };
  const skipString = () => {
    const quote = text[i];
    const long = text.startsWith(quote.repeat(3), i);
    i += long ? 3 : 1;
    while (i < text.length) {
      if (text[i] === "\\") i += 2;
      else if (long ? text.startsWith(quote.repeat(3), i) : text[i] === quote) {
        i += long ? 3 : 1;
        return;
      } else i++;
    }
  };
  const isStatementEnd = (at: number) => text[at] === "." && (at + 1 >= text.length || /[\s#]/.test(text[at + 1]));
  const readWord = () => {
    const start = i;
    while (i < text.length && !/[\s<>"'[\]();,#]/.test(text[i]) && !isStatementEnd(i)) i++;
    return text.slice(start, i);
  };
  const resolve = (iri: string) => new URL(iri, currentBase).href;
  const expand = (name: string) => {
    const colon = name.indexOf(":");
    const namespace = prefixes[name.slice(0, colon)];
    return namespace === undefined ? undefined : namespace + name.slice(colon + 1).replace(/\\(.)/g, "$1");
  };

  while (true) {
    skipSpace();
    if (i >= text.length) break;
    const start = i;
    const tokens: string[] = [];
    let subject: string | undefined;
    let depth = 0;
    let sparqlDirective = false;

    while (i < text.length) {
      skipSpace();
      const char = text[i];
      if (char === "<") {
        const value = readIri();
        if (tokens.length === 0) subject = resolve(value);
        tokens.push(`<${value}>`);
        if (sparqlDirective && tokens.length === (tokens[0].toUpperCase() === "PREFIX" ? 3 : 2)) break;
      } else if (char === '"' || char === "'") {
        skipString();
        tokens.push('""');
      } else if (char === "[" || char === "(") {
        depth++;
        i++;
        tokens.push(char);
      } else if (char === "]" || char === ")") {
        depth--;
        i++;
        tokens.push(char);
      } else if (char === "," || char === ";") {
        i++;
        tokens.push(char);
      } else if (depth === 0 && isStatementEnd(i)) {
        i++;
        break;
      } else {
        const word = readWord() || text[i++];
        if (tokens.length === 0) {
          sparqlDirective = /^(PREFIX|BASE)$/i.test(word);
          if (!word.startsWith("@") && !sparqlDirective && !word.startsWith("_:") && word.includes(":")) subject = expand(word);
        }
        tokens.push(word);
      }
    }

    const keyword = tokens[0]?.replace(/^@/, "").toLowerCase();
    if (keyword === "prefix" && tokens[1]?.endsWith(":") && tokens[2]?.startsWith("<")) {
      prefixes[tokens[1].slice(0, -1)] = resolve(tokens[2].slice(1, -1));
      subject = undefined;
    } else if (keyword === "base" && tokens[1]?.startsWith("<")) {
      currentBase = resolve(tokens[1].slice(1, -1));
      subject = undefined;
    }
    statements.push({ start, end: i, subject });
  }
  return statements;
}
