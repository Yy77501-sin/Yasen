/**
 * Shared comprehensive ISO 3166-1 alpha-2 country metadata catalog (CommonJS)
 * Used across TGLion, WSnumX, TGStoreX, and Ready Numbers menus so
 * Arabic/English labels, flags, dial codes, and search normalization
 * stay uniform everywhere (220+ countries & territories).
 */

const ISO_COUNTRY_META = {
  AD: { ar: "أندورا", en: "Andorra", dial: "376" },
  AE: { ar: "الإمارات", en: "UAE", dial: "971" },
  AF: { ar: "أفغانستان", en: "Afghanistan", dial: "93" },
  AG: { ar: "أنتيغوا وباربودا", en: "Antigua and Barbuda", dial: "1268" },
  AI: { ar: "أنغويلا", en: "Anguilla", dial: "1264" },
  AL: { ar: "ألبانيا", en: "Albania", dial: "355" },
  AM: { ar: "أرمينيا", en: "Armenia", dial: "374" },
  AO: { ar: "أنغولا", en: "Angola", dial: "244" },
  AR: { ar: "الأرجنتين", en: "Argentina", dial: "54" },
  AS: { ar: "ساموا الأمريكية", en: "American Samoa", dial: "1684" },
  AT: { ar: "النمسا", en: "Austria", dial: "43" },
  AU: { ar: "أستراليا", en: "Australia", dial: "61" },
  AW: { ar: "أروبا", en: "Aruba", dial: "297" },
  AZ: { ar: "أذربيجان", en: "Azerbaijan", dial: "994" },
  BA: { ar: "البوسنة والهرسك", en: "Bosnia and Herzegovina", dial: "387" },
  BB: { ar: "باربادوس", en: "Barbados", dial: "1246" },
  BD: { ar: "بنغلاديش", en: "Bangladesh", dial: "880" },
  BE: { ar: "بلجيكا", en: "Belgium", dial: "32" },
  BF: { ar: "بوركينا فاسو", en: "Burkina Faso", dial: "226" },
  BG: { ar: "بلغاريا", en: "Bulgaria", dial: "359" },
  BH: { ar: "البحرين", en: "Bahrain", dial: "973" },
  BI: { ar: "بوروندي", en: "Burundi", dial: "257" },
  BJ: { ar: "بنين", en: "Benin", dial: "229" },
  BM: { ar: "برمودا", en: "Bermuda", dial: "1441" },
  BN: { ar: "بروناي", en: "Brunei", dial: "673" },
  BO: { ar: "بوليفيا", en: "Bolivia", dial: "591" },
  BR: { ar: "البرازيل", en: "Brazil", dial: "55" },
  BS: { ar: "الباهاما", en: "Bahamas", dial: "1242" },
  BT: { ar: "بوتان", en: "Bhutan", dial: "975" },
  BW: { ar: "بوتسوانا", en: "Botswana", dial: "267" },
  BY: { ar: "بيلاروسيا", en: "Belarus", dial: "375" },
  BZ: { ar: "بليز", en: "Belize", dial: "501" },
  CA: { ar: "كندا", en: "Canada", dial: "1" },
  CD: { ar: "الكونغو الديمقراطية", en: "DR Congo", dial: "243" },
  CF: { ar: "أفريقيا الوسطى", en: "Central African Republic", dial: "236" },
  CG: { ar: "الكونغو", en: "Congo", dial: "242" },
  CH: { ar: "سويسرا", en: "Switzerland", dial: "41" },
  CI: { ar: "ساحل العاج", en: "Ivory Coast", dial: "225" },
  CK: { ar: "جزر كوك", en: "Cook Islands", dial: "682" },
  CL: { ar: "تشيلي", en: "Chile", dial: "56" },
  CM: { ar: "الكاميرون", en: "Cameroon", dial: "237" },
  CN: { ar: "الصين", en: "China", dial: "86" },
  CO: { ar: "كولومبيا", en: "Colombia", dial: "57" },
  CR: { ar: "كوستاريكا", en: "Costa Rica", dial: "506" },
  CU: { ar: "كوبا", en: "Cuba", dial: "53" },
  CV: { ar: "الرأس الأخضر", en: "Cape Verde", dial: "238" },
  CW: { ar: "كوراساو", en: "Curacao", dial: "599" },
  CY: { ar: "قبرص", en: "Cyprus", dial: "357" },
  CZ: { ar: "التشيك", en: "Czechia", dial: "420" },
  DE: { ar: "ألمانيا", en: "Germany", dial: "49" },
  DJ: { ar: "جيبوتي", en: "Djibouti", dial: "253" },
  DK: { ar: "الدنمارك", en: "Denmark", dial: "45" },
  DM: { ar: "دومينيكا", en: "Dominica", dial: "1767" },
  DO: { ar: "الدومينيكان", en: "Dominican Republic", dial: "1809" },
  DZ: { ar: "الجزائر", en: "Algeria", dial: "213" },
  EC: { ar: "الإكوادور", en: "Ecuador", dial: "593" },
  EE: { ar: "إستونيا", en: "Estonia", dial: "372" },
  EG: { ar: "مصر", en: "Egypt", dial: "20" },
  ER: { ar: "إريتريا", en: "Eritrea", dial: "291" },
  ES: { ar: "إسبانيا", en: "Spain", dial: "34" },
  ET: { ar: "إثيوبيا", en: "Ethiopia", dial: "251" },
  FI: { ar: "فنلندا", en: "Finland", dial: "358" },
  FJ: { ar: "فيجي", en: "Fiji", dial: "679" },
  FK: { ar: "جزر فوكلاند", en: "Falkland Islands", dial: "500" },
  FM: { ar: "ميكرونيزيا", en: "Micronesia", dial: "691" },
  FO: { ar: "جزر فارو", en: "Faroe Islands", dial: "298" },
  FR: { ar: "فرنسا", en: "France", dial: "33" },
  GA: { ar: "الغابون", en: "Gabon", dial: "241" },
  GB: { ar: "بريطانيا", en: "United Kingdom", dial: "44" },
  GD: { ar: "غرينادا", en: "Grenada", dial: "1473" },
  GE: { ar: "جورجيا", en: "Georgia", dial: "995" },
  GF: { ar: "غويانا الفرنسية", en: "French Guiana", dial: "594" },
  GG: { ar: "غيرنزي", en: "Guernsey", dial: "44" },
  GH: { ar: "غانا", en: "Ghana", dial: "233" },
  GI: { ar: "جبل طارق", en: "Gibraltar", dial: "350" },
  GL: { ar: "غرينلاند", en: "Greenland", dial: "299" },
  GM: { ar: "غامبيا", en: "Gambia", dial: "220" },
  GN: { ar: "غينيا", en: "Guinea", dial: "224" },
  GP: { ar: "غوادلوب", en: "Guadeloupe", dial: "590" },
  GQ: { ar: "غينيا الاستوائية", en: "Equatorial Guinea", dial: "240" },
  GR: { ar: "اليونان", en: "Greece", dial: "30" },
  GT: { ar: "غواتيمالا", en: "Guatemala", dial: "502" },
  GU: { ar: "غوام", en: "Guam", dial: "1671" },
  GW: { ar: "غينيا بيساو", en: "Guinea-Bissau", dial: "245" },
  GY: { ar: "غيانا", en: "Guyana", dial: "592" },
  HK: { ar: "هونغ كونغ", en: "Hong Kong", dial: "852" },
  HN: { ar: "هندوراس", en: "Honduras", dial: "504" },
  HR: { ar: "كرواتيا", en: "Croatia", dial: "385" },
  HT: { ar: "هايتي", en: "Haiti", dial: "509" },
  HU: { ar: "المجر", en: "Hungary", dial: "36" },
  ID: { ar: "إندونيسيا", en: "Indonesia", dial: "62" },
  IE: { ar: "أيرلندا", en: "Ireland", dial: "353" },
  IL: { ar: "إسرائيل", en: "Israel", dial: "972" },
  IM: { ar: "جزيرة مان", en: "Isle of Man", dial: "44" },
  IN: { ar: "الهند", en: "India", dial: "91" },
  IQ: { ar: "العراق", en: "Iraq", dial: "964" },
  IR: { ar: "إيران", en: "Iran", dial: "98" },
  IS: { ar: "آيسلندا", en: "Iceland", dial: "354" },
  IT: { ar: "إيطاليا", en: "Italy", dial: "39" },
  JE: { ar: "جيرزي", en: "Jersey", dial: "44" },
  JM: { ar: "جامايكا", en: "Jamaica", dial: "1876" },
  JO: { ar: "الأردن", en: "Jordan", dial: "962" },
  JP: { ar: "اليابان", en: "Japan", dial: "81" },
  KE: { ar: "كينيا", en: "Kenya", dial: "254" },
  KG: { ar: "قيرغيزستان", en: "Kyrgyzstan", dial: "996" },
  KH: { ar: "كمبوديا", en: "Cambodia", dial: "855" },
  KI: { ar: "كيريباتي", en: "Kiribati", dial: "686" },
  KM: { ar: "جزر القمر", en: "Comoros", dial: "269" },
  KN: { ar: "سانت كيتس ونيفيس", en: "Saint Kitts and Nevis", dial: "1869" },
  KP: { ar: "كوريا الشمالية", en: "North Korea", dial: "850" },
  KR: { ar: "كوريا الجنوبية", en: "South Korea", dial: "82" },
  KW: { ar: "الكويت", en: "Kuwait", dial: "965" },
  KY: { ar: "جزر كايمان", en: "Cayman Islands", dial: "1345" },
  KZ: { ar: "كازاخستان", en: "Kazakhstan", dial: "7" },
  LA: { ar: "لاوس", en: "Laos", dial: "856" },
  LB: { ar: "لبنان", en: "Lebanon", dial: "961" },
  LC: { ar: "سانت لوسيا", en: "Saint Lucia", dial: "1758" },
  LI: { ar: "ليختنشتاين", en: "Liechtenstein", dial: "423" },
  LK: { ar: "سريلانكا", en: "Sri Lanka", dial: "94" },
  LR: { ar: "ليبيريا", en: "Liberia", dial: "231" },
  LS: { ar: "ليسوتو", en: "Lesotho", dial: "266" },
  LT: { ar: "ليتوانيا", en: "Lithuania", dial: "370" },
  LU: { ar: "لوكسمبورغ", en: "Luxembourg", dial: "352" },
  LV: { ar: "لاتفيا", en: "Latvia", dial: "371" },
  LY: { ar: "ليبيا", en: "Libya", dial: "218" },
  MA: { ar: "المغرب", en: "Morocco", dial: "212" },
  MC: { ar: "موناكو", en: "Monaco", dial: "377" },
  MD: { ar: "مولدوفا", en: "Moldova", dial: "373" },
  ME: { ar: "الجبل الأسود", en: "Montenegro", dial: "382" },
  MF: { ar: "سانت مارتن", en: "Saint Martin", dial: "590" },
  MG: { ar: "مدغشقر", en: "Madagascar", dial: "261" },
  MH: { ar: "جزر مارشال", en: "Marshall Islands", dial: "692" },
  MK: { ar: "مقدونيا الشمالية", en: "North Macedonia", dial: "389" },
  ML: { ar: "مالي", en: "Mali", dial: "223" },
  MM: { ar: "ميانمار", en: "Myanmar", dial: "95" },
  MN: { ar: "منغوليا", en: "Mongolia", dial: "976" },
  MO: { ar: "ماكاو", en: "Macau", dial: "853" },
  MP: { ar: "جزر ماريانا الشمالية", en: "Northern Mariana Islands", dial: "1670" },
  MQ: { ar: "مارتينيك", en: "Martinique", dial: "596" },
  MR: { ar: "موريتانيا", en: "Mauritania", dial: "222" },
  MS: { ar: "مونتسرات", en: "Montserrat", dial: "1664" },
  MT: { ar: "مالطا", en: "Malta", dial: "356" },
  MU: { ar: "موريشيوس", en: "Mauritius", dial: "230" },
  MV: { ar: "المالديف", en: "Maldives", dial: "960" },
  MW: { ar: "مالاوي", en: "Malawi", dial: "265" },
  MX: { ar: "المكسيك", en: "Mexico", dial: "52" },
  MY: { ar: "ماليزيا", en: "Malaysia", dial: "60" },
  MZ: { ar: "موزمبيق", en: "Mozambique", dial: "258" },
  NA: { ar: "ناميبيا", en: "Namibia", dial: "264" },
  NC: { ar: "كاليدونيا الجديدة", en: "New Caledonia", dial: "687" },
  NE: { ar: "النيجر", en: "Niger", dial: "227" },
  NF: { ar: "جزيرة نورفولك", en: "Norfolk Island", dial: "672" },
  NG: { ar: "نيجيريا", en: "Nigeria", dial: "234" },
  NI: { ar: "نيكاراغوا", en: "Nicaragua", dial: "505" },
  NL: { ar: "هولندا", en: "Netherlands", dial: "31" },
  NO: { ar: "النرويج", en: "Norway", dial: "47" },
  NP: { ar: "نيبال", en: "Nepal", dial: "977" },
  NR: { ar: "ناورو", en: "Nauru", dial: "674" },
  NU: { ar: "نيوي", en: "Niue", dial: "683" },
  NZ: { ar: "نيوزيلندا", en: "New Zealand", dial: "64" },
  OM: { ar: "عمان", en: "Oman", dial: "968" },
  PA: { ar: "بنما", en: "Panama", dial: "507" },
  PE: { ar: "بيرو", en: "Peru", dial: "51" },
  PF: { ar: "بولينيزيا الفرنسية", en: "French Polynesia", dial: "689" },
  PG: { ar: "بابوا غينيا الجديدة", en: "Papua New Guinea", dial: "675" },
  PH: { ar: "الفلبين", en: "Philippines", dial: "63" },
  PK: { ar: "باكستان", en: "Pakistan", dial: "92" },
  PL: { ar: "بولندا", en: "Poland", dial: "48" },
  PM: { ar: "سان بيير وميكلون", en: "Saint Pierre and Miquelon", dial: "508" },
  PR: { ar: "بورتوريكو", en: "Puerto Rico", dial: "1787" },
  PS: { ar: "فلسطين", en: "Palestine", dial: "970" },
  PT: { ar: "البرتغال", en: "Portugal", dial: "351" },
  PW: { ar: "بالاو", en: "Palau", dial: "680" },
  PY: { ar: "باراغواي", en: "Paraguay", dial: "595" },
  QA: { ar: "قطر", en: "Qatar", dial: "974" },
  RE: { ar: "لا ريونيون", en: "Reunion", dial: "262" },
  RO: { ar: "رومانيا", en: "Romania", dial: "40" },
  RS: { ar: "صربيا", en: "Serbia", dial: "381" },
  RU: { ar: "روسيا", en: "Russia", dial: "7" },
  RW: { ar: "رواندا", en: "Rwanda", dial: "250" },
  SA: { ar: "السعودية", en: "Saudi Arabia", dial: "966" },
  SB: { ar: "جزر سليمان", en: "Solomon Islands", dial: "677" },
  SC: { ar: "سيشل", en: "Seychelles", dial: "248" },
  SD: { ar: "السودان", en: "Sudan", dial: "249" },
  SE: { ar: "السويد", en: "Sweden", dial: "46" },
  SG: { ar: "سنغافورة", en: "Singapore", dial: "65" },
  SH: { ar: "سانت هيلينا", en: "Saint Helena", dial: "290" },
  SI: { ar: "سلوفينيا", en: "Slovenia", dial: "386" },
  SK: { ar: "سلوفاكيا", en: "Slovakia", dial: "421" },
  SL: { ar: "سيراليون", en: "Sierra Leone", dial: "232" },
  SM: { ar: "سان مارينو", en: "San Marino", dial: "378" },
  SN: { ar: "السنغال", en: "Senegal", dial: "221" },
  SO: { ar: "الصومال", en: "Somalia", dial: "252" },
  SR: { ar: "سورينام", en: "Suriname", dial: "597" },
  SS: { ar: "جنوب السودان", en: "South Sudan", dial: "211" },
  ST: { ar: "ساو تومي وبرينسيب", en: "Sao Tome and Principe", dial: "239" },
  SV: { ar: "السلفادور", en: "El Salvador", dial: "503" },
  SX: { ar: "سينت مارتن", en: "Sint Maarten", dial: "1721" },
  SY: { ar: "سوريا", en: "Syria", dial: "963" },
  SZ: { ar: "إسواتيني", en: "Eswatini", dial: "268" },
  TC: { ar: "جزر توركس وكايكوس", en: "Turks and Caicos", dial: "1649" },
  TD: { ar: "تشاد", en: "Chad", dial: "235" },
  TG: { ar: "توغو", en: "Togo", dial: "228" },
  TH: { ar: "تايلاند", en: "Thailand", dial: "66" },
  TJ: { ar: "طاجيكستان", en: "Tajikistan", dial: "992" },
  TK: { ar: "توكيلاو", en: "Tokelau", dial: "690" },
  TL: { ar: "تيمور الشرقية", en: "Timor-Leste", dial: "670" },
  TM: { ar: "تركمانستان", en: "Turkmenistan", dial: "993" },
  TN: { ar: "تونس", en: "Tunisia", dial: "216" },
  TO: { ar: "تونغا", en: "Tonga", dial: "676" },
  TR: { ar: "تركيا", en: "Turkey", dial: "90" },
  TT: { ar: "ترينيداد وتوباغو", en: "Trinidad and Tobago", dial: "1868" },
  TV: { ar: "توفالو", en: "Tuvalu", dial: "688" },
  TW: { ar: "تايوان", en: "Taiwan", dial: "886" },
  TZ: { ar: "تنزانيا", en: "Tanzania", dial: "255" },
  UA: { ar: "أوكرانيا", en: "Ukraine", dial: "380" },
  UG: { ar: "أوغندا", en: "Uganda", dial: "256" },
  US: { ar: "أمريكا", en: "USA", dial: "1" },
  UY: { ar: "أوروغواي", en: "Uruguay", dial: "598" },
  UZ: { ar: "أوزبكستان", en: "Uzbekistan", dial: "998" },
  VA: { ar: "الفاتيكان", en: "Vatican City", dial: "39" },
  VC: { ar: "سانت فنسنت", en: "Saint Vincent", dial: "1784" },
  VE: { ar: "فنزويلا", en: "Venezuela", dial: "58" },
  VG: { ar: "جزر العذراء البريطانية", en: "British Virgin Islands", dial: "1284" },
  VI: { ar: "جزر العذراء الأمريكية", en: "US Virgin Islands", dial: "1340" },
  VN: { ar: "فيتنام", en: "Vietnam", dial: "84" },
  VU: { ar: "فانواتو", en: "Vanuatu", dial: "678" },
  WF: { ar: "واليس وفوتونا", en: "Wallis and Futuna", dial: "681" },
  WS: { ar: "ساموا", en: "Samoa", dial: "685" },
  XK: { ar: "كوسوفو", en: "Kosovo", dial: "383" },
  YE: { ar: "اليمن", en: "Yemen", dial: "967" },
  YT: { ar: "مايوت", en: "Mayotte", dial: "262" },
  ZA: { ar: "جنوب أفريقيا", en: "South Africa", dial: "27" },
  ZM: { ar: "زامبيا", en: "Zambia", dial: "260" },
  ZW: { ar: "زيمبابوي", en: "Zimbabwe", dial: "263" },
};

