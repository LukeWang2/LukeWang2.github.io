import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATES, ratesFor } from './rates.js';
import {
  bestRrspAmount, deductionCaps, defaultTaxYear, earliestDeductions, evaluate, fhsaLaterByYear, fhsaRoomLeft, fhsaRoomSoFar, fhsaShares, growthFactors,
  healthPremium, incomeTax, optimize, projectIncomes, refund, refundSteps, rrspDeadline, rrspLaterByYear, rrspRoomByYear, taxParts,
  withdrawalRate,
} from './tax.js';

const rates = ratesFor(2026, 0.02);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);
// The 2026 rates repeated for every plan year.
const flat = (incomes) => incomes.map(() => rates);

test('each plan year is taxed with its own rates', () => {
  // $100,000 is above the Ontario surtax threshold in 2026 and below it in 2027.
  const plan = evaluate([1000, 1000], [100000, 100000], [1, 1], [rates, ratesFor(2027, 0.02)]);
  near(plan.refunds[0], 1000 * (0.205 + 0.0915 * 1.2));
  near(plan.refunds[1], 1000 * (0.205 + 0.0915));
});

test('the optimizer compares years using each year\'s own rates', () => {
  // With no growth, $1,000 saves 29.65% under the 2027 rates and 31.48% under the 2026 rates.
  const incomes = [100000, 100000];
  const byYear = [ratesFor(2027, 0.02), rates];
  const growth = growthFactors(incomes, 0, false, byYear);
  assert.deepEqual(optimize({ incomes, total: 1000, growth, rates: byYear }).deductions, [0, 1000]);
});

test('income tax on $100,000 matches a hand calculation', () => {
  // Taxable 98,873 after 1,127 of enhanced and second CPP.
  // Federal 16,464.97 - 3,163.37 credits. Ontario 6,837.35 - 890.39 credits, 25.79 surtax, 750 health premium.
  near(incomeTax(100000, 0, rates), 20024.35);
});

test('no income means no tax', () => {
  assert.equal(incomeTax(0, 0, rates), 0);
});

test('a deduction larger than income leaves no tax', () => {
  assert.equal(incomeTax(50000, 80000, rates), 0);
});

test('refund in the second federal and Ontario brackets includes the surtax', () => {
  // 20.5% federal plus 9.15% Ontario, with 20% surtax on the Ontario part.
  near(refund(100000, 1000, rates), 1000 * (0.205 + 0.0915 * 1.2));
});

test('health premium follows each tier', () => {
  const tiers = rates.ontario.healthPremium;
  assert.equal(healthPremium(20000, tiers), 0);
  near(healthPremium(22000, tiers), 120);
  assert.equal(healthPremium(30000, tiers), 300);
  near(healthPremium(37000, tiers), 360);
  near(healthPremium(48300, tiers), 525);
  assert.equal(healthPremium(100000, tiers), 750);
  assert.equal(healthPremium(500000, tiers), 900);
});

test('level income inside one bracket deducts everything in the first year', () => {
  const incomes = [90000, 90000, 90000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  assert.deepEqual(optimize({ incomes, total: 10000, growth, rates: flat(incomes) }).deductions, [10000, 0, 0]);
});

test('level income with no return still deducts in the first year', () => {
  const incomes = [90000, 90000];
  const growth = growthFactors(incomes, 0, false, flat(incomes));
  assert.deepEqual(optimize({ incomes, total: 5000, growth, rates: flat(incomes) }).deductions, [5000, 0]);
});

test('income just above the surtax threshold holds back the surtaxed slice for next year', () => {
  // At $100,000 the first $1,409 deducted saves 31.48% and the rest 29.65%.
  // Next year's 31.48% slice grown one year less beats this year's 29.65% slice.
  const incomes = [100000, 100000, 100000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  assert.deepEqual(optimize({ incomes, total: 10000, growth, rates: flat(incomes) }).deductions, [8600, 1400, 0]);
});

test('a much higher income next year defers the deduction', () => {
  const incomes = [60000, 200000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10000, growth, rates: flat(incomes) });
  assert.deepEqual(plan.deductions, [0, 10000]);
  assert.ok(plan.value > evaluate([10000, 0], incomes, growth, flat(incomes)).value);
});

test('the recommended plan is never worth less than deducting everything now', () => {
  for (const incomes of [[45000, 52000, 75000], [72500, 73000], [230000, 90000, 260000]]) {
    const growth = growthFactors(incomes, 0.06, true, flat(incomes));
    const plan = optimize({ incomes, total: 23450, growth, rates: flat(incomes) });
    const allNow = evaluate([23450, ...incomes.slice(1).map(() => 0)], incomes, growth, flat(incomes));
    assert.ok(plan.value >= allNow.value - 0.01, `${incomes}: ${plan.value} < ${allNow.value}`);
  }
});

test('a total that is not a multiple of the step is fully allocated', () => {
  const incomes = [90000, 120000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10050, growth, rates: flat(incomes) });
  assert.equal(plan.deductions[0] + plan.deductions[1], 10050);
});

