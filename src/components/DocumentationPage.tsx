import { useState } from 'react';
import { BookOpen, Edit3, Eye } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import "./markdown.css"

const defaultContent = `
# Semantic Assets Hub Demonstrator DeployEMDS

This repository contains the demonstrator of the Semantic Assets Hub (formerly the Vocabulary Hub) created for the deployEMDS project. 

It provides the following interfaces:
- **Home**: Explains in a nutshell what the hub does, and gives an overview of the assets it knows at that moment: its catalog sources, datasets, dataset profiles and alignment pipelines.
- **Catalogs**: Manages the catalog sources the hub knows about (public DCAT catalogs, read from an RDF document or a SPARQL endpoint, DCAT-AP feeds and data space catalogs), and lets users search their datasets. At startup it lists the hub's data asset registry, a snapshot of the KCONG federated catalogue.
- **Dataset Profiles**: Lists the dataset profiles in the hub's profile registry, a Turtle file loaded at startup, and those of the loaded catalogs, with the datasets and pipelines that use them, and lets users define new profiles with a validation resource, such as SHACL shapes.
- **Semantic Alignments**: Lists the alignment pipelines in the hub's alignment registry, a Turtle file loaded at startup, and lets users define new SPARQL-based or RML-based pipelines between dataset profiles.

---

# The deployEMDS proof of concept

In a data space, the same kind of data is often published in different data models, and an application built for one model cannot use the others. The deployEMDS proof of concept (PoC) shows how the Semantic Assets Hub, as the data space's vocabulary hub, closes that gap without changing the application or the data sources. It does so with three kinds of semantic assets:
- **Catalogs** say which datasets exist, and which dataset profile each one follows.
- **Dataset profiles** describe a data model, with the resources to validate data against it, such as SHACL shapes or a JSON Schema.
- **Semantic alignments** turn data of one profile into data of another, with a SPARQL query or an RML mapping.

## The scenario

The PoC's application is a traffic counts dashboard that reads one data model only: traffic counts in W3C SOSA/SSN, as the hub's profile **Traffic counts in SOSA/SSN** (https://w3id.org/deployemds/traffic-counts) describes them. The profile's SHACL shapes, code lists and example data are in public/registry/shapes/, vocabularies/ and examples/. Its IRI is a w3id.org name that does not redirect yet.

The traffic counts come from sources that each have a model of their own:
- **Telraam** (Flanders): a Linked Data Event Stream (LDES) in the OSLO application profile Verkeersmetingen (RDF), offered in the deployEMDS data space through Telraam's provider connector. The stream is also public.
- **Brussels Mobility**: the traffic counts API, with the live counts in JSON and the counting locations in GeoJSON.
- **Department for Transport (DfT)**, Great Britain: the road traffic statistics API, with the raw counts in JSON.
- **Hamburg**: the city's OGC SensorThings API. Its datasets and profile are in the hub, but it has no alignment yet (TBD).

The hub's catalogs describe these sources: the data asset registry for Telraam, and data/catalogs/traffic-counts-mobility-dcat-ap.ttl for the other three. Its profile registry describes their profiles, and its alignment registry holds five alignments to the SOSA/SSN profile:
- **Telraam traffic counts to SOSA/SSN traffic counts**: a SPARQL query, run on each member of the stream;
- **Telraam counting locations to SOSA/SSN traffic counts**: a SPARQL query, on Telraam's locations stream, that gives the road segments their geometry;
- **Brussels live traffic counts to SOSA/SSN traffic counts**: a SPARQL query, on the API's JSON read as JSON-LD;
- **Brussels counting locations to SOSA/SSN traffic counts**: an RML mapping, in YARRRML;
- **DfT raw counts to SOSA/SSN traffic counts**: an RML mapping in YARRRML, followed by a SPARQL update that converts the British local times to UTC.

Two of them need a second resource that the registry cannot hold yet: the JSON-LD context of the Brussels live counts, and the SPARQL update of the DfT raw counts. For now the registry has only their main query or mapping (TBD).

## The flow

The numbers are those of the diagram under **Architecture**.

1. **Discover.** The data consumer, such as the manager of the dashboard, loads catalogs in the hub: the hub's data asset registry, a DCAT catalog such as data/catalogs/traffic-counts-mobility-dcat-ap.ttl, or a data space catalog through their consumer connector. Each dataset shows its dataset profile.
2. **Find the alignments.** The Dataset Profiles page counts, for each profile, the alignments from and to it, and the Semantic Alignments page lists them all, with their source and target profiles. Here: the alignments from the sources' profiles to the SOSA/SSN profile.
3. **Download a pipeline bundle (TBD).** The hub is to give the chosen alignments as a Docker Compose bundle: one RDF-Connect pipeline per alignment, set up with its source dataset, and an Oxigraph triple store.
4. **Run the pipelines.** Each pipeline fetches its source data: an HTTP API, following its pages, or an LDES. For a source in the data space, it goes through the consumer connector: it negotiates a contract, starts a transfer and reads the data through the provider's data plane. It then aligns the data, with a SPARQL query (on Comunica) or an RML mapping (on the RMLMapper), and loads the result into its own named graph of the Oxigraph store. The result follows the SOSA/SSN profile and passes its shapes.
5. **Publish (optional).** The last step of a pipeline can register the store as a data asset on a provider connector, with the SOSA/SSN profile as its mobility data standard, so that other participants of the data space can use the aligned data.
6. **Consume.** The dashboard connects to its consumer connector, lists the datasets of the data space's catalogs, and lets its user pick one. For that dataset it negotiates a contract and starts a transfer (HttpData-PULL), then queries the store with SPARQL through the provider's data plane. A dataset that does not follow the SOSA/SSN profile is refused, with the reason.

A new source then needs only an alignment from its profile, and no change to the dashboard.

## Architecture

[![Architecture of the deployEMDS proof of concept: the Semantic Assets Hub, the data sources, the alignment pipeline bundle with its Oxigraph store, and the data space with its connectors and the traffic counts dashboard](docs/poc-architecture.svg)](docs/poc-architecture.svg)

Select the diagram to open it at full size.

The components:
- **Semantic Assets Hub** (this repository): a static web app that runs in the browser. It has no server: its registries are Turtle files in public/registry/, published with the app, and what users add or edit stays in their browser until they download it into the registry files. It reads catalogs from the web, and data space catalogs through the user's consumer connector, whose API key it keeps in the page's memory only. It describes alignments; it does not run them.
- **Alignment pipelines**: RDF-Connect pipelines (https://github.com/rdf-connect), one per alignment, on the alpha releases of RDF-Connect. Each pipeline is a chain of processors:
  - fetch: HttpFetch, of the HTTP utilities, which now follows an API's pages, or the LDES client processor, which can reach a stream through a data space connector;
  - align: the SPARQL processor, on Comunica, or the RML processor, on the Java runner;
  - load: SPARQL ingest, which writes into the pipeline's named graph of the store;
  - publish: the asset registration processor, for EDC connectors.
- **Oxigraph** (https://github.com/oxigraph/oxigraph): the triple store that holds the aligned data, one named graph per pipeline.
- **EDC connectors**: the connectors of the deployEMDS data space (Eclipse Dataspace Components, version 0.10). A provider connector offers the store as a data asset. The consumer connector of the dashboard, or of a pipeline with a data space source, negotiates the contracts and starts the transfers.
- **Traffic counts dashboard** (deployEMDS — Traffic Counts): a web app that reads traffic counts in the SOSA/SSN profile from the data space and shows them on a map. It started as a copy of the deployEMDS Traffic Prediction Model dashboard.

The paging of HttpFetch, the LDES client processor, the SPARQL processor and the asset registration processor were written for the PoC, and the RML processor was updated for RDF-Connect's alpha releases. None of these is published yet (TBD).

In the PoC, the data consumer runs the alignments, at the edge of the data space. Services in the data space could run them too. Either way, the aligned data can be published back to the data space, as a new data asset or as another distribution of the same dataset.

# Deploying the components

## Semantic Assets Hub

The hub is a static web app, built with Vite. To run it on your computer, with Node.js 26, the current LTS release, as the publishing workflow uses:
\`\`\`sh
npm ci
npm run dev       # the hub at http://localhost:5173/vocabulary-hub/
npm run build     # a static build in dist/, for any web server
\`\`\`

The build serves the hub under the path /vocabulary-hub/ (base in vite.config.ts). Every push to the main branch publishes it on GitHub Pages, at https://knowledgeonwebscale.github.io/vocabulary-hub/, through the workflow .github/workflows/deploy.yml, which also copies docs/ into the site.

To change the registries that everyone sees, edit public/registry/profiles.ttl and public/registry/alignments.ttl, or replace them with the files that **Download registry** gives (see 2.1 and 3.1), and publish the hub again. To refresh the data asset registry, public/registry/data-assets.ttl, see 1.

## Oxigraph

The pipeline bundle is to start its own Oxigraph store (TBD). To run one yourself, for example to load pipelines' output or to try the hub's SPARQL endpoint catalogs, save this as docker-compose.yml and run docker compose up:
\`\`\`yml
services:
  oxigraph:
    image: oxigraph/oxigraph:latest
    container_name: oxigraph
    ports:
      - "7878:7878"
    command: ["serve", "--bind", "0.0.0.0:7878", "--location", "/tmp/oxigraph", "--cors"]
    restart: "no"
\`\`\`

Its SPARQL endpoint is then http://localhost:7878/query, and --cors lets the hub query it from the browser. The data is lost when the container is removed; to keep it, mount a volume on /tmp/oxigraph.

## Alignment pipelines (TBD)

The pipelines cannot be deployed yet. What exists:
- the five alignments, drafted and tested on real data of each source, with output that passes the SOSA/SSN profile's shapes;
- the DfT and Brussels pipelines, run end to end in a development workspace, the Brussels one into a named graph of an Oxigraph store.

Still to come (TBD):
- the release of the new processors, and of the RML processor's update;
- a Docker image with RDF-Connect's JavaScript and Java runners and the processors;
- the bundle download in the hub: a Docker Compose file with a pipeline per chosen alignment, set up with its source, and an Oxigraph store, whose named graphs are emptied before each new load;
- the Telraam pipelines, run end to end.

A pipeline is to be set up with its source dataset (a URL, or a data space asset and its provider), its store and named graph, and, for a data space source, the consumer connector's Management API URL. The connector's API key is to come from an environment variable (EDC_API_KEY): the bundle is to ship an empty .env.example, and API keys are never written into it.

## Data space connectors (EDC)

The PoC uses the connectors of the deployEMDS data space (EDC 0.10). How to deploy a connector of your own is outside this hub: TBD.

What each component needs from a connector:
- the hub: for a data space catalog, the consumer connector's Management API URL and API key, entered in the **Add Catalog** form (see 1.1);
- a pipeline with a data space source: the same, given to the pipeline (TBD, with the bundle);
- the dashboard: the consumer connector's URL and API key, entered when it connects;
- the publish step: a provider connector's Management API URL and API key (TBD).

## Publishing the aligned data (TBD)

The optional last step of a pipeline registers the store on a provider connector as one data asset. The asset's address is the store's SPARQL endpoint (/query): consumers can only send it queries, and with the query parameter union-default-graph, which the bundle is to set, their queries see every named graph. By default the asset has an open policy, and it names the SOSA/SSN profile as its mobilityDataStandard. The step has been tested against a mock connector only.

Before a first registration on a real connector, still to decide (TBD): the provider connector, a store URL that its data plane can reach, the policy and the asset IDs. Consumers of the asset can read everything in the store, so data with different policies needs separate stores.

## Traffic counts dashboard

The dashboard is a separate web app; its repository is not published yet (TBD), nor is a public deployment of it (TBD). With Node.js:
\`\`\`sh
npm install
npm run dev        # the dashboard at http://localhost:5180
npm run build      # a static build in dist/, for any web server
\`\`\`

Its settings, as environment variables or in a .env file: VITE_DATASET_CATALOGS, the provider connectors whose catalogs it lists, and VITE_CONSUMER_URL, the consumer connector its connect form starts with. To try it without the data space, npm run mock starts a mock consumer connector with mock providers, and npm run dev:mock starts the dashboard set up to use it, with the API key "mock-key".

# Running the demonstrator flow

The hub opens on its **Home** page. It explains in a nutshell what the hub does: its three kinds of semantic assets (catalogs, dataset profiles and semantic alignments) and how they fit together. Below that, **Available assets** gives an overview of what the hub knows at that moment, and follows the hub as catalog sources and registries load, or as you add, hide or remove them:
- the number of catalog sources, datasets, dataset profiles and alignment pipelines, each opening its page. The datasets are those of the shown catalog sources, as the Catalogs page lists them;
- the number of datasets per catalog source, also of hidden sources, with the sources that are loading or failed to load;
- how many of the shown datasets conform to a dataset profile the hub knows, can be aligned to another profile (their profile is the source profile of an alignment pipeline), have a distribution in an RDF format, and are offered through a data space;
- the most common distribution formats, with the number of shown datasets that have a distribution in each.

## 1 Catalogs

At startup the Catalogs page lists one catalog source of the hub's own: the **data asset registry**, the Turtle file **public/registry/data-assets.ttl** in this repository. It is a snapshot of the KCONG federated catalogue of Cefriel (https://kcong.cefriel.com:8095/catalogue/), taken on 4 December 2026, with the 293 assets KCONG listed then:
- datasets of the Belgian, Latvian, Swedish and Finnish national access points, with their publisher, dates and the resources they link to, in the format KCONG gives;
- data products offered in the EMDS and German mobility data spaces. A data product's card shows its provider's participant ID, its asset ID and its offer, and its distribution as one offered through a data space, with the DSP address of the provider's connector.

KCONG's API needs a login and does not accept requests from other websites, so the hub cannot read KCONG itself. To take a new snapshot, run node data/generate_kcong_registry.mjs from the repository's folder, with a KCONG account in the KCONG_USERNAME and KCONG_PASSWORD environment variables or in a .env file there. The registry leaves out the people KCONG lists (user names, contact names and e-mail addresses), and the constraints and prices of the offers. It adds what KCONG does not give: the data products **Telraam LDES - Measurements**, **Telraam LDES - Measurements (by page)** and **Telraam LDES - Measurements (by time)** conform to the OSLO application profile Verkeersmetingen (traffic measurements), which is in the profile registry (see 2.1). They are RDF, so the datasets conform to it, not their distributions. The script sets these links, so a new snapshot keeps them. A data space catalog that you add, such as the provider's connector, offers the same assets without the links; there, an asset with the same asset ID and provider shows the profile too, marked as linked in the hub's data asset registry, as long as the registry is listed. Like any catalog source, the registry can be hidden or removed; it is listed again when the page is reloaded.

### 1.1 Adding Catalogs

The hub can load three types of catalog:

- **Public DCAT catalog**: a dcat:Catalog and its datasets, read in one of three ways:
  - **RDF document**: a document in any RDF format (Turtle, JSON-LD, RDF/XML, ...). The hub follows Hydra paging (hydra:next, hydra:nextPage) and HTTP Link headers with rel="next", for up to 20 pages.
  - **SPARQL endpoint**: enter the endpoint URL and a CONSTRUCT or DESCRIBE query; the hub reads the datasets from the RDF the query returns. The form starts with a query for the EU data portal (https://data.europa.eu/sparql): 50 transport datasets (data theme TRAN) with an English title and a distribution in an RDF format or CSV, with those distributions, their publishers and only their English text. The portal answers at most about 50,000 triples per query, roughly 200 datasets with this query, so keep the LIMIT at about 200 or lower. The endpoint must accept requests from other websites (CORS). The query editor gets its highlighting, completion and syntax-error marks from the Semantic Web Language Server (swls, https://github.com/SemanticWebLanguageServer/swls), which runs in the browser. To complete and explain the terms of the vocabularies that the query uses, swls fetches those vocabularies from its LOV mirror (https://ajuvercr.github.io/lov-mirror/), and information about them from the LOV API (https://lov.linkeddata.es/), sending them the names of the query's prefixes. After an edit that leaves the query invalid, the highlighting and marks can take several seconds to catch up. In a query with a subquery, such as the default query, a syntax error currently underlines the whole query. **Expand editor** opens the query in a wide window.
  - **Dropped file**: drop an RDF file in any of those formats anywhere on the hub, on any page, and the hub adds it as a catalog and shows the **Catalogs** page. Your browser reads the file; it is not uploaded. Files in other formats are not added; the hub names them. Nor is a file dropped onto an editor, a text field or an open editor window: the SPARQL query editor inserts the file's text, and elsewhere the pointer shows that the file cannot be dropped there. data/catalogs/traffic-counts-mobility-dcat-ap.ttl in this repository is such a catalog: a mobilityDCAT-AP 3.0.0 description of the Brussels Mobility traffic counts API, the Department for Transport road traffic statistics API for Great Britain, and the SensorThings API of Hamburg. It has a dataset for each kind of data the first two serve: the Brussels counting locations and live counts, and the British count points, raw counts and annual average daily flows. It also has a dataset for each of 50 Hamburg datastreams, the daily count of motor vehicles or of heavy goods vehicles at one counting station. The Brussels and British distributions link to six profiles, one per API output and format, and the Hamburg ones to the registry's generic OGC SensorThings API profile; the catalog only names the seven profiles by their IRIs, and the profile registry describes them with their validation resources.
- **DCAT-AP feed**: a Linked Data Event Stream (LDES) of DCAT-AP catalog changes, as SEMIC's LDES DCAT-AP feeds (https://semiceu.github.io/LDES-DCAT-AP-feeds/) describe them, such as the feeds the hub publishes. The hub reads the whole stream with ldes-client (https://github.com/rdf-connect/ldes-client), following all of its pages. Each member creates, updates or deletes one entity: the catalog, a dataset, a distribution, an agent, ... The hub shows the latest state of every dataset, with its distributions and the name of its publisher, also when the feed describes those in members of their own. Large feeds take a while: the Belgian DCAT-AP feed (https://rdf-connect.github.io/belgium-dcat-ap-feed/index.trig) has about 93,000 members (some 265 MB) and takes two to three minutes. While a feed loads, it shows how many members it has read, and its datasets appear as they are read.

  To look at a large feed quickly, enter a **Maximum members**; leave it empty to read the whole feed. With a maximum, the hub stops after reading that many members, in the order ldes-client reads them, which need not be the order of their timestamps. It then shows the datasets as those members describe them, without what later members add, update or delete: datasets, distributions and publisher names. The source list says when a feed stopped at its maximum. Adding a feed again, with another maximum or none, loads it anew and replaces the datasets it showed.
- **Data space catalog**: the assets that data space participants offer through their EDC connectors, read in one of two ways:
  - **Via my connector**: your connector requests one provider's catalog. Enter the connector's Management API URL and API key, and the provider's DSP address and participant ID (filled in from the address as a did:web identifier).
  - **Federated catalogue**: a federated catalogue node returns every catalog it has crawled. Enter its catalogue API URL and API key.

  The API key is only sent to the URL you enter. It is kept in memory while the page is open and never stored or exported.

To add a catalog:

1. Navigate to the **Catalogs** page
2. Click the "Add Catalog" button
3. Select the catalog type, then enter its URL or its SPARQL endpoint and query, or, for a data space catalog, enter its connection details
4. The system will automatically discover and list available datasets

To add an RDF file from your computer, drop it anywhere on the hub instead.

The catalogs you add are remembered in your browser, with whether they are shown, and loaded again on your next visit; removing a catalog forgets it. A data space catalog is remembered without its API key: after a reload it waits in the list until you enter the key again. A dropped file is remembered with its text, up to 1 MB; a larger file still loads, but is not remembered, and the list says so. The browser keeps about 5 MB for the hub, shared with the profiles and pipelines added or edited in it. The data asset registry is always listed, so it is not remembered.

Each catalog source shows its type and number of datasets, or the reason it could not be loaded. Removing a source that is still loading stops its load.

Notes:

The hub starts without catalogs and does not store the ones you add: add them again after reloading the page.

### 1.2 Browsing Datasets

Once catalogs are added, you can:

- **Search** datasets by title, description, or publisher
- **Filter** the datasets on keywords

Each dataset card lists the dataset's distributions, one entry each: the access URL, and below it the download URL, marked with a download icon, when that is a different URL. A badge in front shows the data format when the catalog states one, from dct:format or else dcat:mediaType. Hover over a link to see its full URL. A distribution offered through a data space, whose access service (dcat:accessService) has the provider's participant ID (dspace:participantId), is marked in teal with a **Data space** badge. It shows the address of the provider's connector (the service's dcat:endpointURL) and the provider's participant ID, and then its own URLs, if it has any. A distribution with a profile of its own, other than the dataset's, ends with a link to that profile.

## 2 Dataset Profiles

This page keeps track of the dataset profiles used in the published datasets and alignment pipelines.
The concept of a *Dataset Profile* is used to provide a comprehensive description of a dataset, 
based on the availability of both the used ontologies, and associated SHACL shape assigned to 
the contents of a dataset.

The hub finds a dataset's profile in its catalog: a prof:Profile that the catalog describes, linked through the dataset's dct:conformsTo. mobilityDCAT-AP catalogs link profiles from the distributions instead, through their mobilitydcatap:mobilityDataStandard or dct:conformsTo, and the hub reads the profile of each distribution. That suits data that is not RDF. SHACL shapes check RDF in any serialization, but a JSON Schema checks only JSON, so each format of such data has its own profile. A dataset whose distributions all have the same profile has that profile too. A catalog can also only name a profile, by its IRI, in those properties; then the dataset's card shows the profile when the profile registry or another loaded catalog describes it.

### 2.1 The profile registry

The hub's own dataset profiles are listed in its profile registry: the Turtle file **public/registry/profiles.ttl** in this repository. The hub loads it at startup, so changing that file changes the registry for everyone. Its header comment shows how a profile and its validation resource are described. Besides the data models of particular APIs, it has a generic profile, **OGC SensorThings API Profile (JSON)**, for the data of any SensorThings API service, version 1.0 or 1.1, with a JSON Schema; a catalog links a distribution to it by its IRI, urn:projects:deployEMDS:profiles:ogc-sensorthings-api.

Profiles that users add or edit in the hub are kept in their own browser, on top of the registry file. This is a proof of concept, so that storage is not guaranteed: clearing the browser's site data removes them. **Download registry** gives the registry file with the browser's profiles: those added are appended, and those edited replace the file's description of them, with a comment where it was. The file's other text, comments included, stays as it is. Replace public/registry/profiles.ttl with it to publish them.

The page lists the registry's profiles together with those of the loaded catalogs, and says where each one comes from. When a catalog describes a profile that the registry also describes, the page shows the registry's description.

### 2.2 Adding a profile

1. Select **New profile** in the **Profile registry** panel
2. Enter a name for the profile
3. Optionally, enter its IRI. Catalogs link datasets to a profile by its IRI, so use the IRI they use. Without one, the hub makes a urn:uuid IRI
4. Optionally, add a description
5. Choose the language of the profile's validation resource: SHACL shapes, a ShEx schema or a JSON Schema
6. Enter the validation resource in the form's editor, or link to the document that holds it
7. Select **Add profile**. The hub first checks that the IRI is absolute and that no listed profile has it, that entered SHACL shapes are Turtle that uses SHACL, that an entered JSON Schema is JSON, and that a link is an http(s) URL

The form's editor is Monaco, the editor of VS Code. It highlights SHACL shapes, ShEx schemas and JSON Schemas. For SHACL shapes, the Semantic Web Language Server (swls) also marks Turtle syntax errors, and completes and explains the terms of the vocabularies that the shapes use, such as SHACL. To do so, it fetches those vocabularies from its LOV mirror (https://ajuvercr.github.io/lov-mirror/), and information about them from the LOV API (https://lov.linkeddata.es/), sending them the names of the shapes' prefixes. The editor and swls take several megabytes, so the browser loads them only when the form first shows the editor. **Expand editor** opens the validation resource in a wide window.

### 2.3 Editing a profile

Any profile of the registry can be edited in place: select the pencil button on its card, and the card turns into a form with the profile's name, description and validation resource; its IRI stays, as catalogs link datasets to the profile by it. Several cards can be edited at once, and a draft in the **New profile** form stays as it is meanwhile. **Cancel** leaves the profile as it was; **Save changes** keeps the edit in this browser, and the page shows it instead of the file's version, marked as edited in this browser. An edit changes only what you change: the profile's other statements, such as its other resources and the languages of its texts, stay as they are, and dct:modified records when it was edited. A validation resource in a language the hub does not know, such as a CSVW table schema, keeps the language the registry states. To change a linked validation resource itself, choose **Enter it here**: the editor starts from the linked document's text, and the registry then keeps that text with the profile. The undo button on an edited card discards the edit, back to the file's version. Profiles that only a loaded catalog describes cannot be edited: their catalog describes them.

### 2.4 Browsing profiles

Each profile card shows the profile's IRI, where it comes from, its description and its validation resource. A linked validation resource is fetched and shown under its link, which works only when its server lets other websites read it (CORS). The validation resource shows in the same editor as in the form, read-only, with its highlighting and long lines wrapped; a resource in a language the hub does not know, such as a CSVW table schema, is highlighted as JSON when it is JSON. **Expand** opens it in a wide window. A card's resource is fetched and shown when the card comes into view. Showing SHACL shapes starts swls, which fetches the vocabularies they use, as for the form. The card also counts the datasets that use the profile, whether their catalog describes the profile or only names it, in the dct:conformsTo of the dataset or of a distribution, or in a distribution's mobilitydcatap:mobilityDataStandard, the data space assets of other sources that the data asset registry links to it, and the alignment pipelines that align from or to it. Search by name, IRI or description. Profiles added in this browser can be removed from it, and profiles edited in it can go back to the file's version.

## 3 Semantic Alignments

### 3.1 The alignment registry

The hub's alignment pipelines are listed in its alignment registry: the Turtle file **public/registry/alignments.ttl** in this repository. The hub loads it at startup, so changing that file changes the registry for everyone. Its header comment shows how a pipeline is described.

The registry holds the five alignments of the deployEMDS PoC, from the profiles of Telraam, Brussels Mobility and the DfT to the SOSA/SSN traffic counts profile (see **The deployEMDS proof of concept**).

Pipelines that users add or edit in the hub are kept in their own browser, on top of the registry file. This is a proof of concept, so that storage is not guaranteed: clearing the browser's site data removes them. **Download registry** gives the registry file with the browser's pipelines: those added are appended, and those edited replace the file's description of them, with a comment where it was. The file's other text, comments included, stays as it is. Replace public/registry/alignments.ttl with it to publish them.

### 3.2 Adding a pipeline

1. Select **New pipeline** in the **Alignment registry** panel
2. Choose the pipeline type: **SPARQL-based** (a SPARQL CONSTRUCT query over source data in RDF) or **RML-based** (an RML mapping, for example from JSON or CSV data). An RML mapping can be in either of two syntaxes: **RML (Turtle)**, RML's own, or **YARRRML (YAML)**, a YAML syntax for RML rules (https://w3id.org/yarrrml/spec/). Choose one under **Mapping syntax**
3. Enter a name for the pipeline
4. Select the source and target dataset profiles that the pipeline aligns between. The lists hold the profiles of the profile registry and of the loaded catalogs, and the profiles the alignment registry already uses: if a profile is missing, add it on the Dataset Profiles page, or add a catalog that describes it
5. Optionally, add keywords separated by commas
6. Enter the SPARQL CONSTRUCT query, or the RML mapping in the syntax you chose, that performs the alignment
7. Select **Add pipeline**. The hub first checks that the query is a CONSTRUCT query, or that the mapping is valid Turtle that uses RML. It checks a YARRRML mapping by converting it to RML with RMLio's yarrrml-parser: the mapping is refused when it is not valid YAML, when the parser reports an error, or when it defines no mapping. The hub keeps the YARRRML as you wrote it, with the media type application/yaml and dct:conformsTo the YARRRML specification; the RML is used only for the check

The query or mapping goes into the same editor as a profile's validation resource (see 2.2): the Semantic Web Language Server (swls) highlights SPARQL queries and RML mappings in Turtle, marks their syntax errors, and completes and explains the terms of the vocabularies they use, which it fetches as described there. A YARRRML mapping is highlighted as YAML, and nothing more: swls does not read YARRRML, so its errors show when you add the pipeline. **Expand editor** opens the query or mapping in a wide window.

### 3.3 Editing a pipeline

Any pipeline of the registry can be edited: select the pencil button on its card. The form opens with the pipeline's name, profiles, keywords, and its query or mapping; its type and IRI stay. An RML mapping can change its syntax: the other syntax starts from an empty mapping, and saving replaces the mapping, its media type and the standard it conforms to. **Save changes** keeps the edit in this browser, and the list shows it instead of the file's version, marked as edited in this browser. An edit changes only what you change, and dct:modified records when it was edited. A query or mapping that the registry links to stays linked unless you change its text or its syntax, and the hub checks a query or mapping only when you changed it. The undo button on an edited card discards the edit, back to the file's version.

### 3.4 Browsing pipelines

The **Alignment pipelines** list shows every pipeline in the registry with its type (**RML (YARRRML)** for an RML mapping in YARRRML), its source and target dataset profiles, and its query or mapping. Search by name, or filter by keyword. Pipelines added in this browser can be removed from it, and pipelines edited in it can go back to the file's version.

Notes:

The hub does not run pipelines. The PoC's alignments run as RDF-Connect pipelines; their download from the hub is still to come (TBD, see **Deploying the components**).

---

# Mapping to data spaces components

The role of the Semantic Assets Hub, which acts as the data space's **vocabulary hub**, is to work in tandem with the existing data space actors to facilitate the publishing and integration of semantically rich data in the data space. This demonstrator centralized different parts of this process into a single Web interface, that can be separated into different components in the data space.

- **Catalogs** The catalogs interface loading the DCAT catalogs, DCAT-AP feeds and data space catalogs in the ecosystem represents the role of the **data catalog** in the data spaces ecosystem. Here, datasets are added, shared and published.

- **Dataset profiles** The dataset profiles interface gives an overview of the used profiles in the dataset metadata and pipelines available in the data space. These can be persisted in the vocabulary hub service, or discovered ad hoc by processing the dataset and alignment metadata available in the vocabulary hub and data catalog.

- **Semantic alignments** The semantic alignments interface provides an overview of the alignment information that is registered in the **vocabulary hub**. The execution of these pipelines takes the form of the **data consumer** retrieving the SPARQL CONSTRUCT queries or RML mappings used to convert from a source to a target profile, executing them over the source inputs from the **data catalog** according to the pipeline source and target profiles, and inserting the resulting RDF in the aligned profile in their local graph store.
`;

