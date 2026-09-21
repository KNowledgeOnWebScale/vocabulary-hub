// 'PT1H', 'PT1D'

// const URL = INTERVAL 
//   ?`https://iot.hamburg.de/v1.1/Datastreams?%24filter=properties%2FserviceName%20eq%20%27HH_STA_Verkehrsdaten_Kfz_Infrarotdetektoren%27%20and%20properties%2FaggregateDuration%20eq%20%27${INTERVAL}%27`
//   :`https://iot.hamburg.de/v1.1/Datastreams?%24filter=properties%2FserviceName%20eq%20%27HH_STA_Verkehrsdaten_Kfz_Infrarotdetektoren%27`


import pLimit from 'p-limit';

// Example Concurrency of 3 promise at once
const limit = pLimit(10);


// todo: fix URL encoding and pagination!
// const PAGE_SIZE = 500;
const PAGE_SIZE = 50;
const TIME_INTERVAL_LIST = { 
  "PT15M": "http://publications.europa.eu/resource/authority/frequency/15MIN", 
  "P1H": "http://publications.europa.eu/resource/authority/frequency/HOURLY",
  "P1D": "http://publications.europa.eu/resource/authority/frequency/DAILY"
}
const TIME_INTERVAL = "P1D"
const TIME_INTERVAL_URL = TIME_INTERVAL_LIST[TIME_INTERVAL]
const PROFILE_LINK = "https://pod.rubendedecker.be/scholar/deployEMDS/data/catalogs/profile_catalog#sensorthings-api-profile"
const CATALOG_HOME = "https://pod.rubendedecker.be/scholar/deployEMDS/data/datasets/catalog"
const LANGUAGE = "de"
const DESCRIPTIONLANG = "en"
const BASE = "https://pod.rubendedecker.be/scholar/deployEMDS/data/datasets/catalog"

const URL =
"https://iot.hamburg.de/v1.1/Datastreams" +
// "?$filter=properties/serviceName eq 'HH_STA_AutomatisierteVerkehrsmengenerfassung'" +
"?$filter=properties/serviceName eq 'HH_STA_Verkehrsdaten_Kfz_Infrarotdetektoren'" +
` and properties/aggregationDuration eq '${TIME_INTERVAL}'` +
`&$top=${PAGE_SIZE}`;

const CONTEXT = {
  "@context": {
    "@base": BASE,
    "@vocab": "http://www.w3.org/ns/dcat#",
    "dct": "http://purl.org/dc/terms/",
    "dcat": "http://www.w3.org/ns/dcat#",
    "foaf": "http://xmlns.com/foaf/0.1/",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "locn": "http://www.w3.org/ns/locn#",
    "geo": "http://www.opengis.net/ont/geosparql#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "mobilitydcatap": "https://w3id.org/mobilitydcat-ap#",
    
    /* ---- Classes ---- */
    "Catalog": "dcat:Catalog",
    "Dataset": "dcat:Dataset",
    "Distribution": "dcat:Distribution",
    "CatalogRecord": "dcat:CatalogRecord",
    "Location": "dct:Location",
    "Organization": "foaf:Organization",
    "PeriodOfTime": "dct:PeriodOfTime",
    
    /* ---- Human-readable text ---- */
    "title": {
      "@id": "dct:title",
      "@language": "de"
    },
    "description": {
      "@id": "dct:description",
      "@language": "de"
    },
    "name": {
      "@id": "foaf:name",
      "@language": "de"
    }, 
    "keyword": {
      "@id": "dcat:keyword",
      "@language": "en"
    },
    
    /* ---- IRIs ---- */
    "homepage": {
      "@id": "foaf:homepage",
      "@type": "@id"
    },
    "landingPage": {
      "@id": "dcat:landingPage",
      "@type": "@id"
    },
    "accessURL": {
      "@id": "dcat:accessURL",
      "@type": "@id"
    },
    "identifier": {
      "@id": "dct:identifier",
      "@type": "@id"
    },
    "inScheme": {
      "@id": "skos:inScheme",
      "@type": "@id"
    },
    "format": {
      "@id": "dct:format",
      "@type": "@id"
    },
    "language": {
      "@id": "dct:language",
      "@type": "@id"
    },
    "accrualPeriodicity": {
      "@id": "dct:accrualPeriodicity",
      "@type": "@id"
    },
    
    /* ---- Dates & times ---- */
    "created": {
      "@id": "dct:created",
      "@type": "xsd:dateTime"
    },
    "modified": {
      "@id": "dct:modified",
      "@type": "xsd:dateTime"
    },
    
    /* ---- Spatial ---- */
    "spatial": "dct:spatial",
    "geometry": {
      "@id": "locn:geometry",
      "@type": "geo:wktLiteral"
    },
    
    /* ---- Temporal & frequency ---- */
    "temporal": "dct:temporal",
    
    /* ---- Relations ---- */
    "publisher": "dct:publisher",
    "primaryTopic": "foaf:primaryTopic",
    "distribution": "dcat:distribution",
    "record": "dcat:record",
    "dataset": "dcat:dataset",
    "relation": {
      "@id": "dct:relation",
      "@type": "@id"
    },
    
    /* ---- Mobility DCAT ---- */
    "mobilityTheme": {
      "@id": "mobilitydcatap:mobilityTheme",
      "@type": "@id"
    },
    "mobilityDataStandard": {
      "@id": "mobilitydcatap:mobilityDataStandard",
      "@type": "@id"
    }
  }
};