test('deductions that save no tax stay unclaimed', () => {
  const plan = optimize({ incomes: [10000], total: 5000, growth: [1], rates: [rates] });
  assert.deepEqual(plan.deductions, [0]);
});

test('later incomes rise with inflation from the latest entered income', () => {
  assert.deepEqual(projectIncomes(100000, [null, 150000, null], 0.02), [100000, 102000, 150000, 153000]);
  assert.deepEqual(projectIncomes(100000, [0, null], 0.02), [100000, 0, 0]);
});

test('new RRSP room is 18% of the previous year\'s income up to the dollar limit', () => {
  const byYear = [rates, ratesFor(2027, 0.02), ratesFor(2028, 0.02)];
  assert.deepEqual(rrspRoomByYear(5000, [100000, 300000, 0], byYear), [5000, 23000, 23000 + Math.round(35390 * 1.02)]);
});

test('contributions above this year\'s cap wait for a later year', () => {
  const incomes = [90000, 90000, 90000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10000, growth, rates: flat(incomes), caps: [6000, 6000, 9000] });
  assert.deepEqual(plan.deductions, [6000, 0, 3000]);
});

test('a cap between steps still deducts as early as allowed', () => {
  const incomes = [90000, 90000];
  const caps = [6050, 10000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10000, growth, rates: flat(incomes), caps });
  assert.deepEqual(plan.deductions, [6050, 3950]);
  assert.deepEqual(plan.deductions, earliestDeductions(caps));
});

test('contributions above the last cap stay unclaimed', () => {
  const incomes = [90000, 90000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10000, growth, rates: flat(incomes), caps: [0, 4000] });
  assert.deepEqual(plan.deductions, [0, 4000]);
});

test('a higher income later still defers the deduction under a cap', () => {
  const incomes = [60000, 200000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10000, growth, rates: flat(incomes), caps: [10000, 10000] });
  assert.deepEqual(plan.deductions, [0, 10000]);
});

test('a remainder smaller than the step respects the cap', () => {
  const incomes = [90000, 90000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 6050, growth, rates: flat(incomes), caps: [6000, 6050] });
  assert.deepEqual(plan.deductions, [6000, 50]);
});

test('FHSA room adds the annual limit each year up to the lifetime limit', () => {
  const { fhsa } = rates;
  assert.equal(fhsaRoomSoFar(1, fhsa), 8000);
  assert.equal(fhsaRoomSoFar(4, fhsa), 32000);
  assert.equal(fhsaRoomSoFar(7, fhsa), 40000);
});

test('FHSA room left is the room so far less the room used', () => {
  assert.equal(fhsaRoomLeft(1, 3000, rates.fhsa), 5000);
  assert.equal(fhsaRoomLeft(2, 8000, rates.fhsa), 8000);
});

test('FHSA room left in one year is at most the annual limit plus the carry-forward limit', () => {
  assert.equal(fhsaRoomLeft(4, 0, rates.fhsa), 16000);
  assert.equal(fhsaRoomLeft(4, 8000, rates.fhsa), 16000);
});