export function DocumentationPage() {
  

  return (
    <div className="max-w-4xl mx-auto">
      <div className="bg-white rounded-lg shadow-sm border border-gray-200">
        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-blue-600" />
              <h2 className="text-gray-900">Documentation</h2>
            </div>
          </div>
        </div>
        <div className="p-8 prose prose-blue max-w-none">
          <ReactMarkdown
            components={{
              h1: ({ children }) => (
                <h1 className="text-gray-900 mt-8 mb-4 pb-3 border-b border-gray-200 first:mt-0">
                  {children}
                </h1>
              ),
              h2: ({ children }) => (
                <h2 className="text-gray-900 mt-8 mb-3">
                  {children}
                </h2>
              ),
              h3: ({ children }) => (
                <h3 className="text-gray-900 mt-6 mb-2">
                  {children}
                </h3>
              ),
              p: ({ children }) => (
                <p className="text-gray-700 leading-relaxed mb-4">
                  {children}
                </p>
              ),
              ul: ({ children }) => (
                <ul className="list-disc list-inside text-gray-700 mb-4 space-y-1">
                  {children}
                </ul>
              ),
              ol: ({ children }) => (
                <ol className="list-decimal list-inside text-gray-700 mb-4 space-y-1">
                  {children}
                </ol>
              ),
              li: ({ children }) => (
                <li className="text-gray-700 ml-4">
                  {children}
                </li>
              ),
              code: ({ className, children }) => {
                const isBlock = className?.includes('language-');
                if (isBlock) {
                  return (
                    <pre className="bg-gray-900 text-gray-100 p-4 rounded-lg overflow-x-auto mb-4">
                      <code className="text-sm">{children}</code>
                    </pre>
                  );
                }
                return (
                  <code className="bg-gray-100 text-gray-800 px-1.5 py-0.5 rounded text-sm">
                    {children}
                  </code>
                );
              },
              blockquote: ({ children }) => (
                <blockquote className="border-l-4 border-blue-500 pl-4 italic text-gray-600 my-4">
                  {children}
                </blockquote>
              ),
              hr: () => (
                <hr className="border-gray-200 my-8" />
              ),
              strong: ({ children }) => (
                <strong className="text-gray-900">
                  {children}
                </strong>
              ),
              a: ({ href, children }) => (
                <a
                  href={href}
                  className="text-blue-600 hover:text-blue-800 underline"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {children}
                </a>
              ),
            }}
          >
            {defaultContent}
          </ReactMarkdown>
        </div>
      </div>
    </div>
  );
}