const HamburgLocation = {
  "@id": `#location_${crypto.randomUUID()}`,
  "@type": "dct:Location",
  "dct:identifier": { "@id": "http://publications.europa.eu/resource/authority/place/DEU_HAM" },
  "skos:inScheme": { "@id": "http://publications.europa.eu/resource/authority/place" }
}

async function datastreamToDataset(ds) {
  const datasetId = ds["@iot.selfLink"]
  return { 
    datasetId,
    dataset: {
      "@id": datasetId,
      "@type": "dcat:Dataset",
      "mobilitydcatap:mobilityTheme": { 
        "@id": "https://w3id.org/mobilitydcat-ap/mobility-theme/traffic-volume" 
      },
      "dct:title": {
        "@value": ds.name,
        "@language": LANGUAGE
      },
      "dct:description": {
        "@value": ds.description,
        "@language": LANGUAGE
      },
      
      "dct:publisher": {
        "@type": "foaf:Organization",
        "foaf:name": {
          "@value": ds.properties?.ownerData || "Freie und Hansestadt Hamburg",
          "@language": LANGUAGE
        }
        
      },

      "dct:created": { 
        "@value": ds.properties?.infoLastUpdate || (new Date()).toISOString() ,
        "@type": "xsd:dateTime"
      },
      "dct:modified": { 
        "@value": ds.properties?.infoLastUpdate || (new Date()).toISOString() ,
        "@type": "xsd:dateTime"
      },
      
      "dct:spatial": await getLocationObject(ds),
      
      "dct:accrualPeriodicity": {
        "@id": TIME_INTERVAL_LIST[ds.properties?.aggregateDuration] 
          ? TIME_INTERVAL_LIST[ds.properties?.aggregateDuration] 
          : "http://publications.europa.eu/resource/authority/frequency/"+ds.properties?.aggregateDuration 
      },
      // Temporal information expressed using DCAT‑AP compatible pattern
      "dct:temporal": {
        "@type": "dct:PeriodOfTime",
        "dct:description": `Aggregation interval: ${ds.properties?.aggregateDuration}`
        // dcat:startDate or time:hasBeginning, and dcat:endDate or time:hasEnd, respectively. 
      },
      
      // Relation to SensorThings resources (legally extensible)
      "dct:relation": [
        { "@id": ds["Sensor@iot.navigationLink"] },
        { "@id": ds["Thing@iot.navigationLink"] },
        { "@id": ds["ObservedProperty@iot.navigationLink"] }
      ],

      "dcat:keyword": ["mobility", "traffic", "Hamburg"],
      "dcat:distribution": [
        {
          "@type": "dcat:Distribution",
          "mobilitydcatap:mobilityDataStandard": {
            "@id": PROFILE_LINK
          },
          "dct:rights": { 
            "@id": "http://publications.europa.eu/resource/authority/access-right/PUBLIC"
          },
          "dcat:accessURL": {
            "@id": ds["Observations@iot.navigationLink"]
          },
          "dct:format": {
            "@id": "http://publications.europa.eu/resource/authority/file-type/JSON"
          },
          "dct:conformsTo": {
            "@id": "https://pod.rubendedecker.be/scholar/deployEMDS/data/catalogs/profile_catalog#sensorthings-api-profile"
          }
        }
      ],
      
      // Optional but valid
      "dcat:landingPage": {
        "@id": ds.properties?.metadata
      }
    }
  };
}

async function getLocationObject(datastream) {
  const thing = await getThing(datastream)
  if (thing) return await getLocation(thing)
    else return {}
}

async function getThing(datastream) {
  const thingURL = datastream["Thing@iot.navigationLink"]
  if (!thingURL) return {}
  const thing = await fetch(thingURL)
  return await thing.json()
}

async function getLocation(thing){
  const locationURL = thing["Locations@iot.navigationLink"]
  if (!locationURL) return {};
  const locationsPage = await fetch(locationURL)
  const locationsJSON =  await locationsPage.json()
  const locations = (locationsJSON.value);
  if (!locations || !locations.length) return {}
  const location = locations[0].location
  const points = location.geometry?.coordinates
  if (!points || !points.length) return {}
  if (points.length === 2) {
    return ({
      "@id": `#location_${crypto.randomUUID()}`,
      "@type": "Location",
      "geometry": `POINT(${points.join(' ')})`
    })
  } else {
    return ({
      "@id": `#location_${crypto.randomUUID()}`,
      "@type": "Location",
      "geometry": `POLYGON(${points.join(' ')})`
    })
  }
}

