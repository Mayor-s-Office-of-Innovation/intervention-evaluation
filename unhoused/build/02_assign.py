"""Apply the pinned boundaries and build an assignment audit."""
import sys
from pathlib import Path
from signals import SIGNALS

DASH = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DASH.parent / 'shared/build'))
from sources import assign

if __name__ == '__main__':
    assign(DASH.name, sys.argv[1:] or list(SIGNALS))
