/* GME – PUN (seit 2025: "PUN Index GME"), Monatsmittel in €/MWh.
   Richtwerte aus den GME-Veröffentlichungen (Esiti mercato elettrico, MGP).
   Bitte bei Bedarf mit https://www.mercatoelettrico.org abgleichen –
   alle Werte sind in der App unter "Preise" editierbar. */
window.GME_PUN_MONTHLY = {
  2019: [67.65, 57.68, 52.94, 53.43, 50.98, 48.56, 52.47, 49.27, 51.16, 47.21, 44.07, 41.83],
  2020: [47.47, 39.30, 32.02, 24.81, 21.79, 28.01, 38.01, 40.32, 48.80, 43.57, 48.75, 54.07],
  2021: [60.71, 56.57, 60.44, 69.02, 69.93, 84.80, 102.68, 112.40, 158.59, 217.63, 225.95, 281.24],
  2022: [224.50, 211.69, 308.07, 245.97, 230.06, 271.31, 441.65, 543.15, 429.92, 211.69, 224.51, 294.91],
  2023: [174.49, 161.07, 136.38, 134.97, 105.73, 105.34, 112.09, 111.89, 115.68, 134.26, 121.74, 115.47],
  2024: [99.16, 87.63, 88.86, 86.80, 94.88, 103.18, 112.29, 128.44, 117.12, 116.67, 129.79, 135.25],
  2025: [143.03, 150.36, 120.55, 99.85, 93.58, 111.78, 113.11, 108.79, 109.03, 111.04, 117.08, 115.50]
};

/* Jahresmittel PUN (€/MWh) – für Jahre ohne Monatswerte */
window.GME_PUN_ANNUAL = {
  2004: 51.60, 2005: 58.59, 2006: 74.75, 2007: 70.99, 2008: 86.99, 2009: 63.72,
  2010: 64.12, 2011: 72.23, 2012: 75.48, 2013: 62.99, 2014: 52.08, 2015: 52.31,
  2016: 42.78, 2017: 53.95, 2018: 61.31
};

/* Marktzonen nach Region (Stand Zonenkonfiguration ab 2021) – nur zur Info */
window.IT_ZONES = {
  "Valle d'Aosta": "NORD", "Valle d'Aosta / Vallée d'Aoste": "NORD", "Piemonte": "NORD", "Liguria": "NORD",
  "Lombardia": "NORD", "Trentino-Alto Adige": "NORD", "Trentino-Alto Adige/Südtirol": "NORD",
  "Veneto": "NORD", "Friuli-Venezia Giulia": "NORD", "Friuli Venezia Giulia": "NORD", "Emilia-Romagna": "NORD",
  "Toscana": "CNOR", "Umbria": "CNOR", "Marche": "CNOR",
  "Lazio": "CSUD", "Abruzzo": "CSUD", "Campania": "CSUD",
  "Molise": "SUD", "Puglia": "SUD", "Basilicata": "SUD",
  "Calabria": "CALA", "Sicilia": "SICI", "Sardegna": "SARD",
  /* deutsche Bezeichnungen (Nominatim mit accept-language=de) */
  "Aostatal": "NORD", "Piemont": "NORD", "Ligurien": "NORD", "Lombardei": "NORD", "Trentino-Südtirol": "NORD",
  "Venetien": "NORD", "Friaul-Julisch Venetien": "NORD", "Toskana": "CNOR", "Umbrien": "CNOR", "Marken": "CNOR",
  "Latium": "CSUD", "Abruzzen": "CSUD", "Kampanien": "CSUD", "Apulien": "SUD", "Basilikata": "SUD",
  "Kalabrien": "CALA", "Sizilien": "SICI", "Sardinien": "SARD"
};
