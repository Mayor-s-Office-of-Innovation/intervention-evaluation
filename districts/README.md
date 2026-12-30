# Encampment reports prototype

This four-district prototype is available for local development. The published [Unhoused dashboard](../unhoused/README.md) covers all ten districts. Use that dashboard for current comparisons.

Follow the [local setup](../README.md#run-locally) and open [the prototype](http://localhost:8090/districts/). To rebuild its separate dataset, run these commands from the repository root.

```sh
cd districts/build
python3 01_pull.py
python3 02_assign.py
python3 03_rollup.py
```