const ISO3_ALIASES = {
  SYR: "SY",
  USA: "US",
  GBR: "GB",
  UK: "GB",
  UAE: "AE",
  ARE: "AE",
  SAU: "SA",
  KSA: "SA",
  EGY: "EG",
  YEM: "YE",
  IRQ: "IQ",
  JOR: "JO",
  LBN: "LB",
  PSE: "PS",
  KWT: "KW",
  QAT: "QA",
  BHR: "BH",
  OMN: "OM",
  DZA: "DZ",
  MAR: "MA",
  TUN: "TN",
  LBY: "LY",
  SDN: "SD",
  MRT: "MR",
  SOM: "SO",
  DJI: "DJ",
  COM: "KM",
  TUR: "TR",
  RUS: "RU",
  IND: "IN",
  IDN: "ID",
  PAK: "PK",
  BGD: "BD",
  PHL: "PH",
  VNM: "VN",
  MMR: "MM",
  NGA: "NG",
  KEN: "KE",
  ETH: "ET",
  ZAF: "ZA",
  BRA: "BR",
  MEX: "MX",
  COL: "CO",
  ARG: "AR",
  CAN: "CA",
  FRA: "FR",
  DEU: "DE",
  ESP: "ES",
  ITA: "IT",
  NLD: "NL",
  POL: "PL",
  ROU: "RO",
  UKR: "UA",
  KAZ: "KZ",
  UZB: "UZ",
  KGZ: "KG",
  TJK: "TJ",
  ARM: "AM",
  GEO: "GE",
  AZE: "AZ",
  IRN: "IR",
  AFG: "AF",
  CHN: "CN",
  JPN: "JP",
  KOR: "KR",
  THA: "TH",
  MYS: "MY",
  SGP: "SG",
  AUS: "AU",
  NZL: "NZ",
  SWA: "SZ",
  CIV: "CI",
  COD: "CD",
  COG: "CG",
  TZA: "TZ",
  ZWE: "ZW",
  ZMB: "ZM",
  MOZ: "MZ",
  GHA: "GH",
  CMR: "CM",
  SEN: "SN",
  MLI: "ML",
  NER: "NE",
  TCD: "TD",
  BFA: "BF",
  GIN: "GN",
  SLE: "SL",
  LBR: "LR",
  TGO: "TG",
  BEN: "BJ",
  AGO: "AO",
  NAM: "NA",
  BWA: "BW",
  MDG: "MG",
};