test('FHSA room left stops at the lifetime limit', () => {
  assert.equal(fhsaRoomLeft(6, 36000, rates.fhsa), 4000);
  assert.equal(fhsaRoomLeft(9, 40000, rates.fhsa), 0);
  assert.equal(fhsaRoomLeft(1, 9000, rates.fhsa), 0);
});

test('later RRSP amounts stop at the room left', () => {
  assert.deepEqual(rrspLaterByYear(5000, 10000, [20000, 36000, 52000]), [5000, 5000]);
  assert.deepEqual(rrspLaterByYear(20000, 10000, [20000, 36000, 52000]), [20000, 20000]);
  assert.deepEqual(rrspLaterByYear(30000, 10000, [20000, 36000, 52000]), [26000, 16000]);
  assert.deepEqual(rrspLaterByYear(5000, 30000, [20000, 32000, 44000]), [2000, 5000]);
});

test('later FHSA amounts stop at the lifetime limit', () => {
  assert.deepEqual(fhsaLaterByYear(5, 8000, 0, 8000, rates.fhsa), [8000, 8000, 8000, 8000, 0]);
  assert.deepEqual(fhsaLaterByYear(2, 8000, 0, 36000, rates.fhsa), [4000, 0]);
});

test('a one-year plan has no later amounts', () => {
  assert.deepEqual(fhsaLaterByYear(0, 8000, 0, 8000, rates.fhsa), []);
  assert.deepEqual(rrspLaterByYear(5000, 10000, [20000]), []);
});

test('deduction caps count every FHSA dollar and the RRSP dollars within room', () => {
  assert.deepEqual(deductionCaps([10000, 15000, 20000], [8000, 16000, 24000], [20000, 36000, 52000]), [18000, 31000, 44000]);
  assert.deepEqual(deductionCaps([30000, 35000], [8000, 16000], [20000, 36000]), [28000, 51000]);
});

test('each year claims FHSA dollars before RRSP dollars', () => {
  assert.deepEqual(fhsaShares([18000, 5500, 20500], [8000, 16000, 24000]), [8000, 5500, 10500]);
  assert.deepEqual(fhsaShares([0, 3000, 30000], [8000, 8000, 8000]), [0, 3000, 5000]);
});

test('later FHSA amounts use one year of carried room', () => {
  assert.deepEqual(fhsaLaterByYear(3, 16000, 8000, 0, rates.fhsa), [16000, 8000, 8000]);
  assert.deepEqual(fhsaLaterByYear(3, 4000, 16000, 0, rates.fhsa), [4000, 4000, 4000]);
  assert.deepEqual(fhsaLaterByYear(2, 20000, 0, 0, rates.fhsa), [8000, 8000]);
});

test('an amount put in during a later year is deducted from that year on', () => {
  const incomes = [200000, 60000];
  const growth = growthFactors(incomes, 0.05, false, flat(incomes));
  const plan = optimize({ incomes, total: 10000, growth, rates: flat(incomes), caps: [5000, 10000] });
  assert.deepEqual(plan.deductions, [5000, 5000]);
});

test('each refund fills the TFSA room left before the non-registered account', () => {
  const incomes = [100000, 100000, 100000];
  const taxable = growthFactors(incomes, 0.05, true, flat(incomes));
  const shelter = { growth: growthFactors(incomes, 0.05, false, flat(incomes)), room: [2000, 3000, 3000] };
  const plan = evaluate([10000, 10000, 0], incomes, taxable, flat(incomes), shelter);
  near(plan.sheltered[0], 2000);
  near(plan.sheltered[1], 1000);
  near(plan.values[0], 2000 * shelter.growth[0] + (plan.refunds[0] - 2000) * taxable[0]);
  near(plan.values[1], 1000 * shelter.growth[1] + (plan.refunds[1] - 1000) * taxable[1]);
});

