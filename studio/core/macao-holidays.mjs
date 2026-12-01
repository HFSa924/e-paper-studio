// Only the public-holiday section of each Macao SAR Government Portal table.
// Dates use local calendar days and work offline.
const NEW_YEAR = ['元旦', "New Year's Day"];
const LUNAR_1 = ['農曆正月初一', 'Lunar New Year'];
const LUNAR_2 = ['農曆正月初二', 'Lunar New Year (day 2)'];
const LUNAR_3 = ['農曆正月初三', 'Lunar New Year (day 3)'];
const CHING_MING = ['清明節', 'Ching Ming'];
const GOOD_FRIDAY = ['耶穌受難日', 'Good Friday'];
const HOLY_SATURDAY = ['復活節前日', 'Holy Saturday'];
const LABOUR = ['勞動節', 'Labour Day'];
const BUDDHA = ['佛誕節', "Buddha's Birthday"];
const DRAGON_BOAT = ['端午節', 'Dragon Boat Festival'];
const MID_AUTUMN = ['中秋節翌日', 'Day after Mid-Autumn Festival'];
const NATIONAL = ['國慶日', 'National Day'];
const AFTER_NATIONAL = ['國慶日翌日', 'Day after National Day'];
const CHUNG_YEUNG = ['重陽節', 'Chung Yeung'];
const ALL_SOULS = ['追思節', "All Souls' Day"];
const IMMACULATE = ['聖母無原罪瞻禮', 'Immaculate Conception'];
const MACAO_SAR = ['澳門特區成立紀念日', 'Macao SAR Establishment Day'];
const SOLSTICE = ['冬至', 'Winter Solstice'];
const CHRISTMAS_EVE = ['聖誕節前日', 'Christmas Eve'];
const CHRISTMAS = ['聖誕節', 'Christmas Day'];

const fixed = {
  '01-01': NEW_YEAR,
  '05-01': LABOUR,
  '10-01': NATIONAL,
  '10-02': AFTER_NATIONAL,
  '11-02': ALL_SOULS,
  '12-08': IMMACULATE,
  '12-20': MACAO_SAR,
  '12-24': CHRISTMAS_EVE,
  '12-25': CHRISTMAS,
};
const byYear = {
  2025: {
    '01-29': LUNAR_1,
    '01-30': LUNAR_2,
    '01-31': LUNAR_3,
    '04-04': CHING_MING,
    '04-18': GOOD_FRIDAY,
    '04-19': HOLY_SATURDAY,
    '05-05': BUDDHA,
    '05-31': DRAGON_BOAT,
    '10-07': MID_AUTUMN,
    '10-29': CHUNG_YEUNG,
    '12-21': SOLSTICE,
  },
  2026: {
    '02-17': LUNAR_1,
    '02-18': LUNAR_2,
    '02-19': LUNAR_3,
    '04-03': GOOD_FRIDAY,
    '04-04': HOLY_SATURDAY,
    '04-05': CHING_MING,
    '05-24': BUDDHA,
    '06-19': DRAGON_BOAT,
    '09-26': MID_AUTUMN,
    '10-18': CHUNG_YEUNG,
    '12-22': SOLSTICE,
  },
  2027: {
    '02-06': LUNAR_1,
    '02-07': LUNAR_2,
    '02-08': LUNAR_3,
    '03-26': GOOD_FRIDAY,
    '03-27': HOLY_SATURDAY,
    '04-05': CHING_MING,
    '05-13': BUDDHA,
    '06-09': DRAGON_BOAT,
    '09-16': MID_AUTUMN,
    '10-08': CHUNG_YEUNG,
    '12-22': SOLSTICE,
  },
};
const pad = (number) => String(number).padStart(2, '0');

export const hasMacaoHolidays = (year) => Object.hasOwn(byYear, year);
export const macaoHolidaySource = (year) => `https://www.gov.mo/zh-hant/public-holidays/year-${year}/`;

export function macaoHoliday(year, month, day) {
  if (!hasMacaoHolidays(year)) return null;
  const key = pad(month) + '-' + pad(day);
  return byYear[year][key] || fixed[key] || null;
}

export function macaoHolidaysInMonth(year, month) {
  if (!hasMacaoHolidays(year)) return [];
  return Array.from({ length: new Date(year, month, 0).getDate() }, (_, index) => {
    const day = index + 1;
    return { day, name: macaoHoliday(year, month, day) };
  }).filter(({ name }) => name);
}
