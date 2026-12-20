"""Deterministic modeled option P&L, including intrinsic-value expiry."""
import unittest
from unittest.mock import patch

from backend import trading_sim as app
from strategies.options_model import price_option


class OptionsLabTests(unittest.TestCase):
    def test_call_and_put_expiry_and_premium(self):
        for side in ('call', 'put'):
            with self.subTest(side=side):
                result = price_option(100, 100, 30, 25, 4, side, premium_paid=7)
                surface = result['surface']
                self.assertEqual(surface['premium_paid'], 7)
                self.assertEqual(surface['option_type'], side)
                self.assertEqual(len(surface['cells']), 21 * 11)
                for cell in surface['cells']:
                    if cell['y'] == 0:
                        intrinsic = max(cell['x'] - 100, 0) if side == 'call' else max(100 - cell['x'], 0)
                        self.assertAlmostEqual(cell['z'], intrinsic - 7)
                        self.assertGreaterEqual(cell['z'], -7)
                atm = next(c for c in surface['cells'] if c['x'] == 100 and c['y'] == 30)
                self.assertAlmostEqual(atm['z'], result['price'] - 7, places=4)

    def test_default_model_premium_one_day_and_invalid_inputs(self):
        result = price_option(100, 100, 1, 25, 4, 'put')
        self.assertEqual(result['surface']['premium_paid'], result['price'])
        self.assertEqual({c['y'] for c in result['surface']['cells']}, {0, 1})
        for premium in (-1, True, float('nan'), float('inf')):
            with self.subTest(premium=premium), self.assertRaises(ValueError):
                price_option(100, 100, 30, 25, 4, 'call', premium_paid=premium)

    def test_http_dispatch_validates_inputs_without_fetch_or_save(self):
        fields = {'kind': 'option_pricing', 'spot': 100, 'strike': 100, 'days_to_expiry': 30,
                  'volatility_percent': 25, 'risk_free_rate_percent': 4, 'option_type': 'put', 'premium_paid': 7}
        with patch.object(app, 'fetch_twelve_data', side_effect=AssertionError), patch.object(app, 'save_run', side_effect=AssertionError):
            self.assertEqual(app.analyze(fields)['result']['surface']['premium_paid'], 7)
            for key, value in [('days_to_expiry', True), ('premium_paid', True), ('days_to_expiry', 1.5), ('spot', True)]:
                with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                    app.analyze({**fields, key: value})


if __name__ == '__main__':
    unittest.main()
