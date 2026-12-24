"""Fetch full, unscoped rows so that all years can use one district map."""
import sys
from pathlib import Path
from signals import SIGNALS, HISTORY_START

DASH = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DASH.parent / 'shared/build'))
from sources import pull, registry

if __name__ == '__main__':
    pull(DASH.name, registry(DASH.name, SIGNALS, HISTORY_START), sys.argv[1:])
