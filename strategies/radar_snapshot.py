"""Generate the static Radar snapshot from a local CSV or deterministic demo data."""
import argparse
import csv
import datetime as dt
import json
import math
import os
from pathlib import Path
import random
import tempfile

from strategies.radar import rotate

SECTORS = ('Nifty Bank', 'Nifty Auto', 'Nifty Financial Services', 'Nifty FMCG', 'Nifty IT', 'Nifty Pharma')
BASIS = 'Price-only index simulation'


def demo_data(today):
    start = today - dt.timedelta(days=730)
    sessions = []
    day = start
    while day <= today:
        if day.weekday() < 5:
            sessions.append(day)
        day += dt.timedelta(days=1)
    closes = {}
    for index, name in enumerate(SECTORS):
        rng = random.Random(20261215 + index)
        value = 1000.0 + index * 120
        series = {}
        for offset, session in enumerate(sessions):
            drift = (0.00012 + index * 0.000025) * math.sin(offset / (31 + index * 3))
            value *= 1 + drift + rng.gauss(0.00025, 0.008 + index * 0.0003)
            series[session] = value
        closes[name] = series
    return closes, sessions


def read_csv(path):
    with Path(path).open(newline='', encoding='utf-8-sig') as file:
        reader = csv.DictReader(file)
        names = reader.fieldnames
        if not names or names[0] != 'date' or not 6 <= len(names) - 1 <= 8 or len(set(names)) != len(names):
            raise ValueError('CSV must have date followed by six to eight unique sector columns')
        sessions, closes = [], {name: {} for name in names[1:]}
        for row in reader:
            try:
                day = dt.date.fromisoformat(row['date'])
                if sessions and day <= sessions[-1]:
                    raise ValueError('CSV dates must be unique and chronological')
                closes_per_day = {name: float(row[name]) for name in closes}
            except (TypeError, KeyError, OverflowError) as error:
                raise ValueError('CSV must contain ISO dates and a close for every sector') from error
            except ValueError as error:
                if str(error) == 'CSV dates must be unique and chronological':
                    raise
                raise ValueError('CSV must contain ISO dates and numeric closes') from error
            sessions.append(day)
            for name, close in closes_per_day.items():
                closes[name][day] = close
    return closes, sessions


def build_snapshot(closes, sessions, now=None, *, demo=True, source='Deterministic synthetic demo'):
    result = rotate(closes, sessions)
    timestamp = (now or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    return {'demo': demo, 'source': source, 'basis': BASIS, 'updated_at': timestamp.isoformat(), **result}


def refresh_snapshot(output, *, csv_path=None, now=None):
    if csv_path is not None:
        parts = Path(output).resolve().parts
        if 'frontend' in parts and 'public' in parts:
            raise ValueError('Local CSV snapshots cannot be written to the static public directory; choose another output path')
    timestamp = now or dt.datetime.now(dt.timezone.utc)
    if csv_path is None:
        closes, sessions = demo_data(timestamp.date())
        demo, source = True, 'Deterministic synthetic demo; no market data'
    else:
        closes, sessions = read_csv(csv_path)
        if not sessions or (timestamp.date() - sessions[-1]).days > 10:
            raise ValueError('Input data is missing or stale (latest close must be within ten calendar days)')
        demo, source = False, 'User-supplied local CSV'
    snapshot = build_snapshot(closes, sessions, timestamp, demo=demo, source=source)
    path = Path(output)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=path.parent, delete=False) as file:
            temporary = file.name
            json.dump(snapshot, file, indent=2)
            file.write('\n')
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, path)
    finally:
        if temporary and os.path.exists(temporary):
            os.unlink(temporary)
    return snapshot


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--csv', help='Optional fresh local CSV: date followed by six to eight close columns')
    parser.add_argument('--output', default=Path(__file__).resolve().parents[1] / 'frontend/public/radar.json')
    args = parser.parse_args()
    try:
        result = refresh_snapshot(args.output, csv_path=args.csv)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(f"Wrote {args.output} ({'demo' if result['demo'] else 'local CSV'}, as of {result['as_of']})")
