# Narrowband Benchmark Results

Measured with `cl100k_base` (approx. tokens) on the default configuration.
Counts cover what the model reads: each tool's name, description and input schema. Icons are not counted.

`--lazy` is on-demand loading: only `find_tools` and `call_tool` are listed up front.
Definitions looked up during a session use extra tokens on top of that figure.

| server | source | tools | before | slimmed | saved | --lazy | saved |
|---|---|---:|---:|---:|---:|---:|---:|
| filesystem | live server | 18 | 3,424 | 1,772 | 48% | 168 | 95% |
| memory | live server | 9 | 1,785 | 1,093 | 39% | 135 | 92% |
| sequential-thinking | live server | 1 | 487 | 295 | 39% | 109 | 78% |
| everything | live server | 16 | 1,697 | 1,084 | 36% | 179 | 89% |
| github (fixture) | captured tools/list | 25 | 6,232 | 3,578 | 43% | 196 | 97% |
| **total** | | **69** | **13,625** | **7,822** | **43%** | **787** | **94%** |
