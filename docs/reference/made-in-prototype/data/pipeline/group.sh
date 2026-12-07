#!/bin/sh
# Merges over-split countries into their larger regions, then makes the full-detail and simplified versions.
set -e
MS=node_modules/.bin/mapshaper
$MS ../data/ne/ne_admin1.shp encoding=utf8 -filter 'admin != "Antarctica"' \
  -each 'var G=["GBR","SVN","LVA","PHL"].indexOf(adm0_a3)>-1; if(G&&region){var REN={"National Capital Region":"Metro Manila","Eastern":"Eastern Scotland","North Eastern":"North East Scotland","South Western":"South West Scotland","Highlands and Islands":"Scottish Highlands and Islands","East":"East of England","Riga":"Riga region"}; var r=REN[region]||region.replace(/\s*\(.*\)$/,""); name=r; name_en=r; type_en="Region"}' \
  -each 'if("HKG,SGP,BMU,LUX,MCO,MAC".indexOf(adm0_a3)>-1){var t={HKG:"Hong Kong",SGP:"Singapore",BMU:"Bermuda",LUX:"Luxembourg",MCO:"Monaco",MAC:"Macau"}[adm0_a3]; name=t; name_en=t; type_en="City-state"}' \
  -filter-fields admin,name,name_en,type_en,adm0_a3 \
  -dissolve name_en,adm0_a3 copy-fields=admin,name,type_en \
  -filter 'adm0_a3 != "KEN"' \
  -o tmp/noken.shp force
# Kenya: the 47 counties (OCHA COD-AB via the kenya-regions package) instead of Natural Earth's old provinces.
$MS -i tmp/noken.shp tmp/ke_counties.geojson combine-files encoding=utf8 -merge-layers force -o tmp/grouped.shp force
$MS tmp/grouped.shp encoding=utf8 -o tmp/full.geojson force
# Kenya's county outlines are already coarse, so they skip simplifying (it collapsed Mombasa).
$MS tmp/noken.shp encoding=utf8 -simplify 5% weighted keep-shapes -filter-islands min-area=150km2 -clean -o tmp/simp_noken.shp force
$MS -i tmp/simp_noken.shp tmp/ke_counties.geojson combine-files encoding=utf8 -merge-layers force -o simp6.topojson force
