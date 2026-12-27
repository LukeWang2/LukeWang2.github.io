// Official figures keyed by tax year. Add a year by adding a key.
// Brackets are [income from, rate]. Health premium tiers are [income over, rate, maximum premium].
export const RATES = {
  2026: {
    verified: false,
    sources: [
      'https://www.canada.ca/en/revenue-agency/services/tax/individuals/frequently-asked-questions-individuals/canadian-income-tax-rates-individuals-current-previous-years.html',
      'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/canada-pension-plan-cpp/cpp-contribution-rates-maximums-exemptions.html',
      'https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/employment-insurance-ei/ei-premium-rates-maximums.html',
      'https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/first-home-savings-account.html',
    ],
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
    fhsa: { annualLimit: 8000, carryForwardCap: 8000 },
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
  };
}
