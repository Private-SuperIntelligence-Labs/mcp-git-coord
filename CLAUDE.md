## Coordination

Before starting work, always:
1. Call `coord_register` with your intent and the files you plan to modify
2. If conflicts are returned, call `coord_plan` to find a non-overlapping approach
3. If no plan is possible, ask the user before proceeding
4. When done, call `coord_complete` with a summary

Before merging, always:
1. Call `coord_merge_check` with the target branch
2. If conflicts exist, present each one to the user with the TL;DR
3. Do NOT resolve any conflict without explicit user approval
4. Use `coord_merge_resolve` for each file after the user decides
