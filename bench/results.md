# Narrowband Benchmark Results

Measured with `cl100k_base` (approx. tokens) on the default configuration.

`--lazy` is on-demand loading: only `find_tools` and `call_tool` are listed up front.
Definitions looked up during a session use extra tokens on top of that figure.

| server | source | tools | before | slimmed | saved | --lazy | saved |
|---|---|---:|---:|---:|---:|---:|---:|
| filesystem | live server | 18 | 4,886 | 2,358 | 52% | 190 | 96% |
| memory | live server | 9 | 3,360 | 1,382 | 59% | 157 | 95% |
| sequential-thinking | live server | 1 | 613 | 326 | 47% | 131 | 79% |
| everything | live server | 16 | 11,928 | 11,145 | 7% | 201 | 98% |
| github (fixture) | captured tools/list | 25 | 6,548 | 3,753 | 43% | 218 | 97% |
| **total** | | **69** | **27,335** | **18,964** | **31%** | **897** | **97%** |
