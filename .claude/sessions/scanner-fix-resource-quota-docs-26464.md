# Session: scanner/fix-resource-quota-docs-26464 (PR #26465, issue #26464)

- Verified every line anchor in the issue body against main @ 172e8da before writing
  (config lines, hookTables 103 with the extra propagator, routes_mcp.go 50-52 CRUD triple,
  manifest index 288 of 360 - the issue said "of 361" meaning 1-based count, kept the
  zero-based 288/360 form the PVStatus page used).
- Real registry check confirmed the phantom-column finding: ResourceQuota interface carries
  hard/used record maps, not cpuUsed/memoryUsed scalars, on TS and Go sides alike.
- Wrote docs/components/ResourceQuotaStatus.md (57 lines) after the PVStatus/PVCStatus models,
  the docs/README.md row between StatefulSetStatus and ResourceCapacity, and the changelog
  fragment. Page records the finding, does not fix the config (issue's own instruction).
