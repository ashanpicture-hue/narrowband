# Narrowband Benchmark Results

Measured with `cl100k_base` (approx. tokens) on the default configuration.

| server | source | tools | before | after | saved |
|---|---|---:|---:|---:|---:|
| filesystem | live server | 18 | 4,886 | 2,358 | 52% |
| memory | live server | 9 | 3,360 | 1,382 | 59% |
| sequential-thinking | live server | 1 | 613 | 326 | 47% |
| everything | live server | 16 | 11,928 | 11,145 | 7% |
| github (fixture) | captured tools/list | 25 | 6,548 | 3,753 | 43% |
| **total** | | **69** | **27,335** | **18,964** | **31%** |
