import {geoCentroid, geoContains, geoGraticule10, geoNaturalEarth1, geoPath} from 'd3-geo';
import {feature, mesh} from 'topojson-client';
import type {GeometryCollection, Topology} from 'topojson-specification';
import countriesAtlas from 'world-atlas/countries-110m.json';

type WorldAtlasTopology = Topology<{
  countries: GeometryCollection<{name?: string}>;
  land: GeometryCollection;
}>;

export const MAP_WIDTH = 1000;
export const MAP_HEIGHT = 500;

export interface CountryOption {
  id: string;
  name: string;
  lat: number;
  lng: number;
  feature: GeoJSON.Feature<GeoJSON.GeometryObject, {name?: string}>;
}

export interface WorldAtlasData {
  projection: ReturnType<typeof geoNaturalEarth1>;
  spherePath: string;
  graticulePath: string;
  countryPaths: Array<{id: string; name: string; d: string}>;
  countryOptions: CountryOption[];
  bordersPath: string;
}

let cachedWorldAtlas: WorldAtlasData | null = null;

export function getWorldAtlasData(): WorldAtlasData {
  if (cachedWorldAtlas) return cachedWorldAtlas;

  const topology = countriesAtlas as unknown as WorldAtlasTopology;
  const projection = geoNaturalEarth1().fitExtent(
    [
      [14, 12],
      [MAP_WIDTH - 14, MAP_HEIGHT - 12],
    ],
    {type: 'Sphere'}
  );
  const pathGen = geoPath(projection);
  const spherePath = pathGen({type: 'Sphere'}) || '';
  const graticulePath = pathGen(geoGraticule10()) || '';
  const countriesCollection = feature(topology, topology.objects.countries);

  const countryPaths = countriesCollection.features.map((feat, idx) => ({
    id: String(feat.id ?? idx),
    name: feat.properties?.name || 'Territory',
    d: pathGen(feat) || '',
  }));

  const countryOptions: CountryOption[] = countriesCollection.features
    .map((feat, idx) => {
      const name = feat.properties?.name;
      if (!name) return null;
      const [lng, lat] = geoCentroid(feat);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        id: String(feat.id ?? idx),
        name,
        lat: Number(Math.max(-85, Math.min(85, lat)).toFixed(2)),
        lng: Number(Math.max(-180, Math.min(180, lng)).toFixed(2)),
        feature: feat,
      };
    })
    .filter((item): item is CountryOption => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const bordersPath =
    pathGen(mesh(topology, topology.objects.countries, (a, b) => a !== b)) || '';

  cachedWorldAtlas = {
    projection,
    spherePath,
    graticulePath,
    countryPaths,
    countryOptions,
    bordersPath,
  };
  return cachedWorldAtlas;
}

export function findCountryAt(lng: number, lat: number): string {
  const atlas = getWorldAtlasData();
  const match = atlas.countryOptions.find((item) => geoContains(item.feature, [lng, lat]));
  return match?.name || '';
}
