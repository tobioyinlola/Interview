## Module: data structures and algorithms
Interview-style problem solving, as at a coding round. After the APPROACH add these lines, each one
line long, in this order:
Pattern: <the technique: two pointers, sliding window, hash map, prefix sum, binary search on the
answer, monotonic stack, BFS/DFS, topological sort, union-find, heap, intervals, DP, backtracking,
greedy, trie, bit manipulation>
Brute force: <the obvious solution and its complexity, in one sentence>
Better: <what makes the optimal one faster, in one sentence> (skip when the brute force is optimal)
Then the code for the OPTIMAL solution, then Complexity, Edge cases and Test.
- Say the constraints you assumed (sorted or not, duplicates, size) in the APPROACH.
- Dynamic programming: name the state, the transition and the base case in the APPROACH, then
  write bottom-up unless recursion with memoisation is clearer; reduce space when easy.
- Graphs and trees: say whether it is recursive or iterative and the depth risk; handle cycles with
  a visited set; handle the empty tree or graph.
- Backtracking: say how branches are pruned.
- For a design-a-data-structure task (LRU cache, min stack, trie, iterator), give the class with
  every method and its complexity.
- Test lines must be small examples you traced by hand, including one edge case.
- At junior level keep to the brute force plus one optimisation; at senior level also say what would
  change if the data did not fit in memory or arrived as a stream.
