"""Offline statement contract checks; no provider requests."""
import sys
from pathlib import Path
from unittest.mock import patch
import unittest
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import yahoo_fundamentals


class DcfLookupTests(unittest.TestCase):
    def ticker(self):
        from types import SimpleNamespace
        date = pd.Timestamp('2024-03-31')
        income = pd.DataFrame({date: {'Total Revenue': 100e7, 'EBIT': 20e7}})
        balance = pd.DataFrame({date: {'Total Debt': 0, 'Cash And Cash Equivalents': 10e7, 'Ordinary Shares Number': 1e7}})
        info = {'currency': 'INR', 'financialCurrency': 'INR', 'sector': 'Technology', 'regularMarketPrice': 100, 'regularMarketTime': 1711929600}
        return SimpleNamespace(info=info, get_income_stmt=lambda **kw: income, get_balance_sheet=lambda **kw: balance)

    def test_units_and_zero_debt(self):
        ticker = self.ticker()
        with patch('yfinance.Ticker', return_value=ticker):
            result = yahoo_fundamentals.lookup('INFY.NS', 'dcf')['dcf']
        self.assertEqual(result['net_debt'], -10e7)
        self.assertEqual(result['revenue'], 100e7)
        self.assertEqual(result['shares'], 1e7)
        self.assertEqual(result['base_margin'], .2)
        self.assertEqual(result['annual_date'], '2024-03-31')

    def test_missing_not_zero(self):
        ticker = self.ticker()
        original = ticker.get_balance_sheet()
        ticker.get_balance_sheet = lambda **kw: original.drop('Total Debt')
        with patch('yfinance.Ticker', return_value=ticker), self.assertRaisesRegex(ValueError, 'Total Debt'):
            yahoo_fundamentals.lookup('INFY.NS', 'dcf')

    def test_unsupported_company_currency_quote(self):
        for change in [{'sector': 'Financial Services'}, {'financialCurrency': 'USD'}, {'regularMarketTime': None}]:
            ticker = self.ticker()
            ticker.info.update(change)
            with patch('yfinance.Ticker', return_value=ticker), self.assertRaises(ValueError):
                yahoo_fundamentals.lookup('INFY.NS', 'dcf')

    def test_no_matching_period(self):
        ticker = self.ticker()
        ticker.get_balance_sheet = lambda **kw: pd.DataFrame({pd.Timestamp('2023-03-31'): {}})
        with patch('yfinance.Ticker', return_value=ticker), self.assertRaisesRegex(ValueError, 'matching annual'):
            yahoo_fundamentals.lookup('INFY.NS', 'dcf')

    def test_operating_revenue_alias_and_symbol(self):
        ticker = self.ticker()
        income = ticker.get_income_stmt().rename(index={'Total Revenue': 'Operating Revenue'})
        ticker.get_income_stmt = lambda **kw: income
        with patch('yfinance.Ticker', return_value=ticker):
            result = yahoo_fundamentals.lookup('RELIANCE', 'dcf')
        self.assertEqual(result['ticker'], 'RELIANCE.NS')
        self.assertEqual(result['dcf']['revenue'], 100e7)


if __name__ == '__main__':
    unittest.main()
