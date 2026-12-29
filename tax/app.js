import { RATES, ratesFor } from './rates.js';
import {
  bestRrspAmount, deductionCaps, defaultTaxYear, earliestDeductions, evaluate, fhsaLaterByYear, fhsaRoomLeft, fhsaRoomSoFar, fhsaShares, growthFactors,
  incomeTax, marginalRate, optimize, projectIncomes, refund, refundSteps, rrspDeadline, rrspLaterByYear, rrspRoomByYear,
  withdrawalRate,
} from './tax.js';

const form = document.querySelector('form');
const results = document.getElementById('results');
const laterIncomes = document.getElementById('later-incomes');
const maxYears = Number(form.elements.horizon.max);

const sum = (values) => values.reduce((a, b) => a + b, 0);
const amount = (value) => Math.max(0, Number(value) || 0);
const field = (name) => Math.min(amount(form.elements[name].value), Number(form.elements[name].max) || Infinity);
const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format;
const percent = new Intl.NumberFormat('en-CA', { style: 'percent', maximumFractionDigits: 2 }).format;
const longDate = new Intl.DateTimeFormat('en-CA', { dateStyle: 'long' }).format;

const officialYears = Object.keys(RATES).map(Number);
const firstYear = Math.min(...officialYears);
const thisYear = new Date().getFullYear();
for (let year = firstYear; year <= Math.max(thisYear + 1, ...officialYears); year++) {
  form.elements.year.add(new Option(year, year));
}
form.elements.year.value = Math.max(defaultTaxYear(new Date()), firstYear);

// One income input for each later year a plan can cover.
for (let i = 1; i < maxYears; i++) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'number', min: 0, step: 1000 });
  label.append(document.createElement('span'), input);
  laterIncomes.append(label);
}
const laterLabels = [...laterIncomes.querySelectorAll('label')];
const laterInputs = laterLabels.map(({ lastChild }) => lastChild);
const startYear = form.elements.year.value;

// Shows an income input for each later year of the plan and returns the income for every year.
function readIncomes(year, inflation) {
  const years = Math.min(maxYears, Math.max(1, Math.round(field('horizon'))));
  document.getElementById('later').hidden = years === 1;
  laterLabels.forEach((label, i) => { label.hidden = i >= years - 1; });

  const shown = laterLabels.slice(0, years - 1);
  const entered = shown.map(({ lastChild: input }) => (input.value === '' ? null : amount(input.value)));
  const incomes = projectIncomes(field('income'), entered, inflation);
  shown.forEach((label, i) => {
    label.firstChild.textContent = `Income in ${year + i + 1} ($)`;
    label.lastChild.placeholder = Math.round(incomes[i] * (1 + inflation));
  });
  return incomes;
}

// Offers every year an FHSA could have been opened by `year`, keeping the current choice where it is still offered.
function readFhsaOpened(year, { firstYear: fhsaFirstYear, annualLimit, lifetimeLimit }) {
  const select = form.elements.fhsaOpened;
  if (Number(select.options[1]?.value) !== year) {
    const chosen = select.options.length ? select.value : year;
    select.replaceChildren(new Option('I have no FHSA', ''));
    for (let opened = year; opened >= fhsaFirstYear; opened--) select.add(new Option(opened, opened));
    select.value = chosen === '' ? '' : Math.min(chosen, year);
    document.getElementById('fhsa-hint').textContent =
      `Each year it is open adds ${money(annualLimit)} of room, up to ${money(lifetimeLimit)} in total.`;
  }
  for (const name of ['fhsaUsed', 'fhsaDeducted']) form.elements[name].parentElement.hidden = select.value === '';
  return select.value === '' ? null : Number(select.value);
}

function validate(year, opened, { fhsa }) {
  if (opened === null) return [];
  const room = fhsaRoomSoFar(year - opened + 1, fhsa);
  return [
    field('fhsaUsed') > room && `FHSA room used cannot be more than ${money(room)}, the most an FHSA opened in ${opened} could have by ${year}.`,
    field('fhsaDeducted') > field('fhsaUsed') && 'FHSA already deducted is more than FHSA room used.',
  ].filter(Boolean);
}