async function datastreamsToCatalog(datastreams) {
  const recordEntries = await Promise.all(datastreams.map(datastream => {
    return limit(() =>  datastreamToRecord(datastream));
  }))

  return {
    ...CONTEXT,
    "@id": "#catalog",
    "@type": "dcat:Catalog",
    
    "dct:title": {
      "@value": "Hamburg Traffic Counting Datasets",
      "@language": DESCRIPTIONLANG
    },
    "dct:description": {
      "@value": "Traffic counting datasets published via OGC SensorThings API",
      "@language": DESCRIPTIONLANG
    }, 
    "foaf:homepage": { "@id": CATALOG_HOME },
    
    "dct:spatial": HamburgLocation,
    
    "dct:publisher": {
      "@type": "foaf:Organization",
      "foaf:name": {
        "@value": "Freie und Hansestadt Hamburg",
        "@language": LANGUAGE
      }
    },
    
    "dcat:dataset": recordEntries.map(entry => { return({ "@id": entry.datasetId })} ),
    "dcat:record": recordEntries.map(entry => entry.record),
  };
}


async function datastreamToRecord(datastream) {
  const { datasetId, dataset } = await datastreamToDataset(datastream)
  return { 
    datasetId,
    record: {
      "@id": `#catalogrecord_${crypto.randomUUID()}`,
      "@type": "dcat:CatalogRecord",
      "dct:created": { 
        "@value": datastream.properties?.infoLastUpdate || (new Date()).toISOString() ,
        "@type": "xsd:dateTime"
      },
      "dct:language": LANGUAGE,
      "dct:modified": { 
        "@value": datastream.properties?.infoLastUpdate || (new Date()).toISOString() ,
        "@type": "xsd:dateTime"
      },
      "foaf:primaryTopic": dataset
    }
  }
}



async function getTrafficCountingDatastreams() {
  console.error("URL", URL);
  
  let datastreams = await fetchAllPages(URL);
  
  console.error(`Fetched ${datastreams.length} datastreams`);

  // datastreams = await Promise.all(datastreams.filter(datastream => {
  //   return limit(async () =>  {
  //     const observationsLink = datastream["Observations@iot.navigationLink"]
  //     const observationsPage = await checkStreamContents(observationsLink)
  //     const value = observationsPage?.value
  //     if (!value || !value.length) return false
  //     return(true)
  //   });
  // }))

  // const results = await Promise.all(
  //   datastreams.map(async datastream => {
  //     const observationsLink =
  //       datastream["Observations@iot.navigationLink"];

  //     const observationsPage =
  //       await checkStreamContents(observationsLink);

  //     const value = observationsPage?.value;

  //     return value?.length ? datastream : null;
  //   })
  // );

  // datastreams = results.filter(Boolean);
  // console.error(`Filtered ${datastreams.length} datastreams containing actual observations`);
  
  const catalog = await datastreamsToCatalog(datastreams);
  return pruneEmptyNodes(catalog);
}

/**
 * Drop undefined values and empty node objects.
 *
 * `{}` is a legal but meaningless JSON-LD node object (a blank node with no
 * properties), and streaming JSON-LD parsers choke on it: jsonld-streaming-parser
 * assigns it a blank node label and then reports a duplicate @id when the next
 * sibling declares one. Emitting them at all is a bug, so strip them here rather
 * than at every site that may produce one (an absent location, a datastream
 * without a metadata link, ...).
 */
function pruneEmptyNodes(value) {
  if (Array.isArray(value)) {
    const pruned = value.map(pruneEmptyNodes).filter((v) => v !== undefined);
    return pruned.length ? pruned : undefined;
  }
  if (value === null || typeof value !== "object") return value;

  const entries = Object.entries(value)
    .map(([key, v]) => [key, pruneEmptyNodes(v)])
    .filter(([, v]) => v !== undefined);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

async function checkStreamContents(streamURL) {
  const res = await fetch(streamURL);
  const json = await res.json()
  return json
}

async function fetchAllPages(url) {
  let results = [];
  let nextUrl = url;
  
  while (nextUrl) {
    console.error('fetching', nextUrl)
    
    const res = await fetch(nextUrl);
    if (!res.ok) {
      throw new Error(`API error: ${res.status}`);
    }
    
    const page = await res.json();
    
    if (Array.isArray(page.value)) {
      results.push(...page.value);
    }
    
    // SensorThings pagination
    // nextUrl = page["@iot.nextLink"] ?? null;
    nextUrl = null;
  }
  
  return results;
}


/* ----- run ----- */
getTrafficCountingDatastreams()
.then(result => {
  console.log(JSON.stringify(result, null, 2));
})
.catch(err => {
  console.error(err);
  process.exit(1);
});