"""Black-Scholes-Merton prices for European options on one underlying share."""

from __future__ import annotations

import math


def _normal_cdf(value: float) -> float:
    return (1 + math.erf(value / math.sqrt(2))) / 2


def _values(spot: float, strike: float, years: float, volatility: float, rate: float, dividend: float) -> tuple[float, float, float, float, float]:
    root_time = math.sqrt(years)
    d1 = (math.log(spot / strike) + (rate - dividend + volatility * volatility / 2) * years) / (volatility * root_time)
    d2 = d1 - volatility * root_time
    discounted_spot = spot * math.exp(-dividend * years)
    discounted_strike = strike * math.exp(-rate * years)
    call = discounted_spot * _normal_cdf(d1) - discounted_strike * _normal_cdf(d2)
    put = discounted_strike * _normal_cdf(-d2) - discounted_spot * _normal_cdf(-d1)
    return call, put, d1, d2, discounted_spot


def price_option(
    spot: float,
    strike: float,
    days_to_expiry: int,
    volatility_percent: float,
    risk_free_rate_percent: float,
    option_type: str,
    dividend_yield_percent: float = 0,
    *, premium_paid: float | None = None,
) -> dict:
    """Return per-share theoretical price, Greeks, and spot scenarios."""
    values = (spot, strike, volatility_percent, risk_free_rate_percent, dividend_yield_percent)
    if any(not math.isfinite(value) for value in values):
        raise ValueError("Option inputs must be finite numbers")
    if not 0.000001 <= spot <= 1_000_000_000 or not 0.000001 <= strike <= 1_000_000_000 or type(days_to_expiry) is not int or not 1 <= days_to_expiry <= 3650:
        raise ValueError("Use spot and strike from 0.000001 to 1 billion and 1–3650 calendar days")
    if not 0.01 <= volatility_percent <= 500 or not -20 <= risk_free_rate_percent <= 100 or not 0 <= dividend_yield_percent <= 100:
        raise ValueError("Volatility must be 0.01–500%, rate -20–100%, and dividend yield 0–100%")
    if option_type not in {"call", "put"}:
        raise ValueError("Option type must be call or put")
    if premium_paid is not None and (type(premium_paid) not in (int, float) or not math.isfinite(premium_paid) or not 0 <= premium_paid <= 1_000_000_000):
        raise ValueError("Premium paid must be a finite number from 0 to 1 billion")

    years = days_to_expiry / 365
    volatility = volatility_percent / 100
    rate = risk_free_rate_percent / 100
    dividend = dividend_yield_percent / 100
    call, put, d1, d2, discounted_spot = _values(spot, strike, years, volatility, rate, dividend)
    discounted_strike = strike * math.exp(-rate * years)
    density = math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi)
    root_time = math.sqrt(years)
    gamma = math.exp(-dividend * years) * density / (spot * volatility * root_time)
    vega = discounted_spot * density * root_time / 100
    call_greeks = {
        "delta": math.exp(-dividend * years) * _normal_cdf(d1),
        "gamma": gamma,
        "vega_per_vol_point": vega,
        "theta_per_day": (-discounted_spot * density * volatility / (2 * root_time) - rate * discounted_strike * _normal_cdf(d2) + dividend * discounted_spot * _normal_cdf(d1)) / 365,
        "rho_per_rate_point": discounted_strike * years * _normal_cdf(d2) / 100,
    }
    put_greeks = {
        "delta": math.exp(-dividend * years) * (_normal_cdf(d1) - 1),
        "gamma": gamma,
        "vega_per_vol_point": vega,
        "theta_per_day": (-discounted_spot * density * volatility / (2 * root_time) + rate * discounted_strike * _normal_cdf(-d2) - dividend * discounted_spot * _normal_cdf(-d1)) / 365,
        "rho_per_rate_point": -discounted_strike * years * _normal_cdf(-d2) / 100,
    }
    if option_type == "call":
        delta = math.exp(-dividend * years) * _normal_cdf(d1)
        theta = (-discounted_spot * density * volatility / (2 * root_time) - rate * discounted_strike * _normal_cdf(d2) + dividend * discounted_spot * _normal_cdf(d1)) / 365
        rho = discounted_strike * years * _normal_cdf(d2) / 100
        price = call
        break_even = strike + price
    else:
        delta = math.exp(-dividend * years) * (_normal_cdf(d1) - 1)
        theta = (-discounted_spot * density * volatility / (2 * root_time) + rate * discounted_strike * _normal_cdf(-d2) - dividend * discounted_spot * _normal_cdf(-d1)) / 365
        rho = -discounted_strike * years * _normal_cdf(-d2) / 100
        price = put
        break_even = strike - price

    scenario = []
    for step in range(31):
        scenario_spot = strike * (0.7 + step * 0.02)
        scenario_call, scenario_put, _, _, _ = _values(scenario_spot, strike, years, volatility, rate, dividend)
        scenario.append({
            "spot": round(scenario_spot, 2),
            "call": round(scenario_call, 4),
            "put": round(scenario_put, 4),
            "call_payoff": round(max(scenario_spot - strike, 0), 4),
            "put_payoff": round(max(strike - scenario_spot, 0), 4),
        })
    premium = price if premium_paid is None else float(premium_paid)
    spots = [round(strike * (70 + 3 * step) / 100, 4) for step in range(21)]
    days = [round(days_to_expiry * step / 10) for step in range(11)]
    cells = []
    for remaining in days:
        for spot_price in spots:
            if remaining == 0:
                value = max(spot_price - strike, 0) if option_type == "call" else max(strike - spot_price, 0)
            else:
                call_value, put_value, _, _, _ = _values(
                    spot_price, strike, remaining / 365, volatility, rate, dividend)
                value = call_value if option_type == "call" else put_value
            cells.append({"x": spot_price, "y": remaining, "z": round(value - premium, 4)})
    return {
        "method": "Black-Scholes-Merton European option; theoretical per-share values",
        "assumptions": "Constant volatility and rates, continuous dividend yield, no fees, exercise only at expiry; 365 calendar days per year. Scenario prices reprice the same remaining time and volatility at different spot prices; expiry payoffs exclude premium. Not a forecast.",
        "option_type": option_type,
        "price": round(price, 4),
        "call_price": round(call, 4),
        "put_price": round(put, 4),
        "greeks": {
            "delta": round(delta, 6),
            "gamma": round(gamma, 6),
            "vega_per_vol_point": round(vega, 6),
            "theta_per_day": round(theta, 6),
            "rho_per_rate_point": round(rho, 6),
        },
        "call_greeks": {key: round(value, 6) for key, value in call_greeks.items()},
        "put_greeks": {key: round(value, 6) for key, value in put_greeks.items()},
        "break_even_at_expiry": round(break_even, 4),
        "scenario": scenario,
        "surface": {
            "option_type": option_type, "unit": "USD per share, long position",
            "premium_paid": round(premium, 4), "spot": spot, "strike": strike,
            "days_to_expiry": days_to_expiry, "volatility_percent": volatility_percent,
            "risk_free_rate_percent": risk_free_rate_percent, "cells": cells,
        },
    }