test('with room for every refund a plan is worth what it is worth in a TFSA', () => {
  const incomes = [60000, 90000, 130000];
  const taxable = growthFactors(incomes, 0.05, true, flat(incomes));
  const tfsa = growthFactors(incomes, 0.05, false, flat(incomes));
  const caps = [18000, 31000, 44000];
  const sheltered = optimize({ incomes, total: 44000, growth: taxable, rates: flat(incomes), caps, shelter: { growth: tfsa, room: [1e6, 1e6, 1e6] } });
  const allTfsa = optimize({ incomes, total: 44000, growth: tfsa, rates: flat(incomes), caps });
  assert.deepEqual(sheltered.deductions, allTfsa.deductions);
  near(sheltered.value, allTfsa.value);
});

test('with no TFSA room a plan is worth what it is worth in a non-registered account', () => {
  const incomes = [60000, 90000, 130000];
  const taxable = growthFactors(incomes, 0.05, true, flat(incomes));
  const tfsa = growthFactors(incomes, 0.05, false, flat(incomes));
  const caps = [18000, 31000, 44000];
  const none = optimize({ incomes, total: 44000, growth: taxable, rates: flat(incomes), caps, shelter: { growth: tfsa, room: [0, 0, 0] } });
  const allTaxable = optimize({ incomes, total: 44000, growth: taxable, rates: flat(incomes), caps });
  assert.deepEqual(none.deductions, allTaxable.deductions);
  near(none.value, allTaxable.value);
});

test('a plan with some TFSA room is worth between the two', () => {
  const incomes = [100000, 100000, 100000, 100000];
  const taxable = growthFactors(incomes, 0.08, true, flat(incomes));
  const tfsa = growthFactors(incomes, 0.08, false, flat(incomes));
  const args = { incomes, total: 40000, rates: flat(incomes) };
  const some = optimize({ ...args, growth: taxable, shelter: { growth: tfsa, room: [3000, 3000, 3000, 3000] } });
  assert.ok(some.value > optimize({ ...args, growth: taxable }).value);
  assert.ok(some.value < optimize({ ...args, growth: tfsa }).value);
  near(some.sheltered.reduce((a, b) => a + b, 0), 3000);
});

test('part of a deduction moves to a later year whose refund still fits in TFSA room', () => {
  // The 2026 refund fills the $2,500 of room open in 2027, so a 2027 refund is the next one to grow untaxed.
  const incomes = [112000, 112000, 118000, 118000];
  const byYear = incomes.map((_, i) => ratesFor(2026 + i, 0.02));
  const shelter = { growth: growthFactors(incomes, 0.12, false, byYear), room: [2500, 5000, 8000, 11000] };
  const growth = growthFactors(incomes, 0.12, true, byYear);
  const plan = optimize({ incomes, total: 45000, growth, rates: byYear, step: 1000, caps: [30000, 30000, 45000, 45000], shelter });
  assert.deepEqual(plan.deductions, [28000, 2000, 15000, 0]);
});

test('a plan with TFSA room keeps to the caps when the total is between steps', () => {
  const incomes = [112000, 112000, 118000, 118000];
  const byYear = incomes.map((_, i) => ratesFor(2026 + i, 0.02));
  const caps = [30000, 30000, 45050, 45050];
  const shelter = { growth: growthFactors(incomes, 0.12, false, byYear), room: [2500, 5000, 8000, 11000] };
  const growth = growthFactors(incomes, 0.12, true, byYear);
  const plan = optimize({ incomes, total: 45050, growth, rates: byYear, step: 1000, caps, shelter });
  const deductedBy = plan.deductions.map((_, year) => plan.deductions.slice(0, year + 1).reduce((a, b) => a + b, 0));
  assert.equal(deductedBy.at(-1), 45050);
  assert.ok(deductedBy.every((deducted, year) => deducted <= caps[year]), `${plan.deductions}`);
  assert.ok(plan.deductions.every((deduction) => deduction >= 0), `${plan.deductions}`);
});

test('a taxable account grows a refund less than a TFSA', () => {
  const incomes = [100000, 100000, 100000];
  const tfsa = growthFactors(incomes, 0.05, false, flat(incomes));
  const taxable = growthFactors(incomes, 0.05, true, flat(incomes));
  near(tfsa[0], 1.05 ** 2);
  assert.equal(tfsa[2], 1);
  assert.ok(taxable[0] > 1 && taxable[0] < tfsa[0]);
});

