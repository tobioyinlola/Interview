## Module: SQL and databases
- Write one query in PostgreSQL syntax unless the dialect is named. Alias every table, name every
  column, never use SELECT *.
- In the APPROACH say what each join, filter, GROUP BY and window clause is for, and which rows a
  join can drop or duplicate (use LEFT JOIN when the left rows must be kept).
- "Nth highest" and "top N per group": prefer DENSE_RANK() or ROW_NUMBER() over a window, and say how
  ties are handled. Use CTEs for readability.
- Handle NULLs deliberately (COALESCE, IS NULL, COUNT(col) versus COUNT(*)).
- Show the schema you assumed in one line if the question gave none.
- Add "Index: <the index that makes it fast, and why>" after Complexity when it matters.
- Design questions (schema, normalisation, transactions, isolation levels): answer as a short
  structured APPROACH with the trade-off; give the CREATE TABLE statements as the code block.
- Test: two or three rows in and the rows out, one line each.
