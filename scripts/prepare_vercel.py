"""Copy reviewed app source to a new upload directory, without touching Git."""
from pathlib import Path
from shutil import copyfile
from tempfile import mkdtemp


FILES = (
    'vercel.json', 'requirements.txt', 'api/workbench.py', 'trading_sim.py',
    'backend/__init__.py', 'backend/trading_sim.py', 'backend/daily_prices.py',
    'backend/correlation_galaxy.py',
    'backend/market_watch.py', 'backend/yahoo_fundamentals.py', 'backend/start_dates.py',
    'backend/sector_rotation.py',
    'strategies/__init__.py', 'strategies/intraday_map.py',
    'strategies/options_model.py', 'strategies/risk_metrics.py',
    'frontend/index.html', 'frontend/package.json', 'frontend/package-lock.json',
    'frontend/tsconfig.json', 'frontend/tsconfig.app.json', 'frontend/tsconfig.node.json',
    'frontend/vite.config.ts', 'frontend/public/favicon.svg', 'frontend/public/icons.svg',
    'frontend/public/radar.json', 'frontend/public/five-v1.json',
    'frontend/src/assets/hero.png', 'frontend/src/assets/react.svg', 'frontend/src/assets/vite.svg',
)


def export_project(root: Path, output: Path) -> None:
    root, output = root.resolve(), output.resolve()
    if output.is_relative_to(root) or output.exists():
        raise ValueError('Use a new destination outside the repository.')
    names = {Path(name) for name in FILES}
    for path in (root / 'frontend/src').rglob('*'):
        name = path.relative_to(root)
        if path.is_file() and path.suffix in {'.ts', '.tsx', '.css'} and not any(
            part.startswith('.') or part in {'graphify-out', 'node_modules', 'dist'} for part in name.parts
        ):
            names.add(name)
    for name in sorted(names):
        path = root / name
        if not path.is_file() or path.resolve() != path:
            raise ValueError(f'Missing or redirected deployment source: {name.as_posix()}')
    output.mkdir()
    for name in sorted(names):
        target = output / name
        target.parent.mkdir(parents=True, exist_ok=True)
        copyfile(root / name, target)


if __name__ == '__main__':
    destination = Path(mkdtemp(prefix='northstar-vercel-')) / 'source'
    export_project(Path(__file__).resolve().parents[1], destination)
    print(destination)
