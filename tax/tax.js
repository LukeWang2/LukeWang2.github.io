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

// The parts of federal and Ontario income tax on a year's income after an RRSP or FHSA deduction.
// Income that is `employed` carries CPP and EI premiums and the Canada employment amount.
export function taxParts(income, deduction, rates, employed = true) {
  const { federal, ontario } = rates;
  const { creditable, deductible } = employed ? payroll(income, rates) : { creditable: 0, deductible: 0 };
  const taxable = Math.max(0, income - deductible - deduction);

  const phaseStart = federal.brackets.at(-2)[0];
  const phaseEnd = federal.brackets.at(-1)[0];
  const phase = Math.min(1, Math.max(0, (taxable - phaseStart) / (phaseEnd - phaseStart)));
  const basicPersonal = federal.basicPersonalMax - phase * (federal.basicPersonalMax - federal.basicPersonalMin);
  const federalCredits = federal.brackets[0][1]
    * (basicPersonal + (employed ? Math.min(income, federal.canadaEmploymentAmount) : 0) + creditable);
  const federalTax = Math.max(0, bracketTax(taxable, federal.brackets) - federalCredits);

  const ontarioCredits = ontario.brackets[0][1] * (ontario.basicPersonal + creditable);
  const ontarioTax = Math.max(0, bracketTax(taxable, ontario.brackets) - ontarioCredits);
  const surtax = sum(ontario.surtax.map(([over, rate]) => rate * Math.max(0, ontarioTax - over)));

  return { federal: federalTax, ontario: ontarioTax, surtax, healthPremium: healthPremium(taxable, ontario.healthPremium) };
}

export const incomeTax = (income, deduction, rates, employed = true) =>
  sum(Object.values(taxParts(income, deduction, rates, employed)));

// Share of the top $1,000 of a yearly income that goes to tax when none of it is from employment.
export function withdrawalRate(income, rates) {
  const top = Math.min(income, 1000);
  return top > 0 ? (incomeTax(income, 0, rates, false) - incomeTax(income - top, 0, rates, false)) / top : 0;
}

export const refund = (income, deduction, rates) =>
  incomeTax(income, 0, rates) - incomeTax(income, deduction, rates);

// Runs of RRSP dollars that get the same share back as a refund, from the first dollar put in up to `room`.
// `before` is deducted ahead of the RRSP. Each run has the dollars it covers, its `rate`, the `refund` on every
// RRSP dollar up to its end, and in `changes` the parts of the tax whose rate differs in the next run.
export function refundSteps(income, before, room, rates) {
  // Tax saved per dollar by each part of the tax on the next cent of RRSP after `amount`.
  const slopes = (amount) => {
    const here = taxParts(income, before + amount, rates);
    const next = taxParts(income, before + amount + 0.01, rates);
    return Object.fromEntries(Object.keys(here).map((part) => [part, (here[part] - next[part]) / 0.01]));
  };
  const rate = (amount) => sum(Object.values(slopes(amount)));
  const lastDollar = Math.ceil(room) - 1;

  const steps = [];
  for (let from = 0; from < room;) {
    // The run's rate is read half a dollar in, past a rate change that falls within its first cent.
    const here = slopes(from + 0.5);
    const stepRate = sum(Object.values(here));
    const differs = (amount) => Math.abs(rate(amount) - stepRate) > EPSILON;
    // Looks ahead $100 at a time, then narrows to the first dollar with another rate.
    let to = room;
    for (let same = from; same < lastDollar;) {
      let probe = Math.min(same + 100, lastDollar);
      if (!differs(probe)) {
        same = probe;
        continue;
      }
      while (probe - same > 1) {
        const middle = Math.floor((same + probe) / 2);
        if (differs(middle)) probe = middle; else same = middle;
      }
      to = probe;
      break;
    }

    const next = to < room ? slopes(to + 0.5) : here;
    const changed = Object.keys(here).filter((part) => Math.abs(next[part] - here[part]) > EPSILON);
    steps.push({
      from,
      to,
      rate: stepRate,
      refund: incomeTax(income, before, rates) - incomeTax(income, before + to, rates),
      // Leaves out the surtax when Ontario tax changes too.
      changes: changed.filter((part) => part !== 'surtax' || !changed.includes('ontario')),
    });
    from = to;
  }
  return steps;
}

