// Official figures keyed by tax year. Add a year by adding a key.
// Brackets are [income from, rate]. Health premium tiers are [income over, rate, maximum premium].
// Pages the 2026 and 2027 figures were checked against.
const SOURCES = [
  'https://www.taxtips.ca/taxrates/on.htm',
  'https://www.taxtips.ca/ontax/ontario-health-premium.htm',
  'https://www.taxtips.ca/cpp-qpp-and-ei/cpp-qpp-contribution-rates.htm',
  'https://www.taxtips.ca/cpp-qpp-and-ei/employment-insurance-premium-rates.htm',
  'https://tax-services.ca/income-tax/ontario-tax-brackets',
  'https://discoverairdrie.com/articles/federal-tax-and-benefit-changes-what-airdrie-residents-need-to-know-for-2027',
  'https://www.scotiabank.com/ca/en/personal/advice-plus/features/posts.understanding-fhsa-contribution-limits.html',
  'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/rrsps-related-plans/contributing-a-rrsp-prpp/contributions-affect-your-rrsp-prpp-deduction-limit.html',
  'https://www.ratehub.ca/investing/rrsp-contribution-limit',
];

export const RATES = {
  2027: {
    verified: true,
    sources: SOURCES,
    federal: {
      brackets: [[0, 0.14], [60044, 0.205], [120088, 0.26], [186157, 0.29], [265203, 0.33]],
      basicPersonalMax: 16879,
      basicPersonalMin: 15214,
      canadaEmploymentAmount: 1540,
    },
    ontario: {
      brackets: [[0, 0.0505], [55023, 0.0915], [110049, 0.1116], [150000, 0.1216], [220000, 0.1316]],
      fixedThresholds: [150000, 220000],
      basicPersonal: 13261,
      surtax: [[5940, 0.2], [7603, 0.36]],
      healthPremium: [[20000, 0.06, 300], [36000, 0.06, 450], [48000, 0.25, 600], [72000, 0.25, 750], [200000, 0.25, 900]],
    },
    cpp: { exemption: 3500, ympe: 76700, yampe: 87400, rate: 0.0575, baseRate: 0.0475, secondRate: 0.04 },
    ei: { maxInsurable: 70800, rate: 0.0164 },
    capitalGainsInclusion: 0.5,
    // New room each year is this share of the previous year's income, up to the dollar limit.
    rrsp: { earnedIncomeRate: 0.18, dollarLimit: 35390, excessAllowance: 2000 },
    fhsa: { firstYear: 2023, annualLimit: 8000, carryForwardCap: 8000, lifetimeLimit: 40000 },
  },
  2026: {
    verified: true,
    sources: SOURCES,
    federal: {
      brackets: [[0, 0.14], [58523, 0.205], [117045, 0.26], [181440, 0.29], [258482, 0.33]],
      basicPersonalMax: 16452,
      basicPersonalMin: 14829,
      canadaEmploymentAmount: 1501,
    },
    ontario: {
      brackets: [[0, 0.0505], [53891, 0.0915], [107785, 0.1116], [150000, 0.1216], [220000, 0.1316]],
      // Ontario law fixes these two thresholds; the others rise with inflation.
      fixedThresholds: [150000, 220000],
      basicPersonal: 12989,
      surtax: [[5818, 0.2], [7446, 0.36]],
      healthPremium: [[20000, 0.06, 300], [36000, 0.06, 450], [48000, 0.25, 600], [72000, 0.25, 750], [200000, 0.25, 900]],
    },
    cpp: { exemption: 3500, ympe: 74600, yampe: 85000, rate: 0.0595, baseRate: 0.0495, secondRate: 0.04 },
    ei: { maxInsurable: 68900, rate: 0.0163 },
    capitalGainsInclusion: 0.5,
    rrsp: { earnedIncomeRate: 0.18, dollarLimit: 33810, excessAllowance: 2000 },
    fhsa: { firstYear: 2023, annualLimit: 8000, carryForwardCap: 8000, lifetimeLimit: 40000 },
  },
};

export function ratesFor(year, inflation) {
  if (RATES[year]) return { ...RATES[year], year, estimated: false };

  const baseYear = Math.max(...Object.keys(RATES).map(Number));
  const base = RATES[baseYear];
  const factor = (1 + inflation) ** (year - baseYear);
  const index = (amount) => Math.round(amount * factor);
  const indexBrackets = (brackets, fixed = []) =>
    brackets.map(([from, rate]) => [fixed.includes(from) ? from : index(from), rate]);

  return {
    ...base,
    year,
    baseYear,
    estimated: true,
    federal: {
      ...base.federal,
      brackets: indexBrackets(base.federal.brackets),
      basicPersonalMax: index(base.federal.basicPersonalMax),
      basicPersonalMin: index(base.federal.basicPersonalMin),
      canadaEmploymentAmount: index(base.federal.canadaEmploymentAmount),
    },
    ontario: {
      ...base.ontario,
      brackets: indexBrackets(base.ontario.brackets, base.ontario.fixedThresholds),
      basicPersonal: index(base.ontario.basicPersonal),
      surtax: indexBrackets(base.ontario.surtax),
    },
    cpp: { ...base.cpp, ympe: index(base.cpp.ympe), yampe: index(base.cpp.yampe) },
    ei: { ...base.ei, maxInsurable: index(base.ei.maxInsurable) },
    rrsp: { ...base.rrsp, dollarLimit: index(base.rrsp.dollarLimit) },
  };
}
