const EPSILON = 1e-6;
const sum = (values) => values.reduce((a, b) => a + b, 0);

function bracketTax(income, brackets) {
  return sum(brackets.map(([from, rate], i) => {
    const to = brackets[i + 1]?.[0] ?? Infinity;
    return rate * Math.max(0, Math.min(income, to) - from);
  }));
}

export function healthPremium(taxable, tiers) {
  let premium = 0;
  for (const [over, rate, max] of tiers) {
    if (taxable <= over) break;
    premium = Math.min(max, premium + rate * (taxable - over));
  }
  return premium;
}

// Base CPP and EI premiums earn a tax credit. Enhanced and second CPP contributions are deducted from income.
function payroll(income, { cpp, ei }) {
  const pensionable = Math.max(0, Math.min(income, cpp.ympe) - cpp.exemption);
  const second = cpp.secondRate * Math.max(0, Math.min(income, cpp.yampe) - cpp.ympe);
  return {
    creditable: cpp.baseRate * pensionable + ei.rate * Math.min(income, ei.maxInsurable),
    deductible: (cpp.rate - cpp.baseRate) * pensionable + second,
  };
}

// Federal and Ontario income tax on employment income after an RRSP or FHSA deduction.
export function incomeTax(income, deduction, rates) {
  const { federal, ontario } = rates;
  const { creditable, deductible } = payroll(income, rates);
  const taxable = Math.max(0, income - deductible - deduction);

  const phaseStart = federal.brackets.at(-2)[0];
  const phaseEnd = federal.brackets.at(-1)[0];
  const phase = Math.min(1, Math.max(0, (taxable - phaseStart) / (phaseEnd - phaseStart)));
  const basicPersonal = federal.basicPersonalMax - phase * (federal.basicPersonalMax - federal.basicPersonalMin);
  const federalCredits = federal.brackets[0][1]
    * (basicPersonal + Math.min(income, federal.canadaEmploymentAmount) + creditable);
  const federalTax = Math.max(0, bracketTax(taxable, federal.brackets) - federalCredits);

  const ontarioCredits = ontario.brackets[0][1] * (ontario.basicPersonal + creditable);
  const ontarioTax = Math.max(0, bracketTax(taxable, ontario.brackets) - ontarioCredits);
  const surtax = sum(ontario.surtax.map(([over, rate]) => rate * Math.max(0, ontarioTax - over)));

  return federalTax + ontarioTax + surtax + healthPremium(taxable, ontario.healthPremium);
}

export const refund = (income, deduction, rates) =>
  incomeTax(income, 0, rates) - incomeTax(income, deduction, rates);

// Tax saved per dollar by the first $100 deducted.
export const marginalRate = (income, rates) => refund(income, 100, rates) / 100;

// In the plan functions below, `incomes`, `growth` and `rates` hold one entry per plan year.

// Factor by which each year's refund grows by the time the last year's refund arrives.
// In a taxable account the yearly return is taxed as a capital gain at that year's marginal rate.
export function growthFactors(incomes, annualReturn, taxableAccount, rates) {
  const yearly = incomes.map((income, year) => {
    const taxOnGain = taxableAccount ? rates[year].capitalGainsInclusion * marginalRate(income, rates[year]) : 0;
    return 1 + annualReturn * (1 - taxOnGain);
  });
  return incomes.map((_, year) => yearly.slice(year + 1).reduce((a, b) => a * b, 1));
}

export function evaluate(deductions, incomes, growth, rates) {
  const refunds = deductions.map((deduction, year) => refund(incomes[year], deduction, rates[year]));
  const values = refunds.map((amount, year) => amount * growth[year]);
  return { deductions, refunds, values, value: sum(values) };
}

// Splits `total` of deductions across the years to maximize the grown value of the refunds.
// Equal-value plans resolve to the earliest year, and deductions that save no tax stay unclaimed.
export function optimize({ incomes, total, growth, rates, step = 100 }) {
  const units = Math.floor(total / step);
  const gain = (year, deduction) => growth[year] * refund(incomes[year], deduction, rates[year]);

  let bestLater = new Float64Array(units + 1);
  const picks = [];
  for (let year = incomes.length - 1; year >= 0; year--) {
    const gains = Float64Array.from({ length: units + 1 }, (_, k) => gain(year, k * step));
    const useful = gains.findIndex((g) => g >= gains[units] - EPSILON);
    const best = new Float64Array(units + 1);
    const pick = new Int32Array(units + 1);
    for (let budget = 0; budget <= units; budget++) {
      for (let k = Math.min(budget, useful); k >= 0; k--) {
        const value = gains[k] + bestLater[budget - k];
        if (value > best[budget] + EPSILON) {
          best[budget] = value;
          pick[budget] = k;
        }
      }
    }
    picks[year] = pick;
    bestLater = best;
  }

  const deductions = [];
  let left = units;
  for (const pick of picks) {
    deductions.push(pick[left] * step);
    left -= pick[left];
  }

  const remainder = total - units * step;
  const extra = deductions.map((d, year) => gain(year, d + remainder) - gain(year, d));
  const bestExtra = Math.max(...extra);
  if (remainder > 0 && bestExtra > EPSILON) deductions[extra.indexOf(bestExtra)] += remainder;

  return evaluate(deductions, incomes, growth, rates);
}

// RRSP contributions count for a tax year until the 60th day of the next year, or the following Monday.
export function rrspDeadline(taxYear) {
  const deadline = new Date(taxYear + 1, 0, 60);
  const weekday = deadline.getDay();
  if (weekday === 6) deadline.setDate(deadline.getDate() + 2);
  if (weekday === 0) deadline.setDate(deadline.getDate() + 1);
  return deadline;
}
