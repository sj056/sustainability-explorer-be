// Series names exactly as they appear in Ember's "Electricity source" column.

export const FOSSIL_SOURCES = ['Coal', 'Gas', 'Other fossil'];
export const RENEWABLE_SOURCES = ['Hydro', 'Wind', 'Solar', 'Bioenergy', 'Other renewables'];
export const NUCLEAR = 'Nuclear';
export const NET_IMPORTS = 'Net imports';
export const DEMAND = 'Demand';

// Individual generation sources (have capacity in the file)
export const GENERATION_SOURCES = [...FOSSIL_SOURCES, NUCLEAR, ...RENEWABLE_SOURCES];

// Aggregates kept in the database, used for fast reads and cross-checks
export const AGGREGATES = ['Fossil', 'Renewables', 'Clean', 'Total generation'];

// Series stored in the database
export const KEEP_SERIES = new Set([...GENERATION_SOURCES, NET_IMPORTS, DEMAND, ...AGGREGATES]);

// Series that never have installed capacity
export const NO_CAPACITY = new Set([DEMAND, NET_IMPORTS, ...AGGREGATES]);

export const GROUP_OF = {
  Coal: 'fossil', Gas: 'fossil', 'Other fossil': 'fossil',
  Nuclear: 'nuclear',
  Hydro: 'renewables', Wind: 'renewables', Solar: 'renewables', Bioenergy: 'renewables', 'Other renewables': 'renewables',
  'Net imports': 'net_imports',
};

export const DATASET = {
  name: "Ember Yearly Electricity Data",
  publisher: 'Ember',
  file: 'release_generation_yearly_global.csv',
  licence: 'CC-BY-4.0',
  licence_note: "Stated on Ember's Yearly Electricity Data page. Credit Ember and cite the dataset version and download date.",
  url: 'https://ember-energy.org/data/yearly-electricity-data/',
};

export const DEFINITIONS = {
  clean: 'Renewables plus nuclear.',
  renewables: 'Hydro, wind, solar, bioenergy and other renewables. Nuclear is not included.',
  fossil: 'Coal, gas and other fossil.',
  demand: 'Total generation plus net imports.',
  net_imports: 'Imports minus exports, as one balance. The file does not split imports and exports.',
  capacity: "Maximum nameplate output as stated by Ember. Ember does not say whether the value is year-end or an annual average.",
  capacity_factor: 'Generation divided by (average capacity x 8.76). Average capacity is the mean of the previous and the current year; the first year uses its own value. Approximate.',
  output_per_gw: 'Generation (TWh) divided by capacity (GW) in the same year.',
};

export const LIMITS = [
  'Annual data shows how generation, demand and net imports changed together. It cannot show which power plants would have run without additional clean generation, so it says nothing about cause and effect.',
  'Weather changes hydro, wind and solar output and demand without any change in capacity. A change between two years can come from a wet, calm or cold year.',
  'Capacity is approximate: Ember does not say whether it is a year-end or an average value.',
];