// The RRSP amount, at the end of one of `steps`, whose refund exceeds the tax on withdrawing it at `withdrawRate` by the most.
export function bestRrspAmount(steps, withdrawRate) {
  let best = 0;
  let bestGain = 0;
  for (const { to, refund: refunded } of steps) {
    const gain = refunded - withdrawRate * to;
    if (gain > bestGain + EPSILON) {
      best = to;
      bestGain = gain;
    }
  }
  return best;
}

// Tax saved per dollar by the first $100 deducted.
export const marginalRate = (income, rates) => refund(income, 100, rates) / 100;

// In the plan functions below, `incomes`, `growth`, `rates` and `caps` hold one entry per plan year.

// Income for each plan year: the entered amount, or the previous year's income raised by inflation.
export function projectIncomes(first, entered, inflation) {
  const incomes = [first];
  for (const income of entered) incomes.push(income ?? Math.round(incomes.at(-1) * (1 + inflation)));
  return incomes;
}

// RRSP room accumulated by each plan year: the first year's room plus the new room of each later year.
export function rrspRoomByYear(room, incomes, rates) {
  const rooms = [room];
  for (let year = 1; year < incomes.length; year++) {
    const { earnedIncomeRate, dollarLimit } = rates[year].rrsp;
    rooms.push(rooms.at(-1) + Math.min(earnedIncomeRate * incomes[year - 1], dollarLimit));
  }
  return rooms;
}

// RRSP dollars put in during each later plan year: `perYear`, limited by the room left once `contributed` is counted.
export function rrspLaterByYear(perYear, contributed, rooms) {
  return rooms.slice(1).map((room) => {
    const added = Math.max(0, Math.min(perYear, room - contributed));
    contributed += added;
    return added;
  });
}

// FHSA dollars put in during each of `years` later plan years: `perYear`, limited by each year's room.
// `roomLeft` is the unused room carried out of the first year, and `used` is everything put in by the end of it.
export function fhsaLaterByYear(years, perYear, roomLeft, used, { annualLimit, carryForwardCap, lifetimeLimit }) {
  return Array.from({ length: years }, () => {
    const room = Math.min(annualLimit + Math.min(roomLeft, carryForwardCap), lifetimeLimit - used);
    const added = Math.max(0, Math.min(perYear, room));
    roomLeft = room - added;
    used += added;
    return added;
  });
}

// The most that can be deducted in total by the end of each year:
// the FHSA dollars put in by then plus the RRSP dollars put in by then that fit within RRSP room.
export const deductionCaps = (rrspSoFar, fhsaSoFar, rooms) =>
  rooms.map((room, year) => fhsaSoFar[year] + Math.min(rrspSoFar[year], room));

// The FHSA part of each year's deduction, with FHSA dollars claimed before RRSP dollars.
export function fhsaShares(deductions, fhsaSoFar) {
  let claimed = 0;
  return deductions.map((deduction, year) => {
    const share = Math.min(deduction, fhsaSoFar[year] - claimed);
    claimed += share;
    return share;
  });
}

// FHSA room an account has had by its `yearsOpen`th calendar year.
export const fhsaRoomSoFar = (yearsOpen, { annualLimit, lifetimeLimit }) =>
  Math.min(annualLimit * yearsOpen, lifetimeLimit);

// The most FHSA room left to contribute this year, after `used` has been put in since the account opened.
export const fhsaRoomLeft = (yearsOpen, used, fhsa) =>
  Math.max(0, Math.min(fhsaRoomSoFar(yearsOpen, fhsa) - used, fhsa.annualLimit + fhsa.carryForwardCap));

// Factor by which each year's refund grows by the time the last year's refund arrives.
// In a taxable account the yearly return is taxed as a capital gain at that year's marginal rate.
export function growthFactors(incomes, annualReturn, taxableAccount, rates) {
  const yearly = incomes.map((income, year) => {
    const taxOnGain = taxableAccount ? rates[year].capitalGainsInclusion * marginalRate(income, rates[year]) : 0;
    return 1 + annualReturn * (1 - taxOnGain);
  });
  return incomes.map((_, year) => yearly.slice(year + 1).reduce((a, b) => a * b, 1));
}

// Every dollar deducted in the first year its cap allows.
export const earliestDeductions = (caps) => caps.map((cap, year) => cap - (caps[year - 1] ?? 0));