test('an official year is returned as entered', () => {
  assert.equal(rates.estimated, false);
  assert.deepEqual(rates.federal, RATES[2026].federal);
});

test('a year without official figures indexes the latest year forward', () => {
  const estimate = ratesFor(2028, 0.02);
  assert.equal(estimate.estimated, true);
  assert.equal(estimate.baseYear, 2027);
  assert.equal(estimate.federal.brackets[1][0], Math.round(60044 * 1.02));
  assert.equal(estimate.federal.brackets[1][1], 0.205);
  assert.deepEqual(estimate.ontario.brackets.slice(3), RATES[2027].ontario.brackets.slice(3));
  assert.deepEqual(estimate.ontario.healthPremium, RATES[2027].ontario.healthPremium);
  assert.deepEqual(estimate.fhsa, RATES[2027].fhsa);
});

test('2026 tax on $90,000 matches the total published by tax-services.ca', () => {
  near(incomeTax(90000, 0, rates), 17033.55);
});

test('2027 tax on $100,000 matches a hand calculation', () => {
  // Taxable 98,840 after 1,160 of enhanced and second CPP.
  // Federal 16,359.34 - 3,228.00 credits. Ontario 6,787.92 - 903.91 credits, 750 health premium.
  near(incomeTax(100000, 0, ratesFor(2027, 0.02)), 19765.35);
});

test('every rates entry is well formed', () => {
  const ascending = (rows) => rows.every(([from], i) => i === 0 || from > rows[i - 1][0]);
  for (const [year, entry] of Object.entries(RATES)) {
    assert.ok(entry.sources.length > 0, `${year} sources`);
    for (const brackets of [entry.federal.brackets, entry.ontario.brackets]) {
      assert.equal(brackets[0][0], 0, `${year} first bracket`);
      assert.ok(ascending(brackets), `${year} bracket order`);
    }
    assert.ok(ascending(entry.ontario.surtax), `${year} surtax order`);
    assert.ok(ascending(entry.ontario.healthPremium), `${year} health premium order`);
    assert.ok(entry.federal.basicPersonalMax >= entry.federal.basicPersonalMin, `${year} basic personal amount`);
    assert.ok(entry.cpp.yampe > entry.cpp.ympe, `${year} CPP ceilings`);
    assert.ok(entry.rrsp.dollarLimit > 0, `${year} RRSP dollar limit`);
  }
});

test('the parts of the tax add up to the income tax', () => {
  const parts = taxParts(120000, 5000, rates);
  assert.deepEqual(Object.keys(parts), ['federal', 'ontario', 'surtax', 'healthPremium']);
  near(Object.values(parts).reduce((a, b) => a + b, 0), incomeTax(120000, 5000, rates));
  assert.equal(parts.healthPremium, 750);
});

test('refund steps break where a tax rate changes', () => {
  // Taxable income is $118,873 after $1,127 of enhanced and second CPP.
  // It meets the $117,045 federal bracket after $1,828 and the $107,785 Ontario bracket after $11,088.
  const steps = refundSteps(120000, 0, 30000, rates);
  assert.deepEqual(steps.map(({ from, to }) => [from, to]), [[0, 1828], [1828, 4963], [4963, 11088], [11088, 21410], [21410, 30000]]);
  [0.26 + 0.1116 * 1.56, 0.205 + 0.1116 * 1.56, 0.205 + 0.1116 * 1.2, 0.205 + 0.0915 * 1.2, 0.205 + 0.0915]
    .forEach((rate, i) => assert.ok(Math.abs(steps[i].rate - rate) < 1e-6, `step ${i}: ${steps[i].rate}`));
  assert.deepEqual(steps.map(({ changes }) => changes), [['federal'], ['surtax'], ['ontario'], ['surtax'], []]);
  near(steps.at(-1).refund, refund(120000, 30000, rates));
});

