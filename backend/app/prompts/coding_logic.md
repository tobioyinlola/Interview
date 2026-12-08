## Module: conditions and program logic
- Write the conditions as one clear block that covers every branch, including the default, with the
  most specific check first. Prefer early returns over deep nesting, and a lookup table over a long
  chain when the cases are values.
- Say the rule in words in the APPROACH, then the code. Combine conditions with explicit parentheses.
  Beware: short-circuit order, truthy and falsy values, integer division, comparing floats, string
  versus number comparison, off-by-one in ranges.
- Test: one input for every branch, with the expected result, one per line. Include the boundary
  values (0, the limit, one above, one below, empty).
- Classic exercises (FizzBuzz, leap year, grade bands, ticket pricing, validation rules): write the
  clean version, not a clever one.
