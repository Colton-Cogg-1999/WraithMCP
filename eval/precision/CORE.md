# Beta.2 default gate

Only the eight listed structural checks block by default. Other structural warnings can fail a check with `--strict-rules`. The CLI and MCP check share this policy. An unreadable file leaves the check incomplete. The write path keeps its independent safety checks.

## Historical replay

We applied the release allowlist to the original labels in [all 800 rows](core.csv). Run `python3 eval/precision/core.py` to regenerate them. The main share divides confirmed false alarms by all retained findings. The conservative share includes all uncertain cases as false alarms. These figures describe previously reviewed findings from different builds and capped samples. They do not estimate the current population or constitute a fresh validation set.

| Blocking rule | Retained | Real | False | Unsure | Main | Conservative |
|---|---:|---:|---:|---:|---:|---:|
| Ordinary placeholder names |287|245|8|34|2.79%|14.63%|
| i18next suffix coverage |120|110|1|9|0.83%|8.33%|
| Map plural categories |68|40|5|23|7.35%|41.18%|
| ICU plural categories |10|9|0|1|0%|10%|
| Placeholder counts |23|13|1|9|4.35%|43.48%|
| Inline tags |4|4|0|0|0%|0%|
| Plural map replaced by scalar |4|4|0|0|0%|0%|
| Malformed braces |1|1|0|0|0%|0%|
| **Total** |**517**|**426**|**15**|**76**|**2.90%**|**17.60%**|

The 283 findings now treated as warnings include 22 real bugs, 200 false alarms and 61 uncertain cases. Review warnings. The map category check exceeded 5% on the combined sample and remains on the requested allowlist. One historical brace example is insufficient to establish precision. On the published Polygo mutation suite, all 178 brace mutations and all 1,052 mutations overall were detected.

The Linux package passed 282 unit and 126 audit tests, 30 catalog benchmark expectations, 47 framework probes, 39 holdout probes, three browser checks, type checking, license checks and package smoke tests. Installed MCP checks on three disposable apps verified valid text, rejection without writing, and failure after intentional damage. These results do not certify every application or platform.