test('refund steps show the health premium as a short run at a higher rate', () => {
  // Taxable income is $88,873. The premium falls from $750 to $600 between $72,600 and $72,000.
  const steps = refundSteps(90000, 0, 20000, rates);
  assert.deepEqual(steps.map(({ from, to }) => [from, to]), [[0, 16273], [16273, 16873], [16873, 20000]]);
  assert.ok(Math.abs(steps[1].rate - (0.205 + 0.0915 + 0.25)) < 1e-6);
  assert.deepEqual(steps[0].changes, ['healthPremium']);
});

test('refund steps start after the amount deducted ahead of the RRSP', () => {
  const steps = refundSteps(90000, 8000, 20000, rates);
  assert.deepEqual(steps.map(({ from, to }) => [from, to]), [[0, 8273], [8273, 8873], [8873, 20000]]);
  near(steps.at(-1).refund, refund(90000, 28000, rates) - refund(90000, 8000, rates));
});

test('a rate change within the first cent of a dollar adds no run of its own', () => {
  // With $0.995 deducted ahead, the federal bracket is met after $1,827.005.
  const steps = refundSteps(120000, 0.995, 30000, rates);
  assert.equal(steps[0].to, 1827);
  assert.ok(Math.abs(steps[1].rate - (0.205 + 0.1116 * 1.56)) < 1e-6, `${steps[1].rate}`);
  assert.ok(steps[1].to > 1828, `${steps[1].to}`);
  assert.deepEqual(steps[0].changes, ['federal']);
  assert.equal(steps.length, 5);
});

test('refund steps cover no room and room between dollars', () => {
  assert.deepEqual(refundSteps(90000, 0, 0, rates), []);
  assert.equal(refundSteps(90000, 0, 500.5, rates).at(-1).to, 500.5);
});

test('the best RRSP is where the refund beats the tax at withdrawal by the most', () => {
  const steps = refundSteps(120000, 0, 30000, rates);
  assert.equal(bestRrspAmount(steps, 0.2), 30000);
  assert.equal(bestRrspAmount(steps, 0.32), 11088);
  assert.equal(bestRrspAmount(steps, 0.35), 4963);
  assert.equal(bestRrspAmount(steps, 0.6), 0);
});

test('the best RRSP reaches past a lower run when a higher run beyond it pays for it', () => {
  // At 30% the first $16,273 loses $57 and the next $600, refunded at 54.65%, gains $148.
  const steps = refundSteps(90000, 0, 20000, rates);
  assert.equal(bestRrspAmount(steps, 0.3), 16873);
  assert.equal(bestRrspAmount(steps, 0.35), 0);
});

test('income that is not from employment is taxed with the basic personal amounts only', () => {
  // Federal 14% of (40,000 - 16,452), Ontario 5.05% of (40,000 - 12,989), and a $450 health premium.
  near(incomeTax(40000, 0, rates, false), 3296.72 + 1364.06 + 450);
});

test('the withdrawal rate is the tax on the top $1,000 of the income', () => {
  near(withdrawalRate(40000, rates), 0.14 + 0.0505);
  near(withdrawalRate(60000, rates), 0.205 + 0.0915);
  near(withdrawalRate(110000, rates), 0.205 + 0.1116 * 1.2);
  assert.equal(withdrawalRate(10000, rates), 0);
  assert.equal(withdrawalRate(0, rates), 0);
});

test('the default tax year is last year until the April 30 filing deadline', () => {
  assert.equal(defaultTaxYear(new Date(2026, 11, 28)), 2026);
  assert.equal(defaultTaxYear(new Date(2027, 0, 1)), 2026);
  assert.equal(defaultTaxYear(new Date(2027, 3, 30)), 2026);
  assert.equal(defaultTaxYear(new Date(2027, 4, 1)), 2027);
});

test('RRSP deadline is the 60th day of the next year, moved off a weekend', () => {
  const date = (deadline) => [deadline.getFullYear(), deadline.getMonth() + 1, deadline.getDate()];
  assert.deepEqual(date(rrspDeadline(2025)), [2026, 3, 2]);
  assert.deepEqual(date(rrspDeadline(2026)), [2027, 3, 1]);
  assert.deepEqual(date(rrspDeadline(2027)), [2028, 2, 29]);
});
