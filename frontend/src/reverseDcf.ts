export type DcfInputs = {
  revenue: number;
  margin: number;
  tax: number;
  salesToCapital: number;
  wacc: number;
  terminalGrowth: number;
  terminalRoic: number;
  netDebt: number;
  shares: number;
};

// Monetary inputs and shares are absolute rupees and individual shares internally.
export function reverseDcf(a: DcfInputs, growth: number, targetMargin: number) {
  if (![...Object.values(a), growth, targetMargin].every(Number.isFinite))
    throw new Error("All inputs must be finite.");
  if (
    a.revenue <= 0 ||
    a.shares <= 0 ||
    a.salesToCapital <= 0 ||
    a.terminalRoic <= 0
  )
    throw new Error("Revenue, shares and capital ratios must be positive.");
  if (
    a.tax < 0 ||
    a.tax > 1 ||
    growth < 0 ||
    a.terminalGrowth < 0 ||
    a.wacc <= a.terminalGrowth
  )
    throw new Error(
      "Tax must be 0–100%; growth nonnegative; WACC must exceed terminal growth.",
    );
  if (a.terminalGrowth > a.terminalRoic)
    throw new Error("Unsupported: terminal reinvestment exceeds 100%.");
  if (a.margin < 0 || a.margin > 1 || targetMargin < 0 || targetMargin > 1)
    throw new Error("Unsupported EBIT margin: use 0–100%.");
  let revenue = a.revenue;
  const years = Array.from({ length: 5 }, (_, i) => {
    const previous = revenue;
    revenue *= 1 + growth;
    const margin = a.margin + ((targetMargin - a.margin) * (i + 1)) / 5;
    const ebit = revenue * margin;
    const nopat = ebit * (1 - a.tax);
    const reinvestment = (revenue - previous) / a.salesToCapital;
    const fcff = nopat - reinvestment;
    return {
      year: i + 1,
      revenue,
      margin,
      ebit,
      nopat,
      reinvestment,
      fcff,
      pv: fcff / (1 + a.wacc) ** (i + 1),
    };
  });
  const terminalReinvestmentRate = a.terminalGrowth / a.terminalRoic;
  const terminalFcff =
    revenue *
    (1 + a.terminalGrowth) *
    targetMargin *
    (1 - a.tax) *
    (1 - terminalReinvestmentRate);
  const terminalValue = terminalFcff / (a.wacc - a.terminalGrowth);
  const terminalPv = terminalValue / (1 + a.wacc) ** 5;
  const forecastPv = years.reduce((sum, y) => sum + y.pv, 0);
  const enterprise = forecastPv + terminalPv;
  const equity = enterprise - a.netDebt;
  const value = equity / a.shares;
  if (![value, enterprise, terminalFcff].every(Number.isFinite))
    throw new Error("Scenario overflows the supported numeric range.");
  return {
    years,
    terminalReinvestmentRate,
    terminalFcff,
    terminalValue,
    terminalPv,
    forecastPv,
    enterprise,
    equity,
    value,
  };
}