const NAME_ALIAS_TO_ISO = {
  syria: "SY",
  "syrian arab republic": "SY",
  سوريا: "SY",
  سوريه: "SY",
  russia: "RU",
  "russian federation": "RU",
  روسيا: "RU",
  usa: "US",
  "united states": "US",
  "united states of america": "US",
  america: "US",
  uk: "GB",
  england: "GB",
  "united kingdom": "GB",
  "great britain": "GB",
  uae: "AE",
  "united arab emirates": "AE",
  saudi: "SA",
  "saudi arabia": "SA",
  ksa: "SA",
  palestine: "PS",
  "state of palestine": "PS",
  turkiye: "TR",
  turkey: "TR",
  czechia: "CZ",
  "czech republic": "CZ",
  "south korea": "KR",
  "korea south": "KR",
  "korea republic": "KR",
  "north korea": "KP",
  "ivory coast": "CI",
  "cote d'ivoire": "CI",
  "cote divoire": "CI",
  "dr congo": "CD",
  "democratic republic of the congo": "CD",
  "congo kinshasa": "CD",
  "congo brazzaville": "CG",
  "republic of the congo": "CG",
  "viet nam": "VN",
  vietnam: "VN",
  iran: "IR",
  laos: "LA",
  lao: "LA",
  bolivia: "BO",
  venezuela: "VE",
  tanzania: "TZ",
  moldova: "MD",
  burma: "MM",
  myanmar: "MM",
  swaziland: "SZ",
  eswatini: "SZ",
  holland: "NL",
  netherlands: "NL",
  macedonia: "MK",
  "north macedonia": "MK",
  "hong kong": "HK",
  macao: "MO",
  macau: "MO",
  taiwan: "TW",
  kosovo: "XK",
  "east timor": "TL",
  "timor-leste": "TL",
  "cape verde": "CV",
  "cabo verde": "CV",
};

