"""Freeze incident report inputs, including the homepage measures."""
import sys
from pathlib import Path
from signals import SIGNALS, HISTORY_START

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'shared/build'))
from sources import registry, pull

if __name__ == '__main__':
    pull('theft', registry('theft', SIGNALS, HISTORY_START), sys.argv[1:])
