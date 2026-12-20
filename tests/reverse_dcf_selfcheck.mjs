import assert from "node:assert/strict";
import { reverseDcf } from "../frontend/src/reverseDcf.ts";
const a = {
  revenue: 100e7,
  margin: 0.2,
  tax: 0.25,
  salesToCapital: 2,
  wacc: 0.1,
  terminalGrowth: 0.03,
  terminalRoic: 0.15,
  netDebt: 10e7,
  shares: 1e7,
};
// Independent flat-revenue forecast: five annual FCFFs of 15 crore, terminal FCFF 12.36 crore.
const result = reverseDcf(a, 0, 0.2);
const forecast = [1, 2, 3, 4, 5].reduce((s, n) => s + 15e7 / 1.1 ** n, 0);
const terminal = 12.36e7 / 0.07 / 1.1 ** 5;
assert.ok(Math.abs(result.value - (forecast + terminal - 10e7) / 1e7) < 1e-9);
assert.equal(result.terminalReinvestmentRate, 0.2);
assert.equal(reverseDcf({ ...a, netDebt: 0 }, 0, 0.2).value, result.value + 10);
assert.equal(
  reverseDcf({ ...a, netDebt: -10e7 }, 0, 0.2).value,
  result.value + 20,
);
for (const change of [
  { wacc: 0.03 },
  { shares: 0 },
  { terminalRoic: 0.01 },
  { tax: 2 },
  { revenue: NaN },
])
  assert.throws(() => reverseDcf({ ...a, ...change }, 0, 0.2));
assert.throws(() => reverseDcf(a, -0.01, 0.2));
const ramp = reverseDcf(a, 0.1, 0.3);
let independentPv = 0;
let previousRevenue = 100e7;
for (let year = 1; year <= 5; year++) {
  const revenue = 100e7 * 1.1 ** year;
  const margin = 0.2 + 0.02 * year;
  const reinvestment = (revenue - previousRevenue) / 2;
  const fcff = revenue * margin * 0.75 - reinvestment;
  assert.ok(Math.abs(ramp.years[year - 1].margin - margin) < 1e-12);
  assert.ok(Math.abs(ramp.years[year - 1].reinvestment - reinvestment) < 1e-5);
  independentPv += fcff / 1.1 ** year;
  previousRevenue = revenue;
}
const rampTerminalPv =
  (100e7 * 1.1 ** 5 * 1.03 * 0.3 * 0.75 * 0.8) / 0.07 / 1.1 ** 5;
assert.ok(
  Math.abs(ramp.value - (independentPv + rampTerminalPv - 10e7) / 1e7) < 1e-9,
);
console.log("Reverse DCF standalone hand-check and validation passed.");