const DIAL_TO_ISO = new Map();
const DIAL_PRIMARY = {
  "1": "US",
  "7": "RU",
  "39": "IT",
  "44": "GB",
  "262": "RE",
  "590": "GP",
  "599": "CW",
  "672": "NF",
};
for (const [dial, iso] of Object.entries(DIAL_PRIMARY)) {
  DIAL_TO_ISO.set(dial, iso);
}
for (const [iso, meta] of Object.entries(ISO_COUNTRY_META)) {
  const dial = String(meta.dial || "").replace(/\D+/g, "");
  if (dial && !DIAL_TO_ISO.has(dial)) {
    DIAL_TO_ISO.set(dial, iso);
  }
}

function normalizeArabicSearch(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ");
}

function stemArabicCountrySuffix(norm) {
  if (!norm || norm.length < 4) return norm;
  // Treat trailing ا and ه (from ة/ه) interchangeably: سوريا <-> سورية <-> سوريه
  return norm.replace(/[اه]$/, "");
}

function arabicSearchMatches(haystack, query) {
  const h = normalizeArabicSearch(haystack);
  const q = normalizeArabicSearch(query);
  if (!h || !q) return false;
  if (h.includes(q)) return true;
  if (q.length >= 4 && /[\u0600-\u06FF]/.test(q)) {
    const hs = stemArabicCountrySuffix(h);
    const qs = stemArabicCountrySuffix(q);
    if (qs.length >= 3 && (hs === qs || hs.includes(qs))) return true;
  }
  return false;
}

