'use strict';
// Usage: npm run demo:testnet -- --approve
// Without --approve it refuses: execution always needs explicit approval.
if (!process.argv.includes('--approve')) {
  console.error('Refusing to run: pass --approve to confirm the testnet demo.');
  process.exit(2);
}
const { runTestnetDemo } = require('../src/testnet');
runTestnetDemo({ onStep: (s) => console.log('step:', s) })
  .then((d) => { console.log(JSON.stringify(d, null, 2)); })
  .catch((e) => { console.error(e); process.exit(1); });