// The refund of each year's deduction and its value when the last year's refund arrives.
// `shelter` holds the TFSA `growth` factors and the TFSA `room` open by the time each refund arrives.
// Each refund fills the TFSA room left and the rest grows at `growth`. Without `shelter` every refund grows at `growth`.
export function evaluate(deductions, incomes, growth, rates, shelter) {
  const refunds = deductions.map((deduction, year) => refund(incomes[year], deduction, rates[year]));
  let used = 0;
  const sheltered = refunds.map((amount, year) => {
    const part = shelter ? Math.max(0, Math.min(amount, shelter.room[year] - used)) : 0;
    used += part;
    return part;
  });
  const values = refunds.map((amount, year) =>
    amount * growth[year] + sheltered[year] * ((shelter?.growth[year] ?? growth[year]) - growth[year]));
  return { deductions, refunds, sheltered, values, value: sum(values) };
}

// Splits `total` of deductions across the years to maximize the grown value of the refunds.
// Equal-value plans resolve to the earliest year, and deductions that save no tax stay unclaimed.
// `caps` is the most that can be deducted in total by the end of each year. It never falls from one year to the next.
// With `shelter`, the search treats all the TFSA room so far as open to each year's refund. The plan it finds is then
// improved by moving amounts between years for as long as the plan's value rises.
export function optimize({ incomes, total, growth, rates, step = 100, caps = incomes.map(() => total), shelter }) {
  const value = (deductions) => evaluate(deductions, incomes, growth, rates, shelter);
  let best = value(search({ incomes, total, growth, rates, step, caps, shelter }));
  for (let size = shelter ? step * 32 : 0; size >= step; size /= 2) {
    for (let improved = true; improved;) {
      improved = false;
      for (let from = 0; from < incomes.length; from++) {
        for (let to = 0; to < incomes.length; to++) {
          if (to === from || best.deductions[from] < size) continue;
          const moved = best.deductions.map((d, year) => d + (year === to ? size : 0) - (year === from ? size : 0));
          if (moved.some((_, year) => sum(moved.slice(0, year + 1)) > caps[year] + EPSILON)) continue;
          const plan = value(moved);
          if (plan.value > best.value + EPSILON) {
            best = plan;
            improved = true;
          }
        }
      }
    }
  }
  // The search rounds each cap down to a whole step, which can leave it just short of deducting as early as allowed.
  const earliest = value(earliestDeductions(caps));
  return earliest.value > best.value + EPSILON ? earliest : best;
}

// The best deductions when all the TFSA room so far is open to each year's refund.
function search({ incomes, total, growth, rates, step, caps, shelter }) {
  const units = Math.floor(total / step);
  const gain = (year, deduction) => {
    const amount = refund(incomes[year], deduction, rates[year]);
    const sheltered = shelter ? Math.min(amount, shelter.room[year]) : 0;
    return amount * growth[year] + sheltered * ((shelter?.growth[year] ?? growth[year]) - growth[year]);
  };

  let bestLater = new Float64Array(units + 1);
  const picks = [];
  for (let year = incomes.length - 1; year >= 0; year--) {
    const gains = Float64Array.from({ length: units + 1 }, (_, k) => gain(year, k * step));
    const useful = gains.findIndex((g) => g >= gains[units] - EPSILON);
    const best = new Float64Array(units + 1);
    const pick = new Int32Array(units + 1);
    // Units that stay undeducted at the end of this year under its cap.
    const held = Math.max(0, units - Math.floor((caps[year] + EPSILON) / step));
    for (let budget = 0; budget <= units; budget++) {
      for (let k = Math.min(budget - held, useful); k >= 0; k--) {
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
  const deductedBy = deductions.map((_, year) => sum(deductions.slice(0, year + 1)));
  const extra = deductions.map((d, year) =>
    (deductedBy.slice(year).every((deducted, i) => deducted + remainder <= caps[year + i] + EPSILON)
      ? gain(year, d + remainder) - gain(year, d)
      : 0));
  const bestExtra = Math.max(...extra);
  if (remainder > 0 && bestExtra > EPSILON) deductions[extra.indexOf(bestExtra)] += remainder;
  return deductions;
}

// The tax year whose return is being prepared on `today`: last year until the April 30 filing deadline, then this year.
export const defaultTaxYear = (today) => today.getFullYear() - (today.getMonth() < 4 ? 1 : 0);

// RRSP contributions count for a tax year until the 60th day of the next year, or the following Monday.
export function rrspDeadline(taxYear) {
  const deadline = new Date(taxYear + 1, 0, 60);
  const weekday = deadline.getDay();
  if (weekday === 6) deadline.setDate(deadline.getDate() + 2);
  if (weekday === 0) deadline.setDate(deadline.getDate() + 1);
  return deadline;
}
