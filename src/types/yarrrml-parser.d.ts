declare module "@rmlio/yarrrml-parser/lib/rml-generator" {
  import type { Quad } from "@rdfjs/types";

  /** Converts YARRRML to RML rules. */
  class YarrrmlToRml {
    constructor(options?: { class?: boolean; externalReferences?: Record<string, string>; includeMetadata?: boolean });
    /**
     * The RML rules, as quads. Throws when the text is not YAML (error code INVALID_YAML) or cannot be read as
     * YARRRML (INVALID_YARRRML). Other problems are logged: see getLogger.
     */
    convert(yarrrml: string): Quad[];
    /** The messages of the last conversion; levels are 'ERROR', 'WARN', 'INFO', 'DEBUG' and 'TRACE'. */
    getLogger(): { has(level: string): boolean; getAll(): Array<{ level: string; message: string }> };
    getPrefixes(): Record<string, string>;
    getBaseIRI(): string;
  }
  export = YarrrmlToRml;
}

declare module "@rmlio/yarrrml-parser/lib/r2rml-generator" {
  const YarrrmlToR2Rml: any;
  export = YarrrmlToR2Rml;
}