const NORMALIZED_NAME_TO_ISO = new Map();
for (const [iso, meta] of Object.entries(ISO_COUNTRY_META)) {
  NORMALIZED_NAME_TO_ISO.set(normalizeArabicSearch(meta.ar), iso);
  NORMALIZED_NAME_TO_ISO.set(normalizeArabicSearch(meta.en), iso);
}
for (const [alias, iso] of Object.entries(NAME_ALIAS_TO_ISO)) {
  NORMALIZED_NAME_TO_ISO.set(normalizeArabicSearch(alias), iso);
}

function isoToFlag(iso) {
  const code = String(iso || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(
    0x1f1e6 + code.charCodeAt(0) - 65,
    0x1f1e6 + code.charCodeAt(1) - 65
  );
}

function parseLooseNumber(value, fallback = NaN) {
  if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
  if (typeof value !== "string") return fallback;
  const cleaned = value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[$,\s+€£₽]|usd|usdt/gi, "")
    .trim();
  if (!cleaned) return fallback;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function resolveCountryIso({ code, codeNum, name } = {}) {
  const rawCode = String(code || "").trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (rawCode.length === 2 && ISO_COUNTRY_META[rawCode]) return rawCode;
  if (rawCode === "UK") return "GB";
  if (rawCode.length === 3 && ISO3_ALIASES[rawCode]) return ISO3_ALIASES[rawCode];

  const cleanName = String(name || "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]{2}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const rawName = normalizeArabicSearch(cleanName);
  if (rawName) {
    if (NORMALIZED_NAME_TO_ISO.has(rawName)) {
      return NORMALIZED_NAME_TO_ISO.get(rawName);
    }
    for (const [k, iso] of NORMALIZED_NAME_TO_ISO.entries()) {
      if (k.length >= 4 && (rawName.includes(k) || k.includes(rawName))) {
        return iso;
      }
    }
  }

  const cleanDial = String(codeNum || "").replace(/\D+/g, "");
  if (cleanDial && DIAL_TO_ISO.has(cleanDial)) {
    return DIAL_TO_ISO.get(cleanDial);
  }

  if (rawCode.length === 2) return rawCode;
  return "";
}

/**
 * Format an inline button label with strict BiDi marks so flag + country name
 * are ALWAYS on one side and price is ALWAYS on the other side in Telegram.
 *
 * - Arabic (RTL):  [RLM]{label}[RLM] ¦ [LRM]{price}[LRM]
 *   -> Flag + name RIGHT, $price LEFT on EVERY button (even rare Latin fallbacks)
 * - English (LTR): [LRM]{label}[LRM] ¦ [LRM]{price}[LRM]
 *   -> Flag + name LEFT, $price RIGHT
 */
function formatAlignedPriceButton(labelLeft, priceText, isEn = false) {
  const rawLabel = String(labelLeft || "").trim();
  const rawPrice = String(priceText || "").trim();
  const RLM = "\u200F";
  const LRM = "\u200E";
  const hasArabic = /[\u0600-\u06FF]/.test(rawLabel);

  if (isEn) {
    return `${LRM}${rawLabel}${LRM} ¦ ${LRM}${rawPrice}${LRM}`;
  }
  const wrappedName = hasArabic ? rawLabel : `${LRM}${rawLabel}${LRM}`;
  return `${RLM}${wrappedName}${RLM} ¦ ${LRM}${rawPrice}${LRM}`;
}

function getCountryMeta(iso) {
  const key = String(iso || "").trim().toUpperCase();
  return ISO_COUNTRY_META[key] || null;
}

function getCountryDisplayName(iso, lang = "ar", fallbackName = "") {
  const meta = getCountryMeta(iso);
  if (meta) return lang === "en" ? meta.en : meta.ar;
  const clean = String(fallbackName || "").trim();
  return clean || String(iso || "").trim().toUpperCase();
}

module.exports = {
  ISO_COUNTRY_META,
  isoToFlag,
  parseLooseNumber,
  resolveCountryIso,
  normalizeArabicSearch,
  arabicSearchMatches,
  formatAlignedPriceButton,
  getCountryMeta,
  getCountryDisplayName,
};
