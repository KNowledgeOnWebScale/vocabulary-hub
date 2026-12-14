/**
 * The catalog sources of the Catalogs tab, with one loader per catalog type:
 *  - 'dcat': a public DCAT catalog document (DcatCatalogLoader)
 *  - 'dcat-sparql': a public DCAT catalog read with a query to a SPARQL endpoint (DcatCatalogLoader)
 *  - 'dcat-file': a DCAT catalog file from the user's computer, read in the browser (DcatCatalogLoader)
 *  - 'dcat-ap-feed': an LDES feed of DCAT-AP catalog changes, read with ldes-client (DcatApFeedLoader)
 *  - 'dataspace': assets offered through EDC connectors (DataspaceCatalogLoader)
 */

import type { CatalogLoadOptions, CatalogSourceInput, Feed, LoadedCatalogSource } from "./types";
import { loadDcatCatalog, loadDcatCatalogFile, loadSparqlCatalog } from "./DcatCatalogLoader";
import { loadDcatApFeed } from "./DcatApFeedLoader";
import { describeDataspaceSource, loadDataspaceCatalog } from "./DataspaceCatalogLoader";

/**
 * The hub's data asset registry: a snapshot of the KCONG federated catalogue, as a DCAT catalog. It is
 * published with the hub (public/registry/data-assets.ttl, made by data/generate_kcong_registry.mjs)
 * and loaded at startup like a public DCAT catalog.
 */
export const DATA_ASSET_REGISTRY_URL = new URL(`${import.meta.env.BASE_URL}registry/data-assets.ttl`, window.location.href).href;

export function loadCatalogSource(input: CatalogSourceInput, options: CatalogLoadOptions = {}): Promise<LoadedCatalogSource> {
  switch (input.type) {
    case "dcat":
      return loadDcatCatalog(input.url);
    case "dcat-sparql":
      return loadSparqlCatalog(input.sparql);
    case "dcat-file":
      return loadDcatCatalogFile(input.file);
    case "dcat-ap-feed":
      return loadDcatApFeed(input.url, { ...options, maxMembers: input.maxMembers });
    case "dataspace":
      return loadDataspaceCatalog(input.settings, input.apiKey);
  }
}

/** The entry shown in the source list while a catalog loads. */
export function pendingCatalogSource(input: CatalogSourceInput): Feed {
  if (input.type === "dataspace") {
    return {
      ...describeDataspaceSource(input.settings),
      type: "dataspace",
      dataspace: input.settings,
      active: true,
      isLdesFeed: false,
      loading: true,
    };
  }
  if (input.type === "dcat-sparql") {
    return {
      id: `pending:dcat-sparql:${input.sparql.endpoint}#${input.sparql.query}`,
      name: input.sparql.endpoint,
      url: input.sparql.endpoint,
      type: "dcat-sparql",
      sparql: input.sparql,
      active: true,
      isLdesFeed: false,
      loading: true,
    };
  }
  if (input.type === "dcat-file") {
    return {
      id: `pending:dcat-file:${input.file.name}`,
      name: input.file.name,
      url: input.file.name,
      type: "dcat-file",
      active: true,
      isLdesFeed: false,
      loading: true,
    };
  }
  // A feed added again, with the same or another member limit, gets the same ID, so that its new load replaces the earlier one.
  return {
    id: `pending:${input.type}:${input.url}`,
    name: input.url,
    url: input.url,
    type: input.type,
    active: true,
    isLdesFeed: input.type === "dcat-ap-feed",
    maxMembers: input.type === "dcat-ap-feed" ? input.maxMembers : undefined,
    loading: true,
  };
}
