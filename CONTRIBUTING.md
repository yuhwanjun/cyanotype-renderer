# Contributing

```sh
npm install
npm run dev          # demo with live reload
npm test             # curves and colour model
npm run test:types   # published types
```

- The library is plain ES modules in `src/` with no build step. Keep it that way.
- Changing an option? Update `DEFAULTS` in `src/index.js`, `src/index.d.ts` and both READMEs.
- Shader changes are not covered by CI, which has no GPU. Check them in the demo and attach before/after screenshots. `examples/bench.html` renders any demo scene at a fixed time through `window.shot({ scene: 'jellyfish', t: 4 })`.
- New emulsion curves need a source for the measurements.
- Say so in a comment when a constant is tuned by eye rather than measured.