function notices(rates, lines) {
  const excess = field('rrsp') - field('rrspRoom');
  if (excess > 0) {
    lines.push(`You have contributed ${money(excess)} more than your RRSP room. That part can be deducted only once a later year adds room. The CRA charges 1% a month on an excess over ${money(rates[0].rrsp.excessAllowance)}.`);
  }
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

// Share of each slice of `total` that comes back as a refund, from the first dollar deducted to the last.
function refundRates(income, total, rates) {
  const count = Math.min(120, Math.ceil(total / 100));
  const slice = total / count;
  return Array.from({ length: count }, (_, i) =>
    (refund(income, (i + 1) * slice, rates) - refund(income, i * slice, rates)) / slice);
}

// Bar chart of `bars` for one year, which span the `total` that can be deducted that year, with the slices deducted in blue.
// `top` is the highest rate on the axis.
function chart({ year, bars, deducted, refunded, total }, top) {
  const [left, right, bottom, height] = [40, 552, 200, 180];
  const width = (right - left) / bars.length;
  const slice = total / bars.length;
  const y = (rate) => bottom - (height * rate) / top;

  const rects = bars.map((rate, i) => `
    <rect class="${i * slice < deducted ? 'used' : 'unused'}" x="${left + i * width}" y="${y(rate)}" width="${width}" height="${bottom - y(rate)}">
      <title>${money(i * slice)} to ${money((i + 1) * slice)}: ${percent(rate)} comes back</title>
    </rect>`);

  const grid = Array.from({ length: Math.round(top * 10) + 1 }, (_, i) => `
    <line class="grid" x1="${left}" x2="${right}" y1="${y(i / 10)}" y2="${y(i / 10)}" />
    <text x="${left - 6}" y="${y(i / 10)}" dy="0.35em" text-anchor="end">${i * 10}%</text>`);

  const ticks = ['start', 'middle', 'middle', 'middle', 'end'].map((anchor, i) => `
    <text x="${left + ((right - left) * i) / 4}" y="${bottom + 16}" text-anchor="${anchor}">${money((total * i) / 4)}</text>`);

  // A rate label above each run of equal bars that is wide enough to hold it.
  const values = [];
  for (let start = 0, i = 1; i <= bars.length; i++) {
    if (i < bars.length && Math.abs(bars[i] - bars[start]) < 0.0005) continue;
    if (i - start >= bars.length * 0.15) {
      values.push(`<text class="value" x="${left + ((start + i) / 2) * width}" y="${y(bars[start]) - 5}" text-anchor="middle">${percent(bars[start])}</text>`);
    }
    start = i;
  }

  return `
    <figure>
      <figcaption><strong>${year}:</strong> deduct ${money(deducted)}, refund ${money(refunded)} (${percent(refunded / deducted)} back)</figcaption>
      <svg viewBox="0 0 560 240" role="img"
           aria-label="Share of each deducted dollar refunded in ${year}: ${percent(bars[0])} on the first dollars and ${percent(bars.at(-1))} on the last. The plan deducts ${money(deducted)} of ${money(total)}.">
        ${grid.join('')}
        <g shape-rendering="crispEdges">${rects.join('')}</g>
        ${values.join('')}
        ${ticks.join('')}
        <text x="${(left + right) / 2}" y="${bottom + 34}" text-anchor="middle">Amount deducted in ${year}</text>
      </svg>
    </figure>`;
}

const stepChanges = {
  federal: 'Federal tax rate',
  ontario: 'Ontario tax rate',
  surtax: 'Ontario surtax',
  healthPremium: 'Ontario Health Premium',
};

// The section on how much RRSP to put in for `year`: the recommended amount and the refund steps behind it.
// `fhsa` is deducted ahead of the RRSP.
function rrspAdvice(year, income, fhsa, rates) {
  const room = field('rrspRoom');
  if (room === 0) return { html: '' };
  const withdrawRate = withdrawalRate(field('withdrawIncome'), rates);
  const later = `${percent(withdrawRate)}, the tax on the top dollars of ${money(field('withdrawIncome'))} a year`;
  const steps = refundSteps(income, fhsa, room, rates);
  const best = bestRrspAmount(steps, withdrawRate);
  const refunded = steps.find(({ to }) => to === best)?.refund ?? 0;

  let advice = `For ${year}, put <strong>nothing</strong> in your RRSP. At every amount the refund is no more than the tax you would pay withdrawing it at ${later}, so a TFSA does at least as well.`;
  if (best > 0) {
    advice = `For ${year}, put <strong>${best === room ? `all ${money(room)} of your room` : money(best)}</strong> in your RRSP, counting what is already in.
      The refund is ${money(refunded)}, or ${percent(refunded / best)} back, against ${later}, when you withdraw.
      ${best === room ? '' : 'Going past that adds no more in refund than it costs in tax when you withdraw.'}
      The plan above may claim part of it on a later return if that is worth more.`;
  }

  const rows = steps.map(({ from, to, rate, refund: soFar, changes }, i) => `
    <tr${to <= best ? ' class="chosen"' : ''}>
      <td>${money(from)} to ${money(to)}</td>
      <td>${percent(rate)}</td>
      <td>${money(soFar)}</td>
      <td>${to < room
        ? `${changes.map((part) => stepChanges[part]).join(', ')}: the share refunded ${steps[i + 1].rate > rate ? 'rises' : 'falls'}`
        : 'Your RRSP room ends'}</td>
    </tr>`).join('');

  const html = `
    <section id="rrsp-advice">
      <h2>How much to put in your RRSP</h2>
      <p>${advice}</p>
      ${Math.abs(best - field('rrsp')) >= 0.5 ? `<p><button type="button" data-rrsp="${best}">Use ${money(best)} as RRSP room used</button></p>` : ''}
      <div class="scroll">
        <table class="steps">
          <thead>
            <tr><th>RRSP put in</th><th>Share refunded</th><th>Refund so far</th><th>What changes next</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <p>
        Each row is a run of RRSP dollars deducted on your ${year} return that get the same share back${fhsa > 0 ? `, after the ${money(fhsa)} of FHSA you have yet to deduct` : ''}.
        Shaded rows are within the recommended amount.
      </p>
    </section>`;
  return { html, best };
}

function render() {
  const year = Number(form.elements.year.value);
  const inflation = field('inflation') / 100;
  const incomes = readIncomes(year, inflation);
  const lastYear = year + incomes.length - 1;
  // One entry per plan year: official figures where loaded, the latest official figures indexed forward after that.
  const rates = incomes.map((_, i) => ratesFor(year + i, inflation));
  document.getElementById('rrsp-hint').textContent =
    `Each later year adds ${percent(rates[0].rrsp.earnedIncomeRate)} of the income of the year before, up to that year's limit.`;

  const opened = readFhsaOpened(year, rates[0].fhsa);
  saveToAddress();
  const errors = validate(year, opened, rates[0]);
  if (errors.length) {
    results.innerHTML = errors.map((error) => `<p class="error" role="alert">${error}</p>`).join('');
    return;
  }

  const rrsp = field('rrsp');
  // FHSA dollars put in and yet to be deducted.
  const fhsa = opened === null ? 0 : field('fhsaUsed') - field('fhsaDeducted');
  const fhsaRoom = opened === null ? null : fhsaRoomLeft(year - opened + 1, field('fhsaUsed'), rates[0].fhsa);
  const fhsaLeftToContribute = fhsaRoom === null ? '' : `, FHSA ${fhsaRoom > 0 ? 'up to ' : ''}${money(fhsaRoom)}`;
  const rooms = rrspRoomByYear(field('rrspRoom'), incomes, rates);

  // What goes into each account in each plan year. The first year holds everything yet to be deducted.
  const laterYears = incomes.length - 1;
  form.elements.rrspLater.parentElement.hidden = laterYears === 0;
  form.elements.fhsaLater.parentElement.hidden = laterYears === 0 || opened === null;
  const fhsaLater = opened === null ? 0 : field('fhsaLater');
  const rrspIn = [rrsp, ...rrspLaterByYear(field('rrspLater'), rrsp, rooms)];
  const fhsaIn = [fhsa, ...fhsaLaterByYear(laterYears, fhsaLater, fhsaRoom ?? 0, field('fhsaUsed'), rates[0].fhsa)];
  const soFar = (values) => values.map((_, i) => sum(values.slice(0, i + 1)));
  const rrspSoFar = soFar(rrspIn);
  const fhsaSoFar = soFar(fhsaIn);
  const total = rrspSoFar.at(-1) + fhsaSoFar.at(-1);
  const limited = [['RRSP', field('rrspLater'), rrspIn], ['FHSA', fhsaLater, fhsaIn]]
    .filter(([, perYear, put]) => sum(put.slice(1)) < perYear * laterYears)
    .map(([account, perYear, put]) => `Your ${account} room limits what you put in after ${year} to ${money(sum(put.slice(1)))} instead of ${money(perYear * laterYears)}.`);

  const caps = deductionCaps(rrspSoFar, fhsaSoFar, rooms);
  // Refunds grow in a non-registered account, except the part that fits in TFSA room.
  const growth = growthFactors(incomes, field('return') / 100, true, rates);
  const shelter = {
    growth: growthFactors(incomes, field('return') / 100, false, rates),
    // A refund arrives the year after its return, once that year's new room has been added.
    room: incomes.map((_, i) => field('tfsaRoom') + (i + 1) * field('tfsaLater')),
  };
  // A coarser step above $200,000 keeps the search under 2,000 steps.
  const step = 100 * Math.max(1, Math.ceil(total / 200000));
  const plan = optimize({ incomes, total, growth, rates, step, caps, shelter });
  // The plan to compare against: every dollar deducted in the first year it is allowed.
  const earliest = evaluate(earliestDeductions(caps), incomes, growth, rates, shelter);
  const earliestLabel = caps[0] < total ? 'each amount as early as it is allowed' : `${money(total)} in ${year}`;
  const unclaimed = total - sum(plan.deductions);
  const gain = plan.value - earliest.value;

  // Each year's deduction is claimed from the FHSA first, which keeps the RRSP part within RRSP room.
  const fromFhsa = fhsaShares(plan.deductions, fhsaSoFar);
  // Lists every return up to the last one with a deduction.
  const lastDeduction = plan.deductions.findLastIndex((deduction) => deduction > 0);
  const actions = plan.deductions.map((deduction, i) => {
    const onReturn = `On your ${year + i} return, deduct`;
    if (i > lastDeduction) return '';
    if (deduction === 0) return `<li>${onReturn} <strong>nothing</strong>${caps[i] === 0 ? ', since nothing can be deducted yet' : ''}.</li>`;
    const fromRrsp = deduction - fromFhsa[i];
    const accounts = [fromFhsa[i] >= 0.5 && `FHSA ${money(fromFhsa[i])}`, fromRrsp >= 0.5 && `RRSP ${money(fromRrsp)}`];
    return `
    <li>${onReturn} <strong>${money(deduction)}</strong> (${accounts.filter(Boolean).join(', ')}) for a refund of ${money(plan.refunds[i])}.</li>`;
  });

  let advice = `<ul>${actions.join('')}</ul>`;
  if (total === 0) {
    advice = '<p>Enter what you have put in, or plan to put in, to see a plan.</p>';
  } else if (caps.at(-1) === 0) {
    advice = '<p>Your RRSP room does not allow a deduction in these years.</p>';
  } else if (sum(plan.deductions) === 0) {
    advice = '<p>No deduction lowers your tax in these years.</p>';
  } else if (gain >= 1) {
    advice += `<p>This plan is worth ${money(gain)} more by ${lastYear} than deducting ${earliestLabel}.</p>`;
  } else if (plan.deductions.some((deduction, i) => Math.abs(deduction - earliest.deductions[i]) >= 0.5)) {
    advice += `<p>This plan is worth less than ${money(1)} more than deducting ${earliestLabel}, so that works as well.</p>`;
  } else if (incomes.length > 1) {
    advice += '<p>Deducting each amount as soon as it is allowed is best here. No later year saves enough extra tax to make up for the growth an earlier refund earns.</p>';
  }

  const charted = plan.deductions.flatMap((deducted, i) => {
    if (deducted === 0) return [];
    // What can be deducted this year: the cap less what earlier years deducted.
    const available = caps[i] - sum(plan.deductions.slice(0, i));
    return [{ year: year + i, bars: refundRates(incomes[i], available, rates[i]), deducted, refunded: plan.refunds[i], total: available }];
  });
  const top = Math.ceil(Math.max(...charted.flatMap(({ bars }) => bars)) * 10) / 10;

  const rows = incomes.map((income, i) => `
    <tr>
      <td>${year + i}${rates[i].estimated ? ' (estimated)' : ''}</td>
      <td>${money(income)}</td>
      <td>${percent(marginalRate(income, rates[i]))}</td>
      <td>${money(rrspIn[i] + fhsaIn[i])}</td>
      <td>${money(plan.deductions[i])}</td>
      <td>${money(plan.refunds[i])}</td>
      <td>${money(plan.sheltered[i])}</td>
      <td>${money(plan.values[i])}</td>
      <td>${money(Math.max(0, rooms[i] - rrspSoFar[i]))}</td>
    </tr>`).join('');

  const rrspPart = rrspAdvice(year, incomes[0], fhsa, rates[0]);
  results.innerHTML = `
    <div class="stats">
      <div class="stat"><span>Deduct on your ${year} return</span><b>${money(plan.deductions[0])}</b></div>
      <div class="stat"><span>Refund for ${year}</span><b>${money(plan.refunds[0])}</b></div>
      ${rrspPart.best === undefined ? '' : `<div class="stat"><span>RRSP to put in for ${year}</span><b>${money(rrspPart.best)}</b></div>`}
    </div>
    <p><button type="button" data-copy>Copy link to this report</button></p>
    <div class="plan">
      <h2>Recommended plan</h2>
      ${advice}
    </div>
    ${notices(rates, limited)}
    <p>
      Tax for ${year} is ${money(incomeTax(incomes[0], 0, rates[0]))} before deductions
      and ${money(incomeTax(incomes[0], plan.deductions[0], rates[0]))} after.
      Room left to contribute for ${year}: RRSP ${money(Math.max(0, rooms[0] - rrsp))}${fhsaLeftToContribute}.
    </p>
    ${rrspPart.html}
    ${charted.length ? `
      <h2>What each deducted dollar gets back</h2>
      <p>
        Each bar is a slice of what you can deduct that year, taken from your top dollar of income down.
        Its height is the share of that slice that comes back as a refund.
        Blue slices are deducted that year. Grey slices are not.
        Hover over a bar for its amounts.
      </p>
      ${charted.map((entry) => chart(entry, top)).join('')}` : ''}
    <h2>Year by year</h2>
    <div class="scroll">
      <table>
        <thead>
          <tr><th>Year</th><th>Income</th><th>Marginal rate</th><th>Becomes deductible</th><th>Deduct</th><th>Refund</th><th>Refund to TFSA</th><th>Refund value in ${lastYear}</th><th>RRSP room left</th></tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr><td colspan="5">Recommended plan</td><td>${money(sum(plan.refunds))}</td><td>${money(sum(plan.sheltered))}</td><td>${money(plan.value)}</td><td></td></tr>
          <tr><td colspan="5">Deduct ${earliestLabel}</td><td>${money(sum(earliest.refunds))}</td><td>${money(sum(earliest.sheltered))}</td><td>${money(earliest.value)}</td><td></td></tr>
        </tfoot>
      </table>
    </div>
    <p>Becomes deductible is what you put in that year. For ${year} it is everything you have yet to deduct. Refund to TFSA is the part of the refund that fits in your TFSA room when it arrives the next year. The ${lastYear} refund arrives as the plan ends, so it counts at its amount wherever it goes. RRSP room left is what you could still add that year.</p>
    ${unclaimed >= 0.5 ? `<p>${money(unclaimed)} stays undeducted in these years and remains available after ${lastYear}.</p>` : ''}
    <p>
      RRSP and FHSA deductions lower taxable income in the same way.
      The plan claims the FHSA first, which keeps each year's RRSP deduction within your RRSP room.
      RRSP contributions count for ${year} if made by ${longDate(rrspDeadline(year))}.
      FHSA contributions count for ${year} if made by ${longDate(new Date(year, 11, 31))}.
    </p>`;
}

// Results follow the inputs once typing pauses.
let pending;
form.addEventListener('input', () => {
  clearTimeout(pending);
  pending = setTimeout(render, 150);
});

async function copyLink(button) {
  try {
    saveToAddress();
    await navigator.clipboard.writeText(location.href);
    button.textContent = 'Link copied';
  } catch {
    button.textContent = 'Could not copy. Copy the link from the address bar.';
  }
}

// A button in the results that carries an RRSP figure puts it in the RRSP room used box.
results.addEventListener('click', ({ target }) => {
  const copy = target.closest('[data-copy]');
  if (copy) {
    copyLink(copy);
    return;
  }
  const button = target.closest('[data-rrsp]');
  if (!button) return;
  form.elements.rrsp.value = button.dataset.rrsp;
  form.elements.rrsp.focus();
  render();
});
form.addEventListener('change', ({ target }) => {
  if (target.max && Number(target.value) > Number(target.max)) target.value = target.max;
});

// The address after the # holds every input, so a bookmark or shared link restores the estimate.
// Browsers keep that part of an address from servers.
const namedControls = () => [...form.elements].filter(({ name }) => name);

function saveToAddress() {
  const params = new URLSearchParams(namedControls().map(({ name, value }) => [name, value]));
  laterInputs.forEach((input, i) => { if (input.value !== '') params.set(`later${i}`, input.value); });
  history.replaceState(null, '', `#${params}`);
}

function restoreFromAddress() {
  const params = new URLSearchParams(location.hash.slice(1));
  // A select takes a saved value only when it offers that option. A number box takes it when the box keeps it
  // as a number, and is held to the box's limits, as the calculation does.
  const restore = (control, value) => {
    if (value === null) return;
    if (control.tagName === 'SELECT') {
      if ([...control.options].some((option) => option.value === value)) control.value = value;
      return;
    }
    const before = control.value;
    control.value = value;
    if (control.value !== value || !Number.isFinite(Number(control.value))) control.value = before;
    if (control.value !== '' && control.max && Number(control.value) > Number(control.max)) control.value = control.max;
    if (control.value !== '' && control.min && Number(control.value) < Number(control.min)) control.value = control.min;
  };

  // Boxes the link does not mention go back to their starting values.
  namedControls().filter(({ tagName }) => tagName !== 'SELECT').forEach((control) => { control.value = control.defaultValue; });
  laterInputs.forEach((input) => { input.value = ''; });

  form.elements.year.value = startYear;
  restore(form.elements.year, params.get('year'));
  const year = Number(form.elements.year.value);
  readFhsaOpened(year, ratesFor(year, 0).fhsa);
  form.elements.fhsaOpened.value = String(year);
  restore(form.elements.fhsaOpened, params.get('fhsaOpened'));
  namedControls().forEach((control) => restore(control, params.get(control.name)));
  laterInputs.forEach((input, i) => restore(input, params.get(`later${i}`)));
  if (laterInputs.some((input) => input.value !== '')) document.querySelector('#later details').open = true;
}

window.addEventListener('hashchange', () => {
  restoreFromAddress();
  render();
});
restoreFromAddress();
render();
