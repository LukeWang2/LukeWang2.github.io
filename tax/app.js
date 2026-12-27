import { RATES, ratesFor } from './rates.js';
import { evaluate, growthFactors, incomeTax, marginalRate, optimize, refund, rrspDeadline } from './tax.js';

const form = document.querySelector('form');
const results = document.getElementById('results');
const laterIncomes = document.getElementById('later-incomes');

const amount = (value) => Math.max(0, Number(value) || 0);
const field = (name) => amount(form.elements[name].value);
const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format;
const percent = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 2 }).format;
const longDate = new Intl.DateTimeFormat('en-CA', { dateStyle: 'long' }).format;

const officialYears = Object.keys(RATES).map(Number);
const firstYear = Math.min(...officialYears);
const thisYear = new Date().getFullYear();
for (let year = firstYear; year <= Math.max(thisYear + 1, ...officialYears); year++) {
  form.elements.year.add(new Option(year, year));
}
form.elements.year.value = Math.max(thisYear, firstYear);

// Keeps one income input per later year and returns the income for every year of the plan.
function readIncomes(year) {
  const years = Math.min(10, Math.max(1, Math.round(field('horizon'))));
  const labels = laterIncomes.getElementsByTagName('label');
  while (labels.length > years - 1) labels[labels.length - 1].remove();
  while (labels.length < years - 1) {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'number', min: 0, step: 1000 });
    label.append(document.createElement('span'), input);
    laterIncomes.append(label);
  }

  const income = field('income');
  return [income, ...[...labels].map((label, i) => {
    const input = label.lastChild;
    label.firstChild.textContent = `Income in ${year + i + 1}`;
    input.placeholder = income;
    return input.value === '' ? income : amount(input.value);
  })];
}

function validate(rates) {
  const fhsaMax = rates.fhsa.annualLimit + rates.fhsa.carryForwardCap;
  return [
    field('rrsp') > field('rrspRoom') && 'RRSP contributions to deduct are more than your RRSP deduction limit.',
    field('fhsaRoom') > fhsaMax && `FHSA participation room for one year is at most ${money(fhsaMax)}.`,
    field('fhsa') > field('fhsaRoom') && 'FHSA contributions to deduct are more than your FHSA participation room.',
  ].filter(Boolean);
}

function notices(rates) {
  const lines = [];
  const estimated = rates.find((entry) => entry.estimated);
  if (estimated) {
    lines.push(`Official rates for the years marked estimated are not loaded. Those years use ${estimated.baseYear} figures indexed by ${field('inflation')}% a year.`);
  }
  const unverified = rates.find((entry) => !entry.verified);
  if (unverified) {
    lines.push(`The ${unverified.baseYear ?? unverified.year} figures behind this result are awaiting a check against CRA publications.`);
  }
  return lines.map((line) => `<p class="notice">${line}</p>`).join('');
}

function chart(income, total, rates) {
  const points = 60;
  const top = refund(income, total, rates) || 1;
  const line = Array.from({ length: points + 1 }, (_, i) => {
    const deduction = (total * i) / points;
    return `${(300 * i) / points},${100 - (100 * refund(income, deduction, rates)) / top}`;
  }).join(' ');
  return `
    <svg viewBox="0 0 300 100" preserveAspectRatio="none" role="img"
         aria-label="Refund in ${rates.year} rising from ${money(0)} to ${money(top)} as the deduction rises from ${money(0)} to ${money(total)}">
      <polyline points="${line}" fill="none" stroke="#0057b8" stroke-width="1.5" vector-effect="non-scaling-stroke" />
    </svg>
    <p>Refund in ${rates.year} for a deduction from ${money(0)} to ${money(total)}. The slope is your marginal rate, so each bend is a bracket, surtax or health premium threshold.</p>`;
}

function render() {
  const year = Number(form.elements.year.value);
  const incomes = readIncomes(year);
  const lastYear = year + incomes.length - 1;
  // One entry per plan year: official figures where loaded, the latest official figures indexed forward after that.
  const inflation = field('inflation') / 100;
  const rates = incomes.map((_, i) => ratesFor(year + i, inflation));

  const errors = validate(rates[0]);
  if (errors.length) {
    results.innerHTML = errors.map((error) => `<p class="error" role="alert">${error}</p>`).join('');
    return;
  }

  const total = field('rrsp') + field('fhsa');
  const growth = growthFactors(incomes, field('return') / 100, form.elements.account.value === 'taxable', rates);
  // A coarser step above $200,000 keeps the search under 2,000 steps.
  const step = 100 * Math.max(1, Math.ceil(total / 200000));
  const plan = optimize({ incomes, total, growth, rates, step });
  const allNow = evaluate(incomes.map((_, i) => (i === 0 ? total : 0)), incomes, growth, rates);
  const unclaimed = total - plan.deductions.reduce((a, b) => a + b, 0);
  const gain = plan.value - allNow.value;

  const rows = incomes.map((income, i) => `
    <tr>
      <td>${year + i}${rates[i].estimated ? ' (estimated)' : ''}</td>
      <td>${money(income)}</td>
      <td>${percent(marginalRate(income, rates[i]))}</td>
      <td>${money(plan.deductions[i])}</td>
      <td>${money(plan.refunds[i])}</td>
      <td>${money(plan.values[i])}</td>
    </tr>`).join('');

  results.innerHTML = `
    <h2>Recommended deductions</h2>
    ${notices(rates)}
    <p>
      Tax for ${year} before these deductions is ${money(incomeTax(incomes[0], 0, rates[0]))}.
      ${gain >= 1
        ? `The plan below is worth ${money(gain)} more by ${lastYear} than deducting all ${money(total)} in ${year}.`
        : `Deducting all ${money(total)} in ${year} is the best plan.`}
    </p>
    <table>
      <thead>
        <tr><th>Year</th><th>Income</th><th>Marginal rate</th><th>Deduct</th><th>Refund</th><th>Refund value in ${lastYear}</th></tr>
      </thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td colspan="4">Recommended plan</td><td>${money(plan.refunds.reduce((a, b) => a + b, 0))}</td><td>${money(plan.value)}</td></tr>
        <tr><td colspan="4">Deduct everything in ${year}</td><td>${money(allNow.refunds[0])}</td><td>${money(allNow.value)}</td></tr>
      </tfoot>
    </table>
    ${unclaimed >= 0.5 ? `<p>${money(unclaimed)} saves no tax in these years and stays available to deduct after ${lastYear}.</p>` : ''}
    <p>
      RRSP and FHSA deductions lower taxable income in the same way, so each year's amount can come from either account.
      RRSP contributions count for ${year} if made by ${longDate(rrspDeadline(year))}.
      FHSA contributions count for ${year} if made by ${longDate(new Date(year, 11, 31))}.
    </p>
    ${total > 0 ? chart(incomes[0], total, rates[0]) : ''}`;
}

form.addEventListener('change', ({ target }) => {
  if (target.max && Number(target.value) > Number(target.max)) target.value = target.max;
  render();
});
render();
