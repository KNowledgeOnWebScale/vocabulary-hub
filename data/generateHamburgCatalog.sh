#!/bin/bash

node generate_hamburg_dcat.js > output.jsonld
node compact.js output.jsonld catalogs/hamburg_dataset_catalog$.jsonld
