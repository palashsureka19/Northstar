"""Compatible launcher; implementation lives in backend/trading_sim.py."""
import sys
from backend import trading_sim

if __name__ == "__main__":
    trading_sim.main()
else:
    sys.modules[__name__] = trading_sim
