export interface BlackSpotDef {
  name: string;
  highway: string;
  riskLevel: number;
  nightRisk: boolean;
  accidentCount?: number;
  coordinates?: [number, number]; // [lon, lat]
}

export const HIGHWAY_FALLBACK_COORDINATES: Record<string, [number, number]> = {
  'NH-52': [75.385, 19.855], // NH-52 CSN-Beed / Vaijapur corridor
  'SH-65': [74.95, 19.88], // SH-65 CSN-Gangapur-Vaijapur
  'SH-178': [75.48, 20.33], // SH-178 Kannad-Sillod
  'NH-752': [75.36, 19.68], // NH-752 Paithan-CSN
  'NH-752F': [75.12, 19.81], // NH-752F Pune-CSN
  'NH-753F': [75.52, 20.12], // NH-753F Jalgaon-CSN
  'NH-752H': [74.71, 19.93], // NH-752H CSN-Vaijapur-Nashik
  'NH-752I': [75.15, 19.85], // NH-752I Old Nagpur-Mumbai Rd
};

export const AURANGABAD_BLACK_SPOTS: BlackSpotDef[] = [
  // NH-52 (CSN–Vaijapur)
  {
    name: 'Warzhadi Village',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.21, 19.98],
  },
  // NH-52 (Beed–CSN)
  {
    name: 'Adul Bypass',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 8,
    coordinates: [75.52, 19.64],
  },
  {
    name: 'Murma Square',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 5,
    coordinates: [75.42, 19.81],
  },
  {
    name: 'Jhalta Square',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 9,
    coordinates: [75.385, 19.855],
  },
  {
    name: 'Pandhari Pimpalgaon',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.48, 19.72],
  },
  {
    name: 'Andhaner Square',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 5,
    coordinates: [75.56, 19.58],
  },
  {
    name: 'Bhambharwadi Square',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [75.5, 19.67],
  },
  {
    name: 'Palaswadi Square',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.45, 19.76],
  },
  {
    name: 'Galleborgaon Chowk',
    highway: 'NH-52',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 8,
    coordinates: [75.25, 20.08],
  },
  // SH-65 (Gangapur–CSN)
  {
    name: 'Lasur Square',
    highway: 'SH-65',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 9,
    coordinates: [75.05, 19.84],
  },
  // SH-65 (CSN–Vaijapur)
  {
    name: 'Mahalgaon Petrol Pump',
    highway: 'SH-65',
    riskLevel: 3,
    nightRisk: true,
    accidentCount: 5,
    coordinates: [74.9, 19.89],
  },
  // SH-65 (Gangapur to Vaijapur)
  {
    name: 'Varkhed Square',
    highway: 'SH-65',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [74.82, 19.91],
  },
  {
    name: 'Panch Pirwadi',
    highway: 'SH-65',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 5,
    coordinates: [74.75, 19.93],
  },
  // SH-178 (Kannad–Sillod)
  {
    name: 'Vasadi Bus Stand',
    highway: 'SH-178',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.4, 20.35],
  },
  {
    name: 'Mohandri',
    highway: 'SH-178',
    riskLevel: 3,
    nightRisk: true,
    accidentCount: 5,
    coordinates: [75.48, 20.33],
  },
  {
    name: 'Mohadi Phata',
    highway: 'SH-178',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [75.58, 20.31],
  },
  // NH-752 (Paithan–CSN)
  {
    name: 'Telwadi',
    highway: 'NH-752',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.33, 19.78],
  },
  {
    name: 'Chitegaon',
    highway: 'NH-752',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 10,
    coordinates: [75.35, 19.73],
  },
  {
    name: 'Bidkin Village',
    highway: 'NH-752',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 11,
    coordinates: [75.36, 19.68],
  },
  {
    name: 'Farola',
    highway: 'NH-752',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [75.37, 19.64],
  },
  {
    name: 'Isarwadi',
    highway: 'NH-752',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.38, 19.6],
  },
  {
    name: 'Jain Spinner',
    highway: 'NH-752',
    riskLevel: 3,
    nightRisk: true,
    accidentCount: 5,
    coordinates: [75.385, 19.56],
  },
  {
    name: 'Pimpalwadi Phata',
    highway: 'NH-752',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 8,
    coordinates: [75.39, 19.52],
  },
  // NH-752F (Pune–CSN)
  {
    name: 'Bhendala Phata',
    highway: 'NH-752F',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 8,
    coordinates: [75.12, 19.81],
  },
  // NH-753F (Jalgaon–CSN)
  {
    name: 'Chauka',
    highway: 'NH-753F',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [75.44, 19.98],
  },
  {
    name: 'Pal',
    highway: 'NH-753F',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.52, 20.12],
  },
  {
    name: 'Ganori-Bilda',
    highway: 'NH-753F',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [75.55, 20.18],
  },
  {
    name: 'Farshi Phata',
    highway: 'NH-753F',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 8,
    coordinates: [75.6, 20.24],
  },
  {
    name: 'Bharadi Naka',
    highway: 'NH-753F',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [75.66, 20.3],
  },
  // NH-752H (CSN–Vaijapur / Vaijapur–Nashik)
  {
    name: 'Rotegaon Bridge',
    highway: 'NH-752H',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [74.65, 19.96],
  },
  {
    name: 'Nandgaon Naka',
    highway: 'NH-752H',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 8,
    coordinates: [74.72, 19.94],
  },
  {
    name: 'Yeola Naka',
    highway: 'NH-752H',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 7,
    coordinates: [74.71, 19.92],
  },
  // NH-752I (CSN–Vaijapur Old Nagpur-Mumbai Rd)
  {
    name: 'Wasusaigaon',
    highway: 'NH-752I',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 6,
    coordinates: [74.95, 19.86],
  },
  {
    name: 'Ranjangaon Pol',
    highway: 'NH-752I',
    riskLevel: 4,
    nightRisk: true,
    accidentCount: 9,
    coordinates: [75.22, 19.85],
  },
];
